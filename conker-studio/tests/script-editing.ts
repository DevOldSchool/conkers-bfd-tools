// A script mod must turn the player's own copy of a program into the edited
// one. The program here is written by hand, so nothing comes from the encoder.
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { createCatalog } from "../src/studio/catalog.ts";
import {
  buildPack,
  packageName,
  plan,
  verifyPack,
} from "../src/studio/pack/pack.ts";
import { buildScriptMod, modId } from "../src/studio/pack/scriptMod.ts";
import {
  Session,
  createProject,
  validateProject,
} from "../src/studio/project.ts";
import {
  editValue,
  patchProgram,
  withValues,
  type StoredProgram,
} from "../src/studio/scripts/eventProgram.ts";
import loaders from "../src/studio/pack/scriptLoader.json" with { type: "json" };
import { readableProgram } from "../src/studio/scripts/pseudocode.ts";
import { scriptChanges } from "../src/studio/scripts/scriptChanges.ts";
import type { Change, NativeIndex, ScriptEdit } from "../src/studio/types.ts";

const words = (...list: number[]) =>
  Uint8Array.from(list.flatMap((word) => [word >> 8, word & 255]));
const TEXT = [0x4869, 0];
const original = words(
  // Header: flags, size, state bytes, constants, then entry points 1 to 4.
  ...[0x800, 0, 74, 4, 70, 0, 0, 32, 32, 32, 32, 0, 0, 0, 0, 0],
  ...[0x801b, 0], // 32: begin
  ...[0x8018, 2], // 36: push 2
  ...[0x8018, 36], // 40: push 36
  ...[0x8018, 0x2000], // 44: push actor(0)
  ...[0xc019, 6], // 48: call native 6
  ...[0x2c10, 0, 60], // 52: if state_0 is zero go to 60
  0x1c, // 58: return
  ...[0x4018, 0], // 60: push "Hi"
  ...[0xc019, 2], // 64: call native 2
  0x1c, // 68: return
  ...TEXT,
);
// 100000 needs four bytes, so everything after it moves by two.
const widened = words(
  ...[0x800, 0, 76, 4, 72, 0, 0, 32, 32, 32, 32, 0, 0, 0, 0, 0],
  ...[0x801b, 0],
  ...[0x8058, 1, 0x86a0],
  ...[0x8018, 36],
  ...[0x8018, 0x2000],
  ...[0xc019, 6],
  ...[0x2c10, 0, 62],
  0x1c,
  ...[0x4018, 0],
  ...[0xc019, 2],
  0x1c,
  ...TEXT,
);
const program: StoredProgram = {
  rows: [
    [32, 27, false, [[4, 0]]],
    [36, 24, false, [[4, 2]]],
    [40, 24, false, [[4, 36]]],
    [44, 24, false, [[4, 0x2000]]],
    [48, 25, false, [[6, 6]]],
    [
      52,
      16,
      false,
      [
        [1, 0],
        [3, 60],
      ],
    ],
    [58, 28, false, []],
    [60, 24, false, [[2, 0]]],
    [64, 25, false, [[6, 2]]],
    [68, 28, false, []],
  ],
  strings: { 0: "Hi" },
};
const sum = original.reduce(
  (total, byte) => (Math.imul(total, 31) + byte) >>> 0,
  0,
);
const record = {
  kind: "program",
  native: 7,
  file: "program-7.json",
  flags: 0x800,
  stateBytes: 4,
  sum,
  entrypoints: [32, 32, 32, 32, 32],
  scenes: [],
  scriptRequests: [],
  count: program.rows.length,
};
const catalog = createCatalog(
  { sourceId: "test", png: [], problems: [], hashes: {}, items: {} },
  {
    source: "test",
    pictures: [],
    logic: [record],
    actors: [],
    attachments: {},
    level_faces: {},
    level_decals: {},
    pinned: {},
    scene_alpha: {},
    issues: [],
    textures: [],
    audio: [],
    tables: {},
    scenes: [],
  } as unknown as NativeIndex,
  undefined,
  async (key) => {
    assert.equal(key, record.file);
    return new TextEncoder().encode(
      JSON.stringify([program.rows, program.strings]),
    );
  },
);

/** Does what integrations/recomp/script-loader/loader.c does in the game. */
function load(mod: Uint8Array, id: number, stored: Uint8Array) {
  const code = unzipSync(mod)["mod_binary.bin"],
    view = new DataView(code.buffer, code.byteOffset);
  let at = Buffer.from(code).indexOf("CST1") + 4;
  let left = view.getUint32(at);
  at += 4;
  for (; left > 0; left--) {
    const [entry, oldSize] = [view.getUint16(at), view.getUint16(at + 2)];
    const newSize = view.getUint16(at + 8),
      runs = view.getUint16(at + 10);
    if (entry === id) {
      if (oldSize !== stored.length || view.getUint32(at + 4) !== sum)
        return stored;
      const out: number[] = [];
      at += 16;
      for (let i = 0; i < runs; i++) {
        const [from, size, added] = [0, 2, 4].map((n) =>
          view.getUint16(at + n),
        );
        out.push(...stored.slice(from, from + size));
        out.push(...code.slice(at + 8, at + 8 + added));
        at += 8 + ((added + 3) & ~3);
      }
      assert.equal(out.length, newSize);
      return Uint8Array.from(out);
    }
    at += 16 + view.getUint32(at + 12);
  }
  return stored;
}

// Restoring the original number leaves nothing to store.
const place = { offset: 36, operand: 0 };
const wide = editValue(program.rows, undefined, place, 100000)!;
assert.deepEqual(wide, { kind: "script", values: [[36, 0, 100000]] });
assert.equal(editValue(program.rows, wide, place, 2), null);
const both = editValue(program.rows, wide, { offset: 32, operand: 0 }, 4)!;
assert.deepEqual(
  both.values.map(([offset]) => offset),
  [32, 36],
);

// Every number in the code opens the operand that holds it.
const shown = readableProgram(
  withValues(program.rows, wide),
  program.strings,
  record.entrypoints,
)[0].lines;
assert.equal(
  shown[0].parts.map((part) => part.text).join(""),
  "actor(0).setDrunk(100000)",
);
assert.deepEqual(
  shown[0].parts.flatMap(({ edit }) =>
    edit ? [[edit.offset, edit.operand, edit.value]] : [],
  ),
  [
    [44, 0, 0x2000],
    [36, 0, 100000],
  ],
);

// Each edited number is listed by its use, with its old and new value.
assert.deepEqual(
  scriptChanges(
    catalog,
    catalog.get("program:7"),
    program,
    await catalog.valueNames("program:7"),
    wide,
  ).map(({ title, before, after }) => [title, before, after]),
  [["setDrunk value", "2 hung over", "100000"]],
);

// The first edit makes a configuration that can hold scripts.
const project = createProject(catalog, "Très Drunk 1!");
const session = new Session(catalog, project);
const stage = async (...changes: Change[]) =>
  session.commit(
    await session.preview(
      session.current.id,
      session.current.revision,
      changes,
      "Script",
    ),
  );
const target = "program:7";
await stage({ target, value: wide });
await validateProject(catalog, structuredClone(session.current));
assert.deepEqual(session.current.configs.Scripts.inputs, [target]);
assert.equal(session.current.configs.Release.inputs.length, 0);

const build = await buildPack(catalog, session.current, "Scripts");
assert.deepEqual(load(build.bytes, 7, original), widened);
assert.deepEqual(load(build.bytes, 8, original), original);
const changed = original.with(40, 9);
assert.deepEqual(load(build.bytes, 7, changed.slice(2)), changed.slice(2));
assert.equal(
  (await verifyPack(catalog, session.current, "Scripts", build.bytes)).sha256,
  build.sha256,
);
assert.equal(modId(session.current), "studio_tr_s_drunk_1");
assert.equal(modId({ ...project, name: "ドランク" }), "studio_scripts");
assert.equal(
  packageName(session.current, "Scripts"),
  "Tr-s-Drunk-1-Scripts-1.0.0.nrm",
);
const manifest = JSON.parse(
  Buffer.from(unzipSync(build.bytes)["mod.json"]).toString(),
);
assert.equal(manifest.id, "studio_tr_s_drunk_1");
assert.equal(manifest.version, "1.0.0");

// A playtest makes the same edits and also names the event to open. A package
// to share cannot do that.
const playtest = await buildScriptMod(
  catalog,
  session.current,
  plan(catalog, session.current, "Scripts"),
  undefined,
  undefined,
  0,
);
assert.deepEqual(load(playtest.bytes, 7, original), widened);
const endOfEdits = (mod: Uint8Array) => {
  const code = Buffer.from(unzipSync(mod)["mod_binary.bin"]);
  return code.subarray(code.indexOf("CST1") + 8 + loaders.editBytes);
};
assert.equal(endOfEdits(playtest.bytes).readUInt32BE(), 1);
assert.deepEqual(
  endOfEdits(build.bytes),
  Buffer.from(loaders.mod.after, "base64"),
);

// Texture packs and script mods stay apart.
const { configs } = session.current;
await stage(
  { target: "config:Release", value: { ...configs.Release, inputs: [target] } },
  {
    target: "config:Playtest",
    value: { ...configs.Playtest, dependencies: ["Scripts"] },
  },
);
const problems = (name: string) =>
  plan(catalog, session.current, name).errors.join("\n");
assert.match(problems("Release"), /Texture packs cannot hold program:7/);
assert.match(problems("Playtest"), /Playtest cannot include Scripts/);

const refuse = (values: unknown, message: RegExp) =>
  assert.rejects(
    stage({ target, value: { kind: "script", values } as ScriptEdit }),
    message,
  );
await refuse([], /Invalid script edit/);
await refuse([[37, 0, 1]], /has no number/);
await refuse([[52, 1, 1]], /has no number/);
await refuse([[36, 0, 0.5]], /out of range/);
await refuse([[36, 0, 2 ** 31]], /out of range/);
await refuse(
  [
    [36, 0, 1],
    [36, 0, 3],
  ],
  /edited twice/,
);
// Only an operation's first number can take 32 bits.
const pair: StoredProgram["rows"][number] = [
  32,
  1,
  false,
  [
    [0, -4],
    [4, 1],
    [4, 2],
  ],
];
const [stretched] = withValues([pair], { values: [[32, 1, 70000]] });
assert.equal(stretched[2], true);
assert.throws(
  () => patchProgram(program, { ...record, sum: 1 }, wide),
  /cannot rebuild/,
);

await stage({ target, value: null });
assert.deepEqual(session.current.configs.Scripts.inputs, []);
assert.match(problems("Scripts"), /Select at least one edited script/);
console.log("Script mods change only what the project edited");
