import { decodeAudio, peaks } from "./audio.ts";
import { renderMusic, mixChannels, modes } from "./music.ts";
import { renderSequence } from "./sequence.ts";

// A dedicated worker processes one request at a time. Only the WebView
// talks to the native reader. Transfer ownership of source and PCM buffers.
import type { AudioJob, Rendered } from "./audio-cache.ts";
import type { Channels, Mix } from "./music.ts";
const reads = new Map<
  string,
  { resolve: (value: Uint8Array) => void; reject: (error: Error) => void }
>();
function read(key: string) {
  return new Promise<Uint8Array>((resolve, reject) => {
    reads.set(key, { resolve, reject });
    self.postMessage({ key });
  });
}

// Persist only source-derived sequence stems. No user audio or edits.
// Increment the version when the renderer or timing profile changes.
const version = 2;
const budget = 256 * 1024 * 1024;
function request<T>(pending: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error);
  });
}
let opening: Promise<IDBDatabase> | undefined;
async function database() {
  if (!opening) {
    const openRequest = indexedDB.open("studio-sequence-previews", version);
    openRequest.onupgradeneeded = () => {
      const db = openRequest.result;
      if (db.objectStoreNames.contains("renders"))
        db.deleteObjectStore("renders");
      db.createObjectStore("renders");
    };
    opening = request(openRequest).then((db) => {
      db.onversionchange = () => db.close();
      return db;
    });
  }
  return opening;
}
async function cached(key: string): Promise<Mix | undefined> {
  const db = await database();
  return request(db.transaction("renders").objectStore("renders").get(key));
}
async function save(key: string, result: Mix) {
  const size = [...result.channels, ...(result.vocals ?? [])].reduce(
    (total, channel) => total + channel.byteLength,
    0,
  );
  if (size > budget) return;
  const db = await database();
  const transaction = db.transaction("renders", "readwrite"),
    store = transaction.objectStore("renders");
  const done = new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  // A small directory avoids reading every PCM array during eviction.
  const get = store.get("directory");
  get.onsuccess = () => {
    const entries = (
      (get.result ?? []) as { key: string; size: number }[]
    ).filter((entry) => entry.key !== key);
    let total = entries.reduce((total, entry) => total + entry.size, size);
    while (total > budget) {
      const oldest = entries.shift()!;
      store.delete(oldest.key);
      total -= oldest.size;
    }
    store.put(result, key);
    store.put([...entries, { key, size }], "directory");
  };
  return done;
}
async function perform({ row, bank, performance }: AudioJob) {
  const result = await renderSequence(row, bank!, read, performance!);
  if (!result?.channels) return self.postMessage({ value: { silent: true } });
  self.postMessage(
    { value: { tracks: { Original: { ...result, lines: null } } } },
    { transfer: result.channels.map((channel) => channel.buffer) },
  );
}
async function decode({ row, bank, plan, key }: AudioJob) {
  const sequence = row.format === "Sequence";
  let result: Mix | { silent: boolean; channels?: never } | null | undefined =
    sequence ? await cached(key).catch(() => null) : null;
  if (!result) {
    result = sequence
      ? await renderMusic(row, bank!, read, plan)
      : { channels: await decodeAudio(row, await read(row.sample)) };
    if (sequence && result?.channels)
      await save(key, result).catch(() => {
        /* Optional storage may be unavailable. */
      });
  }
  if (!result?.channels)
    return self.postMessage({ value: result ?? { blank: true } });
  const tracks: NonNullable<Rendered<{ channels: Channels }>["tracks"]> = {};
  const buffers = new Set<ArrayBuffer>();
  for (const mode of result.vocals ? modes : ["Original"]) {
    const channels = mixChannels(result, mode);
    for (const channel of channels) buffers.add(channel.buffer as ArrayBuffer);
    tracks[mode] = {
      channels,
      lines: sequence ? peaks(channels[0], channels[0].length) : null,
    };
  }
  self.postMessage(
    {
      value: {
        tracks,
        missing: result.missing,
        cues: result.cues,
        closing: result.closing,
      },
    },
    { transfer: [...buffers] },
  );
}
self.onmessage = ({
  data,
}: MessageEvent<
  AudioJob | { key: string; bytes: Uint8Array } | { key: string; error: string }
>) => {
  if ("row" in data) {
    (data.performance ? perform : decode)(data).catch((error) =>
      self.postMessage({ error: error.message }),
    );
  } else {
    const wait = reads.get(data.key)!;
    reads.delete(data.key);
    if ("error" in data) wait.reject(Error(data.error));
    else wait.resolve(data.bytes);
  }
};
