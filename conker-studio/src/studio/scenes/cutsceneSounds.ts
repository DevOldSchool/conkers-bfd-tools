import type { Asset, AudioEdit } from "../types.ts";
import {
  cameraAt,
  command,
  eventKind,
  isGone,
  liveCamera,
  ticksPerSecond,
  trackPosition,
  type Cutscene,
  type CutsceneEvent,
} from "./cutscene.ts";

/** What an event of a looping sound does, by its first argument. */
const action = { start: 0, end: 1, endOfFadeIn: 2, startOfFadeOut: 3 };
/** The stored time of a sound that plays until something stops it. */
export const HELD = 0xffffffff;
/** Set in the key range of a sound that changes its pitch as it plays. */
const GLIDES = 0x20;
/** The largest step of the game's resampler. */
const FASTEST = 1.99996;
/** The game moves on by this many ticks at a time. */
const FRAME = 2;
/** Sounds nearer than this come from the middle. */
const NEAR = 31;
const FULL = 32767;

export interface CutsceneSound {
  /** The number that the game knows it by. */
  number: number;
  /** The track it comes from, and which event of it starts the sound. */
  track: number;
  position: number;
  /** The first tick, and when it has faded. Its wave can end before that. */
  from: number;
  end: number;
  /** Plays until it is stopped. */
  held: boolean;
  /** Speed of the wave when it starts. */
  rate: number;
  /** Cents that are added on each tick. */
  glide: number;
  /** -1 to 1, on top of the place it comes from. */
  pan: number;
  /** Ticks and levels of 0 to 1, with straight lines between them. */
  levels: [time: number, level: number][];
}

/** What a project can change about a recording. */
export type ClipEdit = Partial<Pick<AudioEdit, "loop" | "trim" | "wav">>;

/** The number that the game knows a sound by is one above its slot. */
export const soundRecord = (number: number) => "bank:0:" + (number - 1);
/** The stored volume. 0 means the usual one, which is the highest too. */
const levelOf = (volume: number) => (volume ? volume & 255 : 255) / 256;

function readSound(
  cutscene: Cutscene,
  event: CutsceneEvent,
  { keys, gain, envelope }: Asset,
): CutsceneSound {
  const { kind, value, track } = event,
    [, bend, volume] = event.arguments,
    // Whatever comes before the start of the cutscene plays at the start.
    from = Math.max(event.time, cutscene.start),
    [, , , flags, key] = keys,
    detune = (keys[5] << 24) >> 24,
    glides = (flags & GLIDES) !== 0,
    pitch =
      2 ** ((key * 100 + (glides ? 0 : detune) - 6000 + bend * 50) / 1200),
    rate = Math.min(pitch, FASTEST),
    ticks = (microseconds: number) =>
      (microseconds * ticksPerSecond) / 1e6 / pitch,
    [attack, , release] = envelope.map(ticks),
    held = envelope[1] === HELD,
    decay = held ? Infinity : ticks(envelope[1]),
    [peak, sustain] = envelope.slice(3).map((level) => level / 127);
  // A looping sound belongs to the later events of its track and number.
  const later = (what: number) =>
      kind === eventKind.loop
        ? cutscene.events.find(
            (other) =>
              other.kind === kind &&
              other.track === track &&
              other.value === value &&
              other.position > event.position &&
              other.arguments[0] === what,
          )?.time
        : undefined,
    stored = later(action.end) ?? Infinity,
    stopped = from + stored - event.time,
    risen = later(action.endOfFadeIn) ?? Infinity,
    falls = later(action.startOfFadeOut) ?? Infinity,
    fadeIn = risen < stored ? risen - event.time : 0,
    fadeOut = falls < stored ? stored - falls : 0,
    fade = (time: number) =>
      stopped - time < fadeOut
        ? (stopped - time) / fadeOut
        : time - from < fadeIn
          ? (time - from) / fadeIn
          : 1;
  // The game lets one that nothing stops play on until the scene changes.
  const until = Math.min(
      stopped,
      held ? Math.max(cutscene.length, from) : from + attack + decay,
    ),
    top = levelOf(volume) * (gain[2] / 127),
    levelAt = (time: number) => {
      const age = time - from,
        shape =
          age < attack
            ? (peak * age) / attack
            : held
              ? peak
              : peak + (sustain - peak) * Math.min(1, (age - attack) / decay);
      return top * shape * fade(time);
    };
  const times = [
    from,
    from + attack / 2,
    from + attack,
    from + fadeIn,
    stopped - fadeOut,
    until,
  ].filter((time) => time >= from && time <= until);
  return {
    number: value,
    track,
    position: event.position,
    from,
    end: until + release,
    held,
    rate,
    glide: glides ? detune / FRAME : 0,
    pan: (gain[3] - 64) / 64,
    levels: [
      ...[...new Set(times)]
        .sort((a, b) => a - b)
        .map((time): [number, number] => [time, levelAt(time)]),
      [until + release, 0],
    ],
  };
}

/** Whether the game drops a looping sound before anything of it is heard. */
function isNeverHeard({ events, length }: Cutscene, event: CutsceneEvent) {
  if (event.kind !== eventKind.loop) return false;
  const later = events.filter(
      ({ kind, track, value, position }) =>
        kind === event.kind &&
        track === event.track &&
        value === event.value &&
        position > event.position,
    ),
    end = later.find((other) => other.arguments[0] === action.end);
  // Without an end, it never gets louder.
  if (!end)
    return later.some((other) => other.arguments[0] === action.endOfFadeIn);
  return Math.min(end.time, length) - event.time < FRAME;
}

/** The sound effects that a cutscene plays. They never cut each other off. */
export function readSounds(cutscene: Cutscene, records: Map<string, Asset>) {
  return cutscene.events.flatMap((event) => {
    const { kind, value, time } = event,
      row = records.get(soundRecord(value));
    return row?.keys &&
      time >= 0 &&
      (kind === eventKind.sound ||
        (kind === eventKind.loop && event.arguments[0] === action.start)) &&
      !isGone(cutscene, event) &&
      !isNeverHeard(cutscene, event)
      ? [readSound(cutscene, event, row)]
      : [];
  });
}

/** 0 to 1, before the volume that all effects share. */
export function soundLevel({ levels }: CutsceneSound, time: number) {
  const next = levels.findIndex(([at]) => at > time);
  if (next <= 0) return 0;
  const [from, before] = levels[next - 1],
    [to, after] = levels[next];
  return before + ((after - before) * (time - from)) / (to - from);
}

/** Seconds into the wave, of which a part can repeat. */
export function waveTime(
  { from, rate, glide }: CutsceneSound,
  loop: [from: number, to: number] | null,
  time: number,
) {
  const age = time - from,
    bend = (glide * Math.LN2) / 1200,
    played =
      (rate * (bend ? Math.expm1(bend * age) / bend : age)) / ticksPerSecond;
  return loop && played >= loop[1]
    ? loop[0] + ((played - loop[0]) % (loop[1] - loop[0]))
    : played;
}

/** The tick at which a wave of some seconds ends, if nothing repeats. */
export function waveEnd({ from, rate, glide }: CutsceneSound, seconds: number) {
  const ticks = (seconds * ticksPerSecond) / rate,
    bend = (glide * Math.LN2) / 1200;
  if (!bend) return from + ticks;
  // One that slows down enough never gets there.
  return ticks * bend <= -1 ? Infinity : from + Math.log1p(ticks * bend) / bend;
}

/**
 * The part of a sound that repeats, in frames. The editor only saves a loop
 * that the user chose, so the stored one stays if its part of the wave does.
 */
export function repeats(
  row: Pick<Asset, "loop"> | undefined,
  edit?: ClipEdit,
): number[] | null {
  const stored = row?.loop?.[2] ? row.loop : null;
  if (!edit?.trim) return stored;
  const isKept =
    !edit.wav &&
    stored &&
    stored[0] >= edit.trim[0] &&
    stored[1] <= edit.trim[1];
  return edit.loop ?? (isKept ? stored : null);
}

const quarter = Math.PI / 4;
/**
 * -1 is left and 1 is right. As in the game (1000A420), a sound is all the way
 * to a side at 45 degrees, and in the middle again at 135.
 */
export function soundSide(
  cutscene: Cutscene,
  { track: index, pan }: CutsceneSound,
  time: number,
) {
  const camera = cameraAt(cutscene, liveCamera(cutscene, time), time),
    track = cutscene.tracks[index];
  let side = 0;
  if (camera && track) {
    // The game keeps what has no path in the middle of the scene.
    const [x, , z] = track.points.length
        ? trackPosition(track, time)
        : [0, 0, 0],
      dx = x - camera.position[0],
      dz = z - camera.position[2],
      far = Math.max(Math.abs(dx), Math.abs(dz)),
      near = Math.min(Math.abs(dx), Math.abs(dz)),
      [viewX, , viewZ] = camera.direction,
      // How far it is to the right of where the camera looks.
      turn = Math.atan2(viewX * dz - viewZ * dx, viewX * dx + viewZ * dz),
      away = Math.abs(turn);
    if (far + near / 2 >= NEAR)
      side =
        away < quarter
          ? turn / quarter
          : Math.sign(turn) * Math.max(0, (3 * quarter - away) / (2 * quarter));
  }
  return Math.max(-1, Math.min(side + pan, 1));
}
/** Where the game puts a sound as it starts: a cut on the same tick is late. */
export const firstSide = (cutscene: Cutscene, sound: CutsceneSound) =>
  soundSide(cutscene, sound, sound.from - FRAME);

/** Scene 49 has quieter effects (1000EB00). */
const usualVolume = (scene: number | undefined) =>
  scene === 49 ? 14000 : 23000;
/** The volume that all effects share, from 0 to 1. A command can change it. */
export function effectsVolume(
  { events, start }: Cutscene,
  scene: number | undefined,
  time: number,
) {
  let volume = usualVolume(scene),
    target = volume,
    since = start;
  // It goes a tenth of the way on each frame.
  const settle = (until: number) => {
    volume =
      target + (volume - target) * 0.9 ** (Math.max(0, until - since) / FRAME);
    since = Math.max(since, until);
  };
  for (const event of events) {
    if (event.time > time) break;
    if (
      event.kind !== eventKind.command ||
      event.value !== command.effectsVolume
    )
      continue;
    settle(event.time);
    target = event.arguments[2];
  }
  settle(time);
  return volume / FULL;
}
