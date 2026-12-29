import type {
  Asset,
  Change,
  NativeIndex,
  SpawnFields,
} from "../src/studio/types.ts";
// Asset-free regression fixtures. No ROM, project or window is required.
import assert from "node:assert/strict";
import { encode } from "fast-png";
import { unzipSync } from "fflate";
import { createCatalog, textureId } from "../src/studio/catalog.ts";
import {
  createProject,
  copyProject,
  sceneFields,
  validateProject,
  transformProblem,
  Session,
} from "../src/studio/project.ts";
import {
  packageName,
  pixels,
  flip,
  plan,
  replacement,
  buildPack,
  verifyPack,
} from "../src/studio/pack/pack.ts";
import { describeTransform } from "../src/studio/inspector/describeTransform.ts";
import { wav, decodeWave } from "../src/studio/audio/audio.ts";
import {
  draggedScale,
  placementScale,
} from "../src/studio/scenes/collision.ts";
import {
  characterFields,
  characterShown,
  drawnPosition,
  presence,
  shapeKey,
  spawnedActor,
} from "../src/studio/scenes/characters.ts";
import {
  createSceneMarker,
  outlineDistance,
} from "../src/studio/scenes/sceneGeometry.ts";
import { animationClip } from "../src/models/animationNames.ts";
import { attachmentModels } from "../src/studio/scripts/valueNames.ts";
import { characterPath } from "../src/studio/scenes/characterPaths.ts";
import {
  neighborNodes,
  nodeUse,
  triggerText,
} from "../src/studio/scenes/navigation.ts";
import { offAtStart } from "../src/studio/scenes/sceneRecords.ts";
import {
  triggerDimensions,
  triggerScale,
  triggerShown,
  volumeBounds,
} from "../src/studio/scenes/volumes.ts";

const key = "bank02_entry_0000_pair_0108_anim_0073",
  hash = "0000111122223333";
// Fixtures supply only the fields exercised by each native record branch.
const fixtureAsset = (fields: Partial<Asset>) => fields as Asset;
const descriptor = {
  linked: 0,
  tex: [],
  tris: 0,
  hd: 0,
  vertexCounts: [],
  clips: [],
  model: "fixture",
  name: "fixture",
  routes: [key],
  materials: ["tile.png"],
  total: 1,
};
const catalog = createCatalog(
  {
    sourceId: "test",
    png: [],
    problems: [],
    hashes: { "tile.png": [hash] },
    items: {
      "01-0000-00": descriptor,
      "01-0128-00": { ...descriptor, routeTable: 128 },
    },
  },
  {
    source: "test",
    pictures: [],
    logic: [],
    actors: [],
    attachments: {},
    level_faces: {},
    level_decals: {},
    pinned: {},
    scene_alpha: {},
    issues: [],
    textures: [
      {
        start: 0,
        palette: null,
        loads: [],
        opaque: true,
        id: 10,
        name: "tile.png",
        fmt: 0,
        size: 2,
        w: 2,
        h: 2,
      },
    ],
    audio: [
      {
        book: [],
        order: 2,
        rate: 22050,
        frames: 16,
        loop: [],
        keys: [],
        gain: [],
        envelope: [],
        bytes: 9,
        offset: 0,
        channels: 1,
        cues: [],
        instrument: 0,
        slot: 1597,
        sample: "wave-1-9",
        format: "VADPCM",
      },
    ],
    tables: {
      0: { 73: [108, [[5, 9, 1598 + 0x4000]]] },
      128: { 73: [108, [[7, 90, 55]]] },
    },
    scenes: [
      {
        scene: 1,
        index: 0,
        kind: "placement",
        model: "01-0000-00",
        position: [2, 0, -17],
        verified: true,
      },
      {
        scene: 1,
        index: 1,
        kind: "placement",
        model: "01-0000-00",
        position: [1, 3, 0],
        verified: true,
      },
      {
        scene: 1,
        index: 0,
        kind: "trigger",
        dimensions: [2, 2, 4],
        verified: true,
      },
    ].map((fields) => ({ ...fixtureAsset(fields), members: [] })),
  } satisfies NativeIndex,
);
const id = textureId("tile.png");
assert.equal(catalog.refs(id).incoming.length, 2);
assert.equal(catalog.refs("sound:1598").incoming.length, 1);
assert.equal(catalog.audioSource("sound:1598")!.slot, 1597);
assert.equal(catalog.refs("motion:0:108").incoming.length, 2);
assert.equal(catalog.get("route:01-0128-00:" + key).events[0].time, 7);
assert.equal(catalog.refs("model:01-0000-00").incoming.length, 2);
const rgba = Uint8Array.from([
  11, 12, 13, 0, 21, 22, 23, 128, 31, 32, 33, 255, 40, 50, 60, 255,
]);
const png = encode({ width: 2, height: 2, channels: 4, depth: 8, data: rgba });
assert.deepEqual(pixels(flip(flip(png))).data, rgba);
const value = await replacement(catalog.get(id), png);
const other = await replacement(catalog.get(id), flip(png), "pack");
assert.equal(other.png, value.png);
assert.deepEqual(pixels(flip(png)).data.slice(0, 8), rgba.slice(8));
await assert.rejects(replacement(catalog.get(id), png, "preview", ["zzzz"]));
const project = createProject(catalog, "Test"),
  session = new Session(catalog, project);
const move = { target: "placement:1:0", value: { position: [10, -15, 308] } };
const resize = { target: "trigger:1:0", value: { dimensions: [1, 0, 2] } };
const preview = (...changes: Change[]) =>
  session.preview(project.id, session.current.revision, changes, "Batch");
await assert.rejects(preview(move, resize), { code: "OUT_OF_RANGE" });
await assert.rejects(preview(move, move), { code: "CONFLICT" });
assert.equal(session.dirty, false);
const transaction = await preview(move, { target: id, value });
session.commit(transaction);
assert(session.dirty);
assert.throws(() => session.commit(transaction), { code: "STALE" });
session.saved = session.current;
session.step("undo", project.id, 1);
assert(session.dirty);
assert.deepEqual(session.current.edits, {});
session.step("redo", project.id, 2);
assert(!session.dirty);
const copy = copyProject(session.current);
assert.notEqual(copy.id, project.id);
copy.edits[move.target].position![0] = -17;
assert.equal(session.current.edits[move.target].position![0], 10);
await validateProject(catalog, copy);
await assert.rejects(validateProject(catalog, { ...copy, source: "another" }), {
  code: "SOURCE_MISMATCH",
});
await assert.rejects(validateProject(catalog, { ...copy, format: 2 }), {
  code: "UNSUPPORTED_VERSION",
});
copy.edits[id].sha256 = "wrong";
await assert.rejects(validateProject(catalog, copy));
const build = await buildPack(catalog, session.current, "Release");
assert.match(
  packageName(session.current, "Release"),
  /^zz-.+-Release-1\.0\.0\.rtz$/,
);
// Recomp gives priority to the last file name, so a mod must follow the HD pack.
assert(packageName(session.current, "Release") > "conkers-hd.rtz");
const longName = { ...session.current, name: "a".repeat(200) };
assert(packageName(longName, "Release").length <= 128);
const threaded = await import("../mcp/pack.ts");
const threadedResult = await threaded.buildPack(
  catalog,
  session.current,
  "Release",
);
assert.deepEqual(threadedResult, build);
assert.equal(
  (await threaded.verifyPack(catalog, session.current, "Release", build.bytes))
    .sha256,
  build.sha256,
);
const cancelWorker = new AbortController();
await assert.rejects(
  threaded.buildPack(
    catalog,
    session.current,
    "Release",
    cancelWorker.signal,
    () => cancelWorker.abort(),
  ),
  { name: "AbortError" },
);
await assert.rejects(threaded.buildPack(catalog, copy, "Release"), {
  code: "STALE",
});
const entries = unzipSync(build.bytes);
assert.deepEqual(
  Object.keys(entries).sort(),
  ["manifest.json", "rt64.json", hash + ".png"].sort(),
);
assert.deepEqual(pixels(flip(entries[hash + ".png"])).data, rgba);
assert.equal(
  (await verifyPack(catalog, session.current, "Release", build.bytes)).sha256,
  build.sha256,
);
const corrupt = build.bytes.slice();
corrupt[123] ^= 1;
await assert.rejects(verifyPack(catalog, session.current, "Release", corrupt), {
  code: "ARTIFACT_MISMATCH",
});
const cycle = structuredClone(session.current);
cycle.configs.Release.dependencies = ["Playtest"];
cycle.configs.Playtest.dependencies = ["Release"];
cycle.configs.Playtest.inputs = ["missing"];
cycle.configs.Playtest.target = "scene";
assert.equal(plan(catalog, cycle, "Release").errors.length, 3);
await assert.rejects(buildPack(catalog, cycle, "Release"), {
  code: "BUILD_BLOCKED",
});
const abort = new AbortController();
await assert.rejects(
  buildPack(catalog, session.current, "Release", abort.signal, () =>
    abort.abort(),
  ),
  { name: "AbortError" },
);
const samples = decodeWave(
  { format: "VADPCM", order: 2, book: new Array(16).fill(0), frames: 16 },
  new Uint8Array([0x10, 0x78, 0xff, 0, 0, 0, 0, 0, 0]),
);
assert.deepEqual(Array.from(samples.slice(0, 4)), [14, -16, -2, -2]);
assert.equal(wav([samples], 22050, 1, 5).length, 52);
assert.throws(() => wav([samples], 22050, 1, 19));
console.log(
  "Studio fixtures passed • aliases, references, layers, PNG orientation, transactions, copies, builds and PCM",
);
const firstHash = "a".repeat(64),
  secondHash = "b".repeat(64),
  layerProject = createProject(catalog, "Layers");
const layers = new Session(catalog, layerProject);
for (const key of [firstHash, secondHash])
  catalog.layers.add({ id: key, name: key[0], selected: { "tile.png": hash } });
const packs = {
  target: "packs",
  value: { order: [firstHash, secondHash], disabled: [firstHash] },
};
layers.commit(await layers.preview(layerProject.id, 0, [packs], "Layer order"));
catalog.layers.apply(layers.current);
assert.equal(catalog.get(id).winner, secondHash);
assert(layers.dirty);
assert.deepEqual(catalog.layers.missing, []);
await assert.rejects(
  layers.preview(
    layerProject.id,
    1,
    [{ target: "packs", value: { order: [firstHash, firstHash] } }],
    "Duplicate",
  ),
);
await assert.rejects(
  validateProject(
    catalog,
    Object.assign({}, layers.current, { details: "wrong" }),
  ),
);
layers.step("undo", layerProject.id, 1);
assert(!layers.dirty);
catalog.layers.apply(layers.current);
assert.equal(catalog.get(id).winner, undefined);
layers.step("redo", layerProject.id, 2);
assert(layers.dirty);
catalog.layers.apply(layers.current);
assert.equal(catalog.get(id).winner, secondHash);
const { commands, walk } = await import("../src/studio/scenes/logic.ts");
const readProgram = async () =>
  new TextEncoder().encode(
    JSON.stringify([
      [
        [
          32,
          16,
          false,
          [
            [4, 1],
            [3, 32],
          ],
        ],
        [38, 25, false, [[6, 14]]],
        [42, 28, false, []],
      ],
      {},
    ]),
  );
const rows = await commands(
  fixtureAsset({ kind: "program", file: "sample", id: "program:1" }),
  readProgram,
);
assert.deepEqual(
  rows[0].branches!.map((branch) => branch.offset),
  [32, 38],
);
assert(
  rows[1].unresolved &&
    typeof rows[1].args[0] === "object" &&
    rows[1].args[0].value === 14,
);
const simul = await commands(
  fixtureAsset({
    kind: "route",
    id: "demo",
    events: [
      { time: 3, op: 90, arg: 99, index: 0, id: "demo:0", meaning: "Callback" },
      { time: 3, op: 9, arg: 2, index: 1, id: "demo:1", meaning: "Sound" },
    ],
  }),
  readProgram,
);
assert(
  simul.length === 2 && simul[0].unresolved && simul[0].id !== simul[1].id,
);
const found = walk(catalog, "scene:1", { depth: 5, limit: 2 });
assert(found.more && found.next === 2);
assert(
  walk(catalog, "scene:1", { depth: 5, limit: 100 }).results.some(
    (result) => result.repeated,
  ),
);
const { validateDraft, transformMember, draftFromRows } =
  await import("../src/studio/scenes/placements.ts");
catalog.records.set(
  "model:03-0000-00",
  fixtureAsset({ kind: "model", key: "03-0000-00" }),
);
const drafts = new Session(catalog, createProject(catalog, "Drafts"));
const prop = fixtureAsset({
  kind: "placement",
  scene: 1,
  id: "original",
  model: "03-0000-00",
  position: [10, 20, 30],
});
const assembled = draftFromRows(
  catalog,
  {},
  1,
  [prop, { ...prop, id: "second", position: [20, 20, 30] }],
  [100, 0, 0],
);
assembled.value.rotation[1] = 90;
const world = transformMember(assembled.value, assembled.value.members[1]);
assert.deepEqual(world.position, [100, 0, -10]);
assert.notEqual(assembled.value.members[0].id, assembled.value.members[1].id);
const groupTx = await drafts.preview(
  drafts.current.id,
  0,
  [assembled],
  "Duplicate",
);
drafts.commit(groupTx);
catalog.syncDrafts(drafts.current);
assert.equal(catalog.get(assembled.target).world.length, 2);
assert.equal(catalog.refs("model:03-0000-00").incoming.length, 2);
drafts.step("undo", drafts.current.id, 1);
catalog.syncDrafts(drafts.current);
assert.throws(() => catalog.get(assembled.target));
assert.equal(catalog.refs("model:03-0000-00").incoming.length, 0);
assert.throws(() =>
  validateDraft(catalog, assembled.target, {
    ...assembled.value,
    members: Array(9).fill(prop),
  }),
);
assert.throws(() =>
  validateDraft(catalog, assembled.target, {
    ...assembled.value,
    position: [0, 0, -32768],
  }),
);
assert.throws(() =>
  draftFromRows(catalog, {}, 1, [fixtureAsset({ kind: "trigger" })], [1, 1, 1]),
);
console.log(
  "Bounded event graph, layer priorities and scene group transforms passed",
);
const { readWav, rangeCheck } = await import("../src/studio/audio/audio.ts");
const { audioEdit, checkAudio, cueOffsets } =
  await import("../src/studio/audio/audio-edits.ts");
const signal = [Int16Array.from([-32768, -320, 0, 451, 32000, 32767])];
const sound = {
  id: "bank:0:4",
  kind: "bank",
  format: "VADPCM",
  frames: 6,
  rate: 22050,
  cues: [1, 3, 5],
};
const file = wav(signal, sound.rate);
assert.deepEqual(readWav(file).data, signal);
const clip = await audioEdit(sound, file, [1, 5], [2, 4]);
await checkAudio(sound, clip);
assert.deepEqual(
  cueOffsets(sound, clip.trim).map((offset) => offset.trimmed),
  [0, 2, null],
);
assert.throws(() => rangeCheck(6, [1, 5], [2, 6]), { field: "loop" });
await assert.rejects(checkAudio(sound, { ...clip, sha256: "stale" }));
await assert.rejects(audioEdit(sound, wav(signal, 44100)), {
  code: "INCOMPATIBLE",
});
assert.throws(() => readWav(file.slice(0, -1)));
console.log(
  "Non-destructive PCM trim, callback offsets and loop bounds passed",
);
import {
  parseCaptions,
  captionOffsets,
  validateCaptions,
} from "../src/studio/audio/subtitles.ts";
const dialogue = { frames: 93888, rate: 22050 };
const cues = parseCaptions(
  "1\r\n00:00:00,000 --> 00:00:00,500\r\nOne\r\n\r\n2\r\n00:00:01,000 --> 00:00:04,258\r\nTwo",
  dialogue,
);
assert.deepEqual(cues, [
  { start: 0, end: 11025, text: "One" },
  { start: 22050, end: 93888, text: "Two" },
]);
assert.deepEqual(
  captionOffsets(cues, [12000, 44100]).map((line) => [
    line.trimmed,
    line.clipped,
  ]),
  [
    [null, false],
    [[10050, 32100], true],
  ],
);
assert.deepEqual(
  parseCaptions(
    "WEBVTT\n\nNOTE caption test\n\nCue\n00:01.000 --> 00:04.258 align:start\nTwo",
    dialogue,
  ),
  [cues[1]],
);
assert.throws(() =>
  parseCaptions("WEBVTT\n\n00:03.000 --> 00:04.300\nPast end", dialogue),
);
assert.throws(() =>
  parseCaptions("00:03.000 --> 00:02.000\nNegative", dialogue),
);
assert.throws(() => validateCaptions(cues.slice().reverse(), dialogue));
const invalidCaption = JSON.parse('{"script":true}');
assert.throws(() =>
  validateCaptions([{ ...cues[0], ...invalidCaption }], dialogue),
);
console.log("External WebVTT/SRT timing and trim offsets passed");
const personal = {
  name: "Example",
  tags: "Review",
  description: "Check binding",
  confirmed: true,
};
const copied = new Session(catalog, createProject(catalog, "Notes"));
const modelId = "model:01-0000-00";
const changeNote = () =>
  copied.preview(
    copied.current.id,
    copied.current.revision,
    [{ target: "review:" + modelId, value: personal }],
    "Copy review",
  );
copied.commit(await changeNote());
assert.deepEqual(copied.current.edits, {});
assert(copied.dirty);
await validateProject(catalog, structuredClone(copied.current));
catalog.syncDrafts(copied.current);
assert.equal(catalog.search({ query: "Example" }).results[0].id, modelId);
// Every ID holds these letters. Only the review name holds them as a word.
const namedLast = catalog.list.at(-1)!;
namedLast.review = { ...personal, name: "Example 0000", author: "Test" };
assert.equal(catalog.search({ query: "0000" }).results[0].id, namedLast.id);
delete namedLast.review;
for (const [key, accepted, rejected] of [
  ["position", [-32768, 0, 32767], [-32769, 32768, 1.5, NaN]],
  ["dimensions", [1, 32767], [0, -1, NaN]],
  ["scale", [0.1, 1000], [0, 1000.1, NaN]],
] as const) {
  for (const value of accepted)
    assert.equal(transformProblem(key, value), null);
  for (const value of rejected)
    assert.match(transformProblem(key, value)!, /^Enter /);
}
assert.equal(
  describeTransform({ position: [1, -2, 3], scale: [1, 1, 1] }),
  "Position 1, -2, 3 · Scale 1, 1, 1",
);
copied.step("undo", copied.current.id, 1);
assert(!copied.dirty);
catalog.syncDrafts(copied.current);
assert(!catalog.get(modelId).review);
personal.name = "x".repeat(91);
await assert.rejects(changeNote);
console.log("Only explicitly promoted model details entered the project");
import { observedBranches } from "../src/studio/scenes/logic.ts";
const trace = [{ scene: 29, program: 200, from: 60, to: 118, op: 16 }];
const choices = [
  { offset: 60, op: 16, branches: [{ offset: 118 }, { offset: 66 }] },
  { offset: 66 },
  { offset: 118 },
];
const program = { kind: "program", native: 200 };
assert.deepEqual(observedBranches(program, choices, trace), trace);
for (const invalid of [
  { op: 17 },
  { to: 117 },
  { from: 58 },
  { program: 199 },
  { scene: 71 },
]) {
  assert.deepEqual(
    observedBranches(program, choices, [{ ...trace[0], ...invalid }]),
    [],
  );
}
assert.deepEqual(
  observedBranches(
    program,
    [
      { ...choices[0], branches: [{ offset: 118 }, { offset: 118 }] },
      choices[2],
    ],
    trace,
  ),
  [],
);
console.log(
  "Conditional execution annotations require exact verified destinations",
);
// Aggregate independent diagnostics before touching output, even if handed
// a malformed in-memory manifest from a tool rather than the editor.
const collision = structuredClone(session.current);
const alias = id + "-alias";
const archiveBefore = build.bytes.slice();
collision.edits[alias] = value;
collision.configs.Release.inputs.push(alias, "texture:missing");
const collisionCat = {
  ...catalog,
  records: new Map(catalog.records).set(alias, {
    ...catalog.get(id),
    id: alias,
  }),
};
const blockers = plan(collisionCat, collision, "Release").errors;
assert.equal(blockers.length, 2);
assert(blockers.some((blocker) => blocker.startsWith("Duplicate RT64 target")));
assert(blockers.some((blocker) => blocker.startsWith("Missing input")));
await assert.rejects(buildPack(collisionCat, collision, "Release"), {
  code: "BUILD_BLOCKED",
});
assert.deepEqual(archiveBefore, build.bytes);
// An extra key conflicts just like the first one.
const extraKey = "f".repeat(16);
collisionCat.records.set(alias, {
  ...catalog.get(id),
  id: alias,
  hashes: [extraKey, value.hash],
});
collision.edits[alias] = {
  ...value,
  hash: extraKey,
  otherHashes: [value.hash],
};
assert(
  plan(collisionCat, collision, "Release").errors.some((blocker) =>
    blocker.startsWith("Duplicate RT64 target"),
  ),
);
// Publish a new revision while packing an immutable snapshot. All checksums
// and settings refer to the precise input revision, including dependencies.
const staged = new Session(catalog, structuredClone(session.current));
const old = staged.current;
const changeDuringBuild = await staged.preview(
  old.id,
  old.revision,
  [{ target: id, value: await replacement(catalog.get(id), flip(png)) }],
  "Edit during build",
);
const priorArtifact = await buildPack(catalog, old, "Release", undefined, () =>
  staged.commit(changeDuringBuild),
);
const priorManifest = JSON.parse(
  new TextDecoder().decode(unzipSync(priorArtifact.bytes)["manifest.json"]),
);
assert.equal(priorManifest.revision, old.revision);
assert.equal(staged.current.revision, priorManifest.revision + 1);
assert.equal(priorManifest.files[0].sha256, old.edits[id].sha256);
assert.notEqual(staged.current.edits[id].sha256, priorManifest.files[0].sha256);
await assert.rejects(
  verifyPack(catalog, staged.current, "Release", priorArtifact.bytes),
  { code: "ARTIFACT_MISMATCH" },
);
console.log(
  "Conflicting keys, missing input and immutable build revision passed",
);

// Opening a folder pack through a symlink must not let either writer put
// project data or exports in the source directory.
{
  const fileSystem = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { save, output } = await import("../mcp/files.ts");
  const root = await fileSystem.mkdtemp(join(tmpdir(), "studio-io-"));
  try {
    const pack = join(root, "pack"),
      alias = join(root, "alias");
    await fileSystem.mkdir(pack);
    await fileSystem.symlink(
      pack,
      alias,
      process.platform === "win32" ? "junction" : "dir",
    );
    const options = {
      project: join(alias, "snapshot.cstudio"),
      output: alias,
      layer: [pack],
    };
    const { signal } = new AbortController();
    const data = Uint8Array.of(1, 2);
    await assert.rejects(save(options, {}, null, signal), { code: "DENIED" });
    await assert.rejects(
      output(options, "img.png", "png", data, false, signal),
      { code: "DENIED" },
    );
    assert.deepEqual(await fileSystem.readdir(pack), []);
    await output(
      { ...options, output: root },
      "img.png",
      "png",
      data,
      false,
      signal,
    );
    assert.deepEqual(
      [...(await fileSystem.readFile(join(root, "img.png")))],
      [1, 2],
    );
  } finally {
    await fileSystem.rm(root, { recursive: true, force: true });
  }
}

// Opposite track order, a duplicate playback, and an unrelated embedded
// callback must not change the speech page clock.
import { indexDialogue, nativeTrack } from "../src/studio/audio/dialogue.ts";
import { schedule } from "../src/studio/audio/sequence.ts";
{
  const stream = fixtureAsset({
    frames: 600,
    rate: 60,
    search: "",
    cues: [12, 13],
  });
  const script = {
    scene: 1,
    id: "script:1:0",
    texts: ["first\xbdsecond"],
    eventsAudio: [
      { track: 1, position: 4, op: 7, target: 0, action: 0, tick: 0 },
      { track: 1, position: 5, op: 7, target: 0, action: 2, tick: 60 },
      { track: 1, position: 6, op: 7, target: 0, action: 1, tick: 110 },
      { track: 0, position: 4, op: 11, target: 2, action: 0, tick: 0 },
      { track: 0, position: 5, op: 11, target: 2, action: 0, tick: 120 },
    ],
  };
  const links = [];
  indexDialogue(
    fixtureAsset(script),
    new Map([["stream:2", stream]]),
    (...edge) => links.push(edge),
  );
  assert.equal(links.length, 4);
  assert.equal(stream.playbacks!.length, 2);
  assert.deepEqual(
    nativeTrack(stream)!.lines.map((line) => [line.text, line.start, line.end]),
    [
      ["first", 0, 60],
      ["second", 60, 110],
    ],
  );
  assert.doesNotThrow(() => JSON.stringify(stream));
  const header = new Uint8Array(68);
  header[3] = 68;
  header[67] = 48;
  const sequence = Uint8Array.of(
    ...header,
    0,
    0x90,
    60,
    100,
    48,
    48,
    61,
    99,
    24,
    24,
    255,
    47,
  );
  assert.deepEqual(
    schedule(sequence)
      .filter((event) => event.off)
      .map((event) => [event.key, event.time, event.off!.time]),
    [
      [60, 0, 0.5],
      [61, 0.5, 0.75],
    ],
  );
  assert.throws(() => schedule(sequence.slice(0, -1)), /Malformed/);
  assert.throws(
    () => schedule(Uint8Array.of(...header, 0, 254, 1, 0, 4)),
    /Malformed/,
  );
}

import { sequenceFrame, deformation } from "../src/studio/scenes/liquids.ts";
import {
  Mesh,
  MeshBasicMaterial,
  Object3D,
  BufferGeometry,
  Float32BufferAttribute,
  Ray,
  Vector3,
} from "three";
for (const period of [1, 2]) {
  const sequence = { frames: Array(15), period, bounce: true };
  let step = 1,
    position = 0;
  for (let tick = 0; tick < 500; tick++) {
    assert.equal(sequenceFrame(sequence, tick), Math.floor(position / period));
    position += step;
    if (position < 0) {
      step = 1;
      position = period;
    }
    if (position >= 15 * period) {
      step = -1;
      position = 14 * period;
    }
  }
}
{
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1, 2, 30, 40, 50], 3),
  );
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  assert.equal(deformation({}, mesh), undefined);
  const apply = deformation(
    { callbacks: ["0x1511A838"], rippleRadius: 40 },
    mesh,
    [[0, 1, 2]],
  );
  assert(apply);
  apply(4);
  const sample = () => Array.from(mesh.geometry.attributes.position.array);
  const first = sample();
  assert.deepEqual(first.slice(0, 3), [0, 1, 2]);
  apply(17);
  assert.notDeepEqual(sample(), first);
  apply(260);
  assert.deepEqual(sample(), first);
  assert.deepEqual(
    Array.from(geometry.attributes.position.array),
    [0, 1, 2, 30, 40, 50],
  );
}
for (const [model, callback] of [
  ["04-0004-04", "0x1511CB44"],
  ["04-0004-05", "0x1511CB44"],
  ["04-0004-08", "0x1511D394"],
]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, -5000], 3),
  );
  geometry.setAttribute("color", new Float32BufferAttribute([1, 0, 0, 0.5], 4));
  geometry.setAttribute("uv", new Float32BufferAttribute([0.5, 0.5], 2));
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  const apply = deformation(
    { scene: 4, model, callbacks: [callback], position: [0, 0, 15399] },
    mesh,
  );
  assert(apply);
  apply(12);
  const sample = () => [
    ...mesh.geometry.attributes.position.array,
    ...mesh.geometry.attributes.uv.array,
  ];
  const first = sample();
  assert(apply);
  apply(12);
  assert.deepEqual(sample(), first);
  apply(35);
  assert.notDeepEqual(sample(), first);
  assert.equal(mesh.geometry.attributes.color.getW(0), 0.5);
  assert.equal(geometry.attributes.color.getY(0), 0);
}

import { spin, scrollTile } from "../src/studio/scenes/scenery-motion.ts";
{
  const geometry = new BufferGeometry();
  geometry.setAttribute("uv", new Float32BufferAttribute([0.5, 0.25], 2));
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.userData = { image: "green", texture: 4141, width: 32, height: 64 };
  const row = { tileScroll: { texture: 4141, s: 0, t: -8 } };
  assert.equal(
    scrollTile({ tileScroll: { texture: 3994, s: 0, t: 0 } }, mesh, "green"),
    undefined,
  );
  assert.equal(
    scrollTile({ tileScroll: { texture: 0, s: 0, t: 0 } }, mesh, "eye"),
    undefined,
  );
  const apply = scrollTile(row, mesh, "eye");
  assert(apply);
  apply(30);
  assert.deepEqual(
    [...mesh.geometry.attributes.uv.array],
    [0.5, 0.25 - 15 / 64],
  );
  apply(256);
  assert.deepEqual([...mesh.geometry.attributes.uv.array], [0.5, 0.25]);
  assert.deepEqual([...geometry.attributes.uv.array], [0.5, 0.25]);
  for (const [callback, axis] of [
    ["0x151150BC", "z"],
    ["0x1511515C", "y"],
    ["0x151151FC", "x"],
  ] as const) {
    const object = new Object3D();
    object.userData.baseRotation = { [axis]: 0.2 };
    const rotate = spin({ callbacks: [callback], spinRate: -256 }, object);
    assert(rotate);
    rotate(45);
    assert(rotate);
    rotate(45);
    assert.equal(object.rotation[axis], 0.2 - Math.PI / 2);
    rotate(180);
    assert.equal(object.rotation[axis], 0.2);
  }
  const orbitMesh = new Mesh(geometry, new MeshBasicMaterial());
  orbitMesh.userData = mesh.userData;
  const orbit = scrollTile(
    { tileOrbit: { s: 83, t: 83, rate: 10 } },
    orbitMesh,
    null,
  );
  assert(orbit);
  orbit(0);
  const start = orbitMesh.geometry.attributes.uv.array.slice();
  orbit(51);
  assert.notDeepEqual(orbitMesh.geometry.attributes.uv.array, start);
  orbit(1024);
  assert.deepEqual(orbitMesh.geometry.attributes.uv.array, start);
  const sequence = { frames: [255, 256, 257], period: 6, bounce: false };
  assert.deepEqual(
    [0, 5, 6, 11, 12, 17, 18].map((frame) => sequenceFrame(sequence, frame)),
    [0, 0, 1, 1, 2, 2, 0],
  );
}
// Triggers use half extents and grow upwards. Unused dimensions have no effect.
{
  const trigger = (shape: number, angles = [0, 0]) =>
    fixtureAsset({
      kind: "trigger",
      shape,
      angles,
      position: [100, 200, 300],
      dimensions: [10, 50, 20],
    });
  const bounds = (row: Asset) => {
    const volume = volumeBounds(row);
    assert(volume);
    return [volume.min, volume.max].map((corner) => corner.map(Math.round));
  };
  const cylinder = [
    [90, 200, 290],
    [110, 250, 310],
  ];
  const sphere = [
    [90, 190, 290],
    [110, 210, 310],
  ];
  assert.deepEqual(bounds(trigger(0)), cylinder);
  assert.deepEqual(bounds(trigger(1)), sphere);
  assert.deepEqual(bounds(trigger(1, [30, 40])), sphere);
  assert.deepEqual(bounds(trigger(2)), [
    [90, 200, 280],
    [110, 250, 320],
  ]);
  assert.deepEqual(bounds(trigger(3)), [
    [90, 200, 300],
    [110, 250, 300],
  ]);
  // Pitch tips the height towards +Z and yaw then turns it towards +X.
  assert.deepEqual(bounds(trigger(2, [90, 90])), [
    [100, 180, 290],
    [150, 220, 310],
  ]);

  for (const shape of [0, 1, 2, 3]) {
    const row = trigger(shape);
    assert.deepEqual(
      triggerDimensions(row, triggerScale(row)),
      row.dimensions,
      "An unchanged marker keeps its stored dimensions",
    );
  }
  assert.deepEqual(triggerDimensions(trigger(0), [10, 50, 30]), [30, 50, 20]);
  assert.deepEqual(triggerDimensions(trigger(1), [10, 30, 10]), [30, 50, 20]);
  assert.deepEqual(triggerDimensions(trigger(3), [15, 60, 4]), [15, 60, 20]);
}
// Spawn cones stand on the stored position instead of sinking into the floor.
{
  const { geometry } = createSceneMarker(fixtureAsset({ kind: "spawn" }));
  geometry.computeBoundingBox();
  assert.equal(geometry.boundingBox!.min.y, 0);
}
assert.deepEqual(
  placementScale({ callbacks: ["0x1511DF6C"], scale: [2, 3, 4] }),
  [2, 2, 2],
);
assert.deepEqual(
  placementScale({ callbacks: [], scale: [2, 3, 4] }),
  [2, 3, 4],
);
assert.deepEqual(
  draggedScale({ callbacks: ["0x1511DF6C"], scale: [2, 3, 4] }, [2, 5, 2]),
  [5, 5, 5],
);
assert.deepEqual(
  draggedScale({ callbacks: [], scale: [2, 3, 4] }, [2, 5, 4]),
  [2, 5, 4],
);
assert(offAtStart({ model: "03-0000-00", initialState: 1, disabled: false }));
assert(!offAtStart({ model: "03-0000-00", initialState: 0, disabled: false }));
assert(offAtStart({ model: "", initialState: 0, disabled: true }));

// Triggers off at start stay hidden unless asked for or selected.
{
  const on = { id: "trigger:1:0", type: 8, disabled: false },
    off = { ...on, disabled: true },
    layers = { trigger: true };
  assert(triggerShown(on, { layers }, []));
  assert(!triggerShown(off, { layers }, []));
  assert(triggerShown(off, { layers }, [off.id]));
  assert(
    triggerShown(off, { layers: { ...layers, disabledTriggers: true } }, []),
  );
  assert(triggerShown(on, { layers, triggerKind: 8 }, []));
  assert(!triggerShown(on, { layers, triggerKind: 0 }, []));
  assert(triggerShown(on, { layers, triggerKind: 0 }, [on.id]));
  assert(!triggerShown(on, { layers: {} }, [on.id]));
}

// Characters that a script adds later can be hidden, except a selected one.
const spawn = (fields: Partial<SpawnFields> = {}): SpawnFields => ({
  spawnFlags: 32,
  inactive: 0,
  state: 2,
  character: 0,
  heading: 64,
  behavior: 1,
  healthAndFlags: 0x85,
  turnStep: 8,
  drawFlags: 8,
  zoneSet: 0,
  actorFlags: 0x43,
  nearRange: 50,
  sightRange: 255,
  id: 9,
  attachmentSet: 0,
  updateRadius: 0,
  drawDistance: 0,
  keepModels: 0,
  maxLights: 0,
  unknown05: 0,
  unknown12: 0,
  unknown13: 0,
  unknown14: 0,
  unknown16: 0,
  unknown1E: 0,
  ...fields,
});
{
  const now = { id: "character:1:5", spawn: spawn() },
    later = { ...now, spawn: spawn({ inactive: 1 }) },
    layers = { character: true };
  assert(characterShown(now, { layers }, []));
  assert(!characterShown(later, { layers }, []));
  assert(characterShown(later, { layers }, [later.id]));
  assert(
    characterShown(later, { layers: { ...layers, laterCharacters: true } }, []),
  );
  assert(!characterShown(now, { layers: { laterCharacters: true } }, [now.id]));
}
// The game raises a model above its feet by an amount that grows with it.
{
  const row = { position: [1, 2, 3], scale: [1, 0.5, 1], modelOffsetY: 40 };
  assert.deepEqual(drawnPosition({ ...row, model: "01-0000-00" }), [1, 22, 3]);
  assert.deepEqual(drawnPosition({ ...row, model: "" }), [1, 2, 3]);
  const { geometry } = createSceneMarker(fixtureAsset({ kind: "character" }));
  geometry.computeBoundingBox();
  assert.equal(geometry.boundingBox!.min.y, 0);
}
assert.match(presence(spawn()), /^There when the scene loads/);
assert.match(presence(spawn({ inactive: 1, spawnFlags: 7 })), /^Not there/);
assert.match(presence(spawn({ spawnFlags: 7 })), /within 2750 units\.$/);
assert.match(presence(spawn({ spawnFlags: 9 })), /no player can see/);
assert.match(presence(spawn({ state: 0 })), /^Never appears/);
{
  const actors = [16, 9, 16].map((id) => ({ id, character: 1 }));
  assert.equal(spawnedActor(actors, 16), 0, "The first with an ID is spawned");
  assert.equal(spawnedActor(actors, 9), 1);
}
// Set 2 adds a character. The rest add props.
assert.deepEqual(attachmentModels(2), ["model:01-0048-00"]);
assert.deepEqual(attachmentModels(70), ["model:09-0147-00"]);
assert.deepEqual(attachmentModels(0), []);
{
  const row = fixtureAsset({
    index: 7,
    spawn: spawn(),
    scale: [0.5, 0.25, 0.5],
  }) as Asset & { spawn: SpawnFields };
  assert.equal(shapeKey(row), row.model);
  // Two of one model in different poses need a mesh each.
  assert.notEqual(
    shapeKey({ ...row, startPose: "pose-3-5.json" }),
    shapeKey({ ...row, startPose: "pose-3-6.json" }),
  );
  const clips = ["a_pair_0015_anim_0007", "a_pair_0005_anim_0001"];
  clips.push("a_pair_0005_anim_0007");
  assert.deepEqual(animationClip(clips, 5, 7), { key: clips[2], exact: true });
  assert.deepEqual(animationClip(clips, 5, 9), { key: clips[1], exact: false });
  assert.equal(animationClip(clips, 6, 7).key, undefined);
  const fields = Object.fromEntries(characterFields(row, "chase"));
  assert.equal(fields["Starting behavior"], "1 · chase");
  assert.equal(fields["Actor number"], "7");
  assert.equal(fields["Spawn ID"], "9");
  assert.equal(fields["Starting animation"], "None");
  assert.equal(fields.Health, "5 · No fall damage");
  assert.equal(fields["Sight range"], "No limit");
  assert.equal(fields["Default reaction distance"], "400 units");
  assert.equal(fields.Scale, "0.5 × 0.25");
}
// The first stored point of a path is the area a character reacts in.
{
  const points = [
    [1, 2, 3, 130],
    [4, 5, 6, 0],
    [7, 8, 9, 2],
  ];
  const path = { offset: 0, points };
  assert.deepEqual(characterPath({ path, spawn: spawn() }), {
    flow: false,
    area: { center: [1, 2, 3], radius: 1040 },
    points: points.slice(1),
  });
  const current = characterPath({ path, spawn: spawn({ character: 255 }) })!;
  assert(current.flow && !current.area);
  assert.equal(current.points.length, 3);
  assert.equal(characterPath({ spawn: spawn() }), null);
}
{
  const node = (
    scene: number,
    group: number,
    neighbors: number[] = [],
    trigger = 0,
    band = 0,
  ) => ({
    scene,
    node: { band, id: 0, radius: 20, neighbors, group, trigger },
  });
  assert.deepEqual(neighborNodes(node(38, 2, [253, 1, 255])), [
    { index: 253, id: "node:38:253" },
    { index: 1, id: "node:38:1" },
  ]);
  const use = (row: ReturnType<typeof node>, neighbor?: number) =>
    nodeUse(row, () => neighbor);
  // One group does different jobs in different scenes.
  assert.equal(use(node(26, 0)), "bots");
  assert.equal(use(node(50, 0)), "track");
  assert.equal(use(node(29, 0)), "menuCamera");
  assert.equal(use(node(42, 0)), "unknown");
  assert.equal(use(node(26, 1)), "sight");
  assert.equal(use(node(50, 1)), "unknown");
  assert.equal(use(node(51, 4, [1]), 0), "farTrack");
  assert.equal(use(node(51, 4, [1]), 6), "cameraTarget");
  assert.equal(use(node(11, 7)), "rail");
  assert.equal(use(node(2, 7)), "unknown");
  assert.equal(use(node(60, 7, [], 0, 1)), "unknown");
  assert.equal(triggerText("bots", 26, 20), null);
  assert.match(triggerText("track", 50, 5)!, /jump\.$/);
  assert.match(triggerText("track", 50, 7)!, /^Not used/);
  assert.match(triggerText("track", 51, 7)!, /reversed race\.$/);
}
// A character links to its scene, its model and the table it shares.
{
  const character = (index: number, fields: Partial<SpawnFields>) => ({
    ...fixtureAsset({
      kind: "character",
      scene: 1,
      index,
      position: [0, 0, 0],
      scale: [1, 1, 1],
      spawn: spawn(fields),
    }),
    members: [],
  });
  const rows = [
    { ...character(5, { character: 59 }), model: "01-0128-00" },
    character(6, { character: 255 }),
    character(7, { character: 72, behavior: 0 }),
    character(8, { character: 24 }),
    character(9, { character: 59, state: 19 }),
  ];
  const behavior = [
    [0, 153, [250, 0, 0, 0], [1]],
    [5, 7, [200, 0, 8, 4], [1, 3]],
  ];
  const scene = createCatalog(
    {
      sourceId: "test",
      png: [],
      problems: [],
      hashes: {},
      items: { "01-0128-00": descriptor },
    },
    {
      source: "test",
      pictures: [],
      logic: [fixtureAsset({ kind: "behavior", native: 0, file: "table" })],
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
      scenes: rows,
    } satisfies NativeIndex,
    undefined,
    async () => new TextEncoder().encode(JSON.stringify(behavior)),
  );
  const first = scene.get("character:1:5");
  assert.equal(first.space, 3);
  assert(first.search.includes("actor 5"));
  assert.equal(scene.get("character:1:6").label, "No model · 6");
  assert.equal(scene.get("character:1:7").label, "Character 72 · 7");
  assert.deepEqual(
    scene.refs(first.id).outgoing.map(({ to }) => to),
    ["model:01-0128-00", "behavior:0"],
  );
  assert.deepEqual(scene.refs("character:1:7").outgoing, []);
  assert.deepEqual(sceneFields(first), [], "Characters are view only");
  assert.deepEqual(await scene.startingBehavior(first.id), {
    text: "chase",
    startsOnPath: true,
  });
  assert.deepEqual(await scene.startingBehavior("character:1:6"), {
    text: "Stand still",
  });
  assert.deepEqual(await scene.startingBehavior("character:1:7"), {
    text: "None",
  });
  assert.deepEqual(await scene.startingBehavior("character:1:8"), {
    text: "Not decoded",
  });
  assert.deepEqual(await scene.startingBehavior("character:1:9"), {
    text: "Not used in this state",
  });
}

// Clicks select a trigger by its outline and pass through its middle.
{
  const marker = createSceneMarker(fixtureAsset({ kind: "trigger", shape: 2 }));
  marker.scale.set(100, 100, 100);
  marker.updateMatrixWorld(true);
  const towards = (x: number, y: number) =>
    new Ray(new Vector3(x, y, 1100), new Vector3(0, 0, -1));
  assert.equal(outlineDistance(towards(0, 50), marker, 0.01), Infinity);
  assert.equal(
    Math.round(outlineDistance(towards(105, 50), marker, 0.01)),
    1000,
  );
}
