import type {
  FaceModel,
  MouthRecord,
  Asset,
  Change,
  NativeIndex,
  SceneTune,
  SpawnFields,
  CastActor,
} from "../src/studio/types.ts";
import type { AnimationClip, ViewerModel } from "../src/viewer/viewerTypes.ts";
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
  cameraAt,
  clock,
  liveCamera,
  objectSwitches,
  readCutscene,
  type Cutscene,
  type CutsceneEvent,
  shots,
  type StoredCutscene,
} from "../src/studio/scenes/cutscene.ts";
import {
  actorAt,
  movedRecord,
  objectAt,
  readCast,
} from "../src/studio/scenes/cutsceneActors.ts";
import { jointMatrices, mixPoses, poseAt } from "../src/models/playback.ts";
import { headTurns } from "../src/models/headTurn.ts";
import { openJaw, slideJaw } from "../src/models/jaw.ts";
import {
  layPage,
  measurePage,
  type Glyph,
} from "../src/studio/scenes/bubbleText.ts";
import {
  faceAt,
  readFace,
  speakerCues,
} from "../src/studio/scenes/cutsceneFaces.ts";
import {
  mouthCues,
  type MouthCue,
  streamsOf,
  voiceAt,
} from "../src/studio/scenes/cutsceneSpeech.ts";
import {
  loadMusic,
  readMusic,
  type Spoken,
  type Tune,
} from "../src/studio/scenes/cutsceneMusic.ts";
import {
  effectsVolume,
  readSounds,
  soundLevel,
  soundSide,
  waveTime,
  type CutsceneSound,
} from "../src/studio/scenes/cutsceneSounds.ts";
import {
  bubbleAt,
  readBubbles,
} from "../src/studio/scenes/cutsceneSubtitles.ts";
import { measurePath } from "../src/studio/scenes/cutscenePath.ts";
import {
  eventLabel,
  eventsNotShown,
} from "../src/studio/scenes/cutsceneEvents.ts";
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
    motions: {},
    faces: {},
    attachments: {},
    part_motions: {},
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
        bend: 0,
        bytes: 9,
        offset: 0,
        channels: 1,
        cues: [],
        mouth: [],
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
import { echo } from "../src/studio/audio/echo.ts";
import {
  measureSequence,
  renderSequence,
  schedule,
} from "../src/studio/audio/sequence.ts";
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
  // A tick is a whole number of microseconds, so times are a bit short.
  const seconds = (time: number) => +time.toFixed(3);
  assert.deepEqual(
    schedule(sequence)
      .filter((event) => event.off)
      .map(({ key, time, off }) => [key, seconds(time), seconds(off!.time)]),
    [
      [60, 0, 0.5],
      [61, 0.5, 0.75],
    ],
  );
  assert.throws(() => schedule(sequence.slice(0, -1)), /Malformed/);
  // Two notes, of which the second loops from marker 101 for good.
  const looping = Uint8Array.of(
      ...header,
      ...[0, 0xb0, 27, 2, 0, 26, 5],
      ...[0, 0x90, 60, 100, 24],
      ...[48, 255, 46, 101, 255],
      ...[0, 0x90, 61, 99, 24],
      ...[48, 255, 45, 255, 255, 0, 0, 0, 14],
      ...[0, 255, 47],
    ),
    notes = (pass?: Parameters<typeof schedule>[1]) =>
      schedule(looping, pass)
        .filter(({ status }) => status === 9)
        .map(({ key, time }) => [key, seconds(time)]);
  assert.deepEqual(notes(), [
    [60, 0],
    [61, 0.5],
  ]);
  assert.deepEqual(notes({ seconds: 1.6 }), [
    [60, 0],
    [61, 0.5],
    [61, 1],
    [61, 1.5],
  ]);
  assert.deepEqual(notes({ marker: 1, seconds: 0.6 }), [
    [61, 0],
    [61, 0.5],
  ]);
  // At half the tempo, the rest of a note takes twice as long.
  const slower = Uint8Array.of(
    ...header,
    ...[0, 0x90, 60, 100, 48],
    ...[24, 255, 81, 0x0f, 0x42, 0x40, 0, 255, 47],
  );
  assert.equal(seconds(schedule(slower)[0].off!.time), 0.75);
  // The stream that it starts belongs before the marker.
  assert(schedule(looping).some(({ key }) => key === 26));
  assert(!schedule(looping, { marker: 1 }).some(({ key }) => key === 26));
  assert.throws(() => schedule(looping, { marker: 2 }), /Unknown marker/);
  assert.equal(measureSequence(looping).length, Infinity);
  assert.equal(seconds(measureSequence(sequence).length), 0.75);

  // A steady wave shows how loud a performance is, and when.
  const tone = fixtureAsset({
      keys: [0, 127, 0, 127, 60, 0],
      gain: [127, 64, 127, 64],
      envelope: [0, 0, 0, 127, 127],
      bend: 200,
      sample: "wave",
      format: "VADPCM",
      order: 2,
      book: Array(16).fill(0),
      frames: 16000,
    }),
    wave = new Uint8Array(9000).fill(0x11).map((byte, at) =>
      // Each sample is 1 times 2 to the 14th.
      at % 9 ? byte : 0xe0,
    ),
    play = async (
      levels: number[],
      controls: number[] = [],
      pass: { marker?: number; seconds: number } = { seconds: 1.6 },
    ) => {
      const bytes = Uint8Array.of(
          ...header,
          ...controls,
          ...looping.slice(header.length),
        ),
        result = await renderSequence(
          fixtureAsset({ sample: "sequence", rate: 22050 }),
          new Map([[1, [tone]]]),
          async (key) => (key === "wave" ? wave : bytes),
          { ...pass, levels: Array(16).fill(Uint8Array.from(levels)) },
        );
      return (time: number, side = 0) =>
        result!.channels![side][Math.round(time * 22050)];
    },
    close = (actual: number, expected: number) =>
      assert(Math.abs(actual - expected) < 1e-3, `${actual} for ${expected}`),
    // The volume of the first note and of the middle.
    first = 0.5 * 0.9615 * (100 / 127) * Math.cos((64 / 127) * (Math.PI / 2)),
    second = (first * 99) / 100;
  const full = await play([255]);
  close(full(0.1), first);
  for (const [time, level] of [
    [0.4, 0],
    [0.6, second],
    [1.1, second],
    [1.4, 0],
  ])
    close(full(time), level);
  close((await play([255], [0, 0xb0, 7, 64]))(0.1), (first * 64) / 127);
  const right = await play([255], [0, 0xb0, 10, 127]);
  close(right(0.1), 0);
  close(right(0.1, 1), 0.5 * 0.9615 * (100 / 127));
  // A channel can change a note that sounds, but one that starts silent stays
  // silent.
  const fading = await play([255, 255, 255, 255, 255, 255, 51]);
  close(fading(0.05), first);
  close(fading(0.2), first / 5);
  const silent = await play([0, 255]);
  close(silent(0.1), 0);
  close(silent(0.6), second);
  close((await play([255], [], { marker: 1, seconds: 0.3 }))(0.1), second);
  // The filter takes the start off a steady wave.
  const filtered = await play([255], [0, 0xb0, 33, 1, 0, 34, 64]);
  close(filtered(0.2), (first * (26768 - 1280)) / 32768);
  assert(filtered(0.0001) < first / 10);
  // A wave of half the full size, made three times as loud, reaches the top.
  close((await play([255], [0, 0xb0, 35, 2]))(0.1), (first * 2) / 3);
  // The echo of a sound on the right is in the middle.
  const echoed = await play([255], [0, 0xb0, 10, 127, 0, 91, 127]);
  assert(echoed(0.2) !== 0);
  close(echoed(0.2), echoed(0.2, 1));
  const click = new Float32Array(44100);
  click[0] = 1;
  const answer = echo(click);
  // Worked out by hand from the first two delays and the last.
  close(answer[0], 0.0308);
  close(answer[192], -0.0786);
  assert(answer.slice(-2000).every((sample) => Math.abs(sample) < 1e-3));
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
{
  const near = (actual: number[], expected: number[]) =>
    actual.forEach((value, i) =>
      assert(Math.abs(value - expected[i]) < 1e-3, `${actual} ≠ ${expected}`),
    );
  // Progress is a share of the length, so the short stretch passes quickly.
  const straight = measurePath([
    [0, 0, 0, 1],
    [10, 0, 0, 1],
    [10, 0, 90, 1],
  ]);
  near(straight.position(5), [5, 0, 0]);
  near(straight.position(55), [10, 0, 45]);
  near(straight.position(400), [10, 0, 90]);
  // A curve goes through its points and bends between them.
  const curved = measurePath([
    [0, 0, 0, 0],
    [50, 0, 50, 0],
    [100, 0, 0, 0],
  ]);
  near(curved.position(0), [0, 0, 0]);
  near(curved.position(50), [50, 0, 50]);
  near(curved.position(100), [100, 0, 0]);
  const [x, , z] = curved.position(25);
  assert(z > x + 3);
  near(measurePath([[1, 2, 3, 0]]).position(70), [1, 2, 3]);

  const header = (track: number) =>
    [0, 1, 2, 3].map(
      (at) => [track, at, 0, 0, 0, 0, 0, 0] as StoredCutscene[0][number],
    );
  const stored: StoredCutscene = [
    [
      ...header(0),
      [0, 4, 3, 20, 1, 0, 0, 0],
      [0, 5, 3, 0, 1, 0, 0, 0],
      [0, 6, 3, 10, 2, 0, 0, 0],
      [0, 7, 0, 0, 80, 0, 0, 0],
      [0, 8, 3, 0, 0, 0, 0, 0],
      ...header(2),
      [2, 4, 2, 0, 312, 0, 0, 0],
      [2, 5, 5, 0, 0x77, 0, 0, 0],
      [2, 6, 5, 0, 0x7b, 0, 0, 0],
    ],
    [
      [1, 0, 0, 0],
      [1, 2, 7, 40],
      [2, 7, 0, 0],
      [1, 1, 2, 0],
    ],
    [
      [[0, 100, 0, 0]],
      [[0, 0, 100, 0]],
      [
        [0, 0, 0, 1],
        [200, 0, 0, 1],
      ],
      [],
    ],
    [
      [
        [10, 7, 0, 1],
        [30, 7, 90, 1],
        [10, 9, 99, 1],
        [10, 11, 5, 1],
      ],
      [[0, 6, 3, 1]],
      [
        [0, 10, 0, 1],
        [100, 10, 100, 1],
      ],
      [],
    ],
  ];
  const cutscene = readCutscene({ length: 100, start: 10 }, stored);
  // It opens on the first cut's camera. A cut to a track that is no camera, or
  // to the live one, changes nothing.
  assert.equal(liveCamera(cutscene, 0), 1);
  assert.equal(liveCamera(cutscene, 79), 1);
  assert.equal(liveCamera(cutscene, 80), 0);
  assert.deepEqual(shots(cutscene), [
    { track: 1, from: 10, to: 80 },
    { track: 0, from: 80, to: 100 },
  ]);
  // Values hold before the first key and after the last one.
  const facing = (time: number) => cameraAt(cutscene, 0, time)!.direction;
  near(facing(0), [0, 0, -1]);
  near(facing(20), [-Math.SQRT1_2, 0, -Math.SQRT1_2]);
  near(facing(90), [-1, 0, 0]);
  const own = cameraAt(cutscene, 0, 20)!;
  near(own.position, [0, 105, 0]);
  near([own.fieldOfView.x, own.fieldOfView.y], [100.6, 90]);
  // This camera follows the actor that the third track moves.
  const following = cameraAt(cutscene, 1, 50)!;
  near(
    following.direction,
    [100, 40, -100].map((v) => v / Math.hypot(100, 40, 100)),
  );
  assert.equal(following.roll, 3);
  assert.equal(cameraAt(cutscene, 2, 0), null);
  // At 90 the live camera looks along -X, so what lies along -Z is on its right.
  const sideOf = (x: number, z: number) =>
    soundSide(
      {
        ...cutscene,
        tracks: [
          cutscene.tracks[0],
          {
            ...cutscene.tracks[2],
            points: [[x, 0, z, 1]],
            path: measurePath([[x, 0, z, 1]]),
          },
        ],
      },
      { track: 1, pan: 0 } as CutsceneSound,
      90,
    );
  near(
    [sideOf(-500, 0), sideOf(-500, -500), sideOf(0, -500), sideOf(500, 0)],
    [0, 1, 0.5, 0],
  );
  near(
    [sideOf(-500, 200), sideOf(0, -20)],
    [-Math.atan(0.4) / (Math.PI / 4), 0],
  );
  assert.equal(cameraAt(cutscene, 3, 0), null);
  assert.deepEqual(
    eventsNotShown(cutscene).map((event) => eventLabel(event)),
    ["Command 0x7B"],
  );
  // Only the first of these camera values changes evenly.
  const values: StoredCutscene[3][number] = [
    [0, 7, 0, 1],
    [0, 8, 30, 1],
    [0, 12, 10, 1],
    [0, 13, 20, 1],
    [0, 6, 0, 0],
    [10, 6, 0, 0],
    [20, 6, 8, 0],
    [30, 6, 8, 0],
  ];
  const cameras = readCutscene({ length: 100, start: 0 }, [
    [],
    [
      [1, 0, 0, 0],
      [1, 1, 2, 10],
      [3, 250, 0, 0],
    ],
    [
      [[0, 0, 0, 0]],
      [[0, 0, 0, 0]],
      [
        [0, 0, -100, 1],
        [100, 0, -100, 1],
      ],
    ],
    [
      values,
      [[0, 6, 0, 1]],
      [
        [0, 10, 0, 1],
        [100, 10, 100, 1],
      ],
    ],
  ]);
  const tilted = cameraAt(cameras, 0, 15)!;
  near(tilted.direction, [0, 0.5, -Math.sqrt(3) / 2]);
  near([tilted.fieldOfView.x, tilted.fieldOfView.y], [80.6, 60]);
  near([tilted.roll], [4]);
  near([cameraAt(cameras, 0, 12.5)!.roll], [1.625]);
  near(
    cameraAt(cameras, 1, 100)!.direction,
    [100, 10, -100].map((v) => v / Math.hypot(100, 10, 100)),
  );

  // Actors 1 and 3 have bodies. Track 3 names an actor that is not stored.
  const player: CastActor = {
      character: null,
      id: 1,
      body: 0,
      scale: [0.5, 0.5],
      modelOffsetY: 10,
      fadesOnDeath: false,
      attachmentSet: 0,
    },
    carrier: CastActor = { ...player, character: 12, id: 3, scale: [2, 1] };
  const play: StoredCutscene = [
    [],
    [
      [2, 1, 0, 0],
      [2, 3, 0, 0],
      [3, 40, 0, 0],
      [2, 99, 0, 0],
    ],
    [
      [
        [0, 0, 0, 1],
        [100, 0, 0, 1],
      ],
      [[5, 6, 7, 1]],
      [[1.9, -2.9, 3, 1]],
      [[0, 0, 0, 1]],
    ],
    [
      [
        [0, 10, 0, 1],
        [100, 10, 100, 1],
        [0, 7, 90, 1],
        [0, 1, 15, 1],
        [0, 2, 25, 1],
      ],
      [[0, 7, 0, 1]],
      [
        [0, 7, 45, 1],
        [0, 5, 200, 1],
      ],
      [],
    ],
  ];
  const event = (
    track: number,
    time: number,
    kind: number,
    value: number,
    a = 0,
    b = 0,
    c = 0,
  ): CutsceneEvent => ({
    position: 0,
    track,
    time,
    kind,
    value,
    arguments: [a, b, c],
  });
  const acted: Cutscene = {
    ...readCutscene({ length: 100, start: 0 }, play),
    events: [
      event(0, 0, 2, 4, 0, 0, 0),
      event(0, 40, 2, 5, 0, 0, 11),
      event(0, 80, 2, 5, 1, 1, 0),
      event(0, 20, 17, 1, 1),
      event(0, 30, 5, 0x3d, 0, 7, 3),
      event(0, 50, 5, 0x3d, 1, 7, 3),
      event(1, 90, 5, 0x14),
    ].toSorted((a, b) => a.time - b.time),
  };
  const cast = readCast(acted, [player, carrier], {
    0: { 4: [20, 21, true, null, []], 5: [21, 80, false, null, []] },
  });
  assert.deepEqual([...cast.keys()], [1, 3]);
  const start = actorAt(cast, 1, 0)!;
  near(start.position, [0, 5, 0]);
  near(start.rotation, [0, 270, 0]);
  near(start.scale, [0.5, 0.5, 0.5]);
  assert.deepEqual([start.head, start.carrier, start.old], [null, null, null]);
  // The clip lasts until the next animation, and that one fades in over 10.
  near([actorAt(cast, 1, 20)!.motion.frame], [10.5]);
  assert.deepEqual(actorAt(cast, 1, 20)!.head, { pitch: 15, yaw: 25, roll: 0 });
  const fading = actorAt(cast, 1, 44)!;
  assert.equal(fading.motion.animation, 5);
  assert.equal(fading.old?.animation, 4);
  near([fading.motion.frame, fading.old!.weight], [8, (1023 - 200) / 1024]);
  assert.deepEqual(actorAt(cast, 1, 40)!.carrier, { id: 3, joint: 7 });
  assert.equal(actorAt(cast, 1, 50)!.carrier, null);
  near(actorAt(cast, 3, 0)!.scale, [2, 1, 2]);
  assert.equal(actorAt(cast, 3, 90), null);
  assert(actorAt(cast, 1, 90));
  // What another actor holds leaves with it, except for the player.
  const held = {
    ...acted,
    events: acted.events.filter(({ time }) => time !== 50),
  };
  assert(actorAt(readCast(held, [player, carrier]), 1, 95));
  assert.equal(
    actorAt(readCast(held, [{ ...player, character: 2 }, carrier]), 1, 95),
    null,
  );
  // Without a second argument the game ends one that fades more slowly.
  const dying = {
    ...acted,
    events: [event(1, 40, 5, 0x14), event(0, 0, 5, 0x3d, 0, 7, 3)].toSorted(
      (a, b) => a.time - b.time,
    ),
  };
  const faded = readCast(dying, [
    { ...player, character: 2 },
    { ...carrier, fadesOnDeath: true },
  ]);
  near([actorAt(faded, 3, 40)!.opacity], [1]);
  near([actorAt(faded, 3, 60)!.opacity], [175 / 255]);
  assert(actorAt(faded, 3, 103) && actorAt(faded, 1, 103));
  assert.equal(actorAt(faded, 3, 104), null);
  assert.equal(actorAt(faded, 1, 104), null);

  // How the clip runs, by the events of one actor over 100 ticks.
  const frames = (events: CutsceneEvent[], time: number) =>
    actorAt(
      readCast({ ...acted, events }, [player], {
        0: {
          4: [20, 21, true, null, []],
          5: [21, 80, false, null, []],
          6: [22, 10, false, null, []],
        },
      }),
      1,
      time,
    )!;
  const ends = event(0, 100, 2, 6, 1, 0);
  // Before an ordinary end a clip loops, here with 10 frames in 50 ticks.
  const looping = [
    event(0, 0, 2, 6),
    event(0, 50, 2, 6, 1, 0),
    event(0, 70, 2, 6),
    ends,
  ];
  near([frames(looping, 60).motion.frame], [2]);
  // The same clip goes on from where it was, at its new speed.
  near([frames(looping, 76).motion.frame], [6]);
  // A clip that ends for good stops on its last frame.
  near(
    [frames([event(0, 0, 2, 6), event(0, 90, 2, 6, 1, 1)], 90).motion.frame],
    [9],
  );
  // One that repeats leaves out its last frame, which equals its first.
  const repeating = [event(0, 0, 2, 4), event(0, 50, 2, 4, 1, 1)];
  near([frames(repeating, 49).motion.frame], [(49 * 21) / 50 - 20]);
  // A frozen clip holds its first frame.
  near([frames([event(0, 0, 2, 5, 0, 1), ends], 30).motion.frame], [0]);
  // Going back in the middle of a fade turns the fade around.
  const back = [
    event(0, 0, 2, 5),
    event(0, 40, 2, 6, 0, 0, 11),
    event(0, 44, 2, 5, 0, 0, 11),
    event(0, 90, 2, 5, 1, 1),
  ];
  const turned = frames(back, 44).old!;
  assert.equal(turned.animation, 6);
  near([turned.weight], [200 / 1024]);
  // With most of the old pose left, a third clip takes over from that pose.
  const third = [back[0], back[1], event(0, 44, 2, 4, 0, 0, 11), back[3]];
  assert.equal(frames(third, 44).old!.animation, 5);
  near([frames(third, 44).old!.weight], [823 / 1024]);
  // Facing along the path works for straight and curved stretches.
  const walk = (straight: number) =>
    actorAt(
      readCast(
        {
          ...readCutscene({ length: 100, start: 0 }, [
            [],
            [[2, 1, 0, 0]],
            [
              [
                [0, 0, 0, straight],
                [50, 0, 0, straight],
                [100, 0, 0, straight],
              ],
            ],
            [
              [
                [0, 10, 0, 1],
                [100, 10, 100, 1],
                [0, 9, 0, 1],
                [100, 9, 255, 1],
              ],
            ],
          ]),
          events: [event(0, 0, 17, 0, 1)],
        },
        [player],
      ),
      1,
      40,
    )!;
  near([walk(1).opacity], [0.4]);
  const headings = [walk(1), walk(0)].map(({ rotation }) => rotation[1]);
  near([(headings[1] - headings[0] + 360) % 360], [180]);
  // What is stored after the end never happens.
  assert.equal(
    readCutscene({ length: 9, start: 0 }, [
      [...header(0), [0, 4, 2, 10, 1, 0, 0, 0], [0, 5, 2, 0, 2, 0, 0, 0]],
      [[2, 1, 0, 0]],
      [[]],
      [[]],
    ]).events.length,
    1,
  );
  // Speech has one voice, and events at the same time run from the last track.
  const spoken = (rows: number[][]) => ({
      ...cutscene,
      length: 1000,
      events: rows.map(([track, time, kind, value, ...values], position) => ({
        track,
        time,
        kind,
        value,
        position,
        arguments: [0, 1, 2].map((at) => values[at] ?? 0),
      })) as CutsceneEvent[],
    }),
    speech = spoken([
      [0, 100, 11, 4],
      [1, 100, 11, 5],
      [0, 200, 11, 9],
      [0, 220, 11, 7, 1, 0, 64],
      [0, 260, 11, 7, 2],
      [0, 300, 11, 4, 4],
      [0, 400, 11, 4, 5],
      [0, 500, 11, 4, 3],
    ]),
    voice = (time: number) =>
      voiceAt(speech, (stream) => (stream === 9 ? 0 : 5), time);
  assert.deepEqual(streamsOf(speech), [4, 5, 9]);
  assert.equal(voice(102), null);
  near([voice(162.5)!.elapsed, voice(162.5)!.level], [1, 1]);
  assert.equal(voice(210)!.stream, 4);
  // A fade acts on whatever plays, and 64 is about half of full volume.
  near([voice(240)!.level, voice(280)!.level], [0.751, 0.502]);
  assert.equal(voice(350), null);
  near([voice(402.5)!.elapsed], [(300 - 102.5) / 60]);
  assert.equal(voice(600), null);
  // It can go on after the cutscene, but not after its own end.
  const late = spoken([[0, 990, 11, 1]]);
  assert(voiceAt(late, () => 5, 1200));
  assert.equal(
    voiceAt(late, () => 5, 1293),
    null,
  );

  // A sound effect has its own pitch, volume and end. A looping one lasts
  // until its end event, and none cuts another off.
  const effect = (
      number: number,
      keys: [flags: number, key: number, detune: number],
      envelope: number[],
      [volume, pan]: number[] = [127, 64],
    ) =>
      [
        "bank:0:" + (number - 1),
        fixtureAsset({
          keys: [0, 0, 0, ...keys],
          gain: [127, 64, volume, pan],
          envelope,
        }),
      ] as const,
    second = 1e6,
    endless = 0xffffffff,
    effects = new Map([
      effect(1, [0, 48, 0], [0, second / 4, second / 10, 127, 127]),
      effect(2, [0, 60, 0], [0, endless, 0, 127, 127]),
      effect(3, [0, 60, 0], [0, second / 2, 0, 127, 0]),
      // Half a tone below its stored key, slow to rise, quiet and on the left.
      effect(4, [0, 61, 156], [second / 2, endless, 0, 127, 127], [64, 32]),
      effect(5, [0x20, 60, 206], [0, second, 0, 127, 127]),
    ]),
    soundsOf = (rows: number[][], start = 0) =>
      readSounds({ ...spoken(rows), start }, effects),
    soundOf = (...rows: number[][]) => soundsOf(rows)[0],
    levelAt = (rows: number[][], time: number) =>
      soundLevel(soundOf(...rows), time) * (256 / 255);
  const slow = soundOf([0, 100, 6, 1]);
  // An octave down, it also takes twice as long to fade.
  near([slow.rate, slow.from, slow.end], [0.5, 100, 142]);
  near([waveTime(slow, null, 130), waveTime(slow, null, 100)], [0.25, 0]);
  near([waveTime(slow, [0.05, 0.15], 124)], [0.1]);
  near([waveTime(slow, [0.05, 0.15], 133)], [0.075]);
  near([levelAt([[0, 100, 6, 1]], 136)], [0.5]);
  near([levelAt([[0, 100, 6, 1, 0, 0, 51]], 120)], [0.2]);
  near([levelAt([[0, 100, 6, 3]], 115)], [0.5]);
  assert.equal(levelAt([[0, 100, 6, 1]], 99), 0);
  // An event bends it by half tones, up to twice the speed.
  near([soundOf([0, 100, 6, 1, 0, 24]).rate], [1]);
  const fast = soundOf([0, 100, 6, 3, 0, 48]);
  near([fast.rate, fast.end], [2, 107.5]);
  const rising = soundOf([0, 100, 10, 4], [0, 200, 10, 4, 1]);
  near([rising.rate, rising.pan, rising.end], [1, -0.5, 200]);
  near(
    [110, 115, 190].map(
      (time) => soundLevel(rising, time) * (256 / 255) * (127 / 64),
    ),
    [1 / 3, 0.5, 1],
  );
  // This one falls by 50 cents every other tick.
  const falling = soundOf([0, 100, 6, 5]);
  near([falling.rate, falling.glide], [1, -25]);
  near([waveTime(falling, null, 148)], [(24 / 60) * 2 * (0.5 / Math.LN2)]);
  const looped = [
    [0, 100, 10, 2],
    [0, 110, 6, 1],
    [1, 120, 10, 2, 1],
    [0, 130, 10, 4, 1],
    [0, 140, 10, 2, 2],
    [0, 160, 10, 2, 3],
    [0, 200, 10, 2, 1],
    [0, 300, 10, 2],
    [0, 320, 10, 2, 1],
  ];
  assert.equal(soundsOf(looped).length, 3);
  near(
    [120, 150, 180, 200].map((time) => levelAt(looped, time)),
    [0.5, 1, 0.5, 0],
  );
  near([soundsOf(looped)[2].end], [320]);
  // Those from before the start of the cutscene all play when it starts, and
  // one that nothing stops lasts until its end.
  const [early] = soundsOf(looped, 105);
  near([early.from, early.end], [105, 205]);
  near([soundOf([0, 100, 6, 2]).end], [1000]);
  for (const row of [
    [0, 100, 6, 0],
    [0, 100, 6, 9],
    [0, -1, 6, 1],
    [0, 100, 10, 2, 1],
  ])
    assert.equal(soundsOf([row]).length, 0);
  // An actor that was removed makes none, except on that same tick.
  assert.equal(cutscene.tracks[2].kind, 2);
  assert.deepEqual(
    soundsOf([
      [2, 100, 5, 0x14, 1],
      [2, 100, 6, 1],
      [2, 110, 6, 1],
      [0, 110, 6, 1],
    ]).map(({ track }) => track),
    [2, 0],
  );
  // Music has three players, and the game's own volume for each sequence.
  const song = (id: number, volume = 32767, flags = 0) =>
      ["sequence:" + id, fixtureAsset({ volume, flags, sample: "" })] as const,
    songs = new Map([
      song(1),
      song(2, 16384),
      song(3),
      song(4),
      song(5, 32767, 3),
      song(6, 32767, 5),
      song(7, 32767, 1),
      song(8, 32767, 0x40),
    ]),
    scores = new Map(
      [1, 2, 3, 4, 5, 6, 7, 8].map((id) => [
        id,
        { tick: 0.005, length: id === 4 ? 2 : Infinity },
      ]),
    ),
    tunesOf = (
      rows: number[][],
      music: SceneTune[] = [],
      speech: Spoken[] = [],
      script = {},
    ) =>
      readMusic(
        spoken(rows),
        { scene: 1, native: 1, music, ...script },
        songs,
        scores,
        speech,
      ),
    volumesOf = (tune: Tune, ...times: number[]) =>
      times.map((time) => tune.volume[time - tune.from] ?? 0),
    channelOf = (tune: Tune, channel: number, ...times: number[]) =>
      times.map((time) => tune.channels[channel][time - tune.from]);
  const [loud] = tunesOf([
    [0, 100, 8, 1],
    [0, 200, 8, 1, 6, 0, 0],
    [0, 260, 8, 1, 7],
    [0, 300, 8, 1, 2, 0, 50],
    [0, 400, 8, 1, 9],
  ]);
  assert.equal(loud.from, 101);
  near(
    volumesOf(loud, 101, 200, 230, 300, 399, 401),
    [1, 1, 0.5, 0.5, 0.5, 0].map((value, at) =>
      at === 3 || at === 4 ? (50 * 328) / 32768 : value,
    ),
  );
  // One more than the players there are is never heard. One that ends makes
  // way for another.
  assert.deepEqual(
    tunesOf([
      [0, 10, 8, 1],
      [0, 20, 8, 4],
      [0, 30, 8, 2],
      [0, 40, 8, 3],
      [0, 400, 8, 7],
    ]).map(({ sequence }) => sequence),
    [1, 4, 2, 7],
  );
  // Channels are turned on and off, fade, and can start off.
  const [mixed] = tunesOf(
    [
      [0, 100, 8, 1, 1, 1, 1],
      [0, 100, 8, 1, 1, 2, 0],
      [0, 200, 8, 1, 4, 3, 0],
      [0, 260, 8, 1, 5, 3],
    ],
    [[1, 32767, 1]],
  );
  assert.deepEqual(channelOf(mixed, 0, 99, 101), [0, 255]);
  assert.deepEqual(channelOf(mixed, 1, 99, 101), [255, 0]);
  const [before, during, after] = channelOf(mixed, 2, 200, 230, 700);
  assert(before === 255 && during > 0 && during < 255 && after === 0);
  // A jump to a marker starts another part.
  assert.deepEqual(
    tunesOf([
      [0, 100, 8, 1],
      [0, 300, 8, 1, 8, 0, 4],
    ]).map(({ marker, from }) => [marker, from]),
    [
      [null, 101],
      [4, 300],
    ],
  );
  // Speech, and tunes that play alone or first, make the others quieter.
  const talk = (stream: number) => [{ stream, begin: 100, end: 500 }],
    talkedOver = (id: number, stream: number) =>
      volumesOf(tunesOf([], [[id, 32767, 0]], talk(stream))[0], 99, 400, 900);
  near(talkedOver(1, 1), [1, 14000 / 32768, 1]);
  near(talkedOver(7, 1), [1, 1, 1]);
  near(talkedOver(1, 125), [1, 1, 1]);
  for (const [id, under, own] of [
    [5, 500 / 32768, 1],
    [6, 6000 / 32768, 1],
  ]) {
    const [below, above] = tunesOf([[0, 100, 8, id]], [[1, 32767, 0]]);
    near([...volumesOf(below, 900), ...volumesOf(above, 900)], [under, own]);
  }
  near(volumesOf(tunesOf([[0, 100, 8, 6]], [[8, 32767, 0]])[0], 900), [1]);
  // One that is over or jumps keeps no silence up to the end of the cutscene.
  for (const what of [8, 9])
    assert(
      tunesOf([
        [0, 100, 8, 1],
        [0, 200, 8, 1, what],
      ])[0].volume.length <= 101,
    );
  // An event from before the start of the cutscene waits for it.
  const [{ from }] = readMusic(
    { ...spoken([[0, 60, 8, 1]]), start: 100 },
    { scene: 1, native: 1 },
    songs,
    scores,
  );
  assert.equal(from, 101);
  // What plays as it opens is what it changes without starting it, or else
  // the music of the scene.
  const opening = (...rows: number[][]) =>
    tunesOf(rows, [[1, 9000, 0]])
      .filter(({ from }) => from === 0)
      .map(({ sequence, volume }) => [sequence, +volume[0].toFixed(3)]);
  assert.deepEqual(opening(), [[1, 0.275]]);
  assert.deepEqual(opening([0, 100, 8, 2, 9]), [[2, 0.5]]);
  assert.deepEqual(opening([0, 100, 8, 1]), []);
  assert.deepEqual(opening([0, 900, 8, 4, 9]), [[1, 0.275]]);
  assert.deepEqual(opening([0, 100, 8, 1, 9], [0, 200, 8, 1]), [[1, 0.275]]);
  // A song starts the voices that sing it, as if the cutscene did.
  const sung = await loadMusic(
    spoken([[0, 100, 8, 1]]),
    { scene: 1, native: 1 },
    songs,
    // The controllers of stream 205, and one note.
    async () =>
      Uint8Array.of(
        ...[...Array(3).fill(0), 68, ...Array(63).fill(0), 48],
        ...[0, 0xb0, 27, 2, 0, 26, 5, 0, 0x90, 60, 100, 48, 48, 255, 47],
      ),
  );
  assert.deepEqual(streamsOf(sung.cutscene), [205]);
  assert.equal(voiceAt(sung.cutscene, () => 5, 163.5)!.elapsed, 1);
  // The volume of all of them goes a tenth of the way every other tick.
  const quiet = spoken([[0, 100, 5, 0x63, 0, 0, 0]]);
  near(
    [
      effectsVolume(quiet, 1, 100),
      effectsVolume(quiet, 1, 102),
      effectsVolume(quiet, 49, 0),
    ],
    [23000 / 32767, 20700 / 32767, 14000 / 32767],
  );
  assert.deepEqual(
    eventsNotShown({
      ...quiet,
      events: [...quiet.events, ...spoken(looped).events],
    }),
    [],
  );

  // Records in the speech open the mouth of one actor. A pause holds them back,
  // and those that are left when the voice stops never come.
  const row = (stream: number, mouth: MouthRecord[]) =>
      [
        "stream:" + stream,
        fixtureAsset({ frames: 22050 * 5, rate: 22050, mouth }),
      ] as const,
    records = new Map([
      row(4, [
        [0, 2, 10],
        [22050, 3, 6],
        [22050 * 2, 0, 5],
      ]),
    ]),
    timesOf = (rows: number[][]) =>
      mouthCues(spoken(rows), records).map(({ time }) => time);
  near(timesOf([[0, 100, 11, 4]]), [102.5, 162.5, 222.5]);
  near(
    timesOf([
      [0, 100, 11, 4],
      [0, 132.5, 11, 4, 4],
      [0, 200, 11, 4, 5],
      [0, 250, 11, 4, 3],
    ]),
    [102.5, 232.5],
  );
  // An edit keeps the records of what it keeps.
  near(
    mouthCues(spoken([[0, 100, 11, 4]]), records, {
      "stream:4": { trim: [22050, 22050 * 2] },
    }).map(({ time }) => time),
    [102.5],
  );

  const faceModel: FaceModel = {
      jaw: 0,
      eyes: [1, 2],
      pictures: [8, 9],
      shapes: "shapes.json",
      slots: {},
      expressions: [
        [5, 5, 0, 6, 0, 0, 0],
        [5, 5, 1, 6, 0, 0, 0],
        [6, 7, 2, 4, 0, 3, 0],
        [5, 5, 3, 4, 0, 0, 0],
      ],
    },
    faceOf = (rows: number[][], cues: MouthCue[] = []) => {
      const events = spoken(rows).events.map((event) => ({
        ...event,
        track: 0,
      }));
      return readFace(
        { ...cast.get(1)!, events },
        faceModel,
        { ...cutscene, start: 0, length: 1000 },
        cues,
      );
    },
    said = faceOf(
      [],
      [
        { time: 100, expression: 2, ticks: 10 },
        { time: 105, expression: 3, ticks: 4 },
        { time: 200, expression: 1, ticks: 9 },
        { time: 300, expression: 0, ticks: 9 },
      ],
    );
  assert.deepEqual(faceAt(said, 0).pictures, [5, 5, 8, 9]);
  assert.deepEqual(faceAt(said, 102), {
    pictures: [6, 7, 8, 3],
    mouth: { from: 0, to: 2, amount: 0.2 },
    jaw: 0,
  });
  // The next shape starts from the whole of the last one.
  assert.deepEqual(faceAt(said, 107).mouth, { from: 2, to: 3, amount: 0.5 });
  // Record 1 holds the face for as long as it takes.
  assert.deepEqual(faceAt(said, 299).mouth, { from: 2, to: 3, amount: 1 });
  assert.deepEqual(faceAt(said, 305).mouth, { from: 3, to: 0, amount: 0.5 });

  // Expressions last until the next event of their kind, then restore the eyes.
  const shown = faceOf([
    [0, 100, 12, 2],
    [0, 140, 12, 0],
    [0, 200, 9, 20, 1],
    [0, 300, 4, 3],
    [0, 320, 4, 0],
    [0, 400, 5, 0x6f, 1, 30],
    [0, 500, 12, 1, 0, 1],
  ]);
  assert.deepEqual(faceAt(shown, 139).pictures, [6, 7, 8, 3]);
  assert.deepEqual(faceAt(shown, 150), {
    pictures: [1, 2, 8, 9],
    mouth: { from: 2, to: 0, amount: 1 },
    jaw: 0,
  });
  assert.deepEqual(faceAt(shown, 250).pictures, [1, 20, 8, 9]);
  // A shape takes half the time to the next one.
  near([faceAt(shown, 305).mouth.amount], [0.5]);
  assert.deepEqual(faceAt(shown, 450).pictures, [1, 20, 8, 30]);
  assert.equal(faceAt(shown, 1000).mouth.to, 1);

  // Some models take their other pictures from the eyes, or from the game.
  const bodyFace = (body: number, rows: number[][]) => {
    const member = cast.get(1)!;
    return readFace(
      {
        ...member,
        actor: { ...member.actor, body },
        events: spoken(rows).events,
      },
      { ...faceModel, expressions: [] },
      { ...cutscene, start: 0, length: 1000 },
    );
  };
  const rodent = bodyFace(91, [
    [0, 100, 9, 9, 1],
    [0, 200, 5, 0x6f, 1, 19],
  ]);
  assert.deepEqual(faceAt(rodent, 0).pictures, [1, 2, 18, 18]);
  assert.deepEqual(faceAt(rodent, 300).pictures, [1, 9, 18, 9]);
  const haybot = bodyFace(69, [
    [0, 100, 9, 4, 0],
    [0, 200, 9, 6, 1],
    [0, 300, 5, 0x6f, 1, 5],
  ]);
  assert.deepEqual(faceAt(haybot, 400).pictures, [4, 6, 6, 5]);
  assert.deepEqual(faceAt(bodyFace(123, []), 0).pictures, [1, 2, 12, 19]);

  // A jaw opens, holds, closes and flaps, however the time gets there.
  const jaw = faceOf([
    [0, 100, 5, 0x17, 0, 1, 30],
    [0, 200, 5, 0x17, 1],
    [0, 300, 5, 0x17, 0, 0, 0],
  ]);
  near(
    [99, 106.375, 150, 206.375, 250, 315, 330].map(
      (time) => faceAt(jaw, time).jaw,
    ),
    [0, 15, 30, 15, 0, 45, 0],
  );

  // A command can hand the mouth to another actor.
  const talking = {
      ...spoken([[0, 200, 5, 0x7e]]),
      tracks: [{ ...acted.tracks[0], kind: 2, subject: 7 }],
    },
    speakersOf = (id: string) =>
      [
        ...speakerCues(
          id,
          talking,
          [100, 300].map((time) => ({ time, expression: 0, ticks: 1 })),
        ),
      ].map(([actor, cues]) => [actor, cues[0].time]);
  assert.deepEqual(speakersOf("script:1:1"), [
    [1, 100],
    [7, 300],
  ]);
  assert.deepEqual(speakersOf("script:60:5")[0], [11, 100]);

  // The jaw turns about the X axis of its own joint.
  const halfRoot = Math.SQRT1_2,
    still = {
      translation: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    };
  near(openJaw(1, [still], 0, 90)[0].rotation, [halfRoot, 0, 0, halfRoot]);
  near(openJaw(124, [still], 0, 90)[0].rotation, [0, 0, halfRoot, halfRoot]);
  near(
    openJaw(1, [{ ...still, rotation: [0, 0, halfRoot, halfRoot] }], 0, 90)[0]
      .rotation,
    [0.5, 0.5, 0.5, 0.5],
  );
  const sliding = Array.from({ length: 12 }, () => Array(12).fill(0));
  slideJaw(112, sliding, 10);
  near([sliding[9][7], sliding[10][7], sliding[11][7]], [0, -1.389, -1.389]);

  // A subtitle fades in, turns its pages and closes.
  const bubbles = readBubbles(
      spoken([
        [0, 100, 7, 0],
        [0, 200, 7, 0, 2],
        [0, 300, 7, 0, 1],
        [1, 280, 7, 1, 0, 2],
        [1, 400, 7, 1, 1, 1],
        [2, 500, 7, 2],
        // Too early to see its second page.
        [2, 510, 7, 2, 2],
        [2, 520, 7, 2, 1],
      ]),
      ["One\xbdTwo", "\xbeThought", "\xbfThree\xbdFour"],
    ),
    [first, thought, shout] = bubbles,
    look = (bubble: (typeof bubbles)[number], time: number) => {
      const state = bubbleAt(bubble, time);
      return state && [state.page, state.text, state.scale];
    };
  assert.deepEqual(
    bubbles.map(({ shape, pages, until }) => [shape, pages, until]),
    [
      ["speech", ["One", "Two"], 330],
      // The first bubble's slot is free by 400, so the game stops looking there
      // and never closes this one.
      ["thought", ["Thought"], 1000],
      ["shout", ["Three", "Four"], 556],
    ],
  );
  assert.equal(look(first, 101), null);
  near(look(first, 104)!, [0, 0, 2 / 3]);
  near(look(first, 124)!, [0, 1, 1]);
  near(look(first, 210)!, [0, 0.5, 1]);
  near(look(first, 230)!, [1, 0.5, 1]);
  near(look(first, 310)!, [1, 0.5, 1]);
  near(look(first, 324)!, [1, 0, 0.5]);
  assert.equal(look(first, 330), null);
  assert.equal(bubbleAt(thought, 330)!.color, 2);
  near(bubbleAt(thought, 292)!.parts, [1, 0.5, 0]);
  near(look(thought, 344)!, [0, 1, 1]);
  near(look(shout, 554)!, [0, 0, 0]);

  // Letters are drawn as capitals, and colors last until the end of a line.
  const font = new Map<string, Glyph>(
      ["A", "B", "."].map((character) => [
        character,
        {
          image: character,
          w: 7,
          h: 9,
          bearing: [1, character === "." ? 9 : 2],
        },
      ]),
    ),
    items = layPage(font, "\na \xa2\xa6b\nA\xb2");
  assert.deepEqual(measurePage(font, "a b\nA"), { width: 20, height: 24 });
  assert.deepEqual(
    items.map(({ x, y, glyph, icon, color, pulses }) => [
      glyph?.image ?? icon!.frames[0],
      x,
      y,
      color,
      pulses,
    ]),
    [
      ["A", 2, 2, "text", false],
      ["B", 14, 2, "red", true],
      ["A", 2, 17, "text", false],
      [0x1000, 14, 21, "text", false],
    ],
  );
  const prop = {
      kind: "scenery",
      selector: 40,
      scale: [3, 4, 5],
      transformFlags: 0,
      callbacks: ["0x0"],
    } as Asset,
    propTrack = acted.tracks[2];
  assert.equal(movedRecord([prop, { ...prop }], propTrack), prop);
  assert.deepEqual(objectAt(propTrack, prop, 0), {
    position: [1, -2, 3],
    rotation: [0, 45, 0],
    scale: [2, 4, 5],
  });
  // Baked into the level, with nothing to redraw it.
  assert.equal(objectAt(propTrack, { ...prop, transformFlags: 1 }, 0), null);
  assert.deepEqual(eventsNotShown(acted), []);

  // A loop goes on to its first frame, and a pose turns along the short way.
  const turnZ = (degrees: number) => {
      const half = (degrees * Math.PI) / 360;
      return [0, 0, Math.sin(half), Math.cos(half)];
    },
    joints: ViewerModel["joints"] = [
      [-1, [0, 0, 0], [0, 0, 0]],
      [0, [10, 0, 0], [10, 0, 0]],
    ],
    rig = { joints } as ViewerModel,
    clip: AnimationClip = {
      frames: 3,
      n: 0,
      tracks: [[0, "rotation", [0, 2 / 30], [turnZ(0), turnZ(80)]]],
    };
  near(poseAt(rig, clip, 1)[0].rotation, turnZ(40));
  near(poseAt(rig, clip, 2.5)[0].rotation, turnZ(40));
  near(poseAt(rig, clip, 2.75)[0].rotation, turnZ(80 - 60.59));
  // The game adds weighted quaternions, which lags behind an even turn.
  const quarter = Math.atan2(
    0.25 * Math.sin((40 * Math.PI) / 180),
    0.75 + 0.25 * Math.cos((40 * Math.PI) / 180),
  );
  near(mixPoses(poseAt(rig, clip, 0), poseAt(rig, clip, 2), 0.25)[0].rotation, [
    0,
    0,
    Math.sin(quarter),
    Math.cos(quarter),
  ]);
  // The head keeps its place and turns from the body, not from its own clip.
  const [body, head] = jointMatrices(rig, poseAt(rig, clip, 2), [
    { joint: 1, against: 0, rotation: [1, 0, 0, 0, 0, -1, 0, 1, 0] },
  ]);
  near([head[3], head[7]], [10 * body[0], 10 * body[4]]);
  near([head[0], head[4], head[8]], [body[0], body[4], body[8]]);
  near([head[1], head[5], head[9]], [0, 0, 1]);
  const [turn] = headTurns(0, { pitch: 0, yaw: 90, roll: 0 });
  assert.deepEqual([turn.joint, turn.against], [12, 0]);
  near(turn.rotation, [0, 0, 1, 0, 1, 0, -1, 0, 0]);
  near(
    headTurns(0, { pitch: 90, yaw: 0, roll: 0 })[0].rotation,
    [1, 0, 0, 0, 0, 1, 0, -1, 0],
  );
  assert.deepEqual(headTurns(5, { pitch: 1, yaw: 1, roll: 1 }), []);
  const command = (time: number, on: number) => ({
    track: 2,
    position: 4,
    time,
    kind: 5,
    value: 0x1d,
    arguments: [on, 0, 0] as [number, number, number],
  });
  const switching = { ...cameras, events: [command(10, 1), command(50, 0)] };
  assert.equal(objectSwitches(switching, 9).get(250), undefined);
  assert.equal(objectSwitches(switching, 10).get(250), true);
  assert.equal(objectSwitches(switching, 50).get(250), false);
  assert.deepEqual(eventsNotShown(switching), []);
  // An event's first argument can mark the end of an earlier one.
  const labelled = (kind: number, value: number, first: number) =>
    eventLabel({ kind, value, arguments: [first, 0, 0] });
  assert.equal(labelled(2, 5, 1), "End of a run of an animation");
  assert.equal(labelled(10, 5, 1), "End of looping sound 5");
  assert.equal(labelled(17, 0, 1), "Face along the path");
  assert.equal(labelled(17, 1, 1), "Turn the head");
  assert.equal(labelled(17, 6, 1), "Event kind 17");
  assert.equal(clock(-724), "-0:12.0");
  assert.equal(clock(1605), "0:26.7");
  assert.equal(clock(3599), "0:59.9");
  assert.equal(clock(7801), "2:10.0");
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
      motions: {},
      faces: {},
      attachments: {},
      part_motions: {},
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
