// A script mod must also turn the player's own copy of a cutscene into the
// edited one. The bytes here are written by hand, not by the encoder.
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { createCatalog } from "../src/studio/catalog.ts";
import { buildPack, plan, verifyPack } from "../src/studio/pack/pack.ts";
import { buildScriptMod, scriptId } from "../src/studio/pack/scriptMod.ts";
import {
  Session,
  createProject,
  pendingChanges,
  validateProject,
} from "../src/studio/project.ts";
import type { StoredCutscene } from "../src/studio/scenes/cutscene.ts";
import {
  changedLists,
  cutsceneLength,
  withCutsceneEdit,
} from "../src/studio/scenes/cutsceneEdit.ts";
import loaders from "../src/studio/pack/scriptLoader.json" with { type: "json" };
import type {
  Change,
  CutsceneEdit,
  CutsceneRecord,
  NativeIndex,
} from "../src/studio/types.ts";
import { checksum, load } from "./scriptLoader.ts";

const bytes = (text: string) => Buffer.from(text.replace(/\s/g, ""), "hex");
const LAST = 0x80000000;
/** A directory of where each part starts and how long it is, then the parts. */
function file(...parts: string[]) {
  const directory: number[] = [],
    body: number[] = [];
  parts.forEach((text, i) => {
    const part = bytes(text),
      isLast = i === parts.length - 1;
    directory.push(
      parts.length * 8 + body.length,
      part.length + (isLast ? LAST : 0),
    );
    body.push(...part, ...new Uint8Array(-part.length & 7));
  });
  const head = Buffer.alloc(directory.length * 4);
  directory.forEach((word, i) => head.writeUInt32BE(word, i * 4));
  return Uint8Array.from([...head, ...body]);
}
const counts = "0002 0002 0001 0002",
  path = "ffff 0002 0003 0000  0004 0005 fffa 0001",
  camera = "0001 00 ff 0028 0000",
  actor = "0002 07 00 fffd 0000",
  turns = "42b50000 00 07 0000  c0880000 a3 07 0078",
  headers = "00 00 0000 0000 0000  ff 00 00c8 0000 0000",
  rest = "fe 00 d8f1 0000 0000  fd 00 0000 0000 0000",
  speech = "0b 1e 0005 01 ff 0002",
  at90 = "00 00 005a 0000 0000",
  cut = "03 00 0000 0000 0000",
  hi = "4869be 00",
  oh = "4f68 0000";
const original = file(
  ...[counts, path, "", camera, actor, turns, ""],
  headers + rest + speech + at90 + cut,
  ...[hi, oh],
);
const events: CutsceneRecord[] = [
  [0, 0, 0, 0, 0, 0],
  [-1, 0, 200, 0, 0, 0],
  [-2, 0, -9999, 0, 0, 0],
  [-3, 0, 0, 0, 0, 0],
  [11, 30, 5, 1, -1, 2],
  [0, 0, 90, 0, 0, 0],
  [3, 0, 0, 0, 0, 0],
];
const stored: StoredCutscene = [
  events.map((record, i) => [0, i, ...record]),
  [
    [1, 0, -1, 40],
    [2, 7, 0, -3],
  ],
  [
    [
      [-1, 2, 3, 0],
      [4, 5, -6, 1],
    ],
    [],
  ],
  [
    [
      [0, 7, 90.5, 0],
      [120, 7, -4.25, 163],
    ],
    [],
  ],
];
const script = {
  kind: "script",
  scene: 2,
  native: 3,
  file: "script-2-3.json",
  sum: checksum(original),
  tracks: 1,
  texts: ["Hi\xbe", "Oh"],
  length: 200,
  start: 0,
  cameras: 1,
  count: events.length,
  selectors: [],
  actors: [],
  eventsAudio: [],
  next: null,
};
const catalog = createCatalog(
  { sourceId: "test", png: [], problems: [], hashes: {}, items: {} },
  {
    source: "test",
    pictures: [],
    logic: [script, { ...script, native: 4 }],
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
    assert.equal(key, script.file);
    return new TextEncoder().encode(JSON.stringify(stored));
  },
);
const target = "script:2:3",
  id = 0x8203,
  lists = await catalog.cutscene(target);
assert.equal(scriptId(catalog.get(target)), id);
assert.deepEqual(lists.events, [events]);
assert.equal(cutsceneLength(lists), script.length);

const session = new Session(catalog, createProject(catalog, "Cut"));
const stage = async (...changes: Change[]) =>
  session.commit(
    await session.preview(
      session.current.id,
      session.current.revision,
      changes,
      "Cutscene",
    ),
  );
const edit = (value: Omit<CutsceneEdit, "kind">): CutsceneEdit => ({
  kind: "cutscene",
  ...value,
});
/** The mod that changes only this, applied to the player's own copy. */
async function changed(value: Omit<CutsceneEdit, "kind">) {
  await stage({ target, value: edit(value) });
  const { bytes } = await buildPack(catalog, session.current, "Scripts");
  return load(bytes, id, original);
}

// A cut that comes earlier.
const sooner = structuredClone(events);
sooner[5][2] = 60;
assert.deepEqual(
  await changed({ events: { 0: sooner } }),
  file(
    ...[counts, path, "", camera, actor, turns, ""],
    headers + rest + speech + "00 00 003c 0000 0000" + cut,
    ...[hi, oh],
  ),
);
await validateProject(catalog, structuredClone(session.current));
assert.deepEqual(session.current.configs.Scripts.inputs, [target]);
const moved = await buildPack(catalog, session.current, "Scripts");
// Other cutscenes and other copies stay as they are.
assert.deepEqual(load(moved.bytes, id + 1, original), original);
assert.deepEqual(load(moved.bytes, 0x203, original), original);
const other = original.with(90, 9);
assert.deepEqual(load(moved.bytes, id, other), other);
assert.equal(
  (await verifyPack(catalog, session.current, "Scripts", moved.bytes)).sha256,
  moved.sha256,
);
const contents = unzipSync(moved.bytes);
assert.match(
  JSON.parse(Buffer.from(contents["mod.json"]).toString()).description,
  /^Changes 1 cutscene\. /,
);
// It holds what changed, and none of the rest.
const code = Buffer.from(contents["mod_binary.bin"]);
assert(code.includes(bytes("00 00 003c 0000 0000")));
for (const part of [path, turns, speech, hi])
  assert(!code.includes(bytes(part)), part);

// A longer script with a new camera, a new text and a path that is gone.
const longer = structuredClone(events);
longer[1][2] = 800;
longer.push([0, 0, 700, 0, 0, 0], [3, 0, 2, 0, 0, 0], [7, 9, 2, 0, 0, 0]);
const large = {
  events: { 0: longer },
  keys: { 0: [], 2: [[0, 10, 0.1, 1]] },
  paths: { 2: [[7, 8, 9, 0]] },
  bindings: { 1: [3, 7, 0, -3], 2: [1, 0, -1, 0] },
  texts: { 2: "New" },
} satisfies Omit<CutsceneEdit, "kind">;
const enlarged = file(
  ...["0003 0003 0001 0003", path, "", "0007 0008 0009 0000"],
  ...[camera, "0003 07 00 fffd 0000", "0001 00 ff 0000 0000"],
  ...["", "", "3dcccccd 01 0a 0000"],
  "00 00 0000 0000 0000  ff 00 0320 0000 0000" +
    (rest + speech + at90 + cut) +
    "00 00 02bc 0000 0000  03 00 0002 0000 0000  07 09 0002 0000 0000",
  ...[hi, oh, "4e6577 00"],
);
assert.deepEqual(await changed(large), enlarged);
assert.equal(cutsceneLength(withCutsceneEdit(lists, edit(large))), 800);
assert.deepEqual(
  changedLists(edit({ texts: { 2: "New" }, events: { 0: [] } })),
  ["event list 0", "text 2"],
);

// Two cutscenes can be in one mod, and a test opens the one it names.
await stage({
  target: "script:2:4",
  value: edit({ texts: { 0: "Hey" } }),
});
const playtest = await buildScriptMod(
  catalog,
  session.current,
  plan(catalog, session.current, "Scripts"),
  undefined,
  undefined,
  catalog.get("script:2:4"),
);
assert.deepEqual(load(playtest.bytes, id, original), enlarged);
assert.deepEqual(
  load(playtest.bytes, id + 1, original),
  file(
    ...[counts, path, "", camera, actor, turns, ""],
    headers + rest + speech + at90 + cut,
    ...["486579 00", oh],
  ),
);
const table = Buffer.from(unzipSync(playtest.bytes)["mod_binary.bin"]);
assert.equal(
  table.readUInt32BE(table.indexOf("CST1") + 8 + loaders.editBytes),
  id + 2,
);

// It cannot go in a texture pack.
await stage({
  target: "config:Release",
  value: { ...session.current.configs.Release, inputs: [target] },
});
assert.match(
  plan(catalog, session.current, "Release").errors.join(),
  /Texture packs cannot hold script:2:3/,
);

const refuse = (value: object, message: RegExp) =>
  assert.rejects(
    stage({ target, value: { kind: "cutscene", ...value } as CutsceneEdit }),
    message,
    JSON.stringify(value).slice(0, 200),
  );
const list = (...added: CutsceneRecord[]) => ({
  events: { 0: [...events, ...added] },
});
const time = (at: number): CutsceneRecord => [0, 0, at, 0, 0, 0];
const many = <T>(count: number, value: T) =>
  Array.from({ length: count }, () => value);
const from = <T>(first: number, values: T[]) =>
  Object.fromEntries(values.map((value, i) => [first + i, value]));

await refuse({}, /Invalid cutscene edit/);
await refuse({ values: [[1, 0, 1]] }, /Invalid cutscene edit/);
await refuse({ events: {} }, /Invalid cutscene edit/);
await refuse({ events: [events] }, /Invalid cutscene edit/);
await refuse({ kind: "script", texts: { 0: "A" } }, /Invalid cutscene edit/);
await refuse({ texts: { 3: "A" } }, /does not follow/);
await refuse({ texts: { "01": "A" } }, /does not follow/);
await refuse({ texts: { "-1": "A" } }, /does not follow/);
await refuse({ texts: { 0: "" } }, /own characters/);
await refuse({ texts: { 0: "A\0B" } }, /own characters/);
await refuse({ texts: { 0: "\u2014" } }, /own characters/);
await refuse({ texts: { 0: "A".repeat(4097) } }, /longer than 4096/);
await refuse({ keys: { 0: 5 } }, /not a list/);
await refuse({ keys: { 0: [[0, 7, 1]] } }, /needs 4 numbers/);
await refuse({ keys: { 0: [[0, 15, 1, 0]] } }, /from 0 to 14/);
await refuse({ keys: { 0: [[0, 7, 1e39, 0]] } }, /too large/);
await refuse({ keys: { 0: [[0, 7, null, 0]] } }, /too large/);
await refuse({ keys: { 0: [[0, 7, -9999, 0]] } }, /cannot hold -9999/);
await refuse(
  {
    keys: {
      0: [
        [9, 7, 1, 0],
        [8, 7, 1, 0],
      ],
    },
  },
  /out of order/,
);
await refuse(list([5, 256, 0, 0, 0, 0]), /from 0 to 255/);
await refuse(list(time(32768)), /from -32,768 to 32,767/);
await refuse(list(time(60)), /goes back in time/);
await refuse(list(time(32767), [5, 1, 0, 0, 0, 0]), /runs past 32767/);
await refuse(list([3, 0, 1, 0, 0, 0]), /track 1, which is not a camera/);
await refuse(list([7, 0, 2, 0, 0, 0]), /Text 2 is missing or empty/);
await refuse(list([0, 5, 95, 0, 0, 0]), /time record with a delay/);
await refuse(list([9, 0, 1, -128, 0, 0]), /There are two/);
await refuse(list([5, 0, 0x6f, 2, 1, 0]), /There are two/);
await refuse(list([17, 0, -1, 0, 0, 0]), /look event/);
await refuse(
  list(...many(101, [8, 0, 1, 8, 0, 0] as CutsceneRecord)),
  /music more than 100/,
);
// They count together, whatever track they are on.
const half = (count: number) => [
  ...events.slice(0, 4),
  ...many(count, [5, 0, 0, 0, 0, 0] as CutsceneRecord),
];
await refuse(
  { events: { 0: half(1000), 1: half(1001) } },
  /more than 2,000 events/,
);
// Only some music has markers to jump to.
for (const [music, marker] of [
  [66, 7],
  [66, -1],
  [1, 1],
  [2, 0],
])
  await refuse(
    list([8, 0, music, 8, 0, marker]),
    RegExp(`marker ${marker} of music ${music}, which is missing`),
  );
await refuse({ bindings: { 0: [1, 1, 2, 0] } }, /looks at track 2/);
await refuse({ keys: { 0: [[0, 7, -9999.0002, 0]] } }, /cannot hold -9999/);
await refuse(list([17, 0, 16, 1, 0, 0]), /look event/);
await refuse(
  list(...many(250, [5, 0, 0, 0, 0, 0] as CutsceneRecord), [17, 0, 1, 1, 0, 0]),
  /look event/,
);
await refuse({ events: { 0: events.slice(1) } }, /four header records/);
await refuse({ events: { 0: [] }, keys: { 0: [] } }, /has no length/);
await refuse({ paths: { 0: many(257, [0, 0, 0, 0]) } }, /256 points/);
await refuse({ paths: { 2: [] } }, /both a path and a binding/);
await refuse({ keys: from(2, many(29, [])) }, /room for 30 tracks/);
await refuse(
  { texts: from(2, many(93, "A".repeat(706))) },
  /larger than 64 KB/,
);
// Closing a subtitle names no text.
await stage({ target, value: edit(list([7, 0, 9, 1, 0, 0])) });
await stage({
  target,
  value: edit({
    ...list(
      [8, 0, 66, 8, 0, 6],
      // Other music events have other numbers there.
      [8, 0, 2, 6, 0, 50],
    ),
  }),
});
await stage({
  target,
  value: edit({ events: { 0: half(1000), 1: half(1000) } }),
});
// The most that fits.
await stage({
  target,
  value: edit({
    ...list(time(32767)),
    keys: from(2, many(28, [])),
    texts: from(2, many(90, "A".repeat(706))),
  }),
});

await stage({ target, value: null }, { target: "script:2:4", value: null });
assert.deepEqual(session.current.configs.Scripts.inputs, []);
while (session.undo.length)
  session.step("undo", session.current.id, session.current.revision);
assert.deepEqual(pendingChanges(session.saved, session.current), []);
console.log(
  "Script mods change cutscenes and refuse what the game cannot play",
);
