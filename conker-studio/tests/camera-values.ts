// Turns, rolls and zooms made-up cameras. No local assets needed.
import assert from "node:assert/strict";
import {
  addKey,
  cameraValue,
  changedValues,
  keyAt,
  removeKey,
  resetCameraValue,
  setCameraValue,
  valueRange,
  valuesOf,
  type CameraValue,
  type ValueScope,
} from "../src/studio/scenes/cameraValues.ts";
import {
  channel,
  eventKind,
  lookMode,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  isPointMoved,
  movePoint,
  resetPoint,
} from "../src/studio/scenes/cutsceneCameras.ts";
import {
  checkCutsceneEdit,
  editedCutscene,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import type { Vector } from "../src/studio/scenes/cutscenePath.ts";
import type { Asset, CutsceneEdit } from "../src/studio/types.ts";

const { yaw, pitch, progress } = channel,
  LENGTH = 200,
  row = { id: "script:1:2", kind: "script", length: LENGTH, start: 0 } as Asset;
const [turned, following, target] = [0, 1, 2];
/** Shots of the first camera from 0 to 80 and from 120, the other between. */
const stored: CutsceneLists = {
  bindings: [
    [trackKind.camera, lookMode.angles, 0, 0],
    [trackKind.camera, lookMode.track, target, 0],
    [trackKind.actor, 7, 0, 0],
  ],
  paths: [
    [
      [0, 0, 0, 1],
      [400, 0, 0, 1],
    ],
    [[0, 0, 500, 0]],
    [[0, -50, -400, 0]],
  ],
  keys: [
    [
      // A curve through both shots.
      [0, yaw, 0, 0],
      [60, yaw, 30, 0],
      [140, yaw, -20, 0],
      [LENGTH, yaw, 10, 0],
      [0, pitch, 10, 1],
      [0, progress, 0, 1],
      [LENGTH, progress, 100, 1],
    ],
    [[LENGTH, progress, 0, 1]],
    [[LENGTH, progress, 0, 1]],
  ],
  events: [
    [
      [0, 0, 0, 0, 0, 0],
      [-1, 0, LENGTH, 0, 0, 0],
      [-2, 0, LENGTH, 0, 0, 0],
      [-3, 0, 0, 0, 0, 0],
      [eventKind.cut, 80, turned, 0, 0, 0],
      [eventKind.cut, 40, following, 0, 0, 0],
      [eventKind.cut, 0, turned, 0, 0, 0],
    ],
    [],
    [],
  ],
  texts: [],
};
const read = (
    edit: CutsceneEdit | null | undefined,
    name: CameraValue,
    time: number,
    track = turned,
  ) =>
    cameraValue(
      editedCutscene(row, stored, edit ?? undefined).tracks[track],
      name,
      time,
    ),
  set = (
    name: CameraValue,
    time: number,
    scope: ValueScope,
    value: number,
    edit?: CutsceneEdit | null,
    track = turned,
  ) => {
    const next = setCameraValue(
      stored,
      edit ?? undefined,
      { track, name, time },
      scope,
      value,
    );
    if (next) checkCutsceneEdit(row.id, stored, next);
    return next;
  },
  near = (a: number, b: number, off = 0.05) =>
    assert(Math.abs(a - b) <= off, `${a} is not ${b}`);
/** How far a value is from the ROM's in each tick of both shots. */
const off = (edit: CutsceneEdit | null, name: CameraValue) =>
  [
    [0, 80],
    [120, LENGTH],
  ].map(([from, to]) =>
    Array.from(
      { length: to - from },
      (_, i) => read(edit, name, from + i) - read(null, name, from + i),
    ),
  );

// A shot turns by as much everywhere, and the camera's other shot stays.
const shot = set("yaw", 30, "shot", read(null, "yaw", 30) + 25);
{
  const [before, after] = off(shot, "yaw");
  for (const by of before) near(by, 25);
  for (const by of after) near(by, 0);
  assert.deepEqual(shot!.keys![turned].at(-1), [LENGTH, progress, 100, 1]);
  assert.deepEqual(Object.keys(shot!.keys!), [String(turned)]);
}
// The same number again leaves the original.
assert.equal(set("yaw", 30, "shot", read(null, "yaw", 30), shot), null);
// All shots.
for (const by of off(
  set("yaw", 30, "camera", read(null, "yaw", 30) - 40),
  "yaw",
).flat())
  near(by, -40);
// A value without keys gets one, and one shot of it stays apart.
const rolled = set("roll", 150, "shot", 15);
assert(off(rolled, "roll")[0].every((by) => by === 0));
assert(off(rolled, "roll")[1].every((by) => by === 15));
assert.equal(set("roll", 0, "camera", 0, set("roll", 0, "camera", 15)), null);

// A moment is a key of its own, and nothing before the last key moves.
const moment = set("pitch", 40, "moment", 50);
near(read(moment, "pitch", 40), 50);
near(read(moment, "pitch", 0), 10);
near(read(moment, "pitch", 20), 30);
near(read(moment, "pitch", 150), 10);
const place = { track: turned, name: "pitch", time: 40 } as const,
  cameraOf = (edit: CutsceneEdit | null) =>
    editedCutscene(row, stored, edit ?? undefined).tracks[turned];
assert(keyAt(cameraOf(moment), place));
const without = removeKey(stored, moment!, place);
assert(!keyAt(cameraOf(without), place));
near(read(without, "pitch", 40), 10);
// A key that holds the value changes nothing until it is moved.
const held = addKey(stored, undefined, place);
for (const by of off(held, "pitch").flat()) near(by, 0);
assert(keyAt(cameraOf(held), place));
assert.throws(() => removeKey(stored, undefined, { ...place, time: 0 }));
assert.throws(() => set("pitch", 100, "moment", 5), /not live/);

// The game limits a zoom, and nothing tilts past straight up or down.
const range = (name: CameraValue, scope: ValueScope, time = 0) =>
  valueRange(editedCutscene(row, stored), { track: turned, name, time }, scope);
assert.deepEqual(range("fieldOfView", "shot"), [30, 90]);
assert.deepEqual(range("pitch", "moment"), [-90, 90]);
assert.deepEqual(range("pitch", "camera"), [-90, 90]);
near(read(set("fieldOfView", 10, "shot", 35), "fieldOfView", 79), 35);
near(read(set("fieldOfView", 10, "shot", 35), "fieldOfView", 130), 50);

// A camera that follows something only leans and zooms.
assert.deepEqual(valuesOf(editedCutscene(row, stored).tracks[following]), [
  "roll",
  "fieldOfView",
]);
near(
  read(set("roll", 100, "shot", 12, null, following), "roll", 100, following),
  12,
);
assert.throws(() => set("roll", 0, "camera", 5, null, target));

// What was changed by hand is listed, but not what came with a path.
const point = { track: turned, point: 0 },
  changes = (edit: CutsceneEdit | null) =>
    changedValues(
      stored,
      edit ?? undefined,
      editedCutscene(row, stored, edit ?? undefined),
      turned,
    ).map(({ name }) => name);
const moved = movePoint(stored, undefined, point, [0, 90, 60], true)!;
assert(moved.keys);
assert.deepEqual(changes(moved), []);
assert.deepEqual(changes(set("roll", 10, "camera", 5, moved)), ["roll"]);
// It goes back to where the path makes it look, as its tilt still does.
const both = set("yaw", 30, "camera", 70, moved)!;
assert.deepEqual(changes(both), ["yaw"]);
const reset = (
  edit: CutsceneEdit | null,
  name: CameraValue = "yaw",
): CutsceneEdit | null =>
  resetCameraValue(stored, edit!, { track: turned, name });
assert.deepEqual(reset(both), moved);
// The same numbers as before leave what came with the path.
const now = read(moved, "yaw", 30),
  shifted = set("yaw", 30, "shot", now + 25, moved);
assert.deepEqual(set("yaw", 30, "shot", now, shifted), moved);
assert.equal(resetPoint(stored, moved, point), null);
// Without the turn, it goes back to the ROM's direction.
const alone = movePoint(stored, undefined, point, [0, 90, 60], false)!;
assert.deepEqual(reset(set("yaw", 30, "camera", 70, alone)), alone);
// Also when both were changed by hand, which their shape still tells.
for (const from of [moved, alone]) {
  const turnedBoth = set(
      "pitch",
      30,
      "camera",
      40,
      set("yaw", 30, "shot", 70, from),
    )!,
    held = addKey(stored, turnedBoth, { ...place, time: 41 }),
    kept = removeKey(stored, held!, { ...place, time: 41 });
  for (const by of off(kept, "pitch").flatMap((ticks, i) =>
    ticks.map((value, at) => value - off(turnedBoth, "pitch")[i][at]),
  ))
    near(by, 0);
  assert.deepEqual(reset(reset(turnedBoth), "pitch"), from);
}
assert.equal(resetPoint(stored, alone, point), null);
assert.equal(movePoint(stored, alone, point, [0, 0, 0], true), null);
// A point that goes back leaves a direction that was set by hand.
const kept = set("yaw", 30, "camera", 70)!,
  slid = movePoint(stored, kept, point, [0, 90, 60], false)!;
assert.deepEqual(resetPoint(stored, slid, point), kept);

// What was set by hand and what came with the path go back in any order, also
// where the move changed the tilt of a camera that was only turned.
{
  const turned10 = set("yaw", 30, "shot", read(null, "yaw", 30) + 10)!,
    away = movePoint(stored, turned10, point, [0, 90, 60], true)!;
  assert.deepEqual(changes(away), ["yaw"]);
  assert.equal(resetPoint(stored, reset(away)!, point), null);
  assert.equal(reset(resetPoint(stored, away, point)), null);
  // The tilt was not set by hand, so it goes back with the point.
  assert.deepEqual(changes(resetPoint(stored, away, point)), ["yaw"]);
  // The edit says so, and one without that still goes back step by step.
  assert.deepEqual(away.aims, {
    [turned]: { followsPath: true, byHand: ["yaw"] },
  });
  const { aims: _, ...older } = away;
  checkCutsceneEdit(row.id, stored, older);
  assert(changes(older).includes("yaw"));
  assert.equal(resetPoint(stored, reset(reset(older), "pitch")!, point), null);
  for (const aims of [
    {},
    { [following]: { followsPath: true, byHand: [] } },
    { [turned]: { followsPath: 1, byHand: [] } },
    { [turned]: { followsPath: true, byHand: ["roll"] } },
    { [turned]: { followsPath: true, byHand: ["yaw", "yaw"] } },
    { [turned]: { followsPath: true, byHand: [], other: 1 } },
    { [turned]: null },
  ])
    assert.throws(() =>
      checkCutsceneEdit(row.id, stored, { ...away, aims } as CutsceneEdit),
    );
}
// Whatever a few changes left, putting back what is marked leaves no edit.
{
  let seed = 1;
  const random = (below: number) =>
      (seed = (seed * 48271) % 0x7fffffff) % below,
    points = [point, { track: turned, point: 1 }];
  for (let run = 0; run < 300; run++) {
    let edit: CutsceneEdit | undefined;
    for (let step = 0; step < 5; step++) {
      const place = points[random(2)],
        name = (["yaw", "pitch"] as const)[random(2)],
        time = random(80);
      edit =
        (random(5) < 3
          ? movePoint(
              stored,
              edit,
              place,
              random(4)
                ? [random(300), random(200) - 100, random(300)]
                : (stored.paths[turned][place.point].slice(0, 3) as Vector),
              random(3) > 0,
            )
          : set(
              name,
              time,
              (["shot", "camera", "moment"] as const)[random(3)],
              read(edit, name, time) + random(40) - 20,
              edit,
            )) ?? undefined;
    }
    if (edit) checkCutsceneEdit(row.id, stored, edit);
    const marked = [
      ...changes(edit ?? null).map(
        (name) => (edit: CutsceneEdit) => reset(edit, name),
      ),
      ...points
        .filter((place) => isPointMoved(stored, edit, place))
        .map(
          (place) => (edit: CutsceneEdit) => resetPoint(stored, edit, place),
        ),
    ];
    while (marked.length && edit)
      edit = marked.splice(random(marked.length), 1)[0](edit) ?? undefined;
    assert.equal(edit, undefined, `Run ${run}`);
  }
}

// Whatever the time, a key that is added holds the picture, a moment leaves
// the other shot alone, and without its key all is as before.
for (const time of [0, 1, 30, 58, 59, 60, 61, 79, 120, 139, 150, 199, LENGTH])
  for (const name of ["yaw", "pitch", "roll"] as const) {
    const place = { track: turned, name, time },
      message = `${name} at ${time}`,
      isInRom = stored.keys[turned].some(
        (key) => key[0] === time && key[1] === channel[name],
      );
    if (!isInRom) {
      const held = addKey(stored, undefined, place);
      for (const by of off(held, name).flat()) near(by, 0);
      assert.equal(removeKey(stored, held!, place), null, message);
    }
    const to = read(null, name, time) + 30,
      moment = set(name, time, "moment", to)!,
      [other] = off(moment, name).toSpliced(time < 80 ? 0 : 1, 1);
    near(read(moment, name, time), to);
    for (const by of other) near(by, 0);
    if (!isInRom) assert.equal(removeKey(stored, moment, place), null, message);
  }
// Also if it has the value of the key at the end, which stays.
const straight = set("pitch", 199, "moment", 40)!,
  same = set("pitch", 150, "moment", 40, straight)!;
assert.deepEqual(
  off(removeKey(stored, same, { ...place, time: 150 }), "pitch"),
  off(straight, "pitch"),
);
// A key that only holds the value goes without a trace, on a filler of a moved
// path, and at the start of a shot that was shifted or has a later key.
for (const [from, name, times] of [
  [moved, "pitch", moved.keys![turned].map(([time]) => time)],
  [moved, "yaw", moved.keys![turned].map(([time]) => time)],
  [set("pitch", 120, "camera", 30), "pitch", [120]],
  [set("pitch", 120, "shot", 30), "pitch", [1, 120]],
  [set("roll", 2, "moment", 20), "roll", [0, 1, 50]],
] as const)
  for (const time of times) {
    const place = { track: turned, name, time };
    if (time >= 80 && time < 120) continue;
    if (keyAt(cameraOf(from), place)) continue;
    const back = removeKey(stored, addKey(stored, from!, place)!, place);
    for (let at = 0; at < LENGTH; at++)
      if (at < 80 || at >= 120)
        near(read(back, name, at), read(from, name, at));
  }
// The first key of a shot that was changed gives back the original.
assert.equal(
  removeKey(stored, set("roll", 0, "moment", 25)!, {
    ...place,
    name: "roll",
    time: 0,
  }),
  null,
);
// A key of the ROM that was taken away does not come back with another.
{
  const gone = removeKey(stored, undefined, {
      ...place,
      name: "yaw",
      time: 60,
    })!,
    later = { ...place, name: "yaw", time: 30 } as const,
    moment = set("yaw", 30, "moment", read(gone, "yaw", 30) + 20, gone)!,
    back = removeKey(stored, moment, later);
  assert(Math.abs(read(gone, "yaw", 60) - 30) > 5);
  for (let at = 0; at < 80; at++)
    near(read(back, "yaw", at), read(gone, "yaw", at), 0.1);
}
// A moment with the value of now holds it, in whichever order the steps come.
{
  const roll = (steps: [time: number, value: number][]) => {
    const edit = steps.reduce<CutsceneEdit | null>(
      (edit, [time, value]) => set("roll", time, "moment", value, edit),
      null,
    );
    return [0, 20, 39, 40, 50, 60, 79].map((time) => read(edit, "roll", time));
  };
  assert.deepEqual(
    roll([
      [40, 0],
      [60, 30],
    ]),
    [0, 0, 0, 0, 15, 30, 30],
  );
  assert.deepEqual(
    roll([
      [60, 30],
      [40, 0],
    ]),
    [0, 0, 0, 0, 15, 30, 30],
  );
  // The number of before leaves a key that is there to hold.
  const held = set(
    "roll",
    60,
    "moment",
    0,
    set("roll", 60, "moment", 30, set("roll", 40, "moment", 0)),
  );
  assert(keyAt(cameraOf(held), { name: "roll", time: 40 }));
}
// A cut that moves a little still shows what its shot had.
{
  const next = set("yaw", 150, "shot", read(null, "yaw", 150) + 25)!,
    cutscene = editedCutscene(row, stored, next),
    camera = cutscene.tracks[turned];
  for (let time = 0; time <= 100; time++)
    near(cameraValue(camera, "yaw", time), read(null, "yaw", time));
  for (let time = 101; time <= LENGTH; time++)
    near(cameraValue(camera, "yaw", time), read(null, "yaw", time) + 25);
}
console.log("PASS camera values");
