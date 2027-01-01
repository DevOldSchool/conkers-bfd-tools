// Moves points of made-up cameras. No local assets needed.
import assert from "node:assert/strict";
import {
  cameraAt,
  channel,
  eventKind,
  lookMode,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  isPointMoved,
  movePoint,
  placeProblem,
  resetCamera,
  resetPoint,
  timeAtPoint,
} from "../src/studio/scenes/cutsceneCameras.ts";
import {
  checkCutsceneEdit,
  editedCutscene,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import {
  addCut,
  cutAt,
  cutsceneTimes,
  moveCut,
  removeCut,
} from "../src/studio/scenes/cutsceneTimes.ts";
import type { Asset, CutsceneEdit } from "../src/studio/types.ts";

const { yaw, pitch, progress } = channel,
  LENGTH = 100,
  row = { id: "script:1:2", kind: "script", length: LENGTH, start: 0 } as Asset;
const [turned, following, actor, set] = [0, 1, 2, 3];
const stored: CutsceneLists = {
  bindings: [
    [trackKind.camera, lookMode.angles, 0, 0],
    [trackKind.camera, lookMode.track, actor, 0],
    [trackKind.actor, 7, 0, 0],
    [trackKind.set, 0, 0, 0],
  ],
  paths: [
    // The last number says that the path is straight, and has to stay.
    [
      [0, 0, 0, 1],
      [400, 0, 0, 1],
      [1000, 0, 0, 1],
    ],
    [[0, 0, 500, 0]],
    [[0, -50, -400, 0]],
    [[0, 0, 0, 0]],
  ],
  keys: [
    [
      [0, progress, 0, 1],
      [0, yaw, 0, 1],
      [LENGTH, progress, 100, 1],
    ],
    [[LENGTH, progress, 0, 1]],
    [[LENGTH, progress, 0, 1]],
    [[LENGTH, progress, 0, 1]],
  ],
  events: [
    [
      [0, 0, 0, 0, 0, 0],
      [-1, 0, LENGTH, 0, 0, 0],
      [-2, 0, LENGTH, 0, 0, 0],
      [-3, 0, 0, 0, 0, 0],
      [eventKind.cut, 60, turned, 0, 0, 0],
      [eventKind.cut, 0, following, 0, 0, 0],
    ],
    [],
    [],
    [],
  ],
  texts: [],
};
const first = { track: turned, point: 0 },
  last = { track: turned, point: 2 };
const shot = (edit: CutsceneEdit | null, track: number, time: number) =>
    cameraAt(editedCutscene(row, stored, edit ?? undefined), track, time)!,
  /** How many degrees a place is away from the middle of the picture. */
  offBy = (edit: CutsceneEdit | null, time: number, place: number[]) => {
    const { position, direction } = shot(edit, turned, time),
      to = place.map((value, axis) => value - position[axis]),
      along = to.reduce((sum, value, axis) => sum + value * direction[axis], 0);
    return (Math.acos(Math.min(1, along / Math.hypot(...to))) * 180) / Math.PI;
  };

// The camera stands 400 in front of an actor, whose chest it has in the middle.
assert(offBy(null, 0, [0, 0, -400]) < 0.001);
const moved = movePoint(stored, undefined, first, [200, 100, 0], true)!;
assert.deepEqual(moved.paths, {
  [turned]: [[200, 100, 0, 1], ...stored.paths[turned].slice(1)],
});
assert(offBy(moved, 0, [0, 0, -400]) < 0.01);
checkCutsceneEdit(row.id, stored, moved);
// To the right of the actor it turns left, and it looks down from above.
const angle = (id: number) =>
  moved.keys![turned].find((key) => key[1] === id && key[0] === 0)![2];
assert(angle(yaw) > 0 && angle(pitch) < 0);
// It does not turn while its own place is as before, also with one held key.
const waiting: CutsceneLists = {
    ...stored,
    paths: stored.paths.with(turned, [
      [0, 0, 0, 1],
      [400, 0, 0, 1],
    ]),
    keys: stored.keys.with(turned, [
      [10, yaw, 0, 1],
      [40, progress, 0, 1],
      [LENGTH, progress, 100, 1],
    ]),
  },
  later = editedCutscene(
    row,
    waiting,
    movePoint(
      waiting,
      undefined,
      { track: turned, point: 1 },
      [900, 0, -200],
      true,
    )!,
  );
for (let time = 0; time <= 40; time++)
  assert(Math.abs(cameraAt(later, turned, time)!.direction[0]) < 0.02);
assert(cameraAt(later, turned, 59)!.direction[0] < -0.05);
// Half a turn away it goes on the short way, and not back around.
const behind = movePoint(
  {
    ...stored,
    keys: stored.keys.with(turned, [
      [0, yaw, -10, 1],
      [30, yaw, 10, 1],
      [LENGTH, progress, 0, 1],
    ]),
  },
  undefined,
  first,
  [0, 0, -800],
  true,
)!.keys![turned].filter((key) => key[1] === yaw);
for (let i = 1; i < behind.length; i++)
  assert(Math.abs(behind[i][2] - behind[i - 1][2]) < 90);
// Without that, only the path changes.
const slid = movePoint(stored, undefined, first, [200, 100, 0], false)!;
assert.equal(slid.keys, undefined);
assert(offBy(slid, 0, [0, 0, -400]) > 20);
assert.equal(movePoint(stored, slid, first, [0, 0, 0], false), null);
// A move that keeps the aim keeps what a move without it left in view.
const mixed = movePoint(stored, slid, first, [-90, 30, 0], true)!;
assert(offBy(mixed, 0, [0, 0, -400]) > 20);
assert.equal(
  movePoint(stored, mixed, first, [0, 0, 0], true)!.paths,
  undefined,
);
// A point that goes back leaves no change, also after others.
const both = movePoint(stored, moved, last, [900, 0, 40], true)!;
assert.deepEqual(
  movePoint(
    stored,
    movePoint(stored, both, last, [1000, 0, 0], true)!,
    first,
    [0, 0, 0],
    true,
  ),
  null,
);
assert.equal(resetCamera(stored, both, turned), null);
// Each point has its own way back, which takes the direction along.
assert(isPointMoved(stored, both, first) && isPointMoved(stored, both, last));
const oneBack = resetPoint(stored, both, last)!;
assert(isPointMoved(stored, oneBack, first));
assert(!isPointMoved(stored, oneBack, last));
assert.equal(resetPoint(stored, oneBack, first), null);
// What else an edit changes stays, and one with more points keeps its keys.
{
  const lists = {
      ...stored,
      keys: stored.keys.with(turned, [
        ...stored.keys[turned].slice(0, -1),
        [0, channel.zoom, 50, 1],
        stored.keys[turned].at(-1)!,
      ]),
    } satisfies CutsceneLists,
    zoomed = lists.keys[turned].map((key): (typeof lists.keys)[0][0] =>
      key[1] === channel.zoom ? [0, channel.zoom, 30, 1] : key,
    ),
    edit: CutsceneEdit = { kind: "cutscene", keys: { [turned]: zoomed } };
  for (const keepsAim of [true, false]) {
    const away = movePoint(lists, edit, first, [200, 100, 0], keepsAim)!,
      { paths, keys } = resetPoint(lists, away, first)!;
    assert.equal(paths, undefined);
    const sorted = (list: unknown[]) => list.map(String).sort();
    assert.deepEqual(sorted(keys![turned]), sorted(zoomed));
    assert.deepEqual(keys![turned].at(-1), zoomed.at(-1));
  }
  const longer = stored.paths[turned].concat([[1200, 0, 0, 1]]),
    moved: CutsceneEdit = {
      kind: "cutscene",
      paths: { [turned]: longer.with(0, [0, 50, 0, 1]) },
    };
  assert.equal(resetPoint(stored, moved, first)!.keys, undefined);
}
assert.throws(() => resetPoint(stored, both, { track: turned, point: 3 }));
// One that follows another track turns by itself, and gets no keys.
const followed = movePoint(
  stored,
  both,
  { track: following, point: 0 },
  [300, 0, 500],
  true,
)!;
assert.deepEqual(Object.keys(followed.keys!), [String(turned)]);
assert.deepEqual(followed.paths![following], [[300, 0, 500, 0]]);
assert.deepEqual(resetCamera(stored, followed, turned)!.paths, {
  [following]: [[300, 0, 500, 0]],
});
// On its target it looks along Z, as in the game.
const onTarget = movePoint(
  stored,
  undefined,
  { track: following, point: 0 },
  [0, -50, -400],
  true,
);
assert.deepEqual(shot(onTarget, following, 0).direction, [0, 0, 1]);
for (const place of [
  { track: turned, point: 3 },
  { track: actor, point: 0 },
  { track: set, point: 0 },
  { track: 9, point: 0 },
])
  assert.throws(() => movePoint(stored, undefined, place, [1, 2, 3], true));

// A point is shown when its camera is there in a shot of its own.
const cutscene = editedCutscene(row, stored);
assert.equal(timeAtPoint(cutscene, first, 80), 0);
assert.equal(timeAtPoint(cutscene, { track: turned, point: 1 }, 0), 40);
// The cut comes before the end of the path.
assert.equal(timeAtPoint(cutscene, last, 0), 59);
assert.equal(timeAtPoint(cutscene, { track: following, point: 0 }, 75), 75);

// More of the path shows after a cut moves. The camera turns there too, but not
// if it was left as it is, also where one of its angles did not have to change.
{
  const lists = {
      ...stored,
      events: stored.events.with(0, [
        ...stored.events[0].slice(0, 4),
        [eventKind.cut, 30, turned, 0, 0, 0],
        [eventKind.cut, 0, following, 0, 0, 0],
      ]),
    } satisfies CutsceneLists,
    moveTo = (edit: CutsceneEdit | null, from: number, to: number) =>
      moveCut(
        lists,
        edit ?? undefined,
        cutAt(cutsceneTimes(lists, edit ?? undefined), from)!,
        to,
      ),
    moveBoth = (keepsAim: boolean) =>
      movePoint(
        lists,
        movePoint(lists, undefined, first, [200, 0, 0], keepsAim)!,
        last,
        [1000, 300, 0],
        keepsAim,
      )!,
    back = (edit: CutsceneEdit) =>
      resetPoint(lists, resetPoint(lists, edit, first)!, last);
  const kept = moveTo(moveBoth(true), 30, 90)!,
    pitches = kept.keys![turned].filter(([, id]) => id === pitch);
  assert(pitches.some(([time, , value]) => time > 40 && value < -1));
  assert.equal(moveTo(moveTo(back(kept), 90, 30), 30, 30), null);
  assert.equal(moveTo(moveBoth(false), 30, 90)!.keys, undefined);
}

// A camera that was left as it is stays so when it gets a cut, also where one of
// its angles would have to change only a little.
{
  const angles = (y: number, p: number): CutsceneLists["keys"][number] => [
      [0, progress, 0, 1],
      [0, yaw, y, 1],
      [0, pitch, p, 1],
      [300, progress, 100, 1],
    ],
    lists: CutsceneLists = {
      bindings: [
        [trackKind.camera, lookMode.angles, 0, 0],
        [trackKind.camera, lookMode.angles, 0, 0],
        [trackKind.actor, 7, 0, 0],
      ],
      paths: [
        stored.paths[turned],
        [
          [0, 0, 500, 1],
          [500, 50, 500, 1],
        ],
        [[0, -50, -400, 0]],
      ],
      keys: [angles(1, 3), angles(1, 0), [[300, progress, 0, 1]]],
      events: [
        [
          [0, 0, 0, 0, 0, 0],
          [-1, 0, 300, 0, 0, 0],
          [-2, 0, 300, 0, 0, 0],
          [-3, 0, 0, 0, 0, 0],
          [eventKind.cut, 100, 0, 0, 0, 0],
          [eventKind.cut, 100, 1, 0, 0, 0],
          [eventKind.cut, 0, 0, 0, 0, 0],
        ],
      ],
      texts: [],
    },
    cut = removeCut(lists, undefined, cutsceneTimes(lists).cuts[1])!,
    other = movePoint(lists, cut, { track: 1, point: 1 }, [383, 76, 120], true),
    moved = movePoint(
      lists,
      other!,
      { track: 0, point: 1 },
      [571, 4, -129],
      false,
    )!;
  assert.equal(moved.keys?.[0], undefined);
  assert.equal(addCut(lists, moved, 277, 0)!.keys?.[0], undefined);
}

assert.equal(placeProblem(-16000), null);
for (const value of [16001, 1.5, NaN]) assert(placeProblem(value));
console.log("PASS cutscene cameras");
