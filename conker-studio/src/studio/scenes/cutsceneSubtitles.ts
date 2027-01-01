import {
  channel,
  eventKind,
  valueAt,
  type Cutscene,
  type CutsceneTrack,
} from "./cutscene.ts";

/** A thought has a cloud and circles, and a shout a jagged tail. */
export type BubbleShape = "speech" | "thought" | "shout";
/** One subtitle, from the event that opens it until it is gone. */
export interface Bubble {
  track: CutsceneTrack;
  /** Which event of the track opens it. */
  position: number;
  shape: BubbleShape;
  /** As stored, with the codes for colors and signs. */
  pages: string[];
  from: number;
  /** When nothing of it is left. */
  until: number;
  /** When it starts to close, unless something else ends it. */
  closes: number | null;
  turns: { time: number; fades: boolean }[];
  colors: { time: number; color: number }[];
}
export interface BubbleState {
  page: number;
  /** An index into the colors of a bubble. */
  color: number;
  /** 0 to 1. */
  text: number;
  /** The size of the box and tail. */
  scale: number;
  /** How far a thought's small circle, large circle and cloud have come. */
  parts: [number, number, number];
  /** Where its tail ends in percent of the picture, up from the bottom. */
  tip: [number, number];
  /** Degrees. Its box is above the tip, and leans left below 90. */
  angle: number;
}

/** What a subtitle event does, by its first argument. Others turn the page. */
export const subtitleAction = { open: 0, close: 1 };
const { open: OPEN, close: CLOSE } = subtitleAction;
/** The codes that start a text which is not plain speech. */
export const bubbleCodes = { thought: "\xbe", shout: "\xbf" };
export const PAGE_END = "\xbd";
/** Bubbles change once for each frame, which takes two ticks. */
export const STEP = 2;
/** Steps that text takes to fade, and what comes before it. */
const FADE = 10;
const BOX_GROWS = 3;
const TEXT_WAITS = { speech: 2, shout: 2, thought: 12 };
/** Steps that a box takes to go once its text has. */
const SHRINK = 4;
export const PAGE_TURN = 2 * FADE * STEP;
export const CLOSING = (FADE + SHRINK + 1) * STEP;

const clamp = (value: number) => Math.max(0, Math.min(value, 1));

/** Where the game keeps a bubble. A track finds its own by looking for it. */
interface Slot {
  owner: number | null;
  bubble: Bubble | null;
}
const SLOTS = 3;

/**
 * The slot that an event works on (150234A4). It is the first one that is free
 * or the track's own, so a slot that got free hides those after it. If there is
 * none, or the track still has a bubble, the first one is cleared for it.
 */
function findSlot(slots: Slot[], track: number, opens: boolean, time: number) {
  const slot = slots.find(({ owner }) => owner === null || owner === track),
    isTaken = opens && slot?.owner === track && isThere(slot.bubble, time);
  if (slot && !isTaken) return slot;
  const [first] = slots;
  if (isThere(first.bubble, time)) first.bubble.until = time;
  return first;
}
const isThere = (bubble: Bubble | null, time: number): bubble is Bubble =>
  !!bubble && time < bubble.until;

/** Ticks after a bubble opens until it can turn its page or close. */
export const openingTicks = (shape: BubbleShape) =>
  (TEXT_WAITS[shape] + FADE) * STEP;
export const shapeOf = (text: string): BubbleShape =>
  text[0] === bubbleCodes.thought
    ? "thought"
    : text[0] === bubbleCodes.shout
      ? "shout"
      : "speech";
/** Its pages, without the code for its shape. */
export const pagesOf = (text: string) =>
  (shapeOf(text) === "speech" ? text : text.slice(1)).split(PAGE_END);

/**
 * Every subtitle of a cutscene (1502460C and func_15197F20). They follow events
 * only, and do not wait for speech or for each other.
 */
export function readBubbles(
  { events, tracks, start, length }: Cutscene,
  texts: string[],
): Bubble[] {
  const bubbles: Bubble[] = [],
    slots = Array.from({ length: SLOTS }, (): Slot => ({
      owner: null,
      bubble: null,
    })),
    shown = new Set<number>();
  // At the same time, the game runs the events of the last track first.
  for (const event of events.toReversed().toSorted((a, b) => a.time - b.time)) {
    const track = tracks[event.track],
      // The first frame is one step after the start.
      time = Math.max(event.time, start + STEP),
      [action, option, nextColor] = event.arguments;
    if (event.kind !== eventKind.subtitle || !track) continue;
    const text = texts[event.value];
    if (action === OPEN && !text) continue;
    const slot = findSlot(slots, event.track, action === OPEN, time),
      { bubble } = slot;
    slot.owner = action === CLOSE ? null : event.track;
    if (action === OPEN) {
      // It takes the place of what is there, such as one that is closing.
      if (isThere(bubble, time)) bubble.until = time;
      const shape = shapeOf(text),
        pages = pagesOf(text);
      slot.bubble = {
        track,
        position: event.position,
        shape,
        // The game loses the ends of the pages when it shows a text.
        pages: shown.has(event.value) ? pages.slice(0, 1) : pages,
        from: time,
        until: length,
        closes: null,
        turns: [],
        colors: [{ time, color: option }],
      };
      shown.add(event.value);
      bubbles.push(slot.bubble);
      continue;
    }
    if (!isThere(bubble, time)) continue;
    if (action === CLOSE && option) {
      bubble.until = time;
      continue;
    }
    if (action !== CLOSE && nextColor)
      bubble.colors.push({ time, color: nextColor - 1 });
    const { turns } = bubble,
      waits = (bubble.closes ?? turns.at(-1)?.time ?? -Infinity) >= time;
    // Only one request waits for a fade to end, and a close takes its place.
    if (waits ? action !== CLOSE : bubble.closes !== null) continue;
    if (bubble.closes !== null) {
      bubble.closes = null;
      bubble.until = length;
    } else if (waits) turns.pop();
    const last = turns.at(-1);
    if (action === CLOSE && last?.fades && time <= last.time + FADE * STEP) {
      // The page that would have come is never shown.
      turns.pop();
      bubble.closes = last.time;
    } else {
      const busy = last
          ? last.time + (last.fades ? PAGE_TURN : 0)
          : bubble.from + openingTicks(bubble.shape),
        at = time > busy ? time : busy + STEP,
        isLast = turns.length + 1 >= bubble.pages.length;
      if (action !== CLOSE && !isLast) turns.push({ time: at, fades: !option });
      // After the last page only a fading turn closes the bubble.
      else if (action === CLOSE || !option) bubble.closes = at;
    }
    if (bubble.closes !== null)
      bubble.until = Math.min(bubble.until, bubble.closes + CLOSING);
  }
  return bubbles;
}

/** Where a page can be read: the time it is now, if possible, or its first. */
export function timeToRead(
  bubble: Bubble,
  now: number,
  /** Any page will do without one. */
  page?: number,
) {
  const canRead = (time: number) => {
    const state = bubbleAt(bubble, time);
    return state?.text === 1 && (page === undefined || state.page === page);
  };
  if (canRead(now)) return now;
  const from = page ? bubble.turns[page - 1]?.time : bubble.from;
  // Without a turn, it never shows.
  if (from === undefined) return now;
  for (let time = from; time < bubble.until; time++)
    if (canRead(time)) return time;
  return from;
}

const steps = (from: number, time: number) => Math.floor((time - from) / STEP);

/** A bubble as func_15197F20 draws it. Null while there is none. */
export function bubbleAt(bubble: Bubble, time: number): BubbleState | null {
  const { from, until, closes, turns, shape, track, colors } = bubble,
    age = steps(from, time);
  if (age < 1 || time >= until) return null;
  const read = (key: number) => valueAt(track, key, time) ?? 0,
    done = turns.filter((turn) => turn.time <= time),
    turn = done.at(-1);
  let page = done.length,
    text = clamp((age - TEXT_WAITS[shape]) / FADE),
    scale = shape === "thought" ? 1 : clamp(age / BOX_GROWS),
    parts: BubbleState["parts"] = [0, 4, 8].map((wait) =>
      clamp((age - wait) / 4),
    ) as BubbleState["parts"];
  if (closes !== null && closes <= time) {
    const step = steps(closes, time),
      left = 1 - Math.max(0, step - FADE) / SHRINK;
    text = clamp(1 - step / FADE);
    if (shape !== "thought") scale = Math.max(0, left);
    else if (step > FADE) {
      // The game drops a thought to 40% before it fades.
      const part = 0.1 * (FADE + SHRINK + 1 - step);
      parts = [part, part, part];
    }
  } else if (turn) {
    const step = steps(turn.time, time),
      isOld = turn.fades ? step < FADE : step < 1;
    if (isOld) page--;
    text = turn.fades ? Math.abs(1 - Math.min(step, 2 * FADE) / FADE) : 1;
  }
  return {
    page,
    color: colors.findLast((change) => change.time <= time)!.color,
    text,
    scale,
    parts,
    tip: [read(channel.pitch), read(channel.yaw)],
    angle: 55 + 70 * clamp(read(channel.roll) / 100),
  };
}
