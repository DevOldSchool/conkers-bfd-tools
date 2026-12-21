import type { ViewerModel } from "../src/viewer/viewerTypes.ts";
import type { Options, Progress } from "./options.ts";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type {
  Data,
  NativeIndex,
  Catalog,
  Mesh,
  Project,
} from "../src/studio/types.ts";
import { bones, loadClip } from "../src/models/playback.ts";
import { meshVariant } from "../src/studio/models/mesh.ts";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { binary } from "./files.ts";
import {
  createCatalog,
  requireThat,
  textureId,
} from "../src/studio/catalog.ts";
import { unbase64 } from "../src/studio/pack/pack.ts";
import { glb } from "../src/models/export.ts";

type Reader = (key: string) => Promise<Uint8Array<ArrayBuffer>>;
export class Library {
  readonly options: Options;
  private proc?: ChildProcessWithoutNullStreams;
  private pending?: Promise<Catalog> | null;
  cat: Catalog | null = null;
  warnings: string[] = [];
  read: Reader = async () => {
    throw Error("Open a catalogue first");
  };
  constructor(options: Options) {
    this.options = options;
  }
  async open(signal?: AbortSignal, progress: Progress = () => {}) {
    if (this.cat) return this.cat;
    if (this.pending) return this.pending;
    this.pending = this.load(signal, progress);
    try {
      return await this.pending;
    } catch (e) {
      this.close();
      throw e;
    } finally {
      this.pending = null;
    }
  }
  private async load(signal: AbortSignal | undefined, progress: Progress) {
    const { rom, pack } = this.options;
    requireThat(
      rom && existsSync(rom),
      "Set --rom to a US retail file",
      "NO_SOURCE",
    );
    requireThat(existsSync(binary), "Run npm run desktop first", "NO_READER");
    const args = ["--catalogue", rom];
    this.warnings = [];
    if (pack && existsSync(pack)) args.push(pack);
    else {
      // Keep the primary slot empty so an additional layer stays optional.
      args.push("");
      if (pack)
        this.warnings.push(
          "Optional pack missing. Falling back to available layers and originals.",
        );
    }
    for (const file of this.options.layer || []) {
      if (existsSync(file)) args.push(file);
      else this.warnings.push("Optional layer missing");
    }
    const proc = (this.proc = spawn(binary, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    }));
    proc.on("error", () => proc.stdout.destroy());
    proc.stdin.on("error", () => proc.stdout.destroy());
    proc.stderr.on("data", (buf) => {
      for (const m of buf.toString().matchAll(/Progress (\d+)/g))
        progress(+m[1], 100);
    });
    const abort = () => proc.kill();
    signal?.addEventListener("abort", abort, { once: true });
    // Responses are FIFO, binary little-endian length followed by exactly N bytes.
    const iterator = proc.stdout[Symbol.asyncIterator]();
    let pending = Buffer.alloc(0);
    async function take(n: number) {
      const data = new Uint8Array(n);
      for (let offset = 0; offset < n;) {
        if (!pending.length) {
          const chunk = await iterator.next();
          requireThat(
            !chunk.done,
            "Reader stopped. Check the US image, pack and cache.",
            "IMPORT_FAILED",
          );
          pending = chunk.value;
        }
        const len = Math.min(n - offset, pending.length);
        data.set(pending.subarray(0, len), offset);
        pending = pending.subarray(len);
        offset += len;
      }
      return data;
    }
    async function frame() {
      const n = new DataView((await take(4)).buffer).getUint32(0, true);
      requireThat(
        n > 0 && n <= 128 * 1024 * 1024,
        "Missing or oversized asset",
        "NOT_FOUND",
      );
      return take(n);
    }
    try {
      const json = async () =>
        JSON.parse(new TextDecoder().decode(await frame()));
      const data: Data = await json(),
        index: NativeIndex = await json();
      signal?.throwIfAborted();
      let queue: Promise<unknown> = Promise.resolve();
      this.read = (key) => {
        requireThat(
          typeof key === "string" && /^[\w.-]+$|^hd\/[\w.-]+$/.test(key),
          "Invalid asset key",
        );
        const next = queue.then(() => {
          proc.stdin.write(key + "\n");
          return frame();
        });
        queue = next.catch(() => {});
        return next;
      };
      for (const item of data.layers || [])
        if (item.error) this.warnings.push(item.error);
      this.cat = createCatalog(data, index, await this.read("sequence-bank"));
      progress(100, 100);
      return this.cat;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }
  close() {
    this.proc?.kill();
    this.cat = null;
  }
  async model(id: string) {
    const cat = this.cat;
    requireThat(cat, "Open a catalogue first");
    const r = cat.get(id);
    requireThat(r.kind === "model", "Expected model ID");
    const m: ViewerModel & Mesh = JSON.parse(
      new TextDecoder().decode(await this.read(r.key + ".json")),
    );
    m.id = r.key;
    m.animations = new Map();
    m.rec = cat.data.items[m.id];
    return {
      m,
      bones,
      getClip: (route: string) => {
        const row = cat.get(route);
        requireThat(
          row.kind === "route" && row.model === m.id,
          "Choose a route of the selected model",
        );
        return loadClip(m, row.slot, this.read);
      },
    };
  }
  async exportModel(
    id: string,
    routes: string[],
    layer: string,
    project: Project | undefined,
    signal: AbortSignal,
    progress: Progress,
  ) {
    const cat = this.cat;
    requireThat(cat, "Open a catalogue first");
    const { m, getClip } = await this.model(id);
    const read = async (key: string) => {
      if (layer === "Project" && key.startsWith("hd/")) {
        const v = project!.edits[textureId(key.slice(3))];
        if (v?.png) return unbase64(v.png).buffer;
      }
      return (await this.read(cat.layers.resolve(key))).buffer;
    };
    const png = new Set(Object.keys(cat.layers.files));
    const parts = m.parts.map((part) => ({
      ...part,
      hd: !!(
        part.image &&
        (png.has("hd/" + part.image) ||
          (layer === "Project" && project!.edits[textureId(part.image)]))
      ),
    }));
    requireThat(new Set(routes).size === routes.length, "Duplicate route");
    async function* clips() {
      for (const [i, key] of routes.entries()) {
        signal.throwIfAborted();
        const clip = await getClip(key);
        requireThat(clip, "Missing animation");
        yield clip;
        progress(i + 1, routes.length);
      }
    }
    const edit = layer === "Project" ? project?.edits[id] : undefined;
    return glb(
      {
        ...meshVariant({ ...m, parts }, edit?.points ? edit : null),
        blenderNames: true,
      },
      clips(),
      layer !== "Original",
      read,
    );
  }
}
