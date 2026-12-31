import type { Asset, Catalog } from "../types.ts";
import {
  decompile,
  type EventFunction,
  type Expression,
  type Statement,
} from "../scripts/decompileEvents.ts";
import { SCENE_OBJECT } from "../scripts/gameCalls.ts";
import {
  objectSwitches,
  trackKind,
  trackOf,
  type Cutscene,
} from "./cutscene.ts";
import { objectAt, objectRecord } from "./cutsceneActors.ts";
import type { Vector } from "./cutscenePath.ts";

/** What the game changed about an object before a cutscene starts. */
export interface ObjectChange {
  shown?: boolean;
  /** An axis that is null stays where it is stored. */
  position?: (number | null)[];
  rotation?: (number | null)[];
  scale?: (number | null)[];
}
/** By the selector of the object. */
export type ObjectChanges = Map<number, ObjectChange>;

/** Entry points of an event program, by their number in its header. */
const entry = { start: 1, alreadyComplete: 4 };
const COMMAND = 6;
const objectCommand = {
  enable: 0,
  disable: 1,
  setPosition: 2,
  setRotation: 16,
};
/** An argument that leaves its axis alone. */
const KEEP = 0x7fffffff;

export const applyChange = (stored: number[], change?: (number | null)[]) =>
  stored.map((value, axis) => change?.[axis] ?? value) as Vector;

/** The event programs that can play a scene script. */
export function callersOf(
  records: Catalog["records"],
  { scene, native }: Pick<Asset, "scene" | "native">,
) {
  return [...records.values()].filter(
    (row) =>
      row.kind === "program" &&
      row.scriptRequests?.some(
        ([, slot, of]) =>
          slot === native &&
          (of == null ? row.scenes.includes(scene) : of === scene),
      ),
  );
}
/** The one cutscene that this one follows by itself. */
export function scriptBefore(
  records: Catalog["records"],
  { scene, native }: Pick<Asset, "scene" | "native">,
) {
  const before = [...records.values()].filter(
    (row) =>
      row.kind === "script" && row.scene === scene && row.next === native,
  );
  return before.length === 1 ? before[0] : undefined;
}

/** The events that must be complete before any of these start, in order. */
export function eventsBefore(
  records: Catalog["records"],
  events: number[],
): number[] {
  const all = events.map((event) => {
    const done = new Set<number>();
    const complete = (id: number, open: number[]) => {
      if (done.has(id) || open.includes(id)) return;
      const { needs = [], completes = [] } = records.get("program:" + id) ?? {};
      for (const need of needs) complete(need, [...open, id]);
      done.add(id);
      for (const other of completes) complete(other, open);
    };
    for (const need of records.get("program:" + event)?.needs ?? [])
      complete(need, []);
    return done;
  });
  const [first, ...rest] = all;
  return [...(first ?? [])].filter((id) => rest.every((done) => done.has(id)));
}

const number = (value: Expression | undefined) =>
  value?.kind === "number" ? value.value : null;

/** Whether what follows a statement might not run. */
function interrupts(statement: Statement): boolean {
  switch (statement.kind) {
    case "if":
      return [...statement.body, ...statement.otherwise].some(interrupts);
    case "loop":
      return statement.body.some(interrupts);
    case "switch":
      return statement.cases.some(({ body }) => body.some(interrupts));
    case "return":
    case "goto":
      return true;
    default:
      return false;
  }
}

/**
 * Follows the commands that always run. Those after the one that plays a
 * cutscene run before its first picture too, as playing it does not wait.
 */
function applyCommands(
  changes: ObjectChanges,
  functions: EventFunction[],
  offset: number,
) {
  const { body } = functions.find((one) => one.offset === offset)!;
  for (const statement of body) {
    if (interrupts(statement)) return;
    if (statement.kind !== "call" || statement.call.native !== COMMAND)
      continue;
    const [target, command, ...rest] = statement.call.args.map(number);
    if (target == null || target >>> 12 !== SCENE_OBJECT) continue;
    const selector = target & 0xfff,
      change = { ...changes.get(selector) },
      axes = (before: (number | null)[] = [null, null, null]) =>
        before.map((value, axis) =>
          rest[axis] == null || rest[axis] === KEEP ? value : rest[axis],
        );
    if (command === objectCommand.enable) change.shown = true;
    else if (command === objectCommand.disable) change.shown = false;
    else if (command === objectCommand.setPosition)
      change.position = axes(change.position);
    else if (command === objectCommand.setRotation)
      change.rotation = axes(change.rotation);
    else continue;
    changes.set(selector, change);
  }
}

/** What a cutscene leaves changed for the one that follows it. */
function applyCutscene(
  changes: ObjectChanges,
  cutscene: Cutscene,
  rows: Asset[],
) {
  const { tracks, length } = cutscene,
    moved = new Set(
      tracks
        .filter(({ kind, points }) => kind === trackKind.prop && points.length)
        .map(({ subject }) => subject),
    ),
    isHidden = (selector: number) =>
      changes.get(selector)?.shown === false ||
      (changes.get(selector)?.shown === undefined &&
        objectRecord(rows, selector)?.initialState === 1),
    // The game shows these to move them, and hides them again at the end.
    hidden = [...moved].filter(isHidden);
  for (const [selector, shown] of objectSwitches(cutscene, length))
    changes.set(selector, { ...changes.get(selector), shown });
  for (const selector of hidden)
    changes.set(selector, { ...changes.get(selector), shown: false });
  for (const selector of moved) {
    const row = objectRecord(rows, selector),
      track = trackOf(cutscene, trackKind.prop, selector),
      end = row && track && objectAt(track, row, length);
    if (end) changes.set(selector, { ...changes.get(selector), ...end });
  }
}

/**
 * How the game leaves the objects of a scene before a cutscene: what the
 * events that have to be complete change when the scene loads, what the event
 * that plays the cutscene changes as it starts, and what the cutscene that
 * leads to it moves, hides or shows. Changes with a condition are left out.
 */
export async function changesBefore(
  catalog: Pick<Catalog, "records" | "program">,
  script: Asset,
  read: (script: Asset) => Promise<Cutscene>,
  followed: string[] = [],
): Promise<ObjectChanges> {
  const { records, program } = catalog,
    { scene } = script,
    runsHere = (row: Asset | undefined) =>
      row?.kind === "program" && row.scenes.includes(scene),
    callers = callersOf(records, script),
    changes: ObjectChanges = new Map();
  if (!callers.length) {
    const one = scriptBefore(records, script);
    if (!one || followed.includes(one.id)) return changes;
    const left = await changesBefore(catalog, one, read, [
      ...followed,
      script.id,
    ]);
    applyCutscene(
      left,
      await read(one),
      [...records.values()].filter((row) => row.scene === scene),
    );
    return left;
  }
  const functionsOf = async (row: Asset) =>
    decompile((await program(row.id)).rows, row.entrypoints);
  for (const id of eventsBefore(
    records,
    callers.map((row) => row.native),
  )) {
    const row = records.get("program:" + id);
    if (row && runsHere(row))
      applyCommands(
        changes,
        await functionsOf(row),
        row.entrypoints[entry.alreadyComplete],
      );
  }
  // One that starts in another scene has nothing here to change.
  if (callers.length === 1 && runsHere(callers[0]))
    applyCommands(
      changes,
      await functionsOf(callers[0]),
      callers[0].entrypoints[entry.start],
    );
  return changes;
}
