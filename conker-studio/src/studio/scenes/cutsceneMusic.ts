import { measureSequence, schedule } from "../audio/sequence.ts";
import type { Asset, SceneTune } from "../types.ts";
import {
  cameraAt,
  eventKind,
  liveCamera,
  ticksPerSecond,
  type Cutscene,
  type CutsceneEvent,
} from "./cutscene.ts";
import type { Vector } from "./cutscenePath.ts";

/** What a music event does, by its first argument (init_B1B0.c). */
const action = {
  start: 0,
  channel: 1,
  volume: 2,
  fadeChannel: 4,
  endOfChannelFade: 5,
  fade: 6,
  endOfFade: 7,
  jump: 8,
  stop: 9,
};
/** Whether an event has a sequence play from a place of its own. */
export const startsTune = (what: number) =>
  what === action.start || what === action.jump;
/**
 * How many markers the game keeps of a sequence (gMusicTuneInfo). A jump counts
 * them from 0. The table also has one for 13, whose sequence has none.
 */
const markers: Record<number, number> = {
  1: 1,
  4: 1,
  6: 1,
  56: 1,
  66: 7,
  142: 1,
};
/** Whether an event jumps to a marker that the game does not have. */
export const jumpsNowhere = (sequence: number, what: number, marker: number) =>
  what === action.jump && (marker < 0 || marker >= (markers[sequence] ?? 0));
/** The game plays this many sequences at once, and leaves out any others. */
const PLAYERS = 3;
const CHANNELS = 16;
const FULL = 32768;
/** Levels of a channel. */
const ON = 255;

/** Streams that music makes no room for. */
const makesNoRoom = (stream: number) =>
  (stream >= 125 && stream <= 128) ||
  stream === 368 ||
  stream === 369 ||
  stream >= 457;

/** How sequences make room for each other and for speech. */
const kind = { underSpeech: 0, aboveSpeech: [1, 2], alone: [3, 4], first: 5 };
const kindOf = (flags: number) => flags & ~0xf0;
/** Set on a sequence that one of the first kind does not lower. */
const KEEPS_LEVEL = 0x40;

/** A sequence, or a part of one that starts at a marker. */
export interface Tune {
  sequence: number;
  marker: number | null;
  /** The first tick that is heard. */
  from: number;
  /** 0 to 1 at each tick after that, up to one of silence or the end. */
  volume: Float32Array;
  /** 0 to 255 for each of its 16 channels, at each tick. */
  channels: Uint8Array[];
}
export type Score = ReturnType<typeof measureSequence>;
/** A stretch of speech, in ticks. */
export interface Spoken {
  stream: number;
  begin: number;
  end: number;
}

/** At the same time, the game runs the events of the last track first. */
const musicEvents = ({ events }: Cutscene) =>
  events
    .filter(({ kind, time }) => kind === eventKind.music && time >= 0)
    .toReversed()
    .toSorted((a, b) => a.time - b.time);

/**
 * What plays as the cutscene opens. The game does not store this, so it is a
 * guess: what the cutscene changes without starting it, or else what the scene
 * plays by itself.
 */
function openingTunes(
  cutscene: Cutscene,
  sceneTunes: SceneTune[],
  records: Map<string, Asset>,
  scores: Map<number, Score>,
): SceneTune[] {
  const started = new Set<number>(),
    changed = new Set<number>();
  for (const { value, time, arguments: args } of musicEvents(cutscene)) {
    if (args[0] === action.start) started.add(value);
    // One that would be over by then is not what the event is for.
    else if (
      !started.has(value) &&
      time <= (scores.get(value)?.length ?? 0) * ticksPerSecond
    )
      changed.add(value);
  }
  const others = [...changed].filter(
    (sequence) => !sceneTunes.some(([own]) => own === sequence),
  );
  if (others.length)
    return others.map((sequence) => [sequence, volumeOf(records, sequence), 0]);
  return sceneTunes.filter(
    ([sequence]) => changed.has(sequence) || !started.has(sequence),
  );
}
const recordOf = (records: Map<string, Asset>, sequence: number) =>
  records.get("sequence:" + sequence);
const volumeOf = (records: Map<string, Asset>, sequence: number) =>
  recordOf(records, sequence)?.volume ?? 0;

/** The sequences that a cutscene can play. */
export const sequencesOf = (cutscene: Cutscene, sceneTunes: SceneTune[]) => [
  ...new Set([
    ...sceneTunes.map(([sequence]) => sequence),
    ...musicEvents(cutscene).map(({ value }) => value),
  ]),
];

/** A level that goes evenly from one value to another. */
interface Ramp {
  value: number;
  target: number;
  /** How much it changes on each tick. */
  step: number;
}
const steady = (value: number): Ramp => ({ value, target: value, step: 0 });
function advance(ramp: Ramp) {
  const { value, target, step } = ramp;
  ramp.value =
    value < target
      ? Math.min(target, value + step)
      : Math.max(target, value - step);
}
interface Playing {
  sequence: number;
  /** The volume of the sequence itself. */
  own: number;
  kind: number;
  keepsLevel: boolean;
  score: Score;
  started: number;
  stopped: boolean;
  /** What events do to it. */
  volume: Ramp;
  /** What it does to make room. */
  room: Ramp;
  channels: Ramp[];
  tune: Tune;
}

/**
 * How long a channel takes to fade, in ticks. The game takes a number of steps
 * that depends on the ticks it is given, but the time of a step depends on the
 * tempo (n_cspctrl.c, __n_cspFadeUpdate).
 */
function fadeTicks(change: number, ticks: number, score: Score) {
  const steps = Math.min(127, Math.max(1, Math.floor(ticks / 6))),
    count = ticks > 0 ? steps : change > 0 ? 4 : 8,
    each = Math.abs(change) / count,
    // It ends a slow fall too early.
    share = change < 0 && each < 1 ? each ** 2 : 1;
  return count * share * score.tick * 100 * ticksPerSecond;
}

/** The scene whose music has parts that follow the camera. */
const SEA_SCENE = 19;
/** Sequences whose level depends on the scene and its camera (init_B1B0.c). */
function followScene(playing: Playing, scene: number, [x, y, z]: Vector) {
  const { sequence, channels } = playing,
    set = (channel: number, level: number) => {
      channels[channel] = steady(level);
    };
  if (sequence === 62 && scene !== 49)
    playing.own = Math.max(
      100,
      Math.min(24000 - 10 * Math.hypot(x + 4000, z), 24000),
    );
  // The sea is louder near the shore, and the wind higher up.
  if (sequence === 33 && scene === SEA_SCENE) {
    const shore = Math.hypot(x - 24, z - 3015),
      near = 4 + Math.floor(Math.max(0, 6000 - shore) * 0.041833334),
      below = (1290 - y) * 0.37166667;
    set(0, near);
    set(1, near);
    set(2, y > 1290 ? 32 : Math.min(ON, 32 + Math.floor(below)));
  }
}
/** What some sequences set as they start, whoever starts them. */
function prepare(playing: Playing, scene: number, slot: number) {
  const { sequence, channels } = playing;
  if (sequence === 88) channels[12] = steady(0);
  if (scene !== 29) return;
  // The bar hears its music from outside until a cutscene goes in.
  if (sequence === 34) {
    playing.own = 24000;
    playing.volume = steady(20);
  }
  if (sequence === 35) {
    // Scripts 3 and 6 open the scene, and the others here follow them.
    if ([6, 7].includes(slot))
      [64, 1, 1, 1, 1].forEach((level, channel) => {
        channels[channel] = steady(level);
      });
    else playing.own = [2, 3, 4].includes(slot) ? 250 : 25000;
  }
}

/** The music of a cutscene, as the game's three players play it. */
export function readMusic(
  cutscene: Cutscene,
  script: Pick<Asset, "scene" | "native" | "music">,
  records: Map<string, Asset>,
  scores: Map<number, Score>,
  speech: Spoken[] = [],
): Tune[] {
  const { length } = cutscene,
    events = musicEvents(cutscene),
    tunes: Tune[] = [];
  let players: Playing[] = [],
    next = 0;
  function tuneFrom(from: number, sequence: number, marker: number | null) {
    const ticks = Math.max(0, length - from) + 1,
      tune: Tune = {
        sequence,
        marker,
        from,
        volume: new Float32Array(ticks),
        channels: Array.from({ length: CHANNELS }, () => new Uint8Array(ticks)),
      };
    tunes.push(tune);
    return tune;
  }
  /** Keeps no silence, which would add up where many follow each other. */
  function endTune({ tune }: Playing, time: number) {
    const ticks = time - tune.from + 1;
    tune.volume = tune.volume.slice(0, ticks);
    tune.channels = tune.channels.map((levels) => levels.slice(0, ticks));
  }
  function start([sequence, own, off]: SceneTune, from: number) {
    const score = scores.get(sequence);
    if (!score || players.length >= PLAYERS) return;
    const flags = recordOf(records, sequence)?.flags ?? 0,
      playing: Playing = {
        sequence,
        own,
        score,
        kind: kindOf(flags),
        keepsLevel: (flags & KEEPS_LEVEL) !== 0,
        started: from,
        stopped: false,
        volume: steady(FULL),
        room: steady(FULL),
        channels: Array.from({ length: CHANNELS }, (_, channel) =>
          steady((off >> channel) & 1 ? 0 : ON),
        ),
        tune: tuneFrom(from, sequence, null),
      };
    prepare(playing, script.scene, script.native);
    players.push(playing);
  }
  function makeRoom(time: number) {
    const heard = players.filter(({ started }) => started < time),
      first = heard.some((each) => each.kind === kind.first),
      alone = heard.some((each) => kind.alone.includes(each.kind)),
      spoken = speech.some(
        ({ stream, begin, end }) =>
          begin < time && time <= end && !makesNoRoom(stream),
      ),
      goTo = (playing: Playing, target: number, step: number) =>
        Object.assign(playing.room, { target, step });
    for (const playing of heard) {
      if (first) {
        if (playing.kind === kind.first) goTo(playing, FULL, 0x6400);
        else if (!playing.keepsLevel) goTo(playing, 6000, 0x400);
      } else if (alone) {
        if (kind.alone.includes(playing.kind)) goTo(playing, FULL, 0x800);
        else goTo(playing, 500, 0x400);
      } else if (spoken) {
        if (!kind.aboveSpeech.includes(playing.kind))
          goTo(playing, 14000, 0x200);
      } else goTo(playing, FULL, 0x800);
    }
  }
  /** Ticks until the event that ends a fade. */
  const fadeLength = (event: CutsceneEvent, end: number) =>
    (events.find(
      (other) =>
        other.track === event.track &&
        other.position > event.position &&
        other.value === event.value &&
        other.arguments[0] === end &&
        (end !== action.endOfChannelFade ||
          other.arguments[1] === event.arguments[1]),
    )?.time ?? length) - event.time;
  function run(event: CutsceneEvent, time: number) {
    const { value } = event,
      [what, number, amount] = event.arguments,
      playing = players.find(({ sequence }) => sequence === value);
    if (what === action.start) {
      if (!playing) start([value, volumeOf(records, value), 0], time + 1);
      else playing.stopped = false;
      return;
    }
    if (!playing) return;
    const { volume, channels, score } = playing,
      // The first channel is stored as 1.
      channel = number - 1,
      loudness = amount * 328;
    if (what === action.stop) playing.stopped = true;
    else if (what === action.volume) playing.volume = steady(loudness);
    else if (what === action.fade) {
      const ticks = fadeLength(event, action.endOfFade);
      if (ticks < 2) playing.volume = steady(loudness);
      else {
        volume.target = loudness;
        volume.step = Math.max(
          2,
          Math.floor(Math.abs(loudness - volume.value) / ticks),
        );
      }
    } else if (what === action.jump) {
      // A jump before the first note only moves the start.
      if (playing.started > time) playing.tune.marker = amount;
      else {
        endTune(playing, time);
        playing.tune = tuneFrom(time, value, amount);
      }
    } else if (what === action.channel && channels[channel])
      channels[channel] = steady(amount > 0 ? ON : 0);
    else if (what === action.fadeChannel && channels[channel]) {
      const target = Math.max(0, Math.min(Math.floor((amount * ON) / 100), ON)),
        from = channels[channel].value,
        ticks = fadeLength(event, action.endOfChannelFade);
      channels[channel] =
        playing.started > time || target === from
          ? steady(target)
          : {
              value: from,
              target,
              step:
                Math.abs(target - from) /
                fadeTicks(target - from, ticks, score),
            };
    }
  }

  for (const tune of openingTunes(
    cutscene,
    script.music ?? [],
    records,
    scores,
  ))
    start(tune, 0);
  for (let time = 0; time <= length; time++) {
    players = players.filter((playing) => {
      const { stopped, started, score } = playing,
        isOver = stopped || time - started >= score.length * ticksPerSecond;
      if (isOver) endTune(playing, time);
      return !isOver;
    });
    makeRoom(time);
    const camera = cameraAt(cutscene, liveCamera(cutscene, time), time);
    for (const playing of players) {
      if (playing.started > time) continue;
      if (camera) {
        const { position, direction, distance } = camera;
        followScene(
          playing,
          script.scene,
          position.map((at, axis) => at + direction[axis] * distance) as Vector,
        );
      }
      for (const ramp of [playing.volume, playing.room, ...playing.channels])
        advance(ramp);
    }
    // Those from before the start of the cutscene run when it starts.
    if (time >= cutscene.start)
      for (; events[next]?.time <= time; next++) run(events[next], time);
    for (const { tune, own, volume, room, channels } of players) {
      const at = time - tune.from;
      if (at < 0) continue;
      tune.volume[at] =
        (Math.min(own, FULL - 1) / (FULL - 1)) *
        (volume.value / FULL) *
        (room.value / FULL);
      channels.forEach((ramp, channel) => {
        tune.channels[channel][at] = Math.round(ramp.value);
      });
    }
  }
  return tunes.filter(({ volume }) => volume.some((level) => level > 0));
}

/** A sequence starts a stream with this controller and the one before it. */
const TRIGGER = { hundreds: 27, rest: 26 };
/** Reads the sequences of a cutscene, and adds the speech that they start. */
export async function loadMusic(
  cutscene: Cutscene,
  script: Pick<Asset, "scene" | "native" | "music">,
  records: Map<string, Asset>,
  read: (key: string) => Promise<Uint8Array>,
) {
  const files = new Map<number, Uint8Array>();
  await Promise.all(
    sequencesOf(cutscene, script.music ?? []).map(async (sequence) => {
      const row = recordOf(records, sequence);
      if (row) files.set(sequence, await read(row.sample));
    }),
  );
  const scores = new Map(
      [...files].map(([sequence, bytes]) => [sequence, measureSequence(bytes)]),
    ),
    sung: CutsceneEvent[] = [];
  for (const tune of readMusic(cutscene, script, records, scores)) {
    const seconds = tune.volume.length / ticksPerSecond;
    let hundreds = 0;
    for (const { time, status, key, value } of schedule(
      files.get(tune.sequence)!,
      { marker: tune.marker, seconds },
    )) {
      if (status !== 11) continue;
      if (key === TRIGGER.hundreds) hundreds = value!;
      if (key === TRIGGER.rest)
        sung.push({
          track: 0,
          position: Infinity,
          time: tune.from + Math.ceil(time * ticksPerSecond),
          kind: eventKind.speech,
          value: hundreds * 100 + value!,
          arguments: [0, 0, 0],
        });
    }
  }
  return {
    scores,
    cutscene: sung.length
      ? {
          ...cutscene,
          events: [...cutscene.events, ...sung].sort((a, b) => a.time - b.time),
        }
      : cutscene,
  };
}
