import { strToU8, unzipSync, zipSync } from "fflate";
import type {
  Asset,
  Catalog,
  CutsceneEdit,
  Project,
  ScriptEdit,
} from "../types.ts";
import { requireThat } from "../catalog.ts";
import { patchCutscene } from "../scenes/cutsceneEdit.ts";
import { patchProgram } from "../scripts/eventProgram.ts";
import type { ScriptPatch } from "../scripts/scriptPatch.ts";
import loaders from "./scriptLoader.json" with { type: "json" };
import { digest, unbase64, type plan } from "./pack.ts";

/** A mod ID follows the rules of a C identifier. */
export const modId = (project: Project) =>
  "studio_" +
  (project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "scripts");

const CUTSCENE = 0x8000;
/** How the loader's table names a script. A cutscene counts within its scene. */
export function scriptId({
  kind,
  scene,
  native,
}: Pick<Asset, "kind" | "scene" | "native">) {
  if (kind !== "script") return native;
  requireThat(scene < 0x80 && native < 0x100, "Unknown cutscene number");
  return CUTSCENE | (scene << 8) | native;
}

async function patchScript(catalog: Catalog, project: Project, row: Asset) {
  const edit = project.edits[row.id];
  return edit.kind === "cutscene"
    ? patchCutscene(await catalog.cutscene(row.id), row, edit as CutsceneEdit)
    : patchProgram(await catalog.program(row.id), row, edit as ScriptEdit);
}

/** One entry of the table that integrations/recomp/script-loader reads. */
function tableEntry(id: number, patch: ScriptPatch) {
  const padded = (size: number) => (size + 3) & ~3;
  const byteCount = patch.runs.reduce(
    (total, { added }) => total + 8 + padded(added.length),
    0,
  );
  const bytes = new Uint8Array(16 + byteCount),
    view = new DataView(bytes.buffer);
  view.setUint16(0, id);
  view.setUint16(2, patch.oldSize);
  view.setUint32(4, patch.oldSum);
  view.setUint16(8, patch.newSize);
  view.setUint16(10, patch.runs.length);
  view.setUint32(12, byteCount);
  let at = 16;
  for (const { from, size, added } of patch.runs) {
    view.setUint16(at, from);
    view.setUint16(at + 2, size);
    view.setUint16(at + 4, added.length);
    bytes.set(added, at + 8);
    at += 8 + padded(added.length);
  }
  return bytes;
}

/** Only a playtest's loader can open an event or a cutscene by itself. */
const loaderFor = (start?: number) =>
  start === undefined ? loaders.mod : loaders.playtest;

/** Fills in the loader's empty table. */
function modCode(entries: Uint8Array[], start?: number) {
  const loader = loaderFor(start);
  const before = unbase64(loader.before),
    after = unbase64(loader.after);
  const used = entries.reduce((total, entry) => total + entry.length, 0);
  requireThat(
    used <= loaders.editBytes,
    "This mod has too many script changes",
    "OUT_OF_RANGE",
  );
  const code = new Uint8Array(
    before.length + 4 + loaders.editBytes + after.length,
  );
  code.set(before);
  const view = new DataView(code.buffer);
  view.setUint32(before.length, entries.length);
  let at = before.length + 4;
  for (const entry of entries) {
    code.set(entry, at);
    at += entry.length;
  }
  code.set(after, code.length - after.length);
  // The word after the edits, where 0 stands for no script.
  if (start !== undefined)
    view.setUint32(code.length - after.length, start + 1);
  return code;
}

const counted = (count: number, name: string) =>
  count ? [`${count} ${name}${count === 1 ? "" : "s"}`] : [];

/** Writes a Recomp mod that changes scripts of the game. It holds no game data. */
export async function buildScriptMod(
  catalog: Catalog,
  project: Project,
  preview: ReturnType<typeof plan>,
  signal?: AbortSignal,
  progress: (done: number, total: number) => void = () => {},
  /** The script a playtest opens with. An event has its program's number. */
  start?: Asset,
) {
  const entries: Uint8Array[] = [];
  for (const file of preview.files) {
    signal?.throwIfAborted();
    const row = catalog.get(file.id);
    const entry = tableEntry(
      scriptId(row),
      await patchScript(catalog, project, row),
    );
    file.sha256 = file.packSha256 = await digest(entry);
    entries.push(entry);
    progress(entries.length, preview.files.length);
  }
  const cutscenes = preview.files.filter(
    ({ id }) => catalog.get(id).kind === "script",
  ).length;
  const changed = [
    ...counted(entries.length - cutscenes, "event script"),
    ...counted(cutscenes, "cutscene"),
  ].join(" and ");
  const manifest = {
    game_id: "conker",
    id: modId(project),
    version: preview.version,
    display_name: project.name,
    description:
      `Changes ${changed}. Made with Conker Studio. ` +
      "Turn off other mods that change event scripts or cutscenes.",
    short_description: `Changes ${changed}. Made with Conker Studio.`,
    authors: ["Conker Studio"],
    minimum_recomp_version: "0.0.0",
  };
  const files: Record<string, Uint8Array> = {
    "mod.json": strToU8(JSON.stringify(manifest, null, 2)),
    "mod_syms.bin": unbase64(loaderFor(start && scriptId(start)).symbols),
    "mod_binary.bin": modCode(entries, start && scriptId(start)),
  };
  const bytes = zipSync(files, { level: 9, mtime: new Date(2000, 0, 1) });
  const check = unzipSync(bytes);
  for (const entry of preview.entries)
    requireThat(
      check[entry] &&
        (await digest(check[entry])) === (await digest(files[entry])),
      "Archive mismatch " + entry,
    );
  signal?.throwIfAborted();
  return { preview, bytes, sha256: await digest(bytes) };
}
