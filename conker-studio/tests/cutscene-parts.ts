// Synthetic cutscenes only. No local assets needed.
import assert from "node:assert/strict";
import {
  command,
  eventKind,
  readCutscene,
  type CutsceneEvent,
  type StoredCutscene,
} from "../src/studio/scenes/cutscene.ts";
import { actorAt, readCast } from "../src/studio/scenes/cutsceneActors.ts";
import type { CastActor } from "../src/studio/types.ts";
import type { Face } from "../src/studio/scenes/cutsceneFaces.ts";
import {
  cutsceneNeighbors,
  cutsceneUses,
} from "../src/studio/scenes/cutsceneLinks.ts";
import {
  hiddenJoints,
  partAt,
  partClips,
  readParts,
  wornAt,
} from "../src/studio/scenes/cutsceneParts.ts";
import {
  applyChange,
  changesBefore,
  eventsBefore,
} from "../src/studio/scenes/earlierEvents.ts";
import type { StoredRow } from "../src/studio/scripts/decompileEvents.ts";
import type {
  Asset,
  AttachedPart,
  Catalog,
  Edge,
  Motion,
} from "../src/studio/types.ts";

const ONCE = 6,
  BY_ANIMATION = 5,
  STILL = 1,
  MOVING = 2;
const event = (
  time: number,
  kind: number,
  value: number,
  a = 0,
  b = 0,
  c = 0,
  track = 0,
): CutsceneEvent => ({
  position: 4,
  track,
  time,
  kind,
  value,
  arguments: [a, b, c],
});
const animation = (time: number, value: number) =>
  event(time, eventKind.animation, value, 0, 0, 0);
/** Events count sets from 0 and the tables from 1. */
const add = (time: number, set: number) =>
    event(time, eventKind.attach, set - 1, 0),
  remove = (time: number, set: number) =>
    event(time, eventKind.attach, set - 1, 1);

const still: StoredCutscene = [
  [],
  [[2, 1, 0, 0]],
  [[[0, 0, 0, 1]]],
  [[[0, 7, 0, 1]]],
];
const player: CastActor = {
  character: null,
  id: 1,
  body: 0,
  scale: [1, 1],
  modelOffsetY: 0,
  fadesOnDeath: false,
  attachmentSet: 0,
};
const attachments: Record<number, AttachedPart[]> = {
  5: [[MOVING, 132, ONCE, 12, 0, 0, []]],
  6: [[STILL, 40, 0, 3, 0, 0, [8]]],
  7: [[STILL, 41, 0, 2, 6, 1, []]],
  64: [[MOVING, 144, BY_ANIMATION, 4, 0, 0, []]],
};
/** Animation 8 adds set 6 at its frame 10. */
const motions: Record<number, Record<number, Motion>> = {
  0: {
    4: [0, 50, true, null, []],
    8: [1, 50, true, null, [[10, 6, true]]],
  },
};
const partMotions = { 132: [20], 144: [30, null, 5] };
function wornWith(
  events: CutsceneEvent[],
  face: Face | null = null,
  actor = player,
) {
  const cutscene = {
      ...readCutscene({ length: 400, start: 0 }, still),
      events: events.toSorted((a, b) => a.time - b.time),
    },
    cast = readCast(cutscene, [actor], motions),
    member = cast.get(1)!;
  return {
    cast,
    member,
    worn: readParts(
      member,
      face,
      { attachments, motions, partMotions },
      cutscene,
    ),
  };
}
const spans = (...events: CutsceneEvent[]) =>
  wornWith([animation(0, 4), ...events]).worn.map(({ set, from, to }) => [
    set,
    from,
    to,
  ]);

// One part stays until it is taken off, and is not added twice.
assert.deepEqual(spans(add(10, 64), add(20, 64), remove(90, 64)), [
  [64, 10, 90],
]);
assert.deepEqual(spans(add(10, 64), remove(20, 64), add(30, 64)), [
  [64, 10, 20],
  [64, 30, Infinity],
]);
// One that plays once goes after its last frame, at 30 frames a second.
assert.deepEqual(spans(add(100, 5)), [[5, 100, 138]]);
// One for another animation never shows.
assert.deepEqual(spans(add(100, 6)), []);
// An animation can add a part itself, which goes with the animation. The game
// ignores that until a command of any track turns it on.
const animationEvents = (time: number, off: number) =>
    event(time, eventKind.command, command.animationEvents, off, 0, 0, 9),
  adding = [animation(100, 8), animation(200, 4)];
assert.deepEqual(spans(...adding), []);
assert.deepEqual(spans(animationEvents(0, 0), ...adding), [[6, 120, 200]]);
assert.deepEqual(
  spans(animationEvents(0, 0), animationEvents(110, 1), ...adding),
  [],
);

// A character can have a set from the start, which a cutscene can take off.
{
  const { worn } = wornWith(
    [animation(0, 4), remove(50, 64), add(90, 64)],
    null,
    {
      ...player,
      attachmentSet: 64,
    },
  );
  assert.deepEqual(
    worn.map(({ set, from, to }) => [set, from, to]),
    [
      [64, 0, 50],
      [64, 90, Infinity],
    ],
  );
  // The hand of the body does not show inside the glove.
  const hiddenAt = (time: number) =>
    hiddenJoints([wornAt(worn, time) ?? []].flat());
  assert.deepEqual(
    [hiddenAt(0), hiddenAt(50), hiddenAt(90)],
    [[4, 5, 6], [], [4, 5, 6]],
  );
}

// An expression takes off the set of the one before.
const face = {
  parts: [
    { time: 50, set: 5 },
    { time: 60, set: 64 },
    { time: 90, set: 0 },
  ],
} as Face;
assert.deepEqual(
  wornWith([animation(0, 4)], face).worn.map(({ set, from, to }) => [
    set,
    from,
    to,
  ]),
  [
    [5, 50, 60],
    [64, 60, 90],
  ],
);

// How each kind of part moves.
{
  const { member, cast, worn } = wornWith([
      animation(0, 4),
      add(0, 64),
      add(100, 5),
      add(100, 7),
    ]),
    at = (set: number, time: number) => {
      const part = worn.find((one) => one.set === set)!;
      return partAt(
        member,
        part,
        partMotions[part.model as 132 | 144],
        actorAt(cast, 1, time)!,
        time,
      );
    };
  assert.deepEqual(at(5, 110).motion, { animation: 0, frame: 5 });
  // A hand is in step with its actor, up to its own last frame.
  const hand = at(64, 20).motion!;
  assert.equal(hand.frame, actorAt(cast, 1, 20)!.motion.frame);
  assert.equal(at(64, 380).motion!.frame, partMotions[144][0]! - 1);
  assert(partClips(member, worn[0]).includes(hand.animation));
  assert.deepEqual(at(7, 110), {
    joint: 2,
    on: { set: 6, joint: 1 },
    motion: null,
    old: null,
  });
}

// What earlier events leave changed.
type Row = [operation: number, ...values: [mode: number, value: number][]];
/** Functions of rows two bytes apart, and where each one starts. */
function assemble(...functions: Row[][]) {
  const rows: StoredRow[] = [],
    starts: number[] = [];
  for (const body of functions) {
    starts.push(32 + rows.length * 2);
    for (const [operation, ...values] of [
      [27, [4, 0]] as Row,
      ...body,
      [28] as Row,
    ])
      rows.push([32 + rows.length * 2, operation, false, values]);
  }
  return { rows, starts };
}
const call = (...values: number[]): Row[] => [
  ...values.toReversed().map((value): Row => [24, [4, value]]),
  [25, [6, 6]],
];
const object = (selector: number) => 0x3000 + selector,
  cutsceneCall = (slot: number) => 0x1000 + slot;
const KEEP = 0x7fffffff;
const programs: Record<number, Row[][]> = {
  // Its last entry point runs in a scene that loads after it is complete.
  1: [
    [],
    [
      ...call(object(9), 1),
      ...call(object(8), 2, KEEP, 70, KEEP),
      ...call(object(7), 16, 0, 90, 0),
    ],
  ],
  2: [[], call(object(9), 0)],
  3: [
    [
      ...call(object(6), 1),
      ...call(cutsceneCall(4), 1),
      // Playing a cutscene does not wait, so this is hidden during it too.
      ...call(object(5), 1),
    ],
    [],
  ],
  // Needs 1, and belongs to another scene.
  4: [[], call(object(4), 1)],
};
const needs: Record<number, number[]> = { 3: [2, 4], 2: [1] };
const assembled = Object.fromEntries(
  Object.entries(programs).map(([id, body]) => [id, assemble(...body)]),
);
const programRows = Object.entries(assembled).map(([id, { starts }]) => ({
  id: "program:" + id,
  kind: "program",
  native: +id,
  scenes: [+id === 4 ? 2 : 1],
  needs: needs[+id] ?? [],
  completes: [],
  entrypoints: [starts[1], starts[0], starts[1], starts[1], starts[1]],
  // Its second cutscene is of a scene that it does not run in.
  scriptRequests:
    +id === 3
      ? [
          [0, 4, null],
          [2, 9, 2],
        ]
      : [],
}));
const scriptRows = [
  { id: "script:1:4", native: 4, next: 6, length: 100 },
  { id: "script:1:6", native: 6, next: null, length: 100 },
  { id: "script:2:9", native: 9, next: null, length: 100 },
].map((row) => ({ kind: "script", scene: +row.id[7], start: 0, ...row }));
/** Object 11 is stored hidden, and both move in the first cutscene. */
const objectRows = [10, 11].map((selector) => ({
  id: "placement:1:" + selector,
  kind: "placement",
  scene: 1,
  selector,
  initialState: selector - 10,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [2, 2, 2],
}));
const records = new Map(
  ([...programRows, ...scriptRows, ...objectRows] as unknown as Asset[]).map(
    (row) => [row.id, row],
  ),
);
assert.deepEqual(eventsBefore(records, [3]), [1, 2, 4]);
assert.deepEqual(eventsBefore(records, [3, 2]), [1], "Both callers need it");
assert.deepEqual(eventsBefore(records, []), []);
const catalog = {
    records,
    program: async (id: string) => ({
      rows: assembled[id.split(":")[1]].rows,
      strings: {},
    }),
  } as unknown as Pick<Catalog, "records" | "program">,
  // Moves both objects, and shows them and object 5 before its end.
  switching: StoredCutscene = [
    [0, 1, 2].flatMap((track) => [
      [track, 0, 0, 0, 0, 0, 0, 0],
      [track, 4, 5, 0, 0x1d, 1, 0, 0],
    ]) as StoredCutscene[0],
    [5, 10, 11].map((selector) => [3, selector, 0, 0]),
    [[], [[30, 0, 0, 1]], [[40, 0, 0, 1]]],
    [[], [[0, 7, 0, 1]], [[0, 7, 0, 1]]],
  ];
const before = async (id: string) =>
  Object.fromEntries(
    await changesBefore(catalog, records.get(id)!, async (row) =>
      readCutscene(row, switching),
    ),
  );
const endsAt = (x: number) => ({
  position: [x, 0, 0],
  rotation: [0, 0, 0],
  scale: [2, 2, 2],
});
const left = {
  9: { shown: true },
  8: { position: [null, 70, null] },
  7: { rotation: [0, 90, 0] },
  6: { shown: false },
  5: { shown: false },
};
assert.deepEqual(await before("script:1:4"), left);
assert.deepEqual(
  await before("script:1:6"),
  {
    ...left,
    5: { shown: true },
    10: { shown: true, ...endsAt(30) },
    // The game showed it only to move it.
    11: { shown: false, ...endsAt(40) },
  },
  "What follows a cutscene starts with what it left",
);
assert.deepEqual(
  await before("script:2:9"),
  { 4: { shown: false } },
  "Only the events that run in the scene of a cutscene change it",
);
assert.deepEqual(applyChange([1, 2, 3], [null, 70, null]), [1, 70, 3]);
assert.deepEqual(applyChange([1, 2, 3]), [1, 2, 3]);

// What a cutscene links to, once each and in order of time.
{
  const script = { ...scriptRows[0], texts: [] } as unknown as Asset,
    edges: Edge[] = [
      { from: "program:3", role: "Conditional script" },
      { from: "program:3", role: "Conditional script" },
      { from: "scene:1", role: "Stored script" },
    ].map((edge) => ({ ...edge, to: script.id, evidence: "decoded" })),
    all = new Map(records);
  for (const row of [
    { id: "scene:1", kind: "scene" },
    { id: "model:01-0000-00", label: "Conker" },
    { id: "bank:0:87", kind: "bank", label: "Instrument 0 · 87" },
    {
      id: "stream:3",
      playbacks: [{ script: script.id, lines: [{ text: "hello" }] }],
    },
  ] as unknown as Asset[])
    all.set(row.id, row);
  const links = {
    records: all,
    actors: [[], [player]],
    refs: () => ({ incoming: edges, outgoing: [] }),
  } as unknown as Pick<Catalog, "records" | "actors" | "refs">;
  const cutscene = {
    ...readCutscene(script, still),
    events: [
      event(-10, eventKind.speech, 3),
      event(40, eventKind.sound, 88),
      event(60, eventKind.sound, 88),
      event(20, eventKind.sound, 999),
      event(70, eventKind.music, 2),
      event(80, eventKind.music, 4, 9),
    ],
  };
  assert.deepEqual(
    cutsceneUses(links, script, cutscene).map(({ title, rows }) => [
      title,
      ...rows.map(({ id, name, time }) => [id, name, time]),
    ]),
    [
      ["Characters", ["model:01-0000-00", "player", 0]],
      ["Speech", ["stream:3", "hello", 0]],
      ["Music", [undefined, "music 2", 70]],
      [
        "Sound effects",
        [undefined, "Sound effect 999", 20],
        ["bank:0:87", "Sound effect 88", 40],
      ],
    ],
  );
  const { next, before } = cutsceneNeighbors(links, script);
  assert.equal(next?.id, "script:1:6");
  assert.deepEqual(
    before.map(({ id }) => id),
    ["program:3"],
  );
}
console.log("Cutscene parts, earlier events and links passed");
