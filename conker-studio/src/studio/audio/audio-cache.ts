import type { Asset, Catalog } from "../types.ts";
import AudioWorker from "./audio-worker.ts?worker&inline";
import { musicPlan } from "./music.ts";

import type { Channels, Cue } from "./music.ts";
import type { Performance } from "./sequence.ts";
export type AudioJob = {
  key: string;
  row: Asset;
  bank: Catalog["instruments"] | null;
  plan: ReturnType<typeof musicPlan>;
  performance?: Performance;
};
export type Rendered<T> = {
  tracks?: Record<string, T & { lines: number[][] | null }>;
  missing?: number;
  closing?: number;
  cues?: Cue[];
  silent?: boolean;
  blank?: boolean;
};
type Decoded = Rendered<{ channels: Channels }>;
type Cached = Rendered<{ buffer: AudioBuffer }> & { size: number };
type Lane = {
  queue: Promise<unknown>;
  latest?: string;
  worker?: Worker | null;
};
type Read = (key: string) => Promise<Uint8Array<ArrayBuffer>>;
type Reply = { error: string } | { key: string } | { value: Decoded };
const ready = new Map<string, Cached>(),
  pending = new Map<string, Promise<Cached>>();
// A long score must not block ordinary effects or dialogue auditions.
const scores: Lane = { queue: Promise.resolve() },
  sounds: Lane = { queue: Promise.resolve() },
  performances: Lane = { queue: Promise.resolve() };
let used = 0;
const limit = 192 * 1024 * 1024;

function run(lane: Lane, input: AudioJob, read: Read) {
  return new Promise<Decoded>((resolve, reject) => {
    const current = (lane.worker ??= new AudioWorker());
    function failed(error: unknown) {
      current.terminate();
      lane.worker = null;
      reject(error);
    }
    current.onerror = (event) =>
      failed(Error(event.message || "Audio worker unavailable"));
    current.onmessageerror = () =>
      failed(Error("Invalid audio worker response"));
    current.onmessage = async ({ data }: MessageEvent<Reply>) => {
      if ("error" in data) return failed(Error(data.error));
      if ("value" in data) return resolve(data.value);
      const key = data.key;
      try {
        const bytes = await read(key);
        current.postMessage({ key, bytes }, [bytes.buffer]);
      } catch (error) {
        current.postMessage({
          key,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };
    current.postMessage(input);
  });
}

// Hold ready Web Audio buffers across selections. Share an in-flight render
// and serialize misses to bound peak memory during rapid browsing.
export function sourceAudio(
  catalog: Catalog,
  row: Asset,
  read: Read,
  makeBuffer: (channels: Channels, rate: number) => AudioBuffer,
) {
  const key = catalog.source + "/" + row.sample;
  const sequence = row.format === "Sequence",
    lane = sequence ? scores : sounds;
  if (sequence) lane.latest = key;
  if (ready.has(key)) {
    const hit = ready.get(key)!;
    ready.delete(key);
    ready.set(key, hit);
    return Promise.resolve(hit);
  }
  if (pending.has(key)) return pending.get(key)!;
  const job = lane.queue
    .then(async () => {
      // Finish the active render, but skip queued scores the user passed over.
      if (sequence && lane.latest !== key)
        throw new DOMException("Selection changed", "AbortError");
      const decoded = await run(
        lane,
        {
          key,
          row,
          bank: sequence ? catalog.instruments : null,
          plan: sequence ? musicPlan(catalog, row) : null,
        },
        read,
      );
      let size = 0;
      const tracks: NonNullable<Cached["tracks"]> = {};
      for (const [mode, track] of Object.entries(decoded.tracks ?? {})) {
        const buffer = makeBuffer(track.channels, row.rate);
        size += buffer.length * buffer.numberOfChannels * 4;
        tracks[mode] = { buffer, lines: track.lines };
      }
      const result: Cached = {
        ...decoded,
        size,
        tracks: decoded.tracks ? tracks : undefined,
      };
      if (size <= limit) {
        while (used + size > limit) {
          const first = ready.keys().next().value!;
          used -= ready.get(first)!.size;
          ready.delete(first);
        }
        used += size;
        ready.set(key, result);
      }
      return result;
    })
    .finally(() => pending.delete(key));
  pending.set(key, job);
  lane.queue = job.catch(() => {});
  return job;
}

/** Renders a sequence as a cutscene plays it. Null if nothing is heard. */
export function performedAudio(
  catalog: Catalog,
  row: Asset,
  performance: Performance,
  read: Read,
  /** Whether it is still needed when its turn comes. */
  wanted: () => boolean,
) {
  const job = performances.queue.then(async () => {
    if (!wanted()) return null;
    const { tracks } = await run(
      performances,
      { key: "", row, bank: catalog.instruments, plan: null, performance },
      read,
    );
    return tracks?.Original.channels ?? null;
  });
  performances.queue = job.catch(() => {});
  return job;
}
