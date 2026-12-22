import type { ViewerModel } from "../src/viewer/viewerTypes.ts";
import type { Options, Progress } from "./options.ts";
import type {
  Data,
  NativeIndex,
  Catalog,
  Mesh,
  Project,
} from "../src/studio/types.ts";
import { bones, loadClip } from "../src/models/playback.ts";
import { meshVariant } from "../src/studio/models/mesh.ts";
import { existsSync } from "node:fs";
import { binary } from "./files.ts";
import { NativeReader, type ReaderCommand } from "./reader.ts";
import {
  createCatalog,
  requireThat,
  textureId,
} from "../src/studio/catalog.ts";
import { unbase64 } from "../src/studio/pack/pack.ts";
import { glb } from "../src/models/export.ts";

// Identifies the inputs by content, so a restart can tell whether they changed.
const sourceKey = (data: Data) =>
  JSON.stringify([
    data.sourceId,
    data.packId ?? null,
    (data.layers || []).map((layer) => layer.id ?? null),
  ]);

type ReadAsset = (key: string) => Promise<Uint8Array<ArrayBuffer>>;
export class Library {
  readonly options: Options;
  private readonly command: ReaderCommand;
  private reader?: NativeReader;
  private pending?: Promise<Catalog> | null;
  private queue: Promise<unknown> = Promise.resolve();
  private sources = "";
  private closed = false;
  cat: Catalog | null = null;
  warnings: string[] = [];
  // Tests supply a small stand-in for the native reader.
  constructor(
    options: Options,
    command: ReaderCommand = { command: binary, args: [] },
  ) {
    this.options = options;
    this.command = command;
  }
  async open(signal?: AbortSignal, progress: Progress = () => {}) {
    if (this.cat) return this.cat;
    if (this.pending) return this.pending;
    this.pending = this.load(signal, progress);
    try {
      return await this.pending;
    } finally {
      this.pending = null;
    }
  }
  // Requests run one at a time because replies carry no key.
  readonly read: ReadAsset = async (key) => {
    requireThat(this.cat, "Open a catalogue first");
    requireThat(
      typeof key === "string" && /^[\w.-]+$|^hd\/[\w.-]+$/.test(key),
      "Invalid asset key",
    );
    const next = this.queue.then(async () =>
      (await this.liveReader()).request(key),
    );
    this.queue = next.catch(() => {});
    return next;
  };
  private async load(signal: AbortSignal | undefined, progress: Progress) {
    const { reader, data, index, warnings } = await this.start(
      signal,
      progress,
    );
    try {
      for (const item of data.layers || [])
        if (item.error) warnings.push(item.error);
      const sources = sourceKey(data);
      const cat = createCatalog(
        data,
        index,
        await reader.request("sequence-bank"),
      );
      this.warnings = warnings;
      this.sources = sources;
      this.cat = cat;
      progress(100, 100);
      return cat;
    } catch (error) {
      reader.stop();
      throw error;
    }
  }
  // Restart on the next read, not on the next tool call. Unsaved edits can then
  // still be saved while the ROM or a pack is out of reach.
  private async liveReader() {
    if (this.reader?.alive) return this.reader;
    const { reader, data } = await this.start(undefined, () => {});
    if (sourceKey(data) !== this.sources) {
      // The open project refers to records of the original catalogue.
      reader.stop();
      requireThat(
        false,
        "The ROM or packs changed. Save, then restart the MCP server.",
        "SOURCE_MISMATCH",
      );
    }
    return reader;
  }
  private async start(signal: AbortSignal | undefined, progress: Progress) {
    // A cancelled import may still be removing its temporary folder.
    await this.reader?.closed;
    signal?.throwIfAborted();
    requireThat(!this.closed, "The server is closing", "UNAVAILABLE");
    const { rom, pack } = this.options;
    requireThat(
      rom && existsSync(rom),
      "Set --rom to a US retail file",
      "NO_SOURCE",
    );
    const { command } = this.command;
    requireThat(existsSync(command), "Run npm run desktop first", "NO_READER");
    const args = [...this.command.args, "--catalogue", rom];
    const warnings: string[] = [];
    if (pack && existsSync(pack)) args.push(pack);
    else {
      // Keep the primary slot empty so an additional layer stays optional.
      args.push("");
      if (pack)
        warnings.push(
          "Optional pack missing. Falling back to available layers and originals.",
        );
    }
    for (const file of this.options.layer || []) {
      if (existsSync(file)) args.push(file);
      else warnings.push("Optional layer missing");
    }
    const reader = new NativeReader({ command, args }, (percent) =>
      progress(percent, 100),
    );
    this.reader = reader;
    const abort = () => reader.stop();
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const json = async () =>
        JSON.parse(new TextDecoder().decode(await reader.frame()));
      const data: Data = await json();
      const index: NativeIndex = await json();
      signal?.throwIfAborted();
      return { reader, data, index, warnings };
    } catch (error) {
      reader.stop();
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }
  close() {
    this.closed = true;
    this.reader?.stop();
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
