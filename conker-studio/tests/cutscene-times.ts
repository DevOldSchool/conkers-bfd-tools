// Moving a cut or the end must leave all else as it plays in the ROM, and
// taking the change back must leave no edit behind.
import assert from "node:assert/strict";
import {
  editedCutscene,
  withCutsceneEdit,
} from "../src/studio/scenes/cutsceneEdit.ts";
import type { CutsceneLists } from "../src/studio/scenes/cutsceneEdit.ts";
import {
  command,
  eventKind,
  shots,
  shotsOf,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  addCut,
  cutAt,
  cutsceneTimes,
  isCutChanged,
  listedCuts,
  lengthRange,
  moveCut,
  newCutProblem,
  readEvents,
  removeCut,
  setCutCamera,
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

// Cuts that come, go and change their camera. As in the ROM, one at the end
// repeats the live camera and one after it never happens.
{
  const paths: CutsceneLists["paths"] = [0, 1, 2].map((x) => [[x, 0, 0, 0]]),
    keys: CutsceneLists["keys"] = [0, 1, 2].map(() => [[0, 10, 0, 1]]),
    cuts: CutsceneRecord[] = [
      ...headers(0),
      [CUT, 100, 0, 0, 0, 0],
      [CUT, 100, 1, 0, 0, 0],
      [CUT, 100, 0, 0, 0, 0],
      [CUT, 0, 1, 0, 0, 0],
      [0, 0, END, 0, 0, 0],
      [CUT, 50, 1, 0, 0, 0],
      [CUT, 0, 2, 0, 0, 0],
    ],
    lists: CutsceneLists = {
      paths,
      keys,
      bindings: paths.map(() => [trackKind.camera, 0, 0, 0]),
      events: [cuts, [], []],
      texts: [],
    };
  type Edit = CutsceneEdit | null;
  const cutscene = (edit: Edit) =>
      editedCutscene({ length: END, start: 0 }, lists, edit ?? undefined),
    seen = (edit: Edit) =>
      shots(cutscene(edit)).map(({ track, from }) => [from, track]),
    timesOf = (edit: Edit) => cutsceneTimes(lists, edit ?? undefined),
    at = (edit: Edit, time: number) => cutAt(timesOf(edit), time)!,
    add = (edit: Edit, time: number, camera: number) =>
      addCut(lists, edit ?? undefined, time, camera),
    remove = (edit: Edit, time: number) =>
      removeCut(lists, edit ?? undefined, at(edit, time)),
    film = (edit: Edit, time: number, camera: number) =>
      setCutCamera(lists, edit ?? undefined, at(edit, time), camera),
    move = (edit: Edit, from: number, to: number) =>
      moveCut(lists, edit ?? undefined, at(edit, from), to),
    /** The camera that the game has at the end. */
    last = (edit: Edit) =>
      readEvents((edit?.events ?? { 0: cuts })[0]).findLast(
        ({ time }) => time <= timesOf(edit).length,
      )!.record[2];
  assert.deepEqual(seen(null), [
    [0, 0],
    [100, 1],
    [200, 0],
    [300, 1],
  ]);

  // A new one lasts until the next cut, or until the end.
  const added = add(null, 150, 2);
  assert.deepEqual(seen(added).slice(1, 4), [
    [100, 1],
    [150, 2],
    [200, 0],
  ]);
  assert.equal(at(added, 150).id, "new:1");
  assert.equal(at(added, 150).originalCamera, null);
  assert.equal(remove(added, 150), null);
  const late = add(added, 400, 2);
  assert.equal(at(late, 400).id, "new:2");
  assert.equal(last(late), 2);
  assert.deepEqual(remove(late, 400), added);
  for (const time of [0, 100, 600, 700])
    assert(newCutProblem(timesOf(null), time), String(time));
  assert.throws(() => add(null, 100, 2), /already/);

  // Without a cut, the shot before it goes on. The others stay.
  const removed = remove(null, 100);
  assert.deepEqual(seen(removed), [
    [0, 0],
    [200, 0],
    [300, 1],
  ]);
  assert.deepEqual(timesOf(removed).removed, [{ time: 100, camera: 1 }]);
  assert.deepEqual(shotsOf(cutscene(removed), 0), [
    { track: 0, from: 0, to: 300 },
  ]);
  assert.equal(add(removed, 100, 1), null);
  assert.throws(() => remove(null, 0), /opens with/);
  // The cut to the same camera in the middle still moves and goes.
  assert.deepEqual(seen(move(removed, 200, 250))[1], [250, 0]);
  assert.deepEqual(seen(remove(removed, 200)), [
    [0, 0],
    [300, 1],
  ]);
  // The end goes with the last shot.
  assert.equal(last(remove(null, 300)), 0);

  // Another camera, and back. It can be the one of the shot beside it.
  for (const time of [0, 100, 200, 300])
    for (const camera of [0, 1, 2]) {
      const filmed = film(null, time, camera),
        cut = at(filmed, time);
      assert.deepEqual(
        seen(filmed),
        seen(null).map(([from, track]) => [
          from,
          from === time ? camera : track,
        ]),
      );
      assert.deepEqual(
        [cut.camera, cut.originalCamera],
        [camera, time % 200 ? 1 : 0],
      );
      assert.equal(film(filmed, time, cut.originalCamera!), null);
      if (time === 300) assert.equal(last(filmed), camera);
    }

  // A cut that moves after another one went is still told from that one.
  const moved = move(remove(null, 100), 300, 260);
  assert.equal(at(moved, 260).original, 300);
  assert.equal(add(move(moved, 260, 300), 100, 1), null);

  // Also nearer to the old time of the one that went, and after others move.
  const near = move(remove(null, 100), 300, 210),
    nearer = move(remove(near, 200), 210, 120);
  assert.equal(at(near, 210).id, at(null, 300).id);
  assert.equal(at(nearer, 120).id, at(null, 300).id);
  assert.equal(at(nearer, 120).original, 300);
  assert.deepEqual(timesOf(nearer).removed, [
    { time: 100, camera: 1 },
    { time: 200, camera: 0 },
  ]);
  assert.equal(add(add(move(nearer, 120, 300), 200, 0), 100, 1), null);

  // A new one that becomes what was there is that one.
  assert.equal(film(add(removed, 100, 2), 100, 1), null);
  assert.equal(move(add(removed, 120, 1), 120, 100), null);

  // After a shorter end, a new one is still known and can go.
  const cutOff = setLength(lists, add(null, 400, 2) ?? undefined, 350),
    [last400] = listedCuts(timesOf(cutOff)).slice(-1);
  assert.deepEqual([last400.id, last400.time], ["new:1", 400]);
  assert.deepEqual(
    setLength(lists, removeCut(lists, cutOff!, last400) ?? undefined, END),
    null,
  );
  assert.deepEqual(
    timesOf(setLength(lists, remove(null, 300) ?? undefined, 250)).removed,
    [{ time: 300, camera: 1 }],
  );

  // Cuts that another program wrote get numbers of their own.
  const written = structuredClone(add(add(null, 120, 2), 150, 2)!),
    list = written.events![0];
  for (const number of [0, -1, 9]) {
    const same = structuredClone(written);
    same.events![0] = list.map((record) =>
      record[5] < 0 ? (record.with(5, number) as CutsceneRecord) : record,
    );
    const ids = timesOf(same).cuts.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(remove(remove(same, 120), 150), null);
  }

  // One of another program before a cut of the ROM is the new one.
  const extra = structuredClone(add(null, 260, 1)!);
  extra.events![0] = extra.events![0].map((record) =>
    record[5] < 0 ? (record.with(5, 0) as CutsceneRecord) : record,
  );
  assert.equal(at(extra, 260).originalCamera, null);
  assert.equal(at(extra, 300).id, at(null, 300).id);
  assert.equal(remove(extra, 260), null);

  // A changed cut is listed also if the cutscene ends right at it.
  for (const length of [299, 300, 301]) {
    const ended = setLength(lists, film(null, 300, 2)!, length);
    assert.deepEqual(
      listedCuts(timesOf(ended))
        .filter(isCutChanged)
        .map(({ time }) => time),
      [300],
    );
  }

  // The length and the cuts can change in any order.
  const short = setLength(lists, film(null, 300, 2) ?? undefined, 250);
  assert.equal(last(short), 0);
  const long = setLength(lists, short ?? undefined, END);
  assert.deepEqual(long, film(null, 300, 2));
}

// A cut takes its limit along, and leaves it where the ROM has it. One at the
// start cannot go, because the cutscene opens with it.
{
  const lists: CutsceneLists = {
      paths: [[[0, 0, 0, 0]], [[1, 0, 0, 0]]],
      keys: [[[0, 10, 0, 1]], [[0, 10, 0, 1]]],
      bindings: [0, 1].map(() => [trackKind.camera, 0, 0, 0]),
      events: [
        [
          ...headers(0),
          [CUT, 50, 0, 0, 0, 0],
          [CUT, 150, 1, 0, 0, 0],
          [eventKind.command, 0, command.nearLimit, 70, 0, 0],
          [CUT, 0, 0, 0, 0, 0],
        ],
        [],
      ],
      texts: [],
    },
    cutOf = (edit: CutsceneEdit | null, time: number) =>
      cutAt(cutsceneTimes(lists, edit ?? undefined), time)!,
    limit = (edit: CutsceneEdit | null) =>
      readEvents(edit!.events![0]).find(
        ({ record }) => record[0] === eventKind.command,
      )!.time,
    moved = moveCut(lists, undefined, cutOf(null, 200), 170),
    gone = removeCut(lists, moved!, cutOf(moved, 170));
  assert.equal(limit(moved), 170);
  assert.equal(limit(gone), 200);
  assert.equal(addCut(lists, gone!, 200, 0), null);

  const late = structuredClone(lists);
  late.events[0].splice(6, 0, [eventKind.command, 0, command.start, 0, 0, 0]);
  const times = cutsceneTimes(late),
    opening = cutAt(times, 200)!;
  assert.equal(times.start, 200);
  assert.equal(opening.time, 200);
  assert.throws(() => removeCut(late, undefined, opening), /opens with/);
}

console.log("Moved cuts and lengths keep the rest and can be taken back");
