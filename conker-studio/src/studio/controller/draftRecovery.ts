import { invoke } from "@tauri-apps/api/core";
import { requireThat } from "../catalog.ts";
import { decodeDraft, encodeDraft } from "../textures/draftFile.ts";
import type { TextureDraft } from "../textures/textureDraft.ts";
import type { StudioController } from "./StudioController.ts";

/** A draft left by a Studio that stopped without closing. */
interface SavedDraft {
  session: string;
  name: string;
  modified: number;
}

const saveDelay = 1500;
const draftFile = <T = void>(action: string, args: object = {}) =>
  invoke<T>("texture_draft", { action, ...args });

/**
 * Keeps a copy of unstaged edits on disk while Studio runs, so a crash does
 * not lose them. The native side owns the folder and its lock.
 */
export function createDraftRecovery(
  studio: StudioController,
  drafts: Map<string, TextureDraft>,
) {
  // What each saved copy holds.
  const saved = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> = Promise.resolve();

  // Copies of another ROM's textures stay on disk until that ROM is open.
  const prefix = () => studio.catalog.source.slice(0, 16) + "-";
  const fileName = (id: string) => prefix() + id.replace(":", "-");
  const textureOf = (name: string) =>
    name.slice(prefix().length).replace("-", ":");
  const stamp = (draft: TextureDraft) =>
    draft.version + ":" + draft.hashes.join();

  async function write() {
    for (const id of saved.keys())
      if (!drafts.get(id)?.isChanged) {
        await draftFile("remove", { name: fileName(id) });
        saved.delete(id);
      }
    for (const [id, draft] of drafts) {
      // Wait for a stroke or a preview to be applied or cancelled.
      if (!draft.isChanged || draft.isPainting || draft.pending) continue;
      const current = stamp(draft);
      if (saved.get(id) === current) continue;
      await invoke("save_texture_draft", encodeDraft(studio.catalog, draft), {
        headers: { "x-draft": fileName(id) },
      });
      saved.set(id, current);
    }
  }
  function flush() {
    clearTimeout(timer);
    writing = writing.then(write);
    // One failure must not stop later saves.
    const result = writing;
    writing = writing.catch(() => {});
    return result;
  }
  function schedule() {
    if (studio.secondary) return;
    clearTimeout(timer);
    timer = setTimeout(() => studio.run(flush), saveDelay);
  }

  /** Offers edits from a Studio that stopped. Returns how many came back. */
  async function offer() {
    if (studio.secondary) return 0;
    const found = (await draftFile<SavedDraft[]>("list")).filter((draft) =>
      draft.name.startsWith(prefix()),
    );
    if (!found.length) return 0;
    // The newest copy wins if two sessions edited the same texture. The older
    // one is offered again on the next start.
    found.sort((a, b) => b.modified - a.modified);
    const decoded = new Map<SavedDraft, TextureDraft>(),
      pictures = new Map<string, TextureDraft>(),
      problems: string[] = [];
    for (const copy of found) {
      try {
        const { session, name } = copy;
        const bytes = await draftFile<ArrayBuffer>("read", { session, name });
        const draft = decodeDraft(studio.catalog, new Uint8Array(bytes));
        decoded.set(copy, draft);
        if (!pictures.has(draft.id)) pictures.set(draft.id, draft);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
    const textures = [...new Set(found.map(({ name }) => textureOf(name)))];
    const choose = () =>
      studio.ask("recoverDrafts", {
        textures,
        pictures,
        modified: found[0].modified,
      });
    let choice = await choose();
    while (
      choice === "discard" &&
      !(await studio.ask("discardDrafts", {
        textures,
        pictures,
        cancelLabel: "Go back",
      }))
    )
      choice = await choose();
    const forget = ({ session, name }: SavedDraft) =>
      draftFile("forget", { session, name });
    if (choice === "discard") for (const draft of found) await forget(draft);
    if (choice !== "recover") return 0;

    const recovered: SavedDraft[] = [];
    for (const [copy, draft] of decoded) {
      if (drafts.has(draft.id)) continue;
      drafts.set(draft.id, draft);
      recovered.push(copy);
    }
    if (recovered.length) studio.projectLayer = true;
    studio.textureDrafts.refresh();
    // Drop the old copies only after this session has its own.
    await flush();
    for (const copy of recovered) await forget(copy);
    requireThat(
      !problems.length,
      `${problems.length} of ${found.length} texture edits could not be recovered. Their files were kept. ${problems[0]}`,
    );
    studio.note(
      (recovered.length === 1
        ? "Recovered 1 texture edit"
        : `Recovered ${recovered.length} texture edits`) +
        ". Find them under Unstaged edits in Textures.",
    );
    return recovered.length;
  }
  /** Removes this session's copies when their edits are given up. */
  async function clear() {
    clearTimeout(timer);
    await writing;
    for (const id of saved.keys())
      await draftFile("remove", { name: fileName(id) });
    saved.clear();
  }

  return { schedule, flush, offer, clear };
}
