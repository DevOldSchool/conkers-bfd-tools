import type { CutsceneRecord } from "../types.ts";
import {
  channel,
  eventKind,
  valueAt,
  type CutsceneTrack,
  type StoredKey,
} from "./cutscene.ts";
import { LAST_TICK } from "./cutsceneEdit.ts";
import { CLOSING, subtitleAction } from "./cutsceneSubtitles.ts";

/** When a subtitle opens and when it is told to close. */
interface Span<T = unknown> {
  opens: number;
  closes: number;
  /** The event that opens it. */
  start: T;
}
/**
 * Where a bubble is: percent across the picture, percent up, and its lean. For
 * one of the ROM, this is how far it is from there.
 */
export type Place = [across: number, up: number, lean: number];
/** A subtitle as it is now. */
export interface PlacedSpan extends Span {
  /** When the ROM has it. A new one has no such time. */
  original: Span | undefined;
  place: Place;
}
/** What the game reads for a bubble on each frame: its place and its lean. */
export const placeChannels = [channel.pitch, channel.yaw, channel.roll];
export const unmoved: Place = [0, 0, 0];
/** The part of a percent that a straight line may be off a stored curve. */
const TOLERANCE = 0.05;
/** A place has two decimals. A stored value is a float, and not exact. */
export const roundPlace = (value: number) => Math.round(value * 100) / 100;

/** The subtitles of one track, whose events are in order. */
export function spansOf<T extends { time: number; record: CutsceneRecord }>(
  events: T[],
  end: number,
): Span<T>[] {
  const spans: Span<T>[] = [];
  let isOpen = false;
  for (const event of events) {
    const { time, record } = event,
      [kind, , , action] = record;
    if (kind !== eventKind.subtitle) continue;
    if (action === subtitleAction.open) {
      if (isOpen) spans.at(-1)!.closes = time;
      spans.push({ opens: time, closes: Math.max(time, end), start: event });
      isOpen = true;
    } else if (action === subtitleAction.close && isOpen) {
      spans.at(-1)!.closes = time;
      isOpen = false;
    }
  }
  return spans;
}

const trackOf = (keys: StoredKey[]): Pick<CutsceneTrack, "values"> => ({
  values: Map.groupBy(keys, (key) => key[1]),
});
const placeAt = (keys: StoredKey[], time: number) => {
  const track = trackOf(keys);
  return placeChannels.map((id) => valueAt(track, id, time) ?? 0) as Place;
};
/** The last tick it is visible on. Another one can take its place. */
const gone = (spans: Span[], i: number) =>
  Math.min(
    spans[i].closes + CLOSING,
    (spans[i + 1]?.opens ?? Infinity) - 1,
    LAST_TICK,
  );
/** The stretch that a subtitle has its own place for in the ROM. */
const ownStretch = (now: Span, old: Span, before: Span[]) => ({
  first: old.opens,
  last:
    now.closes === old.closes ? gone(before, before.indexOf(old)) : old.closes,
});

/** Reads the places of subtitles back from the values that `placeKeys` made. */
export function readPlaces(
  keys: StoredKey[],
  stored: StoredKey[],
  before: Span[],
  now: Omit<PlacedSpan, "place">[],
): Place[] {
  return now.map((span) => {
    const here = placeAt(keys, span.opens),
      { original } = span;
    if (!original) return here.map(roundPlace) as Place;
    const { first, last } = ownStretch(span, original, before),
      there = placeAt(stored, Math.max(first, Math.min(span.opens, last)));
    return here.map((value, i) => roundPlace(value - there[i])) as Place;
  });
}

/**
 * The stored values of a subtitle's track, for the subtitles as they are now.
 * A bubble points at who speaks, and jumps with the cuts. So its place stays at
 * its time, and one that is there for longer keeps its first or last place. The
 * stored values would already have the place of the subtitle before or after it.
 */
export function placeKeys(
  keys: StoredKey[],
  before: Span[],
  after: PlacedSpan[],
  /** Of the cutscene. */
  end: number,
): StoredKey[] {
  const uses = after.map((now, i): Use => {
    const { original, place, opens } = now,
      to = gone(after, i);
    return original
      ? { from: opens, to, place, ...ownStretch(now, original, before) }
      : { from: opens, to: Math.max(opens, Math.min(to, end)), place };
  });
  const isStored = ({ from, to, first, last, place }: Use) =>
    first !== undefined && from >= first && to <= last! && !place.some(Boolean);
  if (uses.every(isStored)) return keys;
  const rebuilt = new Map(
      placeChannels.flatMap((id, i) => {
        const stored = keys.filter((key) => key[1] === id),
          isNeeded =
            stored.length > 0 ||
            uses.some(({ first, place }) => first === undefined || place[i]);
        return isNeeded ? [[id, rebuild(id, i, stored, uses)] as const] : [];
      }),
    ),
    written = new Set<number>();
  const list = keys.flatMap((key) => {
    const list = rebuilt.get(key[1]);
    if (!list) return [key];
    if (written.has(key[1])) return [];
    written.add(key[1]);
    return list;
  });
  // Those that the track has nothing of.
  for (const [id, added] of rebuilt) if (!written.has(id)) list.push(...added);
  return list;
}

interface Use {
  from: number;
  to: number;
  /** Nothing for a new one, which stays in its place. */
  first?: number;
  last?: number;
  place: Place;
}
function rebuild(
  id: number,
  part: number,
  stored: StoredKey[],
  uses: Use[],
): StoredKey[] {
  const track = trackOf(stored),
    times = stored.map(([time]) => time);
  const list: StoredKey[] = [];
  /** Straight lines from key to key say the same whatever is beside them. */
  function add(time: number, value: number) {
    const last = list.at(-1);
    if (last && time <= last[0]) return;
    list.push([time, id, Math.fround(value), 1]);
  }
  for (const { from, to, first, last, place } of uses) {
    const shift = place[part];
    if (first === undefined) {
      add(from, shift);
      add(to, shift);
      continue;
    }
    const read = (time: number) => (valueAt(track, id, time) ?? 0) + shift,
      inside = (time: number) => Math.max(first, Math.min(time, last!)),
      a = inside(from),
      b = Math.max(a, inside(to));
    function follow(from: number, to: number) {
      const middle = Math.floor((from + to) / 2);
      let isStraight = true;
      for (let time = from + 1; time < to && isStraight; time++) {
        const line =
          read(from) + ((read(to) - read(from)) * (time - from)) / (to - from);
        isStraight = Math.abs(read(time) - line) <= TOLERANCE;
      }
      if (!isStraight) follow(from, middle);
      if (!isStraight) follow(middle, to);
      else add(to, read(to));
    }
    add(from, read(a));
    // One that moved past its old times has a single place.
    if (a < to) {
      add(a, read(a));
      const steps = [a, ...times.filter((time) => time > a && time < b), b];
      for (let i = 1; i < steps.length; i++) follow(steps[i - 1], steps[i]);
    }
    add(to, read(b));
  }
  // The length of a few scripts comes from their last value.
  const end = stored.at(-1);
  if (end) add(end[0], end[2]);
  return list;
}
