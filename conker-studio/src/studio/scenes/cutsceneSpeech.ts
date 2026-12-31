import type { Asset, AudioEdit } from "../types.ts";
import {
  eventKind,
  isGone,
  ticksPerSecond,
  type Cutscene,
} from "./cutscene.ts";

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
/** A change of level, evenly from one to the other. */
interface Fade {
  from: number;
  until: number;
  before: number;
  after: number;
}
/** A part of a voice between two pauses. */
interface Stretch {
  stream: number;
  /** The event that started the voice. */
  track: number;
  position: number;
  /** The time of the event that started the voice. */
  from: number;
  /** When the stream would have started for all of it to be on time. */
  origin: number;
  begin: number;
  end: number;
  /** Those of the whole voice. */
  fades: Fade[];
}

/** The stored volume. 0 means the usual one, and 128 is full already. */
const levelOf = (volume: number) =>
  volume ? Math.min(1, Math.floor((volume * 65536) / 255) / 32767) : 1;
function levelAt(fades: Fade[], time: number) {
  const { from, until, before, after } = fades.findLast(
    (fade) => fade.from <= time,
  )!;
  return time >= until
    ? after
    : before + ((after - before) * (time - from)) / (until - from);
}

/** Seconds of a stored stream. The game skips an empty one. */
export function streamLength(records: Map<string, Asset>, stream: number) {
  const row = records.get("stream:" + stream);
  return row?.frames ? row.frames / row.rate : 0;
}
/** The same for a recording as the project has it, without what it cuts. */
export const spokenSeconds =
  (
    records: Map<string, Asset>,
    edited: Record<string, Partial<Pick<AudioEdit, "trim">>>,
  ) =>
  (stream: number) => {
    const record = records.get("stream:" + stream);
    return record?.frames ? trimmedSeconds(record, edited[record.id]?.trim) : 0;
  };
/** An edit counts the frames of its own recording, which can be longer. */
export const trimmedSeconds = (
  { frames, rate }: Pick<Asset, "frames" | "rate">,
  [first, last]: number[] = [0, frames],
) => (last - first) / rate;
const speechEvents = (cutscene: Cutscene) =>
  cutscene.events
    .filter(
      (event) =>
        event.kind === eventKind.speech &&
        event.time >= 0 &&
        cutscene.tracks[event.track] &&
        !isGone(cutscene, event),
    )
    // What comes before the start of the cutscene plays at the start.
    .map((event) => ({
      ...event,
      time: Math.max(event.time, cutscene.start),
    }));
/** The streams that a cutscene plays. */
export const streamsOf = (cutscene: Cutscene) => [
  ...new Set(
    speechEvents(cutscene)
      .filter((event) => event.arguments[0] === action.play)
      .map((event) => event.value),
  ),
];

/**
 * When the game's one voice speaks. A new stream replaces the last, and neither
 * a cut nor the end of the cutscene stops it.
 */
function readSpeech(cutscene: Cutscene, duration: (stream: number) => number) {
  const stretches: Stretch[] = [],
    events = speechEvents(cutscene);
  let voice: Stretch | null = null,
    paused: number | null = null;
  // At the same time, the game runs the events of the last track first.
  for (const event of events.toReversed().toSorted((a, b) => a.time - b.time)) {
    const { value, track, time } = event,
      [what, , volume] = event.arguments,
      level = levelOf(volume),
      begin = time + LEAD;
    if (what === action.play) {
      if (duration(value) <= 0) continue;
      if (voice) voice.end = Math.min(voice.end, time);
      paused = null;
      voice = {
        stream: value,
        track,
        position: event.position,
        from: time,
        origin: begin,
        begin,
        end: Infinity,
        fades: [{ from: time, until: time, before: level, after: level }],
      };
      stretches.push(voice);
    } else if (!voice) continue;
    else if (what === action.fade)
      // It fades whatever plays, even if it names another stream.
      voice.fades.push({
        from: time,
        until:
          events.find(
            (end) =>
              end.track === track &&
              end.value === value &&
              end.position > event.position &&
              end.arguments[0] === action.endOfFade,
          )?.time ?? cutscene.length,
        before: levelAt(voice.fades, time),
        after: level,
      });
    else if (what === action.stop) {
      voice.end = Math.min(voice.end, time);
      voice = null;
    } else if (what === action.pause && paused === null) {
      paused = time;
      voice.end = time;
    } else if (what === action.resume && paused !== null) {
      const heard = Math.max(0, paused - voice.origin);
      const resumed: Stretch = {
        ...(voice as Stretch),
        origin: begin - heard,
        begin,
        end: Infinity,
      };
      voice = resumed;
      paused = null;
      stretches.push(voice);
    }
  }
  return stretches;
}

/** When something speaks, in ticks, from the event that starts it. */
export const spokenParts = (
  cutscene: Cutscene,
  duration: (stream: number) => number,
) =>
  readSpeech(cutscene, duration).map(
    ({ stream, track, position, origin, begin, end }) => ({
      stream,
      track,
      position,
      begin: begin - LEAD,
      end: Math.min(end, origin + duration(stream) * ticksPerSecond),
    }),
  );
export type SpokenPart = ReturnType<typeof spokenParts>[number];

/** What is heard at a time. */
export function voiceAt(
  cutscene: Cutscene,
  /** Seconds. 0 for an empty stream, which the game skips. */
  duration: (stream: number) => number,
  time: number,
): Voice | null {
  const voice = readSpeech(cutscene, duration).find(
    ({ begin, end }) => begin <= time && time < end,
  );
  if (!voice) return null;
  const { stream, from, origin, fades } = voice,
    elapsed = (time - origin) / ticksPerSecond;
  return elapsed < duration(stream)
    ? { stream, from, elapsed, level: levelAt(fades, time) }
    : null;
}

export interface MouthCue {
  time: number;
  expression: number;
  ticks: number;
}
/** What the speech of a cutscene does to the mouth of who says it. */
export function mouthCues(
  cutscene: Cutscene,
  records: Map<string, Asset>,
  edited: Record<string, Partial<Pick<AudioEdit, "trim">>> = {},
): MouthCue[] {
  return readSpeech(cutscene, (stream) =>
    streamLength(records, stream),
  ).flatMap(({ stream, origin, begin, end }) => {
    const id = "stream:" + stream,
      row = records.get(id),
      // An edit keeps the records of the part that it keeps.
      [first, last] = edited[id]?.trim ?? [0, Infinity];
    return (row?.mouth ?? []).flatMap(([sample, expression, ticks]) => {
      const time = origin + ((sample - first) * ticksPerSecond) / row!.rate;
      return sample >= first && sample < last && time >= begin && time < end
        ? [{ time, expression, ticks }]
        : [];
    });
  });
}
