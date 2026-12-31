// Moving a cut or the end must leave all else as it plays in the ROM, and
// taking the change back must leave no edit behind.
import assert from "node:assert/strict";
import { withCutsceneEdit } from "../src/studio/scenes/cutsceneEdit.ts";
import type { CutsceneLists } from "../src/studio/scenes/cutsceneEdit.ts";
import {
  command,
  eventKind,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  cutsceneTimes,
  lengthRange,
  moveCut,
  readEvents,
  setLength,
  writeEvents,
} from "../src/studio/scenes/cutsceneTimes.ts";
import type { CutsceneEdit, CutsceneRecord } from "../src/studio/types.ts";

const END = 600,
  { cut: CUT, animation: ANIMATION, command: COMMAND, turn: TURN } = eventKind,
  { fade: FADE, farLimit: FAR, nextScript: NEXT } = command;
const headers = (start: number, length = -9999): CutsceneRecord[] => [
  [0, 0, start, 0, 0, 0],
  [-1, 0, END, 0, 0, 0],
  [-2, 0, length, 0, 0, 0],
  [-3, 0, 0, 0, 0, 0],
];
const cameraEvents: CutsceneRecord[] = [
  ...headers(0),
  // The game does not read the last numbers of a time, which are often left.
  [CUT, 0, 1, 0, 0, 0],
  [0, 0, 300, 1, 2, 3],
  // A far limit comes with the cut to camera 0.
  [CUT, 0, 0, 0, 0, 0],
  [COMMAND, 200, FAR, 0, 0, 0],
  [COMMAND, 100, FADE, 0, 10, 0],
  [COMMAND, 0, FADE, 1, 0, 0],
  [COMMAND, 0, NEXT, 4, 0, 0],
];
const actorEvents: CutsceneRecord[] = [
  ...headers(0),
  [ANIMATION, 100, 7, 0, 0, 0],
  [ANIMATION, 0, 8, 0, 0, 0],
  [0, 0, 700, 0, 0, 0],
  [TURN, 0, 9, 0, 0, 0],
];
const stored: CutsceneLists = {
  paths: [[[0, 0, 0, 0]], [[0, 0, 0, 0]], [[0, 0, 0, 0]]],
  bindings: [
    [trackKind.camera, 0, 0, 0],
    [trackKind.camera, 1, 0, 0],
    [trackKind.actor, 1, 0, 0],
  ],
  keys: [[], [], []],
  events: [cameraEvents, [], actorEvents],
  texts: [],
};
const at = (edit: CutsceneEdit | null, track: number) =>
  readEvents(
    (edit ? withCutsceneEdit(stored, edit) : stored).events[track],
  ).map(({ time, record: [kind, , value, a] }) => [time, kind, value, a]);

// A list that is read and written again is the same.
for (const list of stored.events)
  assert.deepEqual(writeEvents(list, readEvents(list)), list);

const times = cutsceneTimes(stored);
assert.deepEqual(
  times.cuts.map(({ time, camera, min, max }) => [time, camera, min, max]),
  [
    [0, 1, 1, 299],
    [300, 0, 1, 599],
  ],
);
assert.deepEqual([times.length, times.lost, times.gained], [END, [], []]);
assert.deepEqual(lengthRange(times), [1, 32767]);

// The far limit goes with its cut, and nothing else moves.
const [, second] = times.cuts;
const moved = moveCut(stored, undefined, second, 40)!;
assert.deepEqual(Object.keys(moved.events!), ["0"]);
assert.deepEqual(at(moved, 0), [
  [0, CUT, 1, 0],
  [40, CUT, 0, 0],
  [40, COMMAND, FAR, 0],
  [500, COMMAND, FADE, 0],
  [600, COMMAND, FADE, 1],
  [600, COMMAND, NEXT, 4],
]);
const cut = cutsceneTimes(stored, moved).cuts[1];
assert.deepEqual([cut.time, cut.original], [40, 300]);
assert.equal(moveCut(stored, moved, cut, 300), null);
assert.throws(
  () => moveCut(stored, undefined, { track: 0, position: 6 + 1 }, 9),
  /no longer there/,
);

// A longer one: the end and its fade move, animations keep their speed.
const longer = setLength(stored, undefined, 900)!;
assert.deepEqual(at(longer, 0).slice(-3), [
  [800, COMMAND, FADE, 0],
  [900, COMMAND, FADE, 1],
  [900, COMMAND, NEXT, 4],
]);
assert.deepEqual(at(longer, 2), [
  [0, ANIMATION, 7, 0],
  [100, ANIMATION, 8, 0],
  [600, ANIMATION, 8, 1],
  [700, TURN, 9, 0],
]);
const long = cutsceneTimes(stored, longer);
assert.equal(long.length, 900);
assert.deepEqual(
  long.gained.map(({ time, track }) => [time, track]),
  [[700, 2]],
);
assert.equal(setLength(stored, longer, END), null);

// A shorter one still goes on to the next, and says what it leaves out.
const shorter = setLength(stored, longer, 200)!;
assert.deepEqual(at(shorter, 0), [
  [0, CUT, 1, 0],
  [100, COMMAND, FADE, 0],
  [200, COMMAND, FADE, 1],
  [200, COMMAND, NEXT, 4],
  [300, CUT, 0, 0],
  [300, COMMAND, FAR, 0],
]);
const short = cutsceneTimes(stored, shorter);
assert.deepEqual(
  short.lost.map(({ time, record }) => [time, record[0]]),
  [
    [300, CUT],
    [300, COMMAND],
  ],
);
assert.deepEqual(short.gained, []);
assert.equal(setLength(stored, shorter, END), null);

// A cut that moved keeps its place when the length changes and comes back.
const both = setLength(stored, moved, 900)!;
assert.equal(cutsceneTimes(stored, both).cuts[1].time, 40);
assert.deepEqual(setLength(stored, both, END), moved);

// One with nothing on the first track gets only what sets the length.
const bare = { ...stored, events: [[], [], actorEvents] };
const set = setLength(bare, undefined, 700)!;
assert.equal(set.events![0].length, 4);
assert.equal(cutsceneTimes(bare, set).length, 700);
assert.equal(setLength(bare, set, END), null);

// Projects can also hold changes that these controls do not make.
const withEvents = (events: CutsceneEdit["events"]): CutsceneEdit => ({
  kind: "cutscene",
  events,
});
const later = structuredClone(actorEvents);
later[4][1] = 130;
const kept = setLength(stored, withEvents({ 2: later }), 900)!;
assert.deepEqual(at(kept, 2)[1], [130, ANIMATION, 8, 0]);
const raised = structuredClone(actorEvents);
raised[1][2] = 660;
const ends = withEvents({ 2: raised });
assert.equal(cutsceneTimes(stored, ends).length, 660);
assert.equal(cutsceneTimes(stored, setLength(stored, ends, END)!).length, END);
const emptied = setLength(stored, withEvents({ 0: [] }), 700)!;
assert.equal(cutsceneTimes(stored, emptied).length, 700);
// A cut that is gone does not make the next one to its camera look moved.
const twice = {
  ...stored,
  events: [
    [...headers(0), [CUT, 100, 0, 0, 0, 0], [CUT, 100, 1, 0, 0, 0]].concat([
      [CUT, 0, 0, 0, 0, 0],
    ]) as CutsceneRecord[],
    [],
    [],
  ],
};
const without = withEvents({
  0: [...headers(100), [CUT, 100, 1, 0, 0, 0], [CUT, 0, 0, 0, 0, 0]],
});
assert.deepEqual(
  cutsceneTimes(twice, without).cuts.map(({ time, original }) => [
    time,
    original,
  ]),
  [
    [100, 100],
    [200, 200],
  ],
);

console.log("Moved cuts and lengths keep the rest and can be taken back");
