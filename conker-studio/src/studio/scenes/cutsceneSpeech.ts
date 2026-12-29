import type { Asset } from "../types.ts";
import { eventKind, ticksPerSecond, type Cutscene } from "./cutscene.ts";

/** What a speech event does, by its first argument (150265CC). */
const action = { play: 0, fade: 1, endOfFade: 2, stop: 3, pause: 4, resume: 5 };
/** Ticks of silence that the game puts before each start. */
const LEAD = 2.5;

export interface Voice {
  stream: number;
  /** The time of the event that started it. */
  from: number;
  /** Seconds into the stream. */
  elapsed: number;
  /** 0 to 1. */
  level: number;
}
interface Playing {
  stream: number;
  from: number;
  /** Ticks that it spent paused. */
  lost: number;
  paused: number | null;
  /** Its level goes evenly from one to the other. */
  fade: { from: number; until: number; before: number; after: number };
}

/** The stored volume. 0 means the usual one, and 128 is full already. */
const levelOf = (volume: number) =>
  volume ? Math.min(1, Math.floor((volume * 65536) / 255) / 32767) : 1;
function levelAt({ fade }: Playing, time: number) {
  const { from, until, before, after } = fade;
  return time >= until
    ? after
    : before + ((after - before) * (time - from)) / (until - from);
}

/** Seconds of a stored stream. The game skips an empty one. */
export function streamLength(records: Map<string, Asset>, stream: number) {
  const row = records.get("stream:" + stream);
  return row?.frames ? row.frames / row.rate : 0;
}
const speechEvents = ({ events, tracks }: Cutscene) =>
  events.filter(
    ({ kind, track }) => kind === eventKind.speech && tracks[track],
  );
/** The streams that a cutscene plays. */
export const streamsOf = (cutscene: Cutscene) => [
  ...new Set(
    speechEvents(cutscene)
      .filter((event) => event.arguments[0] === action.play)
      .map((event) => event.value),
  ),
];

/**
 * What the game's one voice says at a time. A new stream replaces the last, and
 * neither a cut nor the end of the cutscene stops it.
 */
export function voiceAt(
  cutscene: Cutscene,
  /** Seconds. 0 for an empty stream, which the game skips. */
  duration: (stream: number) => number,
  time: number,
): Voice | null {
  let playing: Playing | null = null;
  const events = speechEvents(cutscene);
  // At the same time, the game runs the events of the last track first.
  for (const event of events
    .filter((event) => event.time <= time)
    .toReversed()
    .toSorted((a, b) => a.time - b.time)) {
    const { value, track, time: at } = event,
      [what, , volume] = event.arguments,
      level = levelOf(volume);
    if (what === action.play) {
      if (duration(value) <= 0) continue;
      playing = {
        stream: value,
        from: at,
        lost: 0,
        paused: null,
        fade: { from: at, until: at, before: level, after: level },
      };
    } else if (!playing) continue;
    else if (what === action.fade)
      // It fades whatever plays, even if it names another stream.
      playing.fade = {
        from: at,
        until:
          events.find(
            (end) =>
              end.track === track &&
              end.value === value &&
              end.position > event.position &&
              end.arguments[0] === action.endOfFade,
          )?.time ?? cutscene.length,
        before: levelAt(playing, at),
        after: level,
      };
    else if (what === action.stop) playing = null;
    else if (what === action.pause) playing.paused ??= at;
    else if (what === action.resume && playing.paused !== null) {
      playing.lost += at + LEAD - playing.paused;
      playing.paused = null;
    }
  }
  if (!playing || playing.paused !== null) return null;
  const { stream, from, lost } = playing,
    elapsed = (time - from - LEAD - lost) / ticksPerSecond;
  if (elapsed < 0 || elapsed >= duration(stream)) return null;
  return { stream, from, elapsed, level: levelAt(playing, time) };
}
