// Changing what a character plays must leave all else as it plays in the ROM,
// and taking the change back must leave no edit behind. Synthetic lists only.
import assert from "node:assert/strict";
import {
  addAnimation,
  moveAnimation,
  removeAnimation,
  restoreAnimation,
  setAnimation,
  setRun,
} from "../src/studio/scenes/animationEdits.ts";
import {
  newAnimationProblem,
  type AnimationRun,
} from "../src/studio/scenes/animationTimes.ts";
import {
  animationLabel,
  characterAnimations,
  isRunChanged,
  runText,
  type AnimationCatalog,
} from "../src/studio/scenes/characterAnimations.ts";
import {
  channel,
  eventKind,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import { readCast } from "../src/studio/scenes/cutsceneActors.ts";
import {
  editedCutscene,
  withCutsceneEdit,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import {
  cutsceneTimes,
  readEvents,
  setLength,
} from "../src/studio/scenes/cutsceneTimes.ts";
import type {
  CutsceneEdit,
  CutsceneRecord,
  Motion,
} from "../src/studio/types.ts";

const END = 600,
  { animation: PLAY, cut: CUT, eyes: EYES } = eventKind;
const headers: CutsceneRecord[] = [
  [0, 0, 0, 0, 0, 0],
  [-1, 0, END, 0, 0, 0],
  [-2, 0, -9999, 0, 0, 0],
  [-3, 0, 0, 0, 0, 0],
];
const path = [
  [0, 0, 0, 1],
  [100, 0, 0, 1],
] as CutsceneLists["paths"][number];
const placed: CutsceneLists["keys"][number] = [[0, channel.yaw, 0, 1]];
const stored: CutsceneLists = {
  paths: [path, path, path],
  bindings: [
    [trackKind.camera, 0, 0, 0],
    [trackKind.actor, 5, 0, 0],
    [trackKind.actor, 6, 0, 0],
  ],
  keys: [placed, placed, placed],
  events: [
    [...headers, [CUT, 0, 0, 0, 0, 0]],
    [
      ...headers,
      // Repeats every 60, and the eyes move in between.
      [PLAY, 30, 7, 0, 0, 0],
      [EYES, 30, 1, 0, 0, 0],
      [PLAY, 40, 7, 1, 0, 0],
      // Once, fitted into the time until 300.
      [PLAY, 200, 8, 0, 0, 0],
      // Once in 50, and then holds. It fades in.
      [PLAY, 50, 7, 0, 0, 11],
      [PLAY, 50, 7, 1, 1, 0],
      // The last one lasts until the end.
      [PLAY, 0, 9, 0, 0, 0],
    ],
    // A few characters have no events.
  ],
  texts: [],
};
/** The ticks of each animation at normal speed. */
const lengths: Record<number, number> = { 7: 60, 8: 120, 9: 80, 10: 40, 11: 6 },
  lengthOf = (animation: number) => lengths[animation];
const motions = Object.fromEntries(
  Object.entries(lengths).map(([animation, ticks]): [string, Motion] => [
    animation,
    [+animation, ticks / 2, +animation === 10, null, []],
  ]),
);

const timesOf = (edit: CutsceneEdit | null) =>
  cutsceneTimes(stored, edit ?? undefined);
const find = (edit: CutsceneEdit | null, id: string) => {
  const one = timesOf(edit).animations.find((one) => one.id === id);
  assert(one, `${id} is there`);
  return one;
};
/** The start, animation and run of each one of a character. */
const plays = (edit: CutsceneEdit | null, track = 1) =>
  timesOf(edit)
    .animations.filter((one) => one.track === track)
    .map(({ time, animation, run }) => [time, animation, run.how, run.ticks]);
const eventsOf = (edit: CutsceneEdit | null, track = 1) =>
  readEvents(
    (edit ? withCutsceneEdit(stored, edit) : stored).events[track] ?? [],
  );
const change = {
  set: (edit: CutsceneEdit | null, id: string, animation: number) =>
    setAnimation(
      stored,
      edit ?? undefined,
      find(edit, id),
      animation,
      lengthOf,
    ),
  run: (edit: CutsceneEdit | null, id: string, run: AnimationRun | null) =>
    setRun(stored, edit ?? undefined, find(edit, id), run),
  move: (edit: CutsceneEdit | null, id: string, time: number) =>
    moveAnimation(stored, edit ?? undefined, find(edit, id), time),
  add: (
    edit: CutsceneEdit | null,
    time: number,
    animation: number,
    track = 1,
  ) =>
    addAnimation(
      stored,
      edit ?? undefined,
      { track, time, animation },
      lengthOf,
    ),
  remove: (edit: CutsceneEdit | null, id: string) =>
    removeAnimation(stored, edit ?? undefined, find(edit, id)),
  restore: (edit: CutsceneEdit | null, id: string) =>
    restoreAnimation(stored, edit ?? undefined, id),
};

const inRom = [
  [0, 7, "repeat", 60],
  [100, 8, "fit", 200],
  [300, 7, "once", 50],
  [400, 9, "fit", 200],
];
assert.deepEqual(plays(null), inRom);
const [first, second, third, last] = timesOf(null).animations.map(
  ({ id }) => id,
);
const now = find(null, second);
assert.deepEqual(
  [now.min, now.max, now.until, now.room, now.originalRun],
  [1, 299, 300, 200, null],
);
assert.equal(find(null, last).max, END - 1);

// Another animation keeps its speed if a mark sets it, and goes back exactly.
{
  const other = change.set(null, first, 8);
  assert.deepEqual(plays(other)[0], [0, 8, "repeat", 100]);
  assert.deepEqual(plays(other).slice(1), inRom.slice(1));
  assert.equal(change.set(other, first, 7), null);
  // Its run and the animation go back in any order.
  const faster = change.run(other, first, { how: "repeat", ticks: 20 });
  assert.equal(change.set(change.run(faster, first, null), first, 7), null);
  assert.equal(change.run(change.set(faster, first, 7), first, null), null);
  const fitted = change.set(null, second, 10);
  assert.deepEqual(plays(fitted)[1], [100, 10, "fit", 200]);
  assert.equal(change.set(fitted, second, 8), null);
  // Only the events that differ change, and the rest of the track stays.
  const eyes = (edit: CutsceneEdit | null) =>
    eventsOf(edit).filter(({ record: [kind] }) => kind === EYES);
  assert.deepEqual(
    eyes(other).map(({ time }) => time),
    eyes(null).map(({ time }) => time),
  );
}

// Each way to run it, and back.
for (const how of ["fit", "repeat", "once", "still"] as const) {
  for (const id of [first, second, third, last]) {
    const edit = change.run(null, id, { how, ticks: 40 }),
      { run, originalRun } = find(edit, id);
    assert.equal(run.how, how);
    if (how === "repeat" || how === "once") assert.equal(run.ticks, 40);
    assert.equal(
      edit === null,
      find(null, id).run.how === how && how === "fit",
    );
    if (edit) assert.deepEqual(originalRun, find(null, id).run);
    if (edit) assert.equal(change.run(edit, id, null), null);
  }
}

// A run is as long as before when it moves, and gives way to the next one.
{
  const later = change.move(null, first, 70);
  assert.deepEqual(plays(later)[0], [70, 7, "repeat", 30]);
  assert.deepEqual(plays(later).slice(1), inRom.slice(1));
  assert.equal(change.move(later, first, 0), null);
  const slow = change.run(null, first, { how: "repeat", ticks: 90 }),
    squeezed = change.move(slow, second, 40);
  assert.deepEqual(plays(squeezed).slice(0, 2), [
    [0, 7, "repeat", 40],
    [40, 8, "fit", 260],
  ]);
  // It has its own length again once there is room.
  assert.deepEqual(change.move(squeezed, second, 100), slow);
}

// A new one repeats at normal speed, and the one before it fits.
{
  const one = change.add(null, 200, 10),
    [id] = timesOf(one)
      .animations.filter(({ originalAnimation }) => originalAnimation === null)
      .map(({ id }) => id);
  assert.equal(id, "animation:1");
  assert.deepEqual(plays(one).slice(1, 3), [
    [100, 8, "fit", 100],
    [200, 10, "repeat", 40],
  ]);
  const two = change.add(one, 250, 8);
  assert.equal(find(two, "animation:2").time, 250);
  // They keep their IDs when they pass others or change.
  const other = change.set(change.move(two, id, 240), id, 7);
  assert.deepEqual(
    [find(other, id).time, find(other, "animation:2").time],
    [240, 250],
  );
  assert.equal(change.remove(change.remove(other, "animation:2"), id), null);
  const times = timesOf(null);
  for (const [time, problem] of [
    [100, /already/],
    [END, /before the end/],
    [-1, /before the cutscene/],
  ] as const) {
    assert.match(newAnimationProblem(times, 1, time)!, problem);
    assert.throws(() => change.add(null, time, 10), problem);
  }
}

// A character without events gets a list, which goes away again.
{
  const edit = change.add(null, 20, 10, 2)!;
  assert.deepEqual(plays(edit, 2), [[20, 10, "repeat", 40]]);
  assert.equal(timesOf(edit).length, END);
  assert.equal(change.remove(edit, "animation:1"), null);
}

// What goes away can come back, but not onto another one.
{
  const gone = change.remove(null, second),
    [removed] = timesOf(gone).removedAnimations;
  assert.deepEqual(
    [removed.id, removed.animation, removed.time, removed.problem],
    [second, 8, 100, null],
  );
  assert.deepEqual(plays(gone), [inRom[0], inRom[2], inRom[3]]);
  assert.equal(change.restore(gone, second), null);
  const inTheWay = change.add(gone, 100, 10);
  assert.match(timesOf(inTheWay).removedAnimations[0].problem!, /Move that/);
  assert.throws(() => change.restore(inTheWay, second), /Move that first/);
  assert.throws(() => change.restore(null, second), /there already/);
  // The rest are still known after it, whatever they become.
  const both = change.move(change.set(gone, third, 8), third, 90);
  assert.equal(find(both, first).time, 0);
  assert.deepEqual(
    timesOf(both).removedAnimations.map(({ id }) => id),
    [second],
  );
}

// Another length keeps the speed of the last one, and does not count as one of
// its changes.
for (const length of [END - 100, END + 100]) {
  const edit = setLength(stored, undefined, length),
    one = find(edit, last);
  assert.equal(one.run.ticks, 200);
  assert.equal(one.originalRun, null);
  const other = change.set(edit, last, 10);
  assert.equal(find(other, last).run.ticks, 200);
  assert.equal(setLength(stored, change.set(other, last, 9)!, END), null);
}

// Trying several animations adds up no errors, and none is too slow to store.
{
  let edit: CutsceneEdit | null = change.set(null, third, 11);
  for (const animation of [8, 10, 9, 11, 7])
    edit = change.set(edit, third, animation);
  assert.equal(edit, null);
  const slow = change.run(null, last, { how: "repeat", ticks: 32000 });
  assert.equal(find(change.set(slow, last, 8), last).run.how, "repeat");
}

// The last one keeps its speed at another length, whatever else comes and goes.
for (const length of [END - 100, END + 100]) {
  const longer = setLength(stored, undefined, length),
    runs = (edit: CutsceneEdit | null) =>
      timesOf(edit)
        .animations.filter(({ track }) => track === 1)
        .map(({ run, originalRun }) => [run, originalRun]);
  const isSame = (edit: CutsceneEdit | null) => {
    assert.deepEqual(plays(edit), plays(longer));
    assert.deepEqual(runs(edit), runs(longer));
    assert.deepEqual(edit, longer);
  };
  isSame(change.restore(change.remove(longer, last), last));
  isSame(
    change.run(change.run(longer, last, { how: "fit", ticks: 1 }), last, null),
  );
  const after = change.add(longer, 420, 10);
  assert.deepEqual(find(after, last).run, { how: "once", ticks: 20 });
  assert.equal(find(after, last).originalRun, null);
  isSame(change.remove(after, "animation:1"));
  const moved = change.move(longer, last, 450);
  assert.deepEqual(find(moved, last).run, { how: "once", ticks: 200 });
  assert.equal(find(moved, last).originalRun, null);
  isSame(change.move(moved, last, 400));
  // The ROM's length needs no mark for it.
  assert.deepEqual(
    setLength(stored, moved!, END),
    change.move(null, last, 450),
  );
  // A run that the user chose stays.
  const fit = change.run(longer, last, { how: "fit", ticks: 1 }),
    again = change.remove(change.add(fit, 420, 10), "animation:1");
  assert.equal(find(again, last).run.how, "fit");
}
{
  // Also past the end of the ROM.
  const longer = setLength(stored, undefined, END + 400),
    late = change.move(longer, last, END + 50);
  assert.deepEqual(find(late, last).run, { how: "once", ticks: 200 });
  assert.equal(find(late, third).originalRun, null);
  assert.deepEqual(change.move(late, last, 400), longer);
  assert.match(
    timesOf(setLength(stored, change.remove(null, last)!, 390))
      .removedAnimations[0].problem!,
    /ends before that/,
  );
}

// The same where the ROM starts another animation at its end.
{
  const own = [
      [0, 7],
      [100, 8],
      [400, 9],
      [END, 10],
    ].map(([time, animation], i, all): CutsceneRecord => [
      PLAY,
      (all[i + 1]?.[0] ?? time) - time,
      animation,
      0,
      0,
      0,
    ]),
    lists = { ...stored, events: [stored.events[0], [...headers, ...own]] },
    of = (edit: CutsceneEdit | null, id: string) =>
      cutsceneTimes(lists, edit ?? undefined).animations.find(
        (one) => one.id === id,
      )!,
    [, , ninth] = cutsceneTimes(lists).animations.map(({ id }) => id),
    long = (edit: CutsceneEdit | null, length: number) =>
      setLength(lists, edit ?? undefined, length),
    move = (edit: CutsceneEdit | null, time: number) =>
      moveAnimation(lists, edit ?? undefined, of(edit, ninth), time),
    once = { how: "once", ticks: 200 };
  // Near a later end, it gets its time back once there is some.
  const near = move(long(null, 700), 600);
  assert.deepEqual(of(near, ninth).run, { how: "once", ticks: 100 });
  assert.deepEqual(of(long(near, 900), ninth).run, once);
  // At a sooner end too, whether it moved or another one came after it.
  assert.deepEqual(of(long(move(long(null, 550), 540), 900), ninth).run, once);
  const added = addAnimation(
      lists,
      long(null, 500)!,
      { track: 1, time: 450, animation: 10 },
      lengthOf,
    ),
    longer = long(added, 800);
  assert.equal(of(longer, ninth).originalRun, null);
  assert.deepEqual(
    of(removeAnimation(lists, longer!, of(longer, "animation:1")), ninth).run,
    once,
  );
}
{
  // The mark of the ROM at its end is not for one that runs in another way.
  const lists = {
      ...stored,
      events: [
        stored.events[0],
        [
          ...headers,
          [PLAY, 400, 8, 0, 0, 0],
          [PLAY, 200, 9, 0, 0, 0],
          [PLAY, 0, 9, 1, 1, 0],
        ] as CutsceneRecord[],
      ],
    },
    [, { id }] = cutsceneTimes(lists).animations,
    of = (edit: CutsceneEdit | null) =>
      cutsceneTimes(lists, edit ?? undefined).animations.find(
        (one) => one.id === id,
      )!;
  let edit = setRun(lists, undefined, of(null), { how: "fit", ticks: 1 });
  edit = moveAnimation(lists, edit!, of(edit), 500);
  edit = setLength(lists, edit!, 900);
  edit = addAnimation(
    lists,
    edit!,
    { track: 2, time: 10, animation: 7 },
    lengthOf,
  );
  assert.deepEqual(of(edit).run, { how: "once", ticks: 100 });
  assert.deepEqual(of(edit).originalRun, { how: "once", ticks: 200 });
}

// The end of an animation stays with it while the cutscene is shorter, and is not
// taken for the end of another one.
{
  const lists: CutsceneLists = {
    ...stored,
    events: [
      [...headers.with(1, [-1, 0, 300, 0, 0, 0]), [CUT, 0, 0, 0, 0, 0]],
      [
        ...headers.with(1, [-1, 0, 300, 0, 0, 0]),
        [PLAY, 55, 7, 0, 0, 0],
        [PLAY, 31, 8, 0, 0, 0],
        [PLAY, 47, 8, 1, 1, 0],
        [PLAY, 65, 9, 0, 0, 0],
        [PLAY, 24, 9, 1, 0, 0],
        [PLAY, 68, 10, 0, 0, 0],
        [PLAY, 10, 10, 1, 1, 0],
        [PLAY, 29, 9, 0, 0, 0],
        [PLAY, 0, 9, 1, 1, 0],
      ],
    ],
  };
  let edit: CutsceneEdit | undefined;
  for (const length of [133, 212, 260, 299]) {
    edit = setLength(lists, edit, length) ?? undefined;
    const starts = new Map<number, number>();
    for (const { time, record } of readEvents(
      withCutsceneEdit(lists, edit!).events[1],
    )) {
      if (record[0] !== PLAY) continue;
      if (record[3] === 0) starts.set(record[2], time);
      else assert(starts.has(record[2]), `${record} at ${time} has its start`);
    }
  }
  assert.equal(setLength(lists, edit, 300), null);
}

// The picture shows what the list says, also for a run that ends late.
{
  const cast = (edit: CutsceneEdit | null) =>
    readCast(
      editedCutscene({ length: END, start: 0 }, stored, edit ?? undefined),
      [{ id: 5, body: 1 }] as Parameters<typeof readCast>[1],
      { 1: motions },
    ).get(5)!.takes;
  const slow = change.run(null, last, { how: "repeat", ticks: 400 }),
    take = cast(slow).at(-1)!;
  assert.deepEqual([take.from, take.animation], [400, 9]);
  assert.equal(take.speed, 40 / 400);
  const still = change.run(null, second, { how: "still", ticks: 1 });
  assert.equal(cast(still).find(({ from }) => from === 100)!.speed, 0);
}

// What a character has, by the model that it is drawn with.
{
  const catalog = {
      actors: {
        3: [
          { id: 5, body: 1 },
          { id: 6, body: null },
        ],
      },
      motions: { 1: motions },
      records: new Map(),
      data: { items: {} },
    } as unknown as AnimationCatalog,
    scene = { scene: 3 };
  const own = characterAnimations(catalog, scene, 5)!;
  assert.deepEqual(own.numbers, [7, 8, 9, 10, 11]);
  assert.deepEqual([own.lengthOf(8), own.repeats(10)], [120, true]);
  assert.equal(animationLabel(7, own), "7");
  assert.equal(animationLabel(7, { name: () => "Walk" }), "7 · Walk");
  assert.equal(characterAnimations(catalog, scene, 6), null);
  assert.equal(characterAnimations(catalog, scene, 9), null);
}
assert.equal(runText({ how: "fit", ticks: 90 }, 60), "Once in 1.5 s");
assert.equal(runText({ how: "repeat", ticks: 40 }, 60), "Repeats at 1.5×");
// Another animation at the same speed has no other run.
{
  const as = (edit: CutsceneEdit | null, id: string) =>
    isRunChanged(find(edit, id), lengthOf);
  assert.equal(as(change.set(null, first, 10), first), false);
  // It would take longer than there is, so it is faster.
  assert.equal(as(change.set(null, first, 8), first), true);
  assert.equal(
    as(change.run(null, first, { how: "repeat", ticks: 20 }), first),
    true,
  );
}
console.log(
  "Animations of cutscenes change and go back as the game reads them",
);
