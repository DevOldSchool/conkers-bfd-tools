import {
  channel,
  eventKind,
  valueAt,
  type Cutscene,
  type CutsceneTrack,
} from "./cutscene.ts";

/** A thought has a cloud and circles, and a shout a jagged tail. */
type BubbleShape = "speech" | "thought" | "shout";
/** One subtitle, from the event that opens it until it is gone. */
export interface Bubble {
  track: CutsceneTrack;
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

/** What a subtitle event does, by its first argument. */
const OPEN = 0;
const CLOSE = 1;
const THOUGHT = "\xbe";
const SHOUT = "\xbf";
const PAGE_END = "\xbd";
/** Bubbles change once for each frame, which takes two ticks. */
const STEP = 2;
/** Steps that text takes to fade, and what comes before it. */
const FADE = 10;
const BOX_GROWS = 3;
const TEXT_WAITS = { speech: 2, shout: 2, thought: 12 };
/** Steps that a box takes to go once its text has. */
const SHRINK = 4;
const PAGE_TURN = 2 * FADE * STEP;
const CLOSING = (FADE + SHRINK + 1) * STEP;

const clamp = (value: number) => Math.max(0, Math.min(value, 1));

/**
 * Every subtitle of a cutscene (1502460C and func_15197F20). They follow events
 * only, and do not wait for speech or for each other.
 */
export function readBubbles(
  { events, tracks, start, length }: Cutscene,
  texts: string[],
): Bubble[] {
  const bubbles: Bubble[] = [],
    open = new Map<number, Bubble>(),
    closing = new Set<Bubble>();
  // At the same time, the game runs the events of the last track first.
  for (const event of events.toReversed().toSorted((a, b) => a.time - b.time)) {
    const track = tracks[event.track],
      time = Math.max(event.time, start),
      [action, option, nextColor] = event.arguments;
    if (event.kind !== eventKind.subtitle || !track) continue;
    let bubble = open.get(event.track);
    if (action === OPEN) {
      const text = texts[event.value];
      if (!text) continue;
      // It takes the place of one that is closing.
      for (const old of bubble ? [bubble, ...closing] : closing)
        old.until = Math.min(old.until, time);
      closing.clear();
      const shape =
        text[0] === THOUGHT
          ? "thought"
          : text[0] === SHOUT
            ? "shout"
            : "speech";
      bubble = {
        track,
        shape,
        pages: (shape === "speech" ? text : text.slice(1)).split(PAGE_END),
        from: time,
        until: length,
        closes: null,
        turns: [],
        colors: [{ time, color: option }],
      };
      open.set(event.track, bubble);
      bubbles.push(bubble);
      continue;
    }
    if (!bubble) continue;
    if (action === CLOSE) open.delete(event.track);
    if (action === CLOSE && option) {
      bubble.until = Math.min(bubble.until, time);
      continue;
    }
    if (action !== CLOSE && nextColor)
      bubble.colors.push({ time, color: nextColor - 1 });
    if (bubble.closes !== null) {
      if (action === CLOSE) closing.add(bubble);
      continue;
    }
    const last = bubble.turns.at(-1);
    // Only one request waits for a fade to end.
    if (action !== CLOSE && last && last.time > time) continue;
    if (action === CLOSE && last?.fades && time <= last.time + FADE * STEP) {
      // The page that would have come is never shown.
      bubble.turns.pop();
      bubble.closes = last.time;
    } else {
      const busy = last
          ? last.time + (last.fades ? PAGE_TURN : STEP)
          : bubble.from + (TEXT_WAITS[bubble.shape] + FADE) * STEP,
        at = time > busy ? time : busy + STEP,
        isLast = bubble.turns.length + 1 >= bubble.pages.length;
      if (action !== CLOSE && !isLast)
        bubble.turns.push({ time: at, fades: !option });
      // After the last page only a fading turn closes the bubble.
      else if (action === CLOSE || !option) bubble.closes = at;
    }
    if (bubble.closes === null) continue;
    bubble.until = Math.min(bubble.until, bubble.closes + CLOSING);
    if (action === CLOSE) closing.add(bubble);
  }
  return bubbles;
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
