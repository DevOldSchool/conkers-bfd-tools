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
interface Span {
  opens: number;
  closes: number;
}
/** What the game reads for a bubble on each frame: its place and its lean. */
const placeChannels = [channel.pitch, channel.yaw, channel.roll];
/** The part of a percent that a straight line may be off a stored curve. */
const TOLERANCE = 0.05;

/** The subtitles of one track, whose events are in order. */
export function spansOf(
  events: { time: number; record: CutsceneRecord }[],
  end: number,
): Span[] {
  const spans: Span[] = [];
  let isOpen = false;
  for (const { time, record } of events) {
    const [kind, , , action] = record;
    if (kind !== eventKind.subtitle) continue;
    if (action === subtitleAction.open) {
      if (isOpen) spans.at(-1)!.closes = time;
      spans.push({ opens: time, closes: Math.max(time, end) });
      isOpen = true;
    } else if (action === subtitleAction.close && isOpen) {
      spans.at(-1)!.closes = time;
      isOpen = false;
    }
  }
  return spans;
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
  after: Span[],
): StoredKey[] {
  if (before.length !== after.length) return keys;
  /** The last tick it is visible on. Another one can take its place. */
  const gone = (spans: Span[], i: number) =>
    Math.min(
      spans[i].closes + CLOSING,
      (spans[i + 1]?.opens ?? Infinity) - 1,
      LAST_TICK,
    );
  const uses = after.map((now, i) => {
    const old = before[i],
      isSame = now.closes === old.closes;
    return {
      from: now.opens,
      to: gone(after, i),
      /** The stretch that has its own place in the ROM. */
      first: old.opens,
      last: isSame ? gone(before, i) : old.closes,
    };
  });
  if (uses.every(({ from, to, first, last }) => from >= first && to <= last))
    return keys;
  const own = placeChannels.flatMap((id) => {
    const stored = keys.filter((key) => key[1] === id);
    return stored.length ? [[id, rebuild(id, stored, uses)] as const] : [];
  });
  const rebuilt = new Map(own),
    written = new Set<number>();
  return keys.flatMap((key) => {
    const list = rebuilt.get(key[1]);
    if (!list) return [key];
    if (written.has(key[1])) return [];
    written.add(key[1]);
    return list;
  });
}

interface Use {
  from: number;
  to: number;
  first: number;
  last: number;
}
function rebuild(id: number, stored: StoredKey[], uses: Use[]): StoredKey[] {
  const track: Pick<CutsceneTrack, "values"> = {
      values: new Map([[id, stored]]),
    },
    read = (time: number) => valueAt(track, id, time)!,
    times = stored.map(([time]) => time);
  const list: StoredKey[] = [];
  /** Straight lines from key to key say the same whatever is beside them. */
  function add(time: number, value: number) {
    const last = list.at(-1);
    if (last && time <= last[0]) return;
    list.push([time, id, Math.fround(value), 1]);
  }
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
  for (const { from, to, first, last } of uses) {
    const inside = (time: number) => Math.max(first, Math.min(time, last)),
      a = inside(from),
      b = Math.max(a, inside(to));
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
  const end = stored.at(-1)!;
  add(end[0], end[2]);
  return list;
}
