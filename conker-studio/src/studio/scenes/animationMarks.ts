// How a script stores when a character starts each animation, and when a run of
// it ends (1502460C, 15029BB8). The game fits a run into the time until the next
// animation event of the track. That can be a mark, which only ends a run.
import type { CutsceneRecord } from "../types.ts";
import { eventKind } from "./cutscene.ts";
import { LAST_TICK } from "./cutsceneEdit.ts";
import type { Opened, OwnEvent, StoredEvent } from "./cutsceneTimes.ts";

export interface Play<Event = OwnEvent> {
  start: Event;
  /** The marks that end its run. The game reads only the first one. */
  ends: Event[];
}
type WithRecord = { record: CutsceneRecord };

export const isAnimation = ({ record: [kind] }: WithRecord) =>
  kind === eventKind.animation;
export const isStart = ({ record }: WithRecord) => record[3] === 0;
/** Holds the last pose after its run. The others start again. */
export const holdsAtEnd = ({ record: [, , , a, b] }: WithRecord) =>
  a === 1 && b === 1;
/** The mark that keeps the speed of an animation at another length. */
export const endOfAnimation = (animation: number): CutsceneRecord => [
  eventKind.animation,
  0,
  animation,
  1,
  1,
  0,
];
/**
 * A mark of the project. The game does not read the last number, so it has how
 * long the run should take, below 0. The next animation can end it sooner, and
 * the run is as long again once there is room.
 */
export const ownMark = (
  animation: number,
  isHeld: boolean,
  ticks: number,
): CutsceneRecord => [eventKind.animation, 0, animation, 1, +isHeld, -ticks];
export const isOwnMark = ({ record }: WithRecord) =>
  !isStart({ record }) && record[5] < 0;
/**
 * The game blends with a number below 0 at the end as it does with 0. So one
 * that the project adds has a number there, from -1 down. One of the ROM can
 * have its place among those of its track, from here down.
 */
const FIRST_NAME = -10000;
export const isNewStart = ({ record }: WithRecord) =>
  isStart({ record }) && record[5] < 0 && record[5] > FIRST_NAME;
const nameOf = ({ record }: WithRecord) =>
  record[5] <= FIRST_NAME ? FIRST_NAME - record[5] : null;
/** Names one that would be taken for another, if it has room for that. */
export function nameAnimations(
  events: OwnEvent[],
  /** Finds what each one is once it is saved, in the same order. */
  read: () => (StoredEvent | undefined)[],
  stored: StoredEvent[],
) {
  const starts = playsOf(events).map(({ start }) => start),
    originals = storedPlays(stored).map(({ start }) => start);
  const rename = (event: OwnEvent, name: number) =>
    (event.record = event.record.with(5, name) as CutsceneRecord);
  for (const event of starts)
    if (event.stored) rename(event, event.stored.record[5]);
  for (const _ of starts) {
    const found = read(),
      mistaken = starts.filter(
        ({ stored, record }, i) =>
          stored && stored !== found[i] && record[5] === 0,
      );
    if (!mistaken.length) return;
    for (const event of mistaken)
      rename(event, FIRST_NAME - originals.indexOf(event.stored!));
  }
}

/** The animations of a track of the ROM. */
export function storedPlays(stored: StoredEvent[]) {
  const plays: Play<StoredEvent>[] = [];
  for (const event of stored.filter(isAnimation))
    if (isStart(event)) plays.push({ start: event, ends: [] });
    else plays.at(-1)?.ends.push(event);
  return plays;
}
/**
 * The animation of the ROM that lasts until the end. With another length of
 * the cutscene, only a mark can keep its speed.
 */
export const lastOfRom = (stored: StoredEvent[], storedEnd: number) =>
  storedPlays(stored).findLast(
    ({ start, ends }, i, plays) =>
      start.time < storedEnd &&
      !ends.length &&
      (plays[i + 1]?.start.time ?? storedEnd) === storedEnd,
  );
/**
 * How long the ROM's last animation takes, if the cutscene has another length.
 * A mark keeps that speed until the project gives it another run.
 */
export function romPace(
  {
    originals,
    storedEnd,
    end,
  }: Pick<Opened, "originals" | "storedEnd" | "end">,
  track: number,
) {
  const last =
    end !== storedEnd && lastOfRom(originals[track] ?? [], storedEnd);
  return last
    ? { start: last.start, ticks: storedEnd - last.start.time }
    : undefined;
}
export type RomPace = ReturnType<typeof romPace>;
export const keepsRomPace = (
  mark: OwnEvent,
  { start }: Pick<Play, "start">,
  pace: RomPace,
) =>
  !!pace &&
  start.stored === pace.start &&
  isOwnMark(mark) &&
  holdsAtEnd(mark) &&
  -mark.record[5] === pace.ticks;

/** What the ROM starts at a sooner end, which cuts its last animation short. */
export const endsPace = (
  next: OwnEvent | undefined,
  { time }: OwnEvent,
  { ticks }: NonNullable<RomPace>,
  { storedEnd, end }: Pick<Opened, "storedEnd" | "end">,
) =>
  end < storedEnd &&
  next?.stored?.time === storedEnd &&
  next.time <= time + ticks;

/** The animations of a track in order, each with the marks that are its own. */
export function playsOf(events: OwnEvent[]): Play[] {
  const own = events
      .filter(isAnimation)
      .sort((a, b) => a.time - b.time || a.order - b.order),
    plays = own.filter(isStart).map((start): Play => ({ start, ends: [] }));
  for (const mark of own) {
    if (isStart(mark)) continue;
    const play = mark.of
      ? plays.find(({ start }) => start === mark.of)
      : plays.findLast(({ start }) => own.indexOf(start) < own.indexOf(mark));
    play?.ends.push(mark);
  }
  return plays;
}

/** How long a run should take, if a mark sets that. */
export function wantedTicks({ start }: Play, mark: OwnEvent) {
  if (isOwnMark(mark)) return -mark.record[5];
  return mark.stored && start.stored
    ? mark.stored.time - start.stored.time
    : undefined;
}

/** Puts each mark where its run ends, or where the next animation starts. */
export function settleAnimations(
  events: OwnEvent[],
  times: Pick<Opened, "originals" | "storedEnd" | "end">,
  track: number,
) {
  const { storedEnd, end } = times,
    pace = romPace(times, track);
  const plays = playsOf(events),
    dropped = new Set<OwnEvent>();
  plays.forEach((play, i) => {
    const next = plays[i + 1]?.start as OwnEvent | undefined,
      hasOwn = play.ends.some(isOwnMark),
      { start } = play,
      isLast = !!pace && start.stored === pace.start;
    for (const mark of play.ends) {
      let ticks = wantedTicks(play, mark);
      // One at the ROM's end keeps the speed that the ROM has there.
      if (ticks === undefined) {
        const { lasts } = mark,
          hasMoved = lasts !== undefined && mark.time - start.time !== lasts,
          isCut = !!next && next.time <= mark.time;
        if (!hasOwn && !hasMoved && !isCut) continue;
        // The ROM's last one goes back to its speed there when it moves, and one
        // that ran in another time keeps that when another comes after it.
        if (isLast) ticks = hasMoved ? pace.ticks : (lasts ?? pace.ticks);
        else if (hasMoved) ticks = lasts;
        if (hasOwn || ticks === undefined) {
          dropped.add(mark);
          continue;
        }
        mark.record = ownMark(start.record[2], true, ticks);
      }
      if (
        pace &&
        keepsRomPace(mark, play, pace) &&
        endsPace(next, start, pace, times)
      ) {
        // At a sooner end, it lasts until there as it does in the ROM.
        dropped.add(mark);
        continue;
      }
      const isAsInRom =
        end !== storedEnd &&
        isOwnMark(mark) &&
        holdsAtEnd(mark) &&
        !!start.stored &&
        start.time === start.stored.at(end) &&
        start.time + ticks === storedEnd &&
        !(next && next.time <= storedEnd) &&
        !storedPlays(times.originals[track] ?? []).find(
          (one) => one.start === start.stored,
        )?.ends.length;
      if (isAsInRom) {
        mark.record = endOfAnimation(start.record[2]);
        mark.time = storedEnd;
        continue;
      }
      mark.time = Math.min(
        play.start.time + ticks,
        next?.time ?? LAST_TICK,
        LAST_TICK,
      );
      if (next && mark.time === next.time)
        mark.order = Math.min(mark.order, next.order - BEFORE);
    }
  });
  return events.filter((event) => !dropped.has(event));
}
const BEFORE = 0.01;

/** Counts for more than all else that can be off in one animation. */
const FADED = 4;

/** Finds what the animations of an edited track were in the ROM. */
export function matchAnimations(
  events: OwnEvent[],
  stored: StoredEvent[],
  {
    end,
    storedEnd,
    pair,
  }: {
    end: number;
    storedEnd: number;
    /** Pairs both in order, with the least that is off. */
    pair: (
      events: OwnEvent[],
      stored: StoredEvent[],
      off: (event: OwnEvent, stored: StoredEvent) => number,
    ) => [OwnEvent, StoredEvent][];
  },
) {
  const originals = storedPlays(stored),
    own = events.filter(isAnimation);
  function match(event: OwnEvent, one: StoredEvent) {
    event.stored = one;
    event.mark = one.mark;
  }
  // One of the ROM never passes another, so most are found by their order.
  const known = own.filter((event) => isStart(event) && !isNewStart(event)),
    firsts = originals.map(({ start }) => start);
  // What the ROM starts at the end moves with it, also past others.
  for (const one of firsts.filter(({ time }) => time === storedEnd)) {
    const event = known.find(
      (event) =>
        event.time === one.at(end) &&
        !event.stored &&
        content(event) === content(one),
    );
    if (event) match(event, one);
  }
  const free = known.filter(({ stored }) => !stored),
    left = firsts.filter((one) => !known.some(({ stored }) => stored === one));
  function off(event: OwnEvent, one: StoredEvent) {
    const ticks = Math.abs(one.at(end) - event.time),
      isOther =
        event.record[2] !== one.record[2] || event.record[4] !== one.record[4];
    // The project never changes how fast one of the ROM blends.
    const isFaded = Math.max(0, event.record[5]) !== one.record[5];
    return FADED * +isFaded + +isOther + (ticks && 1 + ticks / (2 * LAST_TICK));
  }
  const byName = pair(free, left, (event, one) => {
    const name = nameOf(event);
    return name === null || firsts[name] === one ? off(event, one) : Infinity;
  });
  // Another program can write names that do not fit.
  for (const [event, one] of byName.length ? byName : pair(free, left, off))
    match(event, one);

  const starts = own.filter(isStart);
  for (const { start, ends } of originals) {
    const i = starts.findIndex((event) => event.stored === start);
    if (i < 0) continue;
    const { time } = starts[i],
      next = starts[i + 1]?.time ?? LAST_TICK;
    for (const one of ends) {
      const places = [
          Math.min(time + one.time - start.time, next),
          // An older project leaves it there if the cutscene is shorter.
          one.time,
        ],
        mark = own.find(
          (event) =>
            !isStart(event) &&
            !event.stored &&
            content(event) === content(one) &&
            places.includes(event.time),
        );
      if (!mark) continue;
      match(mark, one);
      mark.of = starts[i];
    }
  }
  const last = starts.findLast(
    ({ time, stored }) => time < storedEnd && stored?.time !== storedEnd,
  );
  for (const mark of own)
    if (
      !isStart(mark) &&
      !mark.stored &&
      mark.time === storedEnd &&
      end !== storedEnd &&
      holdsAtEnd(mark) &&
      !isOwnMark(mark)
    )
      mark.of = last;
  for (const mark of own)
    if (!isStart(mark) && !mark.stored && mark.of && !isOwnMark(mark))
      mark.lasts = mark.time - mark.of.time;
  // Another program can write marks that have no length of their own.
  for (const { start, ends } of playsOf(events))
    for (const mark of ends) {
      if (mark.stored || mark.of) continue;
      mark.of = start;
      if (isOwnMark(mark)) continue;
      const ticks = Math.max(1, mark.time - start.time);
      mark.record = mark.record.with(5, -ticks) as CutsceneRecord;
    }
}
/** What a record says, whenever it happens. */
const content = ({ record: [, , ...rest] }: WithRecord) => rest.join();
