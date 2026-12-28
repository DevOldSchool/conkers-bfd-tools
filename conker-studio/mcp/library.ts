import type { ViewerModel } from "../src/viewer/viewerTypes.ts";
import type { Options, Progress } from "./options.ts";
import type {
  Asset,
  Data,
  Edit,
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
  catalog: Catalog | null = null;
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
    if (this.catalog) return this.catalog;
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
    requireThat(this.catalog, "Open a catalogue first");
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
      const catalog = createCatalog(
        data,
        index,
        await reader.request("sequence-bank"),
        this.read,
      );
      this.warnings = warnings;
      this.sources = sources;
      this.catalog = catalog;
      progress(100, 100);
      return catalog;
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
    this.catalog = null;
  }
  async model(id: string) {
    const catalog = this.catalog;
    requireThat(catalog, "Open a catalogue first");
    const asset = catalog.get(id);
    requireThat(asset.kind === "model", "Expected model ID");
    const model: ViewerModel & Mesh = JSON.parse(
      new TextDecoder().decode(await this.read(asset.key + ".json")),
    );
    model.id = asset.key;
    model.animations = new Map();
    model.rec = catalog.data.items[model.id];
    return {
      m: model,
      bones,
      getClip: (route: string) => {
        const row = catalog.get(route);
        requireThat(
          row.kind === "route" && row.model === model.id,
          "Choose a route of the selected model",
        );
        return loadClip(model, row.slot, this.read);
      },
    };
  }
  /** Reads a texture, falling back from the project to packs to the ROM. */
  async textureLayer(texture: Asset, layer: string, edit?: Edit) {
    const catalog = this.catalog;
    requireThat(catalog, "Open a catalogue first");
    if (layer === "Project" && edit?.png)
      return { bytes: unbase64(edit.png), resolved: "Project" };
    const isHd = !!texture.hd && layer !== "Original";
    return {
      bytes: await this.read(
        catalog.layers.resolve((isHd ? "hd/" : "") + texture.image),
      ),
      resolved: isHd ? "HD" : "Original",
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
    const catalog = this.catalog;
    requireThat(catalog, "Open a catalogue first");
    const { m: model, getClip } = await this.model(id);
    const read = async (key: string) => {
      if (layer === "Project" && key.startsWith("hd/")) {
        const edit = project!.edits[textureId(key.slice(3))];
        if (edit?.png) return unbase64(edit.png).buffer;
      }
      return (await this.read(catalog.layers.resolve(key))).buffer;
    };
    const png = new Set(Object.keys(catalog.layers.files));
    const parts = model.parts.map((part) => ({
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
        ...meshVariant({ ...model, parts }, edit?.points ? edit : null),
        blenderNames: true,
      },
      clips(),
      layer !== "Original",
      read,
    );
  }
}
