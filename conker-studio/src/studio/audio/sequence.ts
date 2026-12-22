import type { AudioInfo } from "../types.ts";
// US S1 compact sequences. Expand back-references once, keeping the loop
// trailer on the physical cursor as in the compact sequence player.
import { requireThat } from "../catalog.ts";
import { decodeWave } from "./audio.ts";

type Event = {
  tick: number;
  time?: number;
  tempo?: number;
  track?: number;
  status?: number;
  key?: number;
  value?: number;
  off?: Event;
};
export function schedule(bytes: Uint8Array) {
  const valid = (condition: unknown) =>
    requireThat(condition, "Malformed compact sequence");
  valid(bytes.length >= 68);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const division = view.getUint32(64),
    events: Event[] = [],
    starts = new Set<number>();
  valid(division > 0 && division < 32768);
  for (let track = 0; track < 16; track++) {
    let position = view.getUint32(track * 4);
    if (!position) continue;
    valid(position >= 68 && !starts.has(position));
    starts.add(position);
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
      valid(events.length < 500000);
      let key = next();
      if (key === 255) {
        status = 0;
        const meta = next();
        if (meta === 47) break;
        if (meta === 81) {
          const tempo = next() * 65536 + next() * 256 + next();
          valid(tempo > 0);
          events.push({ tick, tempo });
        } else if (meta === 46) {
          next();
          next();
        } else if (meta === 45) {
          position += 6;
          valid(position <= bytes.length);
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
      if (status === 9) {
        event.off = { tick: tick + variable() };
        events.push(event.off);
      }
    }
  }
  valid(starts.size);
  let time = 0,
    last = 0,
    tempo = 500000;
  for (const event of events.sort((a, b) => a.tick - b.tick)) {
    time += ((event.tick - last) * tempo) / (division * 1e6);
    event.time = time;
    last = event.tick;
    if (event.tempo) tempo = event.tempo;
  }
  return events as (Event & { time: number })[];
}

// A single pass with the instrument, volume, pan and pitch at note onset.
// No runtime effects bus, dynamic mix automation or infinite loop repeats.
export async function renderSequence(
  row: AudioInfo,
  bank: Map<number, AudioInfo[]>,
  read: (key: string) => Promise<Uint8Array>,
) {
  const events = schedule(await read(row.sample));
  const channels = Array.from({ length: 16 }, () => ({
    program: 1,
    major: 0,
    volume: 127,
    pan: 64,
    bend: 0,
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
    if (status === 11) {
      if (key === 32) channel.major = value;
      if (key === 7) channel.volume = value;
      if (key === 10) channel.pan = value;
    }
    if (status === 12) {
      const program = channel.major * 128 + key;
      const instrument = bank.get(program)?.[0];
      if (instrument)
        Object.assign(channel, {
          program,
          volume: instrument.gain[0],
          pan: instrument.gain[1],
        });
    }
    if (status === 14) channel.bend = (value * 128 + key - 8192) / 4096;
    if (status !== 9 || !value) continue;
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
    const start = Math.round(time * rate),
      hold = Math.round((off!.time! - time) * rate);
    const release = Math.max(
      1,
      Math.round((Math.min(sound.envelope[2], 2000000) * rate) / 1e6),
    );
    length = Math.max(length, start + hold + release);
    const pitch =
      key - sound.keys[4] + ((sound.keys[5] << 24) >> 24) / 100 + channel.bend;
    const step = Math.min(1.99996, 2 ** (pitch / 12));
    const gain = (value * channel.volume * sound.gain[2]) / 127 ** 3;
    const pan =
      Math.min(127, Math.max(0, channel.pan + sound.gain[3] - 64)) / 127;
    voices.push({ start, hold, release, step, sound, gain, pan });
  }
  if (!voices.length && !missing) return null;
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
    right = new Float32Array(length);
  for (const { start, hold, release, step, sound, gain, pan } of voices) {
    const pcm = samples.get(sound.sample)!;
    const [loopStart, loopEnd, count] = sound.loop || [];
    const [attack, decay, , peak, sustain] = sound.envelope;
    const rise = (attack * rate) / 1e6,
      fall = (decay * rate) / 1e6;
    for (
      let elapsed = 0, position = 0;
      elapsed < hold + release;
      elapsed++, position += step
    ) {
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
      const sample =
        pcm[whole] * (1 - fraction) + (pcm[whole + 1] || 0) * fraction;
      const age = Math.min(elapsed, hold);
      const envelope =
        age < rise
          ? (peak * age) / rise
          : peak +
            (sustain - peak) * Math.min(1, (age - rise) / Math.max(1, fall));
      const level =
        ((sample * envelope) / 127) *
        gain *
        Math.min(1, (hold + release - elapsed) / release);
      left[start + elapsed] += level * (1 - pan);
      right[start + elapsed] += level * pan;
    }
  }
  let peak = 0;
  for (let i = 0; i < length; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  if (!peak) return { silent: true };
  for (const pcm of [left, right])
    for (let i = 0; i < length; i++) pcm[i] *= 0.9 / peak;
  return { channels: [left, right], missing, notes: voices.length };
}
