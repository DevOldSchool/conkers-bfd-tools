import type { AudioInfo, Asset, Catalog, Caption } from "../types.ts";
import { displayText, nativeTrack } from "./dialogue.ts";
import { renderSequence } from "./sequence.ts";
import { decodeAudio } from "./audio.ts";
import { requireThat } from "../catalog.ts";

// US Sloprano listening profile. The five controller events come from the
// selected ROM. The reaction, ending order, clock and join estimates follow
// the decomp soundtrack review. No recordings are bundled.
export const modes = ["Full mix", "Instrumental", "Vocals"];
const usSource = "4cbadd3c4e0729dec46af64ad018050eada4f47a";
export type Cue = { id: string; role: string; start: number; length: number };
export type Channels = (Float32Array | Int16Array)[];
export interface Mix {
  channels: Channels;
  vocals?: Float32Array[];
  missing?: number;
  cues?: Cue[];
  closing?: number;
}
export function musicPlan(cat: Catalog, row: Asset) {
  const triggers = cat
    .refs(row.id)
    .outgoing.filter(
      (e) => e.to.startsWith("stream:") && Number.isFinite(e.seconds),
    );
  if (!triggers.length) return null;
  const sloprano = row.slot === 66 && cat.source === usSource;
  const streams = triggers.map((e) => ({
    row: cat.get(e.to),
    seconds: e.seconds!,
    role: "Sequence trigger",
  }));
  if (sloprano) {
    streams.push(
      { row: cat.get("stream:237"), seconds: 112.09542, role: "Reaction" },
      { row: cat.get("stream:271"), seconds: 0.124263, role: "Ending" },
      { row: cat.get("stream:272"), seconds: 25.144581, role: "Ending" },
    );
  }
  return { streams, closing: sloprano ? cat.get("sequence:74") : null };
}

// The US song scripts use a shared text block per verse, without ordinary
// speech events. Boundaries measured by ear in seconds from each clip's
// start include a final stop. The second verse spans two streams.
const verses: Record<string, [number, number, number[]]> = {
  "stream:239": [0, 0, [0, 4.5, 8.35, 9.45, 11.9, 14.95, 18.65]],
  "stream:240": [1, 0, [0, 5.1, 7.05, 9.4]],
  "stream:241": [1, 3, [0, 2.25, 5.1, 9.45]],
  "stream:242": [
    2,
    0,
    [
      0, 3.45, 5.03, 6.95, 8.67, 10.25, 11.55, 12.95, 13.64, 14.31, 14.94, 15.6,
      15.96, 16.52, 16.86, 20.25,
    ],
  ],
};
const slopranoClock = 22018;

export function musicCaptions(
  cat: Catalog,
  cues: Cue[] | undefined,
  rate: number,
) {
  if (!cues) return [];
  const profile =
    cat.source === usSource && cues.some((c) => c.id === "stream:239");
  const lines: Caption[] = [];
  for (const { id, start, length } of cues) {
    const sample = (seconds: number) =>
      start + Math.min(length, Math.round(seconds * rate));
    function add(
      from: number,
      to: number,
      text: string,
      source: Partial<Caption>,
    ) {
      const a = sample(from),
        b = sample(to);
      if (text && a < b)
        lines.push({ ...source, stream: id, start: a, end: b, text });
    }
    if (profile && verses[id]) {
      const [verse, first, times] = verses[id];
      const script = "script:53:" + verse;
      const pages = cat.get(script)?.texts?.[0]?.split("\xbd") ?? [];
      for (let i = 0; i < times.length - 1; i++) {
        const page = first + i;
        add(times[i], times[i + 1], displayText(pages[page] ?? ""), {
          script,
          index: 0,
          page,
        });
      }
    } else if (profile && id === "stream:238") {
      add(0, 11.5, "[Sustained note]", { descriptive: true });
    } else if (profile && id === "stream:237") {
      add(0, 2.4, "[A voice offers more caviar]", { descriptive: true });
    } else {
      const row = cat.get(id),
        track = nativeTrack(row);
      const clock = profile ? slopranoClock : row.rate;
      for (const l of track?.lines ?? [])
        add(l.start / clock, l.end / clock, l.text, {
          script: track!.script,
          index: l.index,
          page: l.page,
        });
    }
  }
  return lines.sort((a, b) => a.start - b.start);
}

// Drop only all-zero stereo frames inside the three reviewed pauses. The
// actual boundaries vary a little with the envelope and resampling method.
function pauses(channels: Channels) {
  const [l, r] = channels;
  return [
    [1918562, 2004512],
    [3449682, 3545754],
    [4729398, 4795780],
  ].flatMap(([a, b]) => {
    const mid = (a + b) >> 1;
    let left = mid,
      right = mid;
    while (left > a && l[left - 1] === 0 && r[left - 1] === 0) left--;
    while (right < b && l[right] === 0 && r[right] === 0) right++;
    return right > left ? [[left, right]] : [];
  });
}
function compact(frame: number, cuts: number[][]) {
  return (
    frame -
    cuts.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(frame, b) - a), 0)
  );
}

export async function renderMusic(
  row: Asset,
  bank: Map<number, AudioInfo[]>,
  read: (key: string) => Promise<Uint8Array>,
  plan: ReturnType<typeof musicPlan>,
) {
  const base = await renderSequence(row, bank, read);
  if (!plan) return base;
  requireThat(base?.channels, "No backing track for vocal mix");
  const { rate } = row;
  const cuts = plan.closing ? pauses(base.channels) : [];
  const main = compact(base.channels[0].length, cuts);
  const clock = plan.closing ? slopranoClock : rate;
  const cues = [];
  for (const { row: stream, seconds, role } of plan.streams) {
    const pcm = await decodeAudio(stream, await read(stream.sample));
    const frame = Math.round(seconds * rate);
    const start =
      role === "Ending"
        ? main + frame
        : role === "Reaction"
          ? frame
          : compact(frame, cuts) + (plan.closing ? Math.round(0.1 * rate) : 0);
    cues.push({
      id: stream.id,
      role,
      start,
      pcm,
      length: Math.ceil((pcm[0].length * rate) / clock),
    });
  }
  // The sequence drives one voice player. Reactions are independent.
  cues.sort((a, b) => a.start - b.start);
  let previous;
  for (const cue of cues) {
    if (cue.role === "Reaction") continue;
    if (previous)
      previous.length = Math.min(previous.length, cue.start - previous.start);
    previous = cue;
  }
  const finish = Math.max(main, ...cues.map((c) => c.start + c.length));
  const closing = plan.closing
    ? await renderSequence(plan.closing, bank, read)
    : null;
  const length = finish + (closing?.channels?.[0].length ?? 0);
  requireThat(length <= rate * 600, "Excessive mix duration");
  const instruments = base.channels.map((channel, i) => {
    const out = new Float32Array(length);
    let from = 0;
    for (const [a, b] of cuts) {
      out.set(channel.subarray(from, a), compact(from, cuts));
      from = b;
    }
    out.set(channel.subarray(from), compact(from, cuts));
    if (closing?.channels) out.set(closing.channels[i], finish);
    return out;
  });
  const vocals = Array.from(
    { length: cues.some((c) => c.pcm.length === 2) ? 2 : 1 },
    () => new Float32Array(length),
  );
  for (const cue of cues) {
    vocals.forEach((out, ch) => {
      const src = cue.pcm[ch] ?? cue.pcm[0];
      for (let i = 0; i < cue.length; i++) {
        const x = (i * clock) / rate,
          j = Math.floor(x),
          f = x - j;
        out[cue.start + i] += 0.47 * (src[j] * (1 - f) + (src[j + 1] ?? 0) * f);
      }
    });
  }
  // Keep both stems at the same gain in every mode, with headroom for
  // overlap. Switching or summing the stems preserves the balance.
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const backing = instruments[ch],
      voice = vocals[ch] ?? vocals[0];
    for (let i = 0; i < length; i++)
      peak = Math.max(
        peak,
        Math.abs(backing[i] + voice[i]),
        Math.abs(voice[i]),
      );
  }
  const gain = Math.min(1, 0.94 / peak);
  for (const channel of [...instruments, ...vocals])
    for (let i = 0; i < length; i++) channel[i] *= gain;
  return {
    channels: instruments,
    vocals,
    missing: base.missing + (closing?.missing ?? 0),
    cues: cues.map(({ id, role, start, length }) => ({
      id,
      role,
      start,
      length,
    })),
    closing: closing ? finish : undefined,
  };
}

export function mixChannels(result: Mix, mode: string) {
  if (!result.vocals || mode === "Instrumental") return result.channels;
  if (mode === "Vocals")
    return [result.vocals[0], result.vocals[1] ?? result.vocals[0]];
  return result.channels.map((backing, ch) => {
    const voice = result.vocals![ch] ?? result.vocals![0],
      out = new Float32Array(backing.length);
    for (let i = 0; i < out.length; i++) out[i] = backing[i] + voice[i];
    return out;
  });
}
