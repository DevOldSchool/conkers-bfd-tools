import type { StudioController, ProjectPicture } from "./StudioController.ts";
import { cutsceneSpace, requireThat, sceneSpace } from "../catalog.ts";
import { modelViewer } from "../desktopViewer.ts";
import { layer } from "../textures/textureLayer.ts";
import { editableImage, encodeReplacement } from "../textures/adjustTexture.ts";
import { nextInHistory, TextureDraft } from "../textures/textureDraft.ts";
import { defaultKeys } from "../textures/textureKeys.ts";
import type { TextureEdit } from "../types.ts";
import type { Mirror, PixelImage, Rgba } from "../textures/pixelEdits.ts";
import { createDraftRecovery } from "./draftRecovery.ts";

export const paintTools = [
  "Pencil",
  "Eraser",
  "Line",
  "Rectangle",
  "Fill",
  "Pick",
  "Select",
] as const;
export type PaintTool = (typeof paintTools)[number];
export const paintToolKeys: Record<PaintTool, string> = {
  Pencil: "B",
  Eraser: "E",
  Line: "L",
  Rectangle: "R",
  Fill: "G",
  Pick: "I",
  Select: "M",
};
/** Single letters can clash with dictation software, so they can be off. */
export const paintKeysSetting = "studio-paint-keys";
export const hasPaintKeys = () =>
  localStorage.getItem(paintKeysSetting) !== "off";

export const isPainting = (tool: PaintTool) =>
  ["Pencil", "Eraser", "Line", "Rectangle"].includes(tool);
const maxRecentColors = 12;

/** Unstaged texture edits. They live in this window until staged or discarded. */
export function createTextureDrafts(studio: StudioController) {
  const drafts = new Map<string, TextureDraft>();
  const tools = {
    tool: "Pencil" as PaintTool,
    color: [0, 0, 0, 255] as Rgba,
    size: 1,
    tolerance: 0,
    wrap: false,
    mirror: "Off" as Mirror,
    isFilled: false,
    grid: true,
    /** Colors painted with, newest first. */
    recent: [] as Rgba[],
    clipboard: null as PixelImage | null,
    /** The next click on the image chooses the color to replace. */
    isChoosingReplaced: false,
  };
  const previews = new Map<
    string,
    { version: number; picture: DraftPicture }
  >();
  let merged: {
    staged: Map<string, ProjectPicture>;
    drafts: DraftPicture[];
    pictures: Map<string, DraftPicture>;
  } | null = null;

  function draftPicture(draft: TextureDraft) {
    const known = previews.get(draft.id);
    if (known?.version === draft.version) return known.picture;
    // Renderers upload again when the picture object or its ID changes.
    const picture = {
      data: draft.data,
      w: draft.width,
      h: draft.height,
      sha256: `draft:${draft.id}:${crypto.randomUUID()}`,
    };
    previews.set(draft.id, { version: draft.version, picture });
    return picture;
  }
  /** What the model and scene previews show: staged textures under drafts. */
  function previewPictures(): Map<string, DraftPicture> {
    if (!drafts.size) return studio.pictures;
    const current = [...drafts.values()].map(draftPicture);
    if (
      merged?.staged !== studio.pictures ||
      merged.drafts.length !== current.length ||
      merged.drafts.some((picture, i) => picture !== current[i])
    ) {
      const pictures = new Map<string, DraftPicture>(studio.pictures);
      for (const [i, id] of [...drafts.keys()].entries())
        pictures.set(studio.catalog.get(id).image, current[i]);
      merged = { staged: studio.pictures, drafts: current, pictures };
    }
    return merged.pictures;
  }
  /** Set while the model viewer paints instead of turning the model. */
  const modelPainting = {
    isOn: false,
    /** The texture painted or undone last. */
    texture: "",
    /** The models each texture was painted on. */
    painted: new Map<string, Set<string>>(),
  };
  /**
   * The checksum of the project's version of a texture before an agent changed
   * it under edits that are still open.
   */
  const changedByAgent = new Map<string, string | null | undefined>();
  const recovery = createDraftRecovery(studio, drafts);

  function active() {
    const { tab } = studio;
    if (tab.space === 0 && modelPainting.isOn)
      return modelTextures()(modelPainting.texture)
        ? drafts.get(modelPainting.texture)
        : undefined;
    return tab.space === 1 && tab.layer === "Edit"
      ? drafts.get(tab.id)
      : undefined;
  }
  /** Whether a texture shows on the open model or was painted on it. */
  function modelTextures() {
    const model = studio.tab.id;
    const shown = new Set(
      studio.catalog.refs(model).outgoing.map((edge) => edge.to),
    );
    return (id: string) =>
      shown.has(id) || !!modelPainting.painted.get(id)?.has(model);
  }
  function markPainted(id: string, model: string) {
    const { painted } = modelPainting;
    modelPainting.texture = id;
    painted.set(id, (painted.get(id) ?? new Set()).add(model));
  }
  /** The texture that undo or redo changes next. */
  function nextToStep(direction: "undo" | "redo") {
    if (studio.space !== 0) {
      const draft = active();
      return draft && nextInHistory([draft], direction);
    }
    if (!modelPainting.isOn) return undefined;
    // On a model, strokes on all its textures are one history.
    const isOnModel = modelTextures();
    return nextInHistory(
      [...drafts.values()].filter(({ id }) => isOnModel(id)),
      direction,
    );
  }
  /** Call after changing a draft. */
  function refresh() {
    recovery.schedule();
    studio.update();
    modelViewer().draw();
  }
  function rememberColor() {
    const { color } = tools;
    tools.recent = [
      color,
      ...tools.recent.filter((recent) => recent.join() !== color.join()),
    ].slice(0, maxRecentColors);
  }
  async function start(id: string, source: string, scale: number) {
    requireThat(!studio.secondary, "Edit textures in the main window");
    const row = studio.catalog.get(id);
    const { data, source: used } = await layer(studio, row, source);
    const image = editableImage(data, scale);
    // The user may have started the same texture twice while it was decoding.
    if (drafts.has(id)) return;
    // Duplicate textures share keys, so leave out those of other drafts.
    const taken = new Set([...drafts.values()].flatMap(({ hashes }) => hashes));
    const keys = defaultKeys(row, studio.edited, taken);
    drafts.set(id, new TextureDraft(id, used, image, keys));
    studio.projectLayer = true;
    refresh();
  }
  function remove(id: string) {
    drafts.delete(id);
    previews.delete(id);
    modelPainting.painted.delete(id);
    changedByAgent.delete(id);
    if (!drafts.size) merged = null;
    for (const tab of studio.tabs[1])
      if (tab.id === id && tab.layer === "Edit") tab.layer = "Compare";
    if (!studio.project && !drafts.size)
      for (const tab of [
        ...studio.tabs[sceneSpace],
        ...studio.tabs[cutsceneSpace],
      ])
        if (tab.surface === "Project") tab.surface = "Original";
    studio.syncProjectLayer();
    refresh();
  }
  const isInEditor = (id: string) =>
    studio.tabs[1].some((tab) => tab.id === id && tab.layer === "Edit");
  /** Whether staging would replace a version by an agent. */
  const isBehindAgent = (id: string) =>
    changedByAgent.has(id) &&
    studio.edited[id]?.sha256 !== changedByAgent.get(id);
  /** Runs a change by an agent and reports what it did to open edits. */
  async function duringAgentChange<T>(change: () => Promise<T>) {
    const before = studio.edited,
      open = [...drafts.values()];
    const result = await change();
    const touched = open.filter(
      ({ id }) => studio.edited[id]?.sha256 !== before[id]?.sha256,
    );
    const nameOf = (list: TextureDraft[]) =>
      list.length === 1
        ? studio.catalog.get(list[0].id).label
        : list.length + " textures";
    const behind = touched.filter((draft) => drafts.get(draft.id) === draft),
      closed = touched.filter(
        ({ id, stagedAs }) => stagedAs && !drafts.has(id),
      );
    for (const { id } of behind)
      if (!changedByAgent.has(id)) changedByAgent.set(id, before[id]?.sha256);
    if (behind.length)
      studio.note(
        `An agent changed ${nameOf(behind)}. Staging replaces its version.`,
        null,
        {
          label: "Compare versions",
          run() {
            studio.dismissMessage();
            const ids = behind.map(({ id }) => id).filter(isBehindAgent);
            return studio.attempt("edit", () => stage(ids));
          },
        },
      );
    else if (closed.length)
      studio.note(
        `An agent changed ${nameOf(closed)} after you staged ${closed.length === 1 ? "it" : "them"}, so your edits closed.`,
      );
    return result;
  }
  /** Stages edits as one project change. Those open in the editor stay open. */
  async function stage(ids: string[]) {
    const replaced = ids.filter(isBehindAgent);
    if (
      replaced.length &&
      !(await studio.ask("replaceAgent", { textures: replaced }))
    )
      return false;
    // Refuse to stage over a change made while the images are encoded.
    const { project } = studio;
    const staged = ids.flatMap((id) => {
      const draft = drafts.get(id);
      if (!draft) return [];
      draft.cancelStroke();
      draft.apply();
      const { hashes } = draft,
        step = draft.undoSteps.at(-1);
      return [
        {
          id,
          draft,
          step,
          hashes,
          row: studio.catalog.get(id),
          isBehind: isBehindAgent(id),
          versionBefore: changedByAgent.get(id),
        },
      ];
    });
    if (!staged.length) return false;
    const changes: { target: string; value: TextureEdit }[] = [];
    for (const { id, draft, hashes, row } of staged)
      changes.push({
        target: id,
        value: await encodeReplacement(row, draft, hashes),
      });
    const subject =
      staged.length === 1 ? staged[0].row.label : staged.length + " textures";
    if (!(await studio.edit("Textures · Paint " + subject, changes, project)))
      return false;
    const isOnModel = modelPainting.isOn ? modelTextures() : () => false;
    for (const [i, { id, draft, step, hashes }] of staged.entries()) {
      draft.markStaged(changes[i].value.sha256, step, hashes);
      changedByAgent.delete(id);
      const isOpen = isInEditor(id) || isOnModel(id);
      // Strokes made while the replacement was being saved stay unstaged.
      if (!isOpen && !draft.isChanged) remove(id);
    }
    refresh();
    // The toolbar's Undo takes back strokes, so this needs another name.
    studio.noteChange("Staged " + subject, "Unstage", () => {
      for (const { id, draft, isBehind, versionBefore } of staged) {
        draft.markUnstaged();
        if (!drafts.has(id)) drafts.set(id, draft);
        if (isBehind) changedByAgent.set(id, versionBefore);
      }
    });
    return true;
  }
  /** Closes staged drafts that no longer match the project, as after undo. */
  function syncStaged() {
    for (const draft of [...drafts.values()])
      if (
        draft.stagedAs &&
        !draft.isChanged &&
        studio.edited[draft.id]?.sha256 !== draft.stagedAs
      )
        remove(draft.id);
  }
  /** Drafts with work that closing the window would lose. */
  const unstaged = () =>
    [...drafts.values()].filter((draft) => draft.isChanged);

  return {
    drafts,
    tools,
    modelPainting,
    recovery,
    rememberColor,
    active,
    markPainted,
    duringAgentChange,
    start,
    refresh,
    previewPictures,
    syncStaged,
    async openEditor(id: string) {
      await studio.navigate({ id });
      studio.set({ layer: "Edit" });
    },
    async discard(ids: string[]) {
      const changed = ids.filter((id) => drafts.get(id)?.isChanged);
      if (
        changed.length &&
        !(await studio.ask("discardDrafts", { textures: changed }))
      )
        return;
      ids.forEach(remove);
    },
    stage: (ids: string[]) => studio.attempt("edit", () => stage(ids)),
    /** Unstaged drafts of textures on the open model. */
    unstagedOnModel() {
      const isOnModel = modelTextures();
      return unstaged().filter(({ id }) => isOnModel(id));
    },
    paintOnModel(isOn: boolean) {
      modelPainting.isOn = isOn;
      // Staged textures were only kept for their undo history.
      if (!isOn)
        for (const draft of [...drafts.values()])
          if (draft.stagedAs && !draft.isChanged && !isInEditor(draft.id))
            remove(draft.id);
      refresh();
    },
    nextToStep,
    /** Whether undo and redo belong to texture edits instead of the project. */
    hasHistory: () =>
      !!active() || !!nextToStep("undo") || !!nextToStep("redo"),
    unstaged,
    step(direction: "undo" | "redo") {
      const draft = nextToStep(direction);
      if (!draft) return;
      draft[direction]();
      if (studio.space === 0) modelPainting.texture = draft.id;
      refresh();
    },
  };
}

export type DraftPicture = Omit<ProjectPicture, "raw">;
