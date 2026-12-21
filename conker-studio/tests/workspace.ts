import type {
  ViewerModel,
  AnimationClip,
  ModelCatalogItem,
  SkeletonRow,
  SharedMotion,
} from "../src/viewer/viewerTypes.ts";
import { bones } from "../src/models/playback.ts";
import type { CachedModel } from "./playback.ts";

// Run without arguments for an asset-free check. A models-v3 ROM cache
// also checks the real archive index, skeletons and sampled curves.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { playback } from "./playback.ts";

import { viewerState } from "../src/viewer/state/viewerState.ts";
import { reviewState } from "../src/viewer/reviews/reviewState.ts";
import { setCatalog } from "../src/viewer/state/viewerCatalog.ts";
import { catalogItem, viewerCatalog } from "./viewerFixtures.ts";
import {
  loopBounds,
  nextFrame,
  markedRange,
  clampFrame,
} from "../src/viewer/playback/frameRange.ts";
import {
  rigRows,
  jointMatches,
  localCurve,
  curveScale,
  projectRig,
} from "../src/viewer/animation/skeletonMath.ts";
import {
  sharedMotionFiles,
  indexSharedMotions,
  sharedSearchRows,
  searchShared,
  parseClipSource,
} from "../src/viewer/animation/sharedMotionIndex.ts";
setCatalog(viewerCatalog({}));
viewerState.clip = { n: 0, frames: 9, tracks: [] };
const seekFrame = (frame: number) => (viewerState.frame = clampFrame(frame, 9));
const stepFrame = (delta: number) => seekFrame(nextFrame(delta));
const markLoop = (start: boolean) => (reviewState.loop = markedRange(start, 9));
// Scrubbing is unrestricted. Single steps respect inclusive loop points.
seekFrame(2);
markLoop(true);
seekFrame(6);
markLoop(false);
assert.deepEqual(loopBounds(), [2, 6]);
for (const [from, delta, to] of [
  [2, 1, 3],
  [6, 1, 2],
  [2, -1, 6],
  [0, 1, 2],
  [0, -1, 6],
  [8, 1, 2],
  [8, -1, 6],
]) {
  seekFrame(from);
  assert.equal(viewerState.frame, from);
  stepFrame(delta);
  assert.equal(viewerState.frame, to);
}
viewerState.loop = false;
assert.deepEqual(loopBounds(), [0, 8]);
seekFrame(8);
stepFrame(1);
assert.equal(viewerState.frame, 8);
viewerState.loop = true;
assert.deepEqual(loopBounds(), [2, 6]);
seekFrame(2);
markLoop(false);
stepFrame(1);
assert.equal(viewerState.frame, 2);

const point = (i: number) => [0, 0, 0, 0, 0, 0, 0, 0, i];
const model: ViewerModel = {
  id: "test",
  rec: catalogItem(),
  order: [],
  clips: [],
  animations: new Map(),
  originalReady: Promise.resolve(),
  missing: 0,
  hdCount: 0,
  imageCount: 0,
  tris: 0,
  joints: [
    [-1, [1, 0, 0], [1, 0, 0]],
    [0, [2, 0, 0], [3, 0, 0]],
    [0, [0, 3, 0], [1, 3, 0]],
    [1, [1, 2, 0], [4, 2, 0]],
  ],
  parts: [
    {
      image: "",
      texture: 0,
      n: 1,
      wrap: [],
      index: 0,
      vertices: [point(1), point(2), point(3)],
      indices: [0, 1, 0],
    },
  ],
};
const clip: AnimationClip = {
  n: 0,
  frames: 3,
  tracks: [
    [
      0,
      "translation",
      [0, 2 / 30],
      [
        [1, 0, 0],
        [5, 0, 0],
      ],
    ],
    [
      0,
      "rotation",
      [0, 2 / 30],
      [
        [0, 0, 0, 1],
        [0, 0, 1, 0],
      ],
    ],
    [
      1,
      "scale",
      [0, 2 / 30],
      [
        [1, 1, 1],
        [3, 1, 2],
      ],
    ],
    [
      2,
      "rotation",
      [0, 2 / 30],
      [
        [0, 0, 0, 1],
        [0, 0, 0, -1],
      ],
    ],
  ],
};
const rows: SkeletonRow[] = rigRows(model, clip);
assert.deepEqual(
  rows.map((r) => r.i),
  [0, 1, 3, 2],
);
assert.deepEqual(
  rows.map((r) => r.depth),
  [0, 1, 2, 1],
);
assert.deepEqual(
  rows.filter((r) => jointMatches(r, "part 01", model)).map((r) => r.i),
  [1, 2],
);
assert.ok(jointMatches(rows[0], "root", model));
assert.ok(jointMatches(rows[1], "Joint_001", model));
assert.ok(jointMatches(rows[1], "scale", model));
assert.ok(!jointMatches(rows[2], "1", model));
assert.equal(rigRows(model, null)[0].paths.size, 0);

const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-7, `Expected ${a} close to ${b}`);
assert.deepEqual(
  localCurve(model, clip, 0, "translation").values[1],
  [3, 0, 0],
);
assert.deepEqual(localCurve(model, clip, 1, "scale").values[1], [2, 1, 1.5]);
const absent = localCurve(model, clip, 1, "translation");
assert.equal(absent.keyed, false);
assert.deepEqual(absent.values[1], [2, 0, 0]);
const rotation = localCurve(model, clip, 0, "rotation").values[1];
close(rotation[2], Math.SQRT1_2);
close(rotation[3], Math.SQRT1_2);
close(localCurve(model, clip, 2, "rotation").values[1][3], 1);
const flat = curveScale([[1, 1, 1]], [0, 1, 2]);
close(flat.y(1), 50);
assert.ok(
  curveScale(
    [
      [0, 100],
      [1, 100],
    ],
    [0],
  ).y(1) < 10,
);
const camera = {
  mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  origin: [1, 0, 0],
  near: Infinity,
  project: (v: number[]) => v,
};
assert.deepEqual(projectRig(model, [], camera)[1], [2, 0]);
const screen = projectRig(model, bones(model, clip, 1), camera);
assert(screen[1] && screen[3]);
close(screen[1][0], 2);
close(screen[1][1], 2);
close(screen[3][0], 0);
close(screen[3][1], 4);
assert.equal(projectRig(model, [], { ...camera, near: -1 })[1], null);

// Sources with the same pair number are distinct. A single target with
// several aliases is not by itself a shared motion.
const key = (archive: string, suffix: string) =>
  "bank02_entry_" + archive + "_pair_0007" + suffix;
const records = {
  source: {
    clips: ["a", "b", "b"],
    keys: [key("0000", "_anim_0015"), "self1", "self2"],
  },
  other: {
    routeTable: 0,
    clips: ["a", "a"],
    keys: [key("0000", "_anim_0186"), key("0000", "_anim_0628")],
  },
  second: { clips: ["c"], keys: [key("0090", "")] },
  preview: { clips: ["c"], keys: [key("0090", "_preview")] },
  unrelated: { clips: ["d"], keys: [] },
};
const files = sharedMotionFiles(records);
assert.deepEqual([...files.keys()], ["a", "c"]);
let reads = 0;
const groups = await indexSharedMotions(
  records,
  files,
  (_: string, rec: { keys: string[] }) => {
    reads++;
    return { clips: rec.keys };
  },
);
assert.equal(reads, 4);
assert.equal(groups.get("a")!.playable, 2);
assert.equal(groups.get("a")!.characters[1].routes.length, 2);
assert.equal(groups.get("c")!.playable, 1);
assert.ok(groups.get("c")!.characters[1].preview);
assert.ok(!parseClipSource("not_a_key"));
reviewState.labels.set("other/" + records.other.keys[1], {
  name: "Local label",
  description: "",
  tags: "",
  confirmed: false,
});
const search = sharedSearchRows(groups);
assert.equal(searchShared(search, "pair 7").length, 2);
assert.equal(searchShared(search, "archive 90 pair 7")[0].group.file, "c");
assert.equal(
  searchShared(search, "archive 0 table 0 pair 7")[0].route.m.id,
  "other",
);
assert.equal(searchShared(search, "table 0 clip 15").length, 0);
assert.equal(searchShared(search, "table 0 preview").length, 0);
assert.equal(searchShared(search, "clip 628 local label")[0].route.n, 1);
assert.equal(searchShared(search, "clip 186 local label").length, 0);
assert.equal(searchShared(search, "source clip 628").length, 0);
await assert.rejects(
  indexSharedMotions(records, files, (id: string, rec: { keys: string[] }) => ({
    clips: id === "source" ? [key("0090", "_anim_0015")] : rec.keys,
  })),
  /Mismatched shared/,
);
console.log("Loop, rig, interpolation, projection and route fixtures passed");

if (process.argv[2]) {
  const root = process.argv[2],
    read = (key: string) => readFileSync(join(root, key));
  const items: Record<string, ModelCatalogItem> = {},
    keys = new Map();
  let rigs = 0,
    animated = 0,
    direct = 0,
    curves = 0,
    longest = 0,
    singles = 0;
  for (const file of readdirSync(root).filter((name) =>
    /^\d\d-\d{4}-\d\d\.json$/.test(name),
  )) {
    const m: CachedModel = JSON.parse(read(file).toString());
    if (!m.joints.length) continue;
    rigs++;
    m.id = file.slice(0, -5);
    m.parts.forEach((p, i) => (p.index = i));
    const joints: SkeletonRow[] = rigRows(m, null);
    assert.equal(joints.length, m.joints.length);
    assert.equal(new Set(joints.map((r) => r.i)).size, joints.length);
    if (!m.clips.length) continue;
    animated++;
    const play = playback(m, read);
    keys.set(m.id, m.clips);
    items[m.id] = m.rec;
    // Every direct motion, plus endpoints on each target rig. The index
    // below covers every routed ID including the other aliases.
    const slots = m.shared
      ? [...new Set([0, m.clips.length - 1])]
      : m.clips.keys();
    for (const n of slots) {
      const c = await play(n);
      if (!m.shared) direct++;
      longest = Math.max(longest, c.frames);
      if (c.frames === 1) singles++;
      for (const [i, path, times, values] of c.tracks) {
        const sampled: { values: number[][] } = localCurve(m, c, i, path);
        assert.equal(sampled.values.length, c.frames);
        assert.ok(sampled.values.every((v) => v.every(Number.isFinite)));
        // Compare the keyed endpoints with their actual values. Small
        // float32 time errors can put the last sample just before a key.
        for (const k of [0, times.length - 1]) {
          const f = Math.round(times[k] * 30);
          values[k].forEach((v, axis) =>
            assert.ok(
              Math.abs(sampled.values[f][axis] - v) <
                0.001 * Math.max(1, Math.abs(v)),
              m.id + " " + n + " " + path + " " + i + " frame " + f,
            ),
          );
        }
        curves++;
      }
    }
  }
  const index = await indexSharedMotions(
    items,
    sharedMotionFiles(items),
    (id: string) => ({
      clips: keys.get(id),
    }),
  );
  assert.equal(rigs, 216);
  assert.equal(animated, 155);
  assert.equal(direct, 2621);
  assert.equal(index.size, 975);
  assert.equal(longest, 585);
  assert.ok(singles >= 3);
  const all: SharedMotion[] = [...index.values()];
  const run = all.find(
    (group) => Number(group.archive) === 0 && Number(group.pair) === 1,
  );
  assert(run);
  assert.equal(run.playable, 21);
  const drink = all.find(
    (group) => Number(group.archive) === 0 && Number(group.pair) === 108,
  );
  assert(drink);
  const wise = drink.characters.find((c) => c.id === "01-0059-00");
  assert.deepEqual(
    wise!.routes.map((r) => Number(r.logical)),
    [73, 85, 258, 714],
  );
  const previews = all.flatMap((g) => g.characters.filter((c) => c.preview));
  assert.equal(previews.length, 70);
  assert.ok(previews.every((c) => c.id === "01-0122-00"));
  console.log({
    rigs,
    animated,
    direct,
    curves,
    longest,
    shared: index.size,
    previews: previews.length,
  });
}
