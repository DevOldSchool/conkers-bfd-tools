import type { AudioInfo } from "../types.ts";
// US S1 compact sequences. Expand back-references once, keeping the loop
// trailer on the physical cursor as in the compact sequence player.
import { requireThat } from "../catalog.ts";
import { decodeWave } from "./audio.ts";
import { echo } from "./echo.ts";

type Event = {
  tick: number;
  tempo?: number;
  track?: number;
  status?: number;
  key?: number;
  value?: number;
  /** Ticks that a note is held. */
  hold?: number;
  /** The number of a loop start. */
  marker?: number;
  /** At the end of a loop, the event that starts it. */
  back?: number;
};
type TimedEvent = Event & { time: number; off?: { time: number } };

function readTracks(bytes: Uint8Array) {
  const valid = (condition: unknown) =>
    requireThat(condition, "Malformed compact sequence");
  valid(bytes.length >= 68);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const division = view.getUint32(64),
    tracks: Event[][] = [],
    starts = new Set<number>();
  let count = 0;
  valid(division > 0 && division < 32768);
  for (let track = 0; track < 16; track++) {
    let position = view.getUint32(track * 4);
    if (!position) continue;
    valid(position >= 68 && !starts.has(position));
    starts.add(position);
    const events: Event[] = [],
      loops = new Map<number, number>();
    tracks.push(events);
    let backup = 0,
      left = 0,
      tick = 0,
      status = 0;
    function raw() {
      valid(position < bytes.length);
      return bytes[position++];
    }
    function next(): number {
      if (left) {
        left--;
        return bytes[backup++];
      }
      const byte = raw();
      if (byte !== 254) return byte;
      const high = raw();
      if (high === 254) return 254;
      const distance = 256 * high + raw();
      left = raw();
      backup = position - 4 - distance;
      valid(left && backup >= 0 && backup + left <= bytes.length);
      return next();
    }
    function variable() {
      let total = 0;
      for (let i = 0; i < 5; i++) {
        const byte = next();
        total = total * 128 + (byte & 127);
        if (byte < 128) return total;
      }
      requireThat(false, "Malformed compact sequence");
    }
    for (;;) {
      tick += variable();
      valid(count++ < 250000);
      let key = next();
      if (key === 255) {
        status = 0;
        const meta = next();
        if (meta === 47) {
          events.push({ tick });
          break;
        }
        if (meta === 81) {
          const tempo = next() * 65536 + next() * 256 + next();
          valid(tempo > 0);
          events.push({ tick, tempo });
        } else if (meta === 46) {
          events.push({ tick, marker: next() });
          next();
          loops.set(position, events.length - 1);
        } else if (meta === 45) {
          position += 6;
          valid(position <= bytes.length);
          const back = loops.get(position - view.getUint32(position - 4));
          // Every loop of the game's sequences goes on for good.
          if (bytes[position - 6] === 255 && back !== undefined)
            events.push({ tick, back });
        } else valid(false);
        continue;
      }
      if (key >= 128) {
        status = key >> 4;
        key = next();
      }
      const value = status === 12 || status === 13 ? 0 : next();
      valid(status >= 8 && status <= 14 && key < 128 && value < 128);
      const event: Event = { tick, track, status, key, value };
      events.push(event);
      if (status === 9) event.hold = variable();
    }
  }
  valid(starts.size);
  return { division, tracks };
}

/** A sequence can also start a stream, with the controller before it. */
const isTrigger = ({ status, key }: Event) => status === 11 && key === 26;

/** Where a sequence can start, by the number the game gives a loop start. */
const MARKERS = 100;
export interface Pass {
  /** A loop start to begin from, or the beginning. */
  marker?: number | null;
  /** How long to go on for. Without it, loops are played once. */
  seconds?: number;
}
/** The events of a sequence, with their times in seconds. */
export function schedule(
  bytes: Uint8Array,
  { marker = null, seconds }: Pass = {},
) {
  const { division, tracks } = readTracks(bytes),
    events: TimedEvent[] = [],
    first =
      marker === null
        ? 0
        : Math.min(
            ...tracks
              .flat()
              .filter((event) => event.marker === MARKERS + marker)
              .map((event) => event.tick),
          );
  requireThat(Number.isFinite(first), "Unknown marker in sequence");
  // The game keeps whole microseconds.
  const lengthOf = (tempo: number) => Math.floor(tempo / division) / 1e6;
  let time = 0,
    last = first,
    held: TimedEvent[] = [],
    tick = lengthOf(500000);
  const heads = tracks.map((list) => ({ list, next: 0, shift: 0 }));
  for (;;) {
    let head = null,
      at = Infinity;
    for (const each of heads) {
      const event = each.list[each.next];
      if (event && event.tick + each.shift < at) {
        head = each;
        at = event.tick + each.shift;
      }
    }
    if (!head) break;
    const event = head.list[head.next++],
      early = event.tick + head.shift < first;
    if (!early) {
      time += (at - last) * tick;
      last = at;
      if (seconds !== undefined && time > seconds) break;
    }
    if (event.back !== undefined && seconds !== undefined && !early) {
      const span = event.tick - head.list[event.back].tick;
      // A loop without a length would never end.
      if (span > 0) {
        head.next = event.back + 1;
        head.shift += span;
      }
      continue;
    }
    if (event.tempo) {
      const fresh = lengthOf(event.tempo);
      // It also changes the length of the notes that sound.
      held = held.filter(({ off }) => off!.time > time);
      for (const { off } of held)
        off!.time = time + ((off!.time - time) * fresh) / tick;
      tick = fresh;
    }
    // A start at a marker keeps what was set before it, but plays none of it.
    if (early && (event.status === 9 || isTrigger(event))) continue;
    requireThat(events.length < 1e6, "Excessive sequence");
    const timed: TimedEvent = { ...event, time };
    events.push(timed);
    if (event.hold !== undefined) {
      timed.off = { time: time + event.hold * tick };
      held.push(timed);
    }
  }
  return events;
}

/** What the game needs to know of a sequence to follow it. */
export function measureSequence(bytes: Uint8Array) {
  const { division, tracks } = readTracks(bytes),
    tempo = tracks.flat().find((event) => event.tempo)?.tempo ?? 500000,
    loops = tracks.some((list) => list.some(({ back }) => back !== undefined));
  return {
    /** Seconds of one tick at the first tempo. */
    tick: Math.floor(tempo / division) / 1e6,
    /** Seconds until every track has ended. */
    length: loops ? Infinity : schedule(bytes).at(-1)!.time,
  };
}

interface Channel {
  /** The first sample these values hold for. */
  from: number;
  volume: number;
  pan: number;
  /** Of -1 to 1, and what a full bend is in cents. */
  bend: number;
  bendRange: number;
  /** How sharp the low-pass filter is, and its key. 0 leaves it out. */
  filter: number;
  filterKey: number;
  /** How much louder a note gets than it can be. 0 leaves it out. */
  drive: number;
  /** How much goes to the echo, of 127. */
  send: number;
}
/** The controllers that also change the notes that already sound. */
const control: Record<
  number,
  "volume" | "pan" | "filter" | "filterKey" | "drive" | "send" | undefined
> = {
  7: "volume",
  10: "pan",
  33: "filter",
  34: "filterKey",
  35: "drive",
  91: "send",
};

const MOST = 32767;
const clamp = (value: number) => Math.max(-MOST - 1, Math.min(value, MOST));
/** Multiplies as the sound chip does, where 32768 stands for 1. */
const times = (a: number, b: number) => clamp((a * b + 0x4000) >> 15);

/**
 * The game's filter for one voice (n_alFxInitlpfilter_mono in n_drvrNew.c, and
 * cmd_16EC in asp.s). It works in whole numbers of 16 bits, and loud notes go
 * past them. That distortion is a part of the sound.
 */
function createFilter() {
  // Of the last two samples, before and after the filter.
  let direct = 0,
    middle = 0,
    first = 0,
    second = 0,
    before = 0,
    earlier = 0,
    last = 0,
    older = 0;
  return {
    set(amount: number, frequency: number, rate: number) {
      const sharp = Math.max(10, amount),
        at = Math.min(Math.trunc(frequency) + 10, rate - 200),
        angle = Math.atan2(at * Math.PI, rate),
        square = angle ** 2,
        width = (angle * Math.SQRT2) / (sharp / 10),
        total = 1 + square + width,
        gain = (square / total) * (26768 - sharp * 128);
      direct = Math.trunc(gain);
      middle = Math.trunc(2 * gain);
      first = Math.trunc(((2 * (1 - square)) / total) * 16384);
      second = Math.trunc(((width - 1 - square) / total) * 16384);
    },
    next(sample: number) {
      const input = clamp(Math.round(sample)),
        fresh = clamp(
          clamp(times(input, direct) + times(before, middle)) +
            times(earlier, direct),
        ),
        output = clamp(
          clamp(clamp(2 * times(second, older)) + fresh) +
            clamp(2 * times(first, last)),
        );
      earlier = before;
      before = input;
      older = last;
      last = output;
      return output;
    },
  };
}
/** Makes one voice rough by cutting off its peaks (n_alLPFilterPull). */
function overdrive(sample: number, drive: number) {
  const times = drive + 1,
    gain = Math.max(7723, drive < 6 ? 65536 / times : 26755 / Math.sqrt(times));
  return (clamp(sample * times) * gain) / 65536;
}
/** What a cutscene does with a sequence. */
export interface Performance extends Pass {
  seconds: number;
  /** Levels of 0 to 255 for each channel, 60 a second. */
  levels: Uint8Array[];
}
/** A note at every full level, of 1 (n_seqplayer.c, __n_vsVol). */
const LOUDEST = 0.9615;
/** The game goes to a new volume in a thousandth of a second. */
const GLIDE = 0.001;
const LEVELS_PER_SECOND = 60;
/** 0 to 1. The last level goes on. */
const levelAt = (levels: Uint8Array, time: number) =>
  levels[Math.min(Math.floor(time * LEVELS_PER_SECOND), levels.length - 1)] /
  255;

/**
 * Plays a sequence. The usual result is one pass without the game's echo, as
 * loud as it can be. A performance goes on for as long as it says, with the
 * echo and as loud as the game plays it.
 */
export async function renderSequence(
  row: AudioInfo,
  bank: Map<number, AudioInfo[]>,
  read: (key: string) => Promise<Uint8Array>,
  performance?: Performance,
) {
  const events = schedule(await read(row.sample), performance);
  const channels = Array.from({ length: 16 }, () => ({
    program: 1,
    major: 0,
    volume: 127,
    pan: 64,
    bend: 0,
    bendRange: 200,
    filter: 0,
    filterKey: 0,
    drive: 0,
    send: 0,
    changes: [] as Channel[],
  }));
  const voices = [],
    sources = new Map<string, AudioInfo>(),
    samples = new Map<string, Int16Array>();
  let length = 0,
    missing = 0;
  const rate = row.rate;
  for (const { time, track, status, key, value, off } of events) {
    if (track == null || key == null || value == null) continue;
    const channel = channels[track];
    const controls = status === 11 ? control[key] : undefined;
    if (controls) channel[controls] = value;
    if (status === 11 && key === 32) channel.major = value;
    if (status === 12) {
      const program = channel.major * 128 + key;
      const instrument = bank.get(program)?.[0];
      if (instrument)
        Object.assign(channel, {
          program,
          volume: instrument.gain[0],
          pan: instrument.gain[1],
          bendRange: instrument.bend,
        });
    }
    if (status === 14) channel.bend = (value * 128 + key - 8192) / 8192;
    const start = Math.round(time * rate),
      { volume, pan, bend, bendRange, filter, filterKey, drive, send } =
        channel,
      state = {
        from: start,
        volume,
        pan,
        bend,
        bendRange,
        filter,
        filterKey,
        drive,
        send,
      };
    if (controls || status === 14) channel.changes.push(state);
    if (status !== 9 || !value) continue;
    // The game leaves out a note that starts while its channel is silent.
    if (performance && !levelAt(performance.levels[track], time)) continue;
    const sound = bank
      .get(channel.program)
      ?.find(
        ({ keys: range }) =>
          range &&
          value >= range[0] &&
          value <= range[1] &&
          key >= range[2] &&
          key <= range[3],
      );
    if (!sound) {
      missing++;
      continue;
    }
    if (!sources.has(sound.sample)) sources.set(sound.sample, sound);
    const hold = Math.round((off!.time - time) * rate);
    const release = Math.max(
      1,
      Math.round((Math.min(sound.envelope[2], 2000000) * rate) / 1e6),
    );
    length = Math.max(length, start + hold + release);
    voices.push({
      start,
      hold,
      release,
      sound,
      track,
      state,
      next: channel.changes.length,
      /** Semitones above the pitch of the wave. */
      above: key - sound.keys[4],
      key: key - sound.keys[4] + ((sound.keys[5] << 24) >> 24) / 100,
      gain: (value * sound.gain[2]) / 127 ** 2,
    });
  }
  if (!voices.length && !missing) return null;
  if (performance) length = Math.ceil(performance.seconds * rate);
  requireThat(
    length > 0 && length <= rate * 600,
    "No playable instrument mapping or excessive duration",
  );
  await Promise.all(
    Array.from(sources, async ([key, sound]) =>
      samples.set(key, decodeWave(sound, await read(key))),
    ),
  );
  const left = new Float32Array(length),
    right = new Float32Array(length),
    toEcho = new Float32Array(performance ? length : 0),
    glide = 1 / Math.max(1, GLIDE * rate);
  for (const voice of voices) {
    const { start, hold, release, sound, above, key, gain, track } = voice;
    const pcm = samples.get(sound.sample)!;
    const [loopStart, loopEnd, count] = sound.loop || [];
    const [attack, decay, , peak, sustain] = sound.envelope;
    const rise = (attack * rate) / 1e6,
      fall = (decay * rate) / 1e6;
    const { changes } = channels[track],
      levels = performance?.levels[track],
      end = Math.min(hold + release, length - start),
      filter = createFilter();
    let { state, next } = voice,
      step = 0,
      toLeft = 0,
      toRight = 0,
      dry = 1,
      wet = 0,
      volume = -1;
    for (
      let elapsed = 0, position = 0;
      elapsed < end;
      elapsed++, position += step
    ) {
      let changed = elapsed === 0;
      while (changes[next]?.from <= start + elapsed) {
        state = changes[next++];
        changed = true;
      }
      if (changed) {
        const bend = (state.bend * state.bendRange) / 100,
          pitch = key + bend,
          pan = Math.min(127, Math.max(0, state.pan + sound.gain[3] - 64)),
          angle = (pan / 127) * (Math.PI / 2);
        step = Math.min(1.99996, 2 ** (pitch / 12));
        toLeft = Math.cos(angle);
        toRight = Math.sin(angle);
        if (performance) {
          const share = (state.send / 127) * (Math.PI / 2);
          dry = Math.cos(share);
          wet = (Math.sin(share) * (toLeft + toRight)) / 2;
        }
        if (state.filter)
          filter.set(
            state.filter,
            440 * 2 ** ((above + state.filterKey - 64 + bend) / 12),
            rate,
          );
      }
      if (
        count &&
        loopEnd > loopStart &&
        loopEnd <= pcm.length &&
        position >= loopEnd
      )
        position = loopStart + ((position - loopStart) % (loopEnd - loopStart));
      if (position >= pcm.length) break;
      const whole = Math.floor(position),
        fraction = position - whole;
      const wave =
          pcm[whole] * (1 - fraction) + (pcm[whole + 1] || 0) * fraction,
        rough = state.drive ? overdrive(wave, state.drive) : wave,
        sample = state.filter ? filter.next(rough) : rough;
      const age = Math.min(elapsed, hold);
      const envelope =
        age < rise
          ? (peak * age) / rise
          : peak +
            (sustain - peak) * Math.min(1, (age - rise) / Math.max(1, fall));
      const fade = levels ? levelAt(levels, (start + elapsed) / rate) : 1,
        target = (state.volume / 127) * fade;
      volume = volume < 0 ? target : volume + (target - volume) * glide;
      const level =
        ((sample * envelope) / 127) *
        gain *
        volume *
        Math.min(1, (hold + release - elapsed) / release);
      left[start + elapsed] += level * dry * toLeft;
      right[start + elapsed] += level * dry * toRight;
      if (wet) toEcho[start + elapsed] += level * wet;
    }
  }
  if (toEcho.some(Boolean))
    echo(toEcho).forEach((sample, i) => {
      left[i] += sample;
      right[i] += sample;
    });
  let scale = LOUDEST / 32768;
  if (!performance) {
    let peak = 0;
    for (let i = 0; i < length; i++)
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    if (!peak) return { silent: true };
    scale = 0.9 / peak;
  }
  for (const pcm of [left, right])
    for (let i = 0; i < length; i++) pcm[i] *= scale;
  return { channels: [left, right], missing, notes: voices.length };
}
