import {
  endsPace,
  holdsAtEnd,
  isOwnMark,
  keepsRomPace,
  playsOf,
  romPace,
  storedPlays,
  type Play,
} from "./animationMarks.ts";
import { trackKind } from "./cutscene.ts";
import { LAST_TICK } from "./cutsceneEdit.ts";
import type { EventPlace, Movable, Opened, OwnEvent } from "./cutsceneTimes.ts";

export const runKinds = ["fit", "repeat", "once", "still"] as const;
/**
 * One run until the next animation, run after run, one run that then holds its
 * last pose, or only the first pose.
 */
export type RunKind = (typeof runKinds)[number];
export interface AnimationRun {
  how: RunKind;
  /** From the start of a run to its end. */
  ticks: number;
}
/** An animation of a character, from when a cutscene starts it. */
export interface AnimationTime extends EventPlace, Movable {
  id: string;
  animation: number;
  /** The one in the ROM. Null if the project adds it. */
  originalAnimation: number | null;
  /** When the next one starts, or the cutscene ends. */
  until: number;
  /** The longest that a run can take, up to when the next one starts. */
  room: number;
  run: AnimationRun;
  /** What the ROM has, if the project changes how it runs. */
  originalRun: AnimationRun | null;
}
/** An animation of the ROM that the project does not have. */
export interface RemovedAnimation {
  id: string;
  track: number;
  animation: number;
  time: number;
  /** Why it cannot go back now, or null if it can. */
  problem: string | null;
}

/** How long an animation is, in ticks at normal speed. */
export type LengthOf = (animation: number) => number;
/** How long a run of another animation takes at the same speed. */
export const scaleTicks = (ticks: number, length: number, other: number) =>
  Math.min(LAST_TICK, Math.max(1, Math.round((ticks * other) / length)));

/** Whether an animation shows its first pose and never moves. */
export const isStill = ({ record }: Pick<OwnEvent, "record">) =>
  record[4] !== 0;

export function runOf(
  { start, ends: [mark] }: Play<Pick<OwnEvent, "record" | "time">>,
  /** When the next one starts, which can be after the end. */
  next: number,
): AnimationRun {
  const ticks = (mark?.time ?? next) - start.time;
  if (isStill(start)) return { how: "still", ticks };
  if (!mark) return { how: "fit", ticks };
  return { how: holdsAtEnd(mark) ? "once" : "repeat", ticks };
}

/**
 * The last animation of the ROM, if it would keep its speed at another length
 * of the cutscene but the project fits it to the end.
 */
export function withoutPace(opened: Opened, track: number) {
  const pace = romPace(opened, track),
    plays = pace ? playsOf(opened.events[track] ?? []) : [],
    i = plays.findIndex(({ start }) => start.stored === pace?.start),
    following = plays[i + 1]?.start as OwnEvent | undefined;
  return pace &&
    i >= 0 &&
    !plays[i].ends.length &&
    !endsPace(following, plays[i].start, pace, opened)
    ? plays[i]
    : undefined;
}

/** What the ROM has, if the project changes how an animation runs. */
function changedRun(
  opened: Opened,
  track: number,
  play: Play,
  next: number,
): AnimationRun | null {
  const { start, ends } = play,
    pace = romPace(opened, track),
    own = storedPlays(opened.originals[track] ?? []).find(
      (one) => one.start === start.stored,
    );
  if (!own) return null;
  if (pace && withoutPace(opened, track)?.start === start)
    return { how: "once", ticks: pace.ticks };
  const isSame =
    isStill(start) === isStill(own.start) &&
    (own.ends.length
      ? !!ends[0]?.stored
      : ends.every(
          (mark) => !isOwnMark(mark) || keepsRomPace(mark, play, pace),
        ));
  if (isSame) return null;
  return pace && start.stored === pace.start
    ? { how: "once", ticks: pace.ticks }
    : runOf(own, own.start.time + next - start.time);
}

/** What the characters of a cutscene do, and what the project took away. */
export function findAnimations(
  opened: Opened,
  idOf: (track: number, event: OwnEvent) => string,
) {
  const { lists, events, originals, start, end, storedEnd } = opened,
    animations: AnimationTime[] = [],
    removedAnimations: RemovedAnimation[] = [];
  events.forEach((own, track) => {
    if (lists.bindings[track]?.[0] !== trackKind.actor) return;
    const stored = originals[track] ?? [],
      plays = playsOf(own);
    plays.forEach((play, i) => {
      const { time, record, position, stored } = play.start,
        original = stored?.at(end) ?? time,
        following = plays[i + 1]?.start as OwnEvent | undefined,
        next = following?.time ?? Math.max(time, end),
        // One that a sooner end left behind can go back past what is there.
        before = plays
          .slice(0, i)
          .findLast(({ start }) => start.stored?.time !== storedEnd),
        soonest = (before?.start.time ?? -Infinity) + 1,
        until = Math.max(time, Math.min(next, end)),
        change = {
          id: idOf(track, play.start),
          track,
          position,
          time,
          original,
          min: Math.min(
            time,
            Math.max(start, soonest),
            // The ROM has some that start before the cutscene does.
            Math.max(original, soonest),
          ),
          max: Math.max(time, Math.min(next, end) - 1),
          animation: record[2],
          originalAnimation: stored?.record[2] ?? null,
          until,
          room: Math.max(1, (following?.time ?? LAST_TICK) - time),
          run: runOf(play, next),
          originalRun: changedRun(opened, track, play, next),
        };
      // What the ROM starts at the end is for the time after the cutscene.
      if (time < end || isAnimationChanged(change)) animations.push(change);
    });
    const there = new Set(plays.map(({ start }) => start.stored));
    for (const { start: one } of storedPlays(stored)) {
      if (there.has(one) || one.time === storedEnd) continue;
      const time = one.at(end);
      removedAnimations.push({
        id: `${track}:${one.order}`,
        track,
        animation: one.record[2],
        time,
        // A few of the ROM start after its end.
        problem:
          time >= end && time <= storedEnd
            ? "The cutscene ends before that. Make it longer first"
            : // Those of the ROM keep their order.
              plays.every(({ start: { stored: other, time: at } }) =>
                  !other || other.time === storedEnd
                    ? at !== time
                    : other.order < one.order
                      ? at < time
                      : at > time,
                )
              ? null
              : "Another animation is there now. Move that first",
      });
    }
  });
  return { animations, removedAnimations };
}
export const isAnimationNew = ({
  originalAnimation,
}: Pick<AnimationTime, "originalAnimation">) => originalAnimation === null;
/** Whether the project adds or changes it. */
export const isAnimationChanged = ({
  time,
  original,
  animation,
  originalAnimation,
  originalRun,
}: AnimationTime) =>
  time !== original || animation !== originalAnimation || originalRun !== null;

/** The game plays none that are stored before the first tick. */
export const isNeverPlayed = ({ time }: Pick<AnimationTime, "time">) =>
  time < 0;

/** Why no animation can start at a time, or null if one can. */
export function newAnimationProblem(
  {
    animations,
    start,
    length,
  }: { animations: AnimationTime[]; start: number; length: number },
  track: number,
  time: number,
) {
  if (time >= length) return "An animation has to start before the end";
  if (time < start) return "An animation cannot start before the cutscene";
  return animations.some((one) => one.track === track && one.time === time)
    ? "An animation starts at this time already"
    : null;
}
