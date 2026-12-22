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
export function musicPlan(catalog: Catalog, row: Asset) {
  const triggers = catalog
    .refs(row.id)
    .outgoing.filter(
      (edge) => edge.to.startsWith("stream:") && Number.isFinite(edge.seconds),
    );
  if (!triggers.length) return null;
  const sloprano = row.slot === 66 && catalog.source === usSource;
  const streams = triggers.map((edge) => ({
    row: catalog.get(edge.to),
    seconds: edge.seconds!,
    role: "Sequence trigger",
  }));
  if (sloprano) {
    streams.push(
      { row: catalog.get("stream:237"), seconds: 112.09542, role: "Reaction" },
      { row: catalog.get("stream:271"), seconds: 0.124263, role: "Ending" },
      { row: catalog.get("stream:272"), seconds: 25.144581, role: "Ending" },
    );
  }
  return { streams, closing: sloprano ? catalog.get("sequence:74") : null };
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
  catalog: Catalog,
  cues: Cue[] | undefined,
  rate: number,
) {
  if (!cues) return [];
  const profile =
    catalog.source === usSource && cues.some((cue) => cue.id === "stream:239");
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
      const startSample = sample(from),
        endSample = sample(to);
      if (text && startSample < endSample)
        lines.push({
          ...source,
          stream: id,
          start: startSample,
          end: endSample,
          text,
        });
    }
    if (profile && verses[id]) {
      const [verse, first, times] = verses[id];
      const script = "script:53:" + verse;
      const pages = catalog.get(script)?.texts?.[0]?.split("\xbd") ?? [];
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
      const row = catalog.get(id),
        track = nativeTrack(row);
      const clock = profile ? slopranoClock : row.rate;
      for (const line of track?.lines ?? [])
        add(line.start / clock, line.end / clock, line.text, {
          script: track!.script,
          index: line.index,
          page: line.page,
        });
    }
  }
  return lines.sort((a, b) => a.start - b.start);
}

// Drop only all-zero stereo frames inside the three reviewed pauses. The
// actual boundaries vary a little with the envelope and resampling method.
function pauses(channels: Channels) {
  const [leftChannel, rightChannel] = channels;
  return [
    [1918562, 2004512],
    [3449682, 3545754],
    [4729398, 4795780],
  ].flatMap(([start, end]) => {
    const mid = (start + end) >> 1;
    let left = mid,
      right = mid;
    while (
      left > start &&
      leftChannel[left - 1] === 0 &&
      rightChannel[left - 1] === 0
    )
      left--;
    while (right < end && leftChannel[right] === 0 && rightChannel[right] === 0)
      right++;
    return right > left ? [[left, right]] : [];
  });
}
function compact(frame: number, cuts: number[][]) {
  return (
    frame -
    cuts.reduce(
      (sum, [start, end]) => sum + Math.max(0, Math.min(frame, end) - start),
      0,
    )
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
  const finish = Math.max(main, ...cues.map((cue) => cue.start + cue.length));
  const closing = plan.closing
    ? await renderSequence(plan.closing, bank, read)
    : null;
  const length = finish + (closing?.channels?.[0].length ?? 0);
  requireThat(length <= rate * 600, "Excessive mix duration");
  const instruments = base.channels.map((channel, i) => {
    const out = new Float32Array(length);
    let from = 0;
    for (const [start, end] of cuts) {
      out.set(channel.subarray(from, start), compact(from, cuts));
      from = end;
    }
    out.set(channel.subarray(from), compact(from, cuts));
    if (closing?.channels) out.set(closing.channels[i], finish);
    return out;
  });
  const vocals = Array.from(
    { length: cues.some((cue) => cue.pcm.length === 2) ? 2 : 1 },
    () => new Float32Array(length),
  );
  for (const cue of cues) {
    vocals.forEach((out, channel) => {
      const samples = cue.pcm[channel] ?? cue.pcm[0];
      for (let sample = 0; sample < cue.length; sample++) {
        const position = (sample * clock) / rate,
          whole = Math.floor(position),
          fraction = position - whole;
        out[cue.start + sample] +=
          0.47 *
          (samples[whole] * (1 - fraction) +
            (samples[whole + 1] ?? 0) * fraction);
      }
    });
  }
  // Keep both stems at the same gain in every mode, with headroom for
  // overlap. Switching or summing the stems preserves the balance.
  let peak = 0;
  for (let channel = 0; channel < 2; channel++) {
    const backing = instruments[channel],
      voice = vocals[channel] ?? vocals[0];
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
  return result.channels.map((backing, channel) => {
    const voice = result.vocals![channel] ?? result.vocals![0],
      out = new Float32Array(backing.length);
    for (let i = 0; i < out.length; i++) out[i] = backing[i] + voice[i];
    return out;
  });
}
