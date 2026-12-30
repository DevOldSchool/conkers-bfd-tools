// Synthetic programs only. No local assets needed.
import { loadBehaviors } from "../src/studio/scripts/behaviorNames.ts";
import { valueNames } from "../src/studio/scripts/valueNames.ts";
import assert from "node:assert/strict";
import {
  decompile,
  type StoredRow,
} from "../src/studio/scripts/decompileEvents.ts";
import {
  readableProgram,
  type ReadableFunction,
} from "../src/studio/scripts/pseudocode.ts";
import { commands } from "../src/studio/scenes/logic.ts";
import { ACTOR } from "../src/studio/scripts/gameCalls.ts";
import { referenceNames } from "../src/studio/scripts/referenceNames.ts";
import type { Asset } from "../src/studio/types.ts";
import { outside, runReadable, runStored } from "./eventMachine.ts";

type Operand = [number, number | string];
const local = (offset: number): Operand => [0, offset];
const state = (offset: number): Operand => [1, offset];
const text = (offset: number): Operand => [2, offset];
const to = (label: string): Operand => [3, label];
const value = (number: number): Operand => [4, number];
const result: Operand = [5, 0];
const native = (index: number): Operand => [6, index];

/** Lays out rows two bytes apart. A string is a label for the next row. */
function assemble(...source: (string | [number, ...Operand[]])[]) {
  const labels = new Map<string, number>();
  let offset = 32;
  for (const item of source)
    if (typeof item === "string") labels.set(item, offset);
    else offset += 2;
  offset = 32;
  const rows: StoredRow[] = [];
  for (const item of source) {
    if (typeof item === "string") continue;
    const [operation, ...operands] = item;
    rows.push([
      offset,
      operation,
      false,
      operands.map(([mode, content]) => [
        mode,
        typeof content === "string" ? labels.get(content)! : content,
      ]),
    ]);
    offset += 2;
  }
  return rows;
}
const ENTER: [number, Operand] = [27, value(0)];
const END: [number] = [28];
const code = ({ lines }: ReadableFunction) =>
  lines.map(
    ({ depth, parts }) =>
      "  ".repeat(depth) + parts.map((part) => part.text).join(""),
  );
const read = (rows: StoredRow[], strings = {}, entries = [32]) =>
  readableProgram(rows, strings, entries);

/** Runs the stored and the readable form against the same game answers. */
function checkSame(rows: StoredRow[]) {
  const functions = decompile(rows, [32]);
  for (const { offset } of functions)
    for (let seed = 1; seed <= 40; seed++) {
      const stored = runStored(rows, offset, outside(seed * 7919));
      const readable = runReadable(
        functions,
        offset,
        outside(seed * 7919, 60_000),
      );
      const shared = stored.complete
        ? Infinity
        : Math.min(stored.trace.length, readable.trace.length);
      assert.deepEqual(
        readable.trace.slice(0, shared),
        stored.trace.slice(0, shared),
      );
    }
}

// Arguments are pushed last to first. Conditions fold into their test.
const conditional = assemble(
  ENTER,
  [24, value(0x2000)],
  [24, value(6)],
  [24, value(0x4007)],
  [25, native(5)],
  [16, result, to("else")],
  [24, value(50)],
  [24, value(32)],
  [24, value(0x2003)],
  [25, native(6)],
  [15, to("end")],
  "else",
  [24, value(8)],
  [24, value(40)],
  [24, value(0x2003)],
  [25, native(6)],
  "end",
  END,
);
assert.deepEqual(code(read(conditional)[0]), [
  "if (zone(7).contains(actor(0))) {",
  "  actor(3).setHealth(50)",
  "} else {",
  "  actor(3).action40(8)",
  "}",
]);
checkSame(conditional);
const evidence = read(conditional)[0].lines.flatMap(({ parts }) =>
  parts.flatMap((part) => part.evidence ?? []),
);
assert.deepEqual(evidence, ["decoded", "decoded", "unknown"]);

// A counted loop, a do loop with a break, and an array element.
const loops = assemble(
  ENTER,
  [14, local(-4), value(0)],
  "top",
  [18, local(-8), local(-4), value(3)],
  [16, local(-8), to("after")],
  [24, local(-4)],
  [25, native(7)],
  [30, result, state(16), local(-4)],
  [1, local(-4), local(-4), value(1)],
  [15, to("top")],
  "after",
  [24, value(4)],
  [25, native(7)],
  [22, local(-12), result, value(2)],
  [16, local(-12), to("more")],
  [15, to("done")],
  "more",
  [1, state(4), state(4), value(1)],
  [18, local(-16), state(4), value(9)],
  [17, local(-16), to("after")],
  "done",
  END,
);
assert.deepEqual(code(read(loops)[0]), [
  "local_4 = 0",
  "while (local_4 < 3) {",
  "  state_10[local_4] = random(local_4)",
  "  local_4 = local_4 + 1",
  "}",
  "do {",
  "  if (random(4) == 2) {",
  "    break",
  "  }",
  "  state_4 = state_4 + 1",
  "} while (state_4 < 9)",
]);
checkSame(loops);

// The compiler puts the tests of a switch after its cases.
const choice = assemble(
  ENTER,
  [15, to("tests")],
  "zero",
  [14, state(0), value(1)],
  [15, to("end")],
  "one",
  [14, state(0), value(2)],
  "other",
  [14, state(4), value(3)],
  [15, to("end")],
  [15, to("end")],
  "tests",
  [22, local(-4), state(0), value(0)],
  [17, local(-4), to("zero")],
  [22, local(-8), state(0), value(1)],
  [17, local(-8), to("one")],
  [15, to("other")],
  "end",
  [14, state(8), value(4)],
  END,
);
assert.deepEqual(code(read(choice)[0]), [
  "switch (state_0) {",
  "  case 0:",
  "    state_0 = 1",
  "    break",
  "  case 1:",
  "    state_0 = 2",
  "  default:",
  "    state_4 = 3",
  "    break",
  "}",
  "state_8 = 4",
]);
checkSame(choice);

// Irregular jumps keep a label, so the readable form still runs the same way.
const irregular = assemble(
  ENTER,
  [24, value(2)],
  [25, native(7)],
  [16, result, to("second")],
  "first",
  [1, state(0), state(0), value(1)],
  [15, to("join")],
  "second",
  [1, state(4), state(4), value(1)],
  [24, value(2)],
  [25, native(7)],
  [17, result, to("first")],
  "join",
  END,
);
assert(code(read(irregular)[0]).some((line) => line.includes("goto label_")));
checkSame(irregular);

// A variable that only holds spawned actors is an actor. Its names are inferred.
// Mixed variables keep the numbers.
const kinds = assemble(
  ENTER,
  [24, value(0x2004)],
  [25, native(3)],
  [14, state(0), result],
  [24, value(5)],
  [24, value(20)],
  [24, state(0)],
  [25, native(6)],
  [14, state(8), value(0x2005)],
  [24, state(8)],
  [25, native(3)],
  [14, state(8), result],
  [14, state(4), value(0x2001)],
  [14, state(4), value(0x4001)],
  [24, value(5)],
  [24, value(20)],
  [24, state(4)],
  [25, native(6)],
  [24, value(0x7fffffff)],
  [24, value(10)],
  [24, value(0x7fffffff)],
  [24, value(8)],
  [24, value(0x2004)],
  [25, native(6)],
  [24, value(0x18000)],
  [24, value(58)],
  [24, value(0x2004)],
  [25, native(6)],
  [24, text(3)],
  [25, native(2)],
  [24, value(9)],
  [25, to("inner")],
  END,
  "inner",
  ENTER,
  [24, value(28)],
  [24, value(0x5000)],
  [25, native(5)],
  [22, local(-4), result, local(8)],
  [26, local(-4)],
  END,
);
const [main, inner] = read(kinds, { 3: 'Say "hi"\n' });
assert.deepEqual(code(main), [
  "state_0 = spawnActor(4)",
  "state_0.runBehavior(5)",
  "state_8 = actor(5)",
  "state_8 = spawnActor(state_8)",
  "state_4 = 8193",
  "state_4 = 16385",
  "state_4.action20(5)",
  "actor(4).setPosition(keep, 10, keep)",
  "actor(4).setScale(1.5)",
  'debugText("Say \\"hi\\"\\n")',
  inner.name.replace("arg0", "9"),
]);
assert.equal(main.lines[1].parts.at(-4)?.evidence, "inferred");
assert.deepEqual(main.runs, ["When the event loads"]);
assert.deepEqual(code(inner), ["return currentScene() == arg0"]);
assert(inner.called && !inner.runs.length);
checkSame(kinds);

// Only actors handle action 97 and query 199, so both variables hold actors.
// A number compared with a query is shown the way the query answers.
const used = assemble(
  ENTER,
  [24, value(0x8000)],
  [24, value(97)],
  [24, state(8)],
  [25, native(6)],
  [24, value(2)],
  [24, value(56)],
  [24, state(8)],
  [25, native(6)],
  [24, value(199)],
  [24, state(12)],
  [25, native(5)],
  [1, state(16), result, value(0)],
  [24, value(167)],
  [24, value(0x2000)],
  [25, native(5)],
  [22, state(20), result, value(0xd006)],
  END,
);
const [usedAsActor] = read(used);
assert.deepEqual(code(usedAsActor), [
  "state_8.pressButtons(0x8000)",
  "state_8.setBehavior(2)",
  "state_10 = state_C.hasArrived() + 0",
  "state_14 = actor(0).entrance() == entrance(6)",
]);
assert(
  usedAsActor.lines
    .flatMap(({ parts }) => parts.flatMap((part) => part.evidence ?? []))
    .every((item) => item === "inferred"),
);
checkSame(used);

// A local reused for unrelated values keeps the kind it has at each call, also
// in a counting loop. A function that returns a spawned actor passes its kind on.
const reused = assemble(
  ENTER,
  [14, local(-4), value(0x4005)],
  "top",
  [18, local(-8), local(-4), value(0x4008)],
  [16, local(-8), to("after")],
  [24, value(0)],
  [24, local(-4)],
  [25, native(6)],
  [1, local(-4), local(-4), value(1)],
  [15, to("top")],
  "after",
  [2, local(-4), value(0x3005), state(0)],
  [24, value(1)],
  [24, local(-4)],
  [25, native(6)],
  [25, to("spawn")],
  [14, state(4), result],
  [24, value(5)],
  [24, value(32)],
  [24, state(4)],
  [25, native(6)],
  // What an effect does with an action depends on the effect.
  [24, value(2)],
  [24, value(0xe00b)],
  [25, native(6)],
  [24, value(2)],
  [24, value(0xe01c)],
  [25, native(6)],
  END,
  "spawn",
  ENTER,
  [24, value(0x2009)],
  [25, native(3)],
  [26, result],
  END,
);
const [reuses, spawns] = read(reused);
assert.deepEqual(code(reuses), [
  "local_4 = 16389",
  "while (local_4 < 16392) {",
  "  local_4.enable()",
  "  local_4 = local_4 + 1",
  "}",
  "local_4 = 12293 - state_0",
  "local_4.disable()",
  `state_4 = ${spawns.name}`,
  "state_4.setHealth(5)",
  "effect(11).turnOn()",
  "effect(28).action2()",
]);
checkSame(reused);

// A call that changes state stays ahead of code that reads the state.
const ordered = assemble(
  ENTER,
  [24, value(1)],
  [25, to("change")],
  [1, state(4), state(0), result],
  END,
  "change",
  ENTER,
  [1, state(0), state(0), local(8)],
  [26, state(0)],
  END,
);
assert.deepEqual(code(read(ordered)[0]).slice(1), [
  "state_4 = state_0 + result",
]);
checkSame(ordered);

// Numbers are named from the scenes that load the script. An actor is spawned
// by its ID but used by its position, so 8 and 7 are the same one in scene 1.
const player = { character: null, id: 1 };
const records = new Map(
  (
    [
      { id: "model:01-0139-00", label: "Birdy" },
      { id: "model:01-0005-00", label: "Wasp" },
      { id: "model:03-0002-00", label: "Lever" },
      { id: "trigger:1:0", type: 8 },
      { id: "trigger:2:0", type: 8 },
      { id: "scenery:1:0", selector: 0, model: "04-0001-00" },
      { id: "scenery:1:1", selector: 9, model: "04-0001-01" },
      { id: "placement:1:0", selector: 9, model: "03-0002-00" },
      { id: "placement:1:1", selector: 6, model: "03-0002-00" },
      { id: "program:4", title: "Open the door" },
      { id: "program:5" },
    ] as Partial<Asset>[]
  ).map((row) => [row.id!, row as Asset]),
);
const actors = [
  [],
  [player, player, { character: 139, id: 8 }, { character: 255, id: 0 }],
  [player, player, { character: 5, id: 3 }, { character: 77, id: 8 }],
].map((list) =>
  list.map((actor) => ({
    ...actor,
    body: actor.character,
    scale: [1, 1] as [number, number],
    modelOffsetY: 0,
    fadesOnDeath: false,
    attachmentSet: 0,
  })),
);
const nameIn = (...scenes: number[]) =>
  referenceNames({ records, actors }, {
    kind: "program",
    scenes,
  } as Asset);
const ACTORS = 0x2000,
  OBJECTS = 0x3000,
  ZONES = 0x4000,
  EVENTS = 0x5000;
const remove = (reference: number): [number, ...Operand[]][] => [
  [24, value(reference)],
  [25, native(4)],
];
const naming = assemble(
  ENTER,
  [24, value(ACTORS + 8)],
  [25, native(3)],
  ...[
    ACTORS,
    ACTORS + 1,
    ACTORS + 2,
    ACTORS + 3,
    ACTORS + 9,
    OBJECTS + 9,
    OBJECTS + 6,
    ZONES,
    EVENTS + 4,
    EVENTS + 5,
  ].flatMap(remove),
  END,
);
const noted = (...scenes: number[]) =>
  readableProgram(naming, {}, [32], nameIn(...scenes))[0];
/** Only the notes, so that this does not depend on how calls are named. */
const notes = (item: ReadableFunction) =>
  item.lines.map(({ parts }) =>
    parts.flatMap((part) => (part.note ? [part.text] : [])).join(""),
  );
assert.deepEqual(notes(noted(1)), [
  " /* Birdy */",
  " /* player */",
  " /* player 2 */",
  " /* Birdy */",
  " /* no model */",
  "",
  " /* 04-0001-01 */",
  " /* Lever */",
  " /* exit */",
  " /* Open the door */",
  "",
]);
// Two scenes can disagree. A zone they both have is no longer one record.
const both = noted(1, 2);
assert.deepEqual(notes(both).slice(0, 5), [
  " /* Birdy or character 77 */",
  " /* player */",
  " /* player 2 */",
  " /* Birdy or Wasp */",
  " /* no model or character 77 */",
]);
const link = (item: ReadableFunction, line: number) =>
  item.lines[line].parts.find((part) => part.asset)?.asset;
assert.equal(link(noted(1), 0), "model:01-0139-00");
assert.equal(link(noted(1), 7), "placement:1:1");
assert.equal(link(noted(1), 8), "trigger:1:0");
assert.equal(link(both, 8), undefined);
// An actor leads to the character in the scene. Scenes that hold different
// ones still agree on the model.
{
  const placed = new Map(records);
  for (const id of ["character:1:2", "character:1:3", "character:3:2"])
    placed.set(id, { id } as Asset);
  const names = (...scenes: number[]) =>
    referenceNames({ records: placed, actors: [...actors, actors[1]] }, {
      kind: "program",
      scenes,
    } as Asset);
  const first = (scenes: number[], index: number, spawning?: boolean) =>
    names(...scenes)(ACTOR, index, spawning)[0].asset;
  assert.equal(first([1], 2), "character:1:2");
  assert.equal(first([1], 8, true), "character:1:2");
  assert.equal(first([1], 3), "character:1:3", "No model still has a place");
  assert.equal(first([1], 0), undefined);
  assert.equal(first([1, 3], 2), "model:01-0139-00");
}
assert.equal(link(noted(1), 9), "program:4");
// Notes only add to the text. Without a scene there is nothing to add.
assert.deepEqual(notes(noted()).filter(Boolean), [" /* Open the door */"]);
assert.deepEqual(
  noted(1).lines.map(({ parts }) =>
    parts.flatMap((part) => (part.note ? [] : [part.text])).join(""),
  ),
  read(naming)[0].lines.map(({ parts }) =>
    parts.map((part) => part.text).join(""),
  ),
);

// A call can play the cutscene of another scene, and some have no words.
{
  const scripts = new Map(
    (
      [
        { id: "script:1:2", texts: ["here"] },
        { id: "script:2:2", texts: [] },
        { id: "script:7:2", texts: ["there"] },
        { id: "script:37:2", texts: [] },
      ] as unknown as Asset[]
    ).map((row) => [row.id, row]),
  );
  const played = (
    scenes: number[],
    ...numbers: number[]
  ): (string | number | null | undefined)[] => {
    const rows = assemble(
        ENTER,
        ...numbers
          .toReversed()
          .map((item): [number, Operand] => [24, value(item)]),
        [25, native(6)],
        END,
      ),
      [{ lines }] = readableProgram(
        rows,
        {},
        [32],
        referenceNames({ records: scripts, actors: [] }, {
          kind: "program",
          scenes,
        } as Asset),
      ),
      { parts } = lines[0];
    return parts.flatMap<string | number | null | undefined>(
      ({ note, text, asset, edit }) =>
        note && !/^ ?[/*]/.test(text)
          ? [text, asset]
          : edit?.scene === undefined
            ? []
            : [edit.scene],
    );
  };
  const CALLED = 0x1002,
    here = ['"here"', "script:1:2"],
    there = ['"there"', "script:7:2"],
    silent = (scene: number) => ["no words", `script:${scene}:2`];
  assert.deepEqual(played([1], CALLED, 1), here);
  assert.deepEqual(played([1], CALLED, 1, 7), [7, ...there]);
  // An actor to play it for, not a scene.
  assert.deepEqual(played([1], CALLED, 1, ACTORS), here);
  assert.deepEqual(played([1], CALLED, 3, 1, 2, 7), [7, ...there]);
  assert.deepEqual(played([1], CALLED, 5), [37, ...silent(37)]);
  assert.deepEqual(played([2], CALLED, 1), silent(2));
  // Two scenes without words still have different cutscenes.
  const [first, record, second] = played([2, 37], CALLED, 1);
  assert.match(String(first), /^no words in /);
  assert.equal(record, "script:2:2");
  assert.notEqual(second, first);
}

// A plain number is named by what it is used for. A behavior is one that the
// actor's own character has, so it follows a variable to where it was spawned.
const TABLE = "behaviors";
for (const row of [
  { id: "behavior:139", file: TABLE },
  { id: "model:09-0021-00", label: "09-0021-00" },
  { id: "model:09-0065-00", label: "Revolver" },
  { id: "script:1:3", scene: 1, texts: ["oh no !\xbdit's  gonna be\n one"] },
  { id: "sequence:4", label: "Sequence 4 · WaspChase" },
  { id: "sequence:5", label: "Sequence 5 · Unknown" },
  {
    id: "route:birdy",
    kind: "route",
    model: "01-0139-00",
    table: 139,
    logical: 4,
    key: "none",
  },
] as Partial<Asset>[])
  records.set(row.id!, row as Asset);
const script = { kind: "program", scenes: [1] } as Asset;
const behaviors = await loadBehaviors({ records, actors }, script, async () =>
  new TextEncoder().encode(
    JSON.stringify([
      [0, 1, [200, 0, 0, 0], [1]],
      [5, 7, [200, 0, 8, 4], [3]],
      [10, 98, [1, 0, 0, 0], [4, 5]],
      [15, 102, [200, 0, 20, 1], [4]],
      [20, 1, [200, 0, 0, 4], [5]],
      [25, 7, [200, 0, 0, 4], [6]],
      [30, 72, [0, 0, 0, 0], [7]],
    ]),
  ),
);
assert.deepEqual(
  [...behaviors.get(139)!],
  [
    [1, "awake"],
    [3, "chase"],
    [4, "follow a path"],
    [5, "stay, animation 4"],
    [6, "face a target"],
    [7, ""],
  ],
);
const values = valueNames({ records, actors }, script, behaviors);
const act = (
  subject: Operand,
  action: number,
  ...args: number[]
): [number, ...Operand[]][] => [
  ...[...args].reverse().map((n): [number, Operand] => [24, value(n)]),
  [24, value(action)],
  [24, subject],
  [25, native(6)],
];
const acting = assemble(
  ENTER,
  [24, value(ACTORS + 8)],
  [25, native(3)],
  [14, state(0), result],
  ...act(state(0), 20, 3),
  ...act(state(0), 56, 9),
  ...act(state(4), 56, 3),
  ...act(value(ACTORS), 36, 2),
  ...act(value(ACTORS), 29, 1),
  ...act(value(ACTORS), 75, 22),
  ...act(value(ACTORS), 75, 13),
  ...act(value(ACTORS), 108, 59),
  ...act(value(ACTORS), 128, 5, 1, 50),
  ...act(value(0x1003), 1),
  ...act(value(0xa004), 1),
  ...act(value(0xa005), 1),
  END,
);
const [named] = readableProgram(acting, {}, [32], nameIn(1), values);
const nameNotes = notes(named)
  .slice(1)
  .map((text) => text.replace(" /* player */", ""));
assert.deepEqual(nameNotes, [
  " /* chase */",
  "",
  "",
  " /* hung over */",
  " /* on */",
  " /* Revolver */",
  "",
  " /* shotgun */",
  " /* Wasp */",
  ' /* "oh no! it\'s gonna be one" */',
  " /* WaspChase */",
  "",
]);
const edits = named.lines.flatMap(({ parts }) =>
  parts.flatMap(({ edit }) => (edit?.form === "behavior" ? [edit] : [])),
);
// Only the character's own behaviors can take the place of one it has.
assert.deepEqual(
  edits.map(({ form, value, actors }) =>
    values.choices(form, value, actors).map((choice) => choice.value),
  ),
  [[1, 3, 4, 5, 6, 7], [1, 3, 4, 5, 6, 7], []],
);
assert.deepEqual(values.behaviorOwners(3, edits[0].actors), ["Birdy"]);
assert.deepEqual(values.choices("drunk", 2), [
  { value: 0, text: "sober" },
  { value: 1, text: "drunk" },
  { value: 2, text: "hung over" },
]);

// The command list names operations and picks a handler by reference class.
const file = async () =>
  new TextEncoder().encode(JSON.stringify([conditional, {}]));
const list = await commands(
  { kind: "program", id: "program:1", file: "sample" },
  file,
);
assert.equal(list.at(-1)!.meaning, "Return");
assert.deepEqual(
  list.flatMap((row) => (row.op === 25 ? [row.handler] : [])),
  ["150A04D8", "15097A8C", "15097A8C"],
);

assert.throws(
  () =>
    decompile(
      [
        [32, 27, false, [[4, 0]]],
        [34, 31, false, []],
      ],
      [32],
    ),
  /Unknown operation 31/,
);
assert.throws(
  () => decompile(assemble(ENTER, [15, value(900)], END), [32]),
  /leaves its function/,
);
console.log("Readable event programs run like their stored commands");
