import type { AttachedPart, Motion } from "../types.ts";
import {
  command,
  eventKind,
  ticksPerSecond,
  type Cutscene,
} from "./cutscene.ts";
import type { ActorState, CastMember, MotionFrame } from "./cutsceneActors.ts";
import { inOrder, type Face } from "./cutsceneFaces.ts";
// The switch of attachment_select_animation (15032A90), which picks the
// animation of a part by the one that its actor plays.
import storedRules from "./partClips.json" with { type: "json" };

interface ClipRule {
  /** The actors and parts it is for. Without them it is for all. */
  bodies?: number[];
  models?: number[];
  joint?: number;
  /** The set and joint of another part to be on. */
  on?: number[];
  /** The animations of the actor that each of the part's own goes with. */
  clips?: Partial<Record<string, number[]>>;
  /** For any other: null removes the part, and none keeps what it plays. */
  usual?: number | null;
  /** The animations of the actor that move the part to another joint. */
  joints?: Partial<Record<string, number[]>>;
}
const rules: ClipRule[] = storedRules;

const partKind = { actor: 0, still: 1, moving: 2 };
/** What the game does with a part each frame. The rest do not matter here. */
const updater = { byAnimation: 5, once: 6, inStep: 9 };
const attachAction = { add: 0, remove: 1 };
/** The joints of an actor that a part takes the place of (attachment_apply_actor_effects). */
const replacedJoints: Partial<Record<number, number[]>> = {
  94: [13, 14],
  133: [13, 14],
  143: [9, 10, 11],
  144: [4, 5, 6],
};
const FRAMES_PER_TICK = 30 / ticksPerSecond;

/** One part from the tick that adds it to the tick that removes it. */
export interface WornPart {
  set: number;
  model: number;
  joint: number;
  updater: number;
  /** Whether it has animations. */
  moves: boolean;
  on: { set: number; joint: number } | null;
  from: number;
  to: number;
}
export interface PartState {
  joint: number;
  on: { set: number; joint: number } | null;
  /** Null for a part that does not move. */
  motion: MotionFrame | null;
  old: (MotionFrame & { weight: number }) | null;
}

export const partModel = (model: number) =>
  `09-${String(model).padStart(4, "0")}-00`;

/** The part that is worn at a time, of all the times that it is. */
export const wornAt = (worn: WornPart[], time: number) =>
  worn.find(({ from, to }) => from <= time && time < to);

/** The joints of a body that do not show while it wears these. */
export const hiddenJoints = (worn: WornPart[]) =>
  worn.flatMap(({ model }) => replacedJoints[model] ?? []);

const findRule = (body: number | null, { model, updater: how }: WornPart) =>
  how === updater.byAnimation
    ? rules.find(
        ({ bodies, models }) =>
          (!bodies || bodies.includes(body!)) &&
          (!models || models.includes(model)),
      )
    : undefined;
const keyOf = (
  groups: Partial<Record<string, number[]>> = {},
  animation: number,
) => {
  const found = Object.entries(groups).find(([, animations]) =>
    animations?.includes(animation),
  );
  return found && Number(found[0]);
};
/** Undefined keeps what the part plays and null removes it. */
const pickClip = (rule: ClipRule | undefined, animation: number) =>
  keyOf(rule?.clips, animation) ?? rule?.usual;

/** When sets come and go, in the order that the game sees to them. */
function setChanges(
  { actor, events, takes }: CastMember,
  face: Face | null,
  motions: Record<number, Motion>,
  { start, length, events: all }: Cutscene,
) {
  const changes: { time: number; set: number; adds: boolean }[] = [],
    // The events of an animation do nothing until the cutscene lets them.
    hasEvents = (time: number) =>
      all.findLast(
        (event) =>
          event.time <= time &&
          event.kind === eventKind.command &&
          event.value === command.animationEvents,
      )?.arguments[0] === 0;
  if (actor.attachmentSet)
    changes.push({ time: start, set: actor.attachmentSet, adds: true });
  for (const { time, kind, value, arguments: args } of inOrder(events))
    if (
      kind === eventKind.attach &&
      (args[0] === attachAction.add || args[0] === attachAction.remove)
    )
      changes.push({
        time: Math.max(time, start),
        // The numbers of sets start at 1 and those of events at 0.
        set: value + 1,
        adds: args[0] === attachAction.add,
      });
  let worn = 0;
  for (const { time, set } of face?.parts ?? []) {
    if (worn) changes.push({ time, set: worn, adds: false });
    if (set) changes.push({ time, set, adds: true });
    worn = set;
  }
  for (const [index, take] of takes.entries()) {
    const until = takes[index + 1]?.from ?? length,
      [, , , , parts = []] = motions[take.animation] ?? [];
    if (!take.speed) continue;
    for (const [frame, set, adds] of parts) {
      const time = take.from + (frame - take.frame) / take.speed;
      if (frame >= take.frame && time < until && hasEvents(time))
        changes.push({ time, set, adds });
    }
  }
  return changes.sort((a, b) => a.time - b.time);
}

/** Every part that an actor wears or holds during a cutscene. */
export function readParts(
  member: CastMember,
  face: Face | null,
  {
    attachments,
    motions,
    partMotions,
  }: {
    attachments: Record<number, AttachedPart[]>;
    motions: Record<number, Record<number, Motion>>;
    partMotions: Record<number, (number | null)[]>;
  },
  cutscene: Cutscene,
) {
  const { body } = member.actor,
    worn: WornPart[] = [];
  /** Some parts go by themselves, once their actor or they have finished. */
  function lastsUntil(part: WornPart, during: number[]) {
    const rule = findRule(body, part),
      goesOn = (animation: number) =>
        (!during.length || during.includes(animation)) &&
        pickClip(rule, animation) !== null,
      current = member.takes.findLast(({ from }) => from <= part.from);
    if (current && !goesOn(current.animation)) return part.from;
    const other = member.takes.find(
        ({ from, animation }) => from > part.from && !goesOn(animation),
      ),
      played =
        part.updater === updater.once
          ? part.from +
            ((partMotions[part.model]?.[0] ?? 1) - 1) / FRAMES_PER_TICK
          : Infinity;
    return Math.min(other?.from ?? Infinity, played);
  }
  const changes = setChanges(member, face, motions[body ?? -1] ?? {}, cutscene);
  for (const { time, set, adds } of changes) {
    if (!adds) {
      for (const part of worn)
        if (part.set === set) part.to = Math.min(part.to, time);
      continue;
    }
    for (const [kind, model, how, joint, onSet, onJoint, during] of attachments[
      set
    ] ?? []) {
      const isWorn = worn.some(
        (part) => part.set === set && part.model === model && part.to > time,
      );
      if (kind === partKind.actor || isWorn) continue;
      const part: WornPart = {
        set,
        model,
        joint,
        updater: how,
        moves: kind === partKind.moving,
        on: onSet ? { set: onSet, joint: onJoint } : null,
        from: time,
        to: Infinity,
      };
      part.to = lastsUntil(part, during);
      worn.push(part);
    }
  }
  return worn.filter(({ from, to }) => to > from);
}

/** The animations of its own that a part plays. */
export function partClips(
  { actor, takes }: CastMember,
  part: WornPart,
): number[] {
  if (!part.moves) return [];
  const rule = findRule(actor.body, part);
  return [
    ...new Set([
      0,
      ...takes.flatMap(({ animation }) => pickClip(rule, animation) ?? []),
    ]),
  ];
}

/** How a part is held and posed while its actor is in a state. */
export function partAt(
  { actor, takes }: CastMember,
  part: WornPart,
  lengths: (number | null)[] = [],
  { motion, old }: ActorState,
  time: number,
): PartState {
  const rule = findRule(actor.body, part),
    { animation } = motion,
    joint = keyOf(rule?.joints, animation),
    state = {
      joint: joint ?? rule?.joint ?? part.joint,
      on:
        rule?.on && joint === undefined
          ? { set: rule.on[0], joint: rule.on[1] }
          : part.on,
    },
    inStep = (clip: number, frame: number): MotionFrame => ({
      animation: clip,
      frame: Math.min(frame, Math.max(0, (lengths[clip] ?? 1) - 1)),
    });
  if (!part.moves) return { ...state, motion: null, old: null };
  if (part.updater === updater.byAnimation) {
    // An animation without a pose of its own keeps the one before.
    const picked = takes
        .filter(({ from }) => from <= time)
        .map((take) => pickClip(rule, take.animation))
        .findLast((clip) => clip != null),
      clip = pickClip(rule, animation) ?? picked ?? 0;
    return {
      ...state,
      motion: inStep(clip, motion.frame),
      old: old && {
        ...inStep(pickClip(rule, old.animation) ?? clip, old.frame),
        weight: old.weight,
      },
    };
  }
  const played = Math.max(0, time - part.from) * FRAMES_PER_TICK,
    length = lengths[0] ?? 1;
  if (part.updater === updater.once || part.updater === updater.inStep)
    return {
      ...state,
      motion: inStep(0, part.updater === updater.once ? played : motion.frame),
      old: null,
    };
  return {
    ...state,
    motion: { animation: 0, frame: played % length },
    old: null,
  };
}
