import type { ValueEditing } from "../scripts/valueEditing.ts";
import type { IconName } from "../../components/Icon/Icon.tsx";
import type { PixelImage } from "../textures/pixelEdits.ts";
import type { DialogName, PromptName } from "../dialogs/dialogTitles.ts";
import {
  readStoredList,
  readStoredRecord,
  updateStoredList,
} from "../storedList.ts";
import type {
  Asset,
  Tab,
  Mesh,
  Project,
  Draft,
  Change,
  Data,
  Catalog,
} from "../types.ts";
import { meshVariant } from "../models/mesh.ts";
import {
  builderSpace,
  createCatalog,
  cutsceneSpace,
  isCutscene,
  routeId,
  sceneSpace,
  spaces,
} from "../catalog.ts";
import type { Session } from "../project.ts";
import { modelViewer, readViewerBytes } from "../desktopViewer.ts";
import { createWorkspaceNavigation } from "./workspaceNavigation.ts";
import {
  createProjectLifecycle,
  type ProjectFileHandle,
} from "./projectLifecycle.ts";
import { createTexturePacks } from "./texturePacks.ts";
import { createTextureDrafts } from "./textureDrafts.ts";
import { createPackageJobs } from "./packageJobs.ts";
import { refreshProjectViews } from "./projectViews.ts";

export type PackageBuild = ReturnType<typeof import("../pack/pack.ts").plan> & {
  sha256: string;
  checked?: boolean;
};
export interface RuntimePick {
  scene: number;
  model: number;
  kind: string;
  hash: string;
  position: number[];
  slot: number;
}
export interface PlaytestSettings {
  path: string;
  digest: string;
  isolated: boolean;
  skipIntro: boolean;
  textures: boolean;
  mods: boolean;
  trace: boolean;
  inspect: boolean;
}
export interface PlaytestState {
  package: string | null;
  running: boolean;
  exit: string;
  report: {
    accepted: boolean | null;
    version: string;
    trace_enabled: boolean;
    branches: import("../scenes/logic.ts").Branch[];
    picks: RuntimePick[];
  };
}
export interface NavigationRequest {
  space?: number;
  id?: string;
  tab?: Tab;
  duplicate?: boolean;
  part?: number;
  time?: number;
  /** Where the timeline of a cutscene goes, and the row to choose. */
  timeline?: { time: number; row?: string };
  nativeEvent?: string;
  restore?: Tab;
  history?: boolean;
}
export type ProjectPicture = {
  raw: Uint8Array<ArrayBuffer>;
  data: Uint8ClampedArray<ArrayBuffer>;
  w: number;
  h: number;
  sha256: string;
};
export interface WorkspaceWindowState {
  view: Tab;
  panel: boolean;
  pin?: string;
  ready?: boolean;
}
export interface WindowActionRequest {
  action: string;
  window: string;
  id?: string;
  space?: number;
  time?: number;
}
// Work whose error message is cleared once the same work succeeds.
export type RetryableAction =
  "save" | "edit" | "project" | "import" | "package" | "packs" | "playtest";
type PromptAnswer = string | boolean;
export interface AssetCollection {
  name: string;
  ids: string[];
}
interface WorkspaceSize {
  left: number;
  right: number;
  /** Without one, it takes what its rows need, up to about half. */
  timeline?: number;
  hideLeft?: boolean;
  hideRight?: boolean;
}
interface PromptDetails {
  snapshot?: Project;
  modified?: number;
  /** The textures whose edits the question is about. */
  textures?: string[];
  /** Edits that are not open yet, by texture. */
  pictures?: Map<string, PixelImage>;
  cancelLabel?: string;
}
/** A button beside a message. */
interface MessageAction {
  label: string;
  icon?: IconName;
  run: () => unknown;
}
function preference(key: string, max: number) {
  const value = Number(localStorage.getItem(key));
  return value >= 0.1 && value <= max ? value : 1;
}
export class StudioController {
  readonly navigation = createWorkspaceNavigation(this);
  readonly projects = createProjectLifecycle(this);
  readonly texturePacks = createTexturePacks(this);
  readonly textureDrafts = createTextureDrafts(this);
  readonly packages = createPackageJobs(this);

  readonly navigate = this.navigation.navigate;
  readonly edit = this.projects.edit;
  readonly save = this.projects.saveProject;
  readonly switchProject = this.projects.switchProject;
  catalog!: Catalog;
  active!: Tab[];
  tabs!: Tab[][];
  layerStamp: string | null = null;
  restoring = false;
  secondary = false;
  closing = false;
  readOnly = false;
  traceID?: string;
  panel = false;
  pinTab?: string;
  path?: string;
  recentPaths?: string[];
  disk: ProjectFileHandle | null = null;
  affected: string[] = [];
  clipboard?: string[];
  place!: { target: string; value: Draft; expected?: Project; tab: Tab };
  timeout?: ReturnType<typeof setTimeout>;
  testTimer?: ReturnType<typeof setTimeout>;
  valueEditing: ValueEditing | null = null;
  runtime?: PlaytestSettings;
  test?: PlaytestState | null;
  testBuild?: PackageBuild | null;
  /** The script that the test was started from, if any. */
  testScript?: Asset | null;
  missingSelection!: { entry: Tab; direction?: "forward" | "back" | "closed" };
  stopAudio?: (() => void) | null;
  stopCues?: (() => void) | null;
  advanceCues?: ((first: number, last: number, speed: number) => void) | null;
  seekAudio?: ((sample: number) => void) | null;
  audition?: string | null;
  sceneReady?: Promise<unknown>;
  seekCutscene?: ((time: number) => void) | null;
  /** The cutscene whose characters are in the 3D view. */
  stagedCutscene?: string | null;
  frameScene?: (() => void) | null;
  framePath?: (() => void) | null;
  grant?: { path?: string; project?: string; scopes: string[] } | null;
  agentLog: string[] = [];
  agentSettings!: (scopes: string[] | null) => Promise<void>;
  windowLabel!: string;
  views!: Map<string, WorkspaceWindowState>;
  newWindow!: (panel?: boolean) => Promise<void>;
  relay!: (
    type: "edit" | "save",
    label?: string,
    changes?: Change[],
  ) => Promise<boolean>;
  mainNavigate!: (destination: NavigationRequest) => Promise<void>;
  remoteView!: (
    request: WindowActionRequest,
  ) => Promise<Awaited<ReturnType<typeof import("../agents.ts").viewAction>>>;
  recoverViews!: () => Promise<void>;
  broadcastStop!: (except?: string) => void;
  claimAudio!: () => void;
  publish?: () => void;

  sceneDefault = preference("studio-scene-speed", 12);
  sceneSpeed = this.sceneDefault;
  lookSensitivity = preference("studio-scene-look", 4);
  version = 0;
  listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.version;
  update = () => {
    this.version++;
    this.listeners.forEach((listener) => listener());
  };
  space = 0;
  issues: string[] = [];

  pictures = new Map<string, ProjectPicture>();
  private isProjectLayerOn = false;
  modal: DialogName | null = null;
  busy = false;
  session: Session | null = null;
  pin: string | null = null;
  prompt:
    | ({
        type: PromptName;
        resolve: (answer: PromptAnswer) => void;
      } & PromptDetails)
    | null = null;
  message = "";
  isError = false;
  /** A dialog with more about the message, such as the changes just saved. */
  messageLink: DialogName | null = null;
  messageAction: MessageAction | null = null;
  failedAction: RetryableAction | null = null;
  private readonly actionsByError = new WeakMap<Error, RetryableAction>();
  // A dialog shows only what was reported after it opened.
  isMessageForDialog = false;
  job: { label: string; controller?: AbortController } | null = null;
  layouts = readStoredRecord<WorkspaceSize>("studio-layouts");
  collections = readStoredList<AssetCollection>("studio-collections");
  favorites = new Set(readStoredList<string>("studio-stars"));
  get projectLayer() {
    return this.isProjectLayerOn;
  }
  // The Models inspector offers the HD surface while this layer is on.
  set projectLayer(isOn: boolean) {
    if (isOn === this.isProjectLayerOn) return;
    this.isProjectLayerOn = isOn;
    modelViewer().refreshInspector();
  }
  // Unstaged drafts and staged replacements share this preview layer.
  syncProjectLayer() {
    this.projectLayer =
      this.previewPictures.size > 0 ||
      Object.values(this.edited).some((edit) => edit.kind === "mesh");
  }
  /** Pictures for previews only. Exports and packages use `pictures`. */
  get previewPictures() {
    return this.textureDrafts.previewPictures();
  }
  get tab() {
    return this.active[this.space];
  }
  get row() {
    return this.catalog.records.get(this.tab.id);
  }
  get project() {
    return this.session?.current;
  }
  get dirty() {
    return !!this.session?.dirty;
  }
  get layout() {
    return (this.layouts[this.layoutKey] ??= { left: 256, right: 320 });
  }
  /** What a saved layout belongs to. The numbers after Scenes have changed. */
  get layoutKey() {
    return this.space > sceneSpace ? spaces[this.space] : String(this.space);
  }
  get revision() {
    return this.project?.revision;
  }
  get edited() {
    return this.project?.edits || {};
  }
  get selected() {
    return this.space === 0 && this.tab.route
      ? this.catalog.records.get(this.tab.route) || this.row
      : this.row;
  }
  refreshProjectViews() {
    refreshProjectViews(this);
  }
  async reindex(data: Data, ready: Promise<unknown> = Promise.resolve()) {
    if (this.grant) await this.agentSettings(null);
    const index = JSON.parse(
      new TextDecoder().decode(await readViewerBytes("studio.json")),
    );
    await ready;
    this.catalog = createCatalog(
      data,
      index,
      await readViewerBytes("sequence-bank"),
      readViewerBytes,
    );
    this.layerStamp = null;
    if (this.project) await this.texturePacks.relinkTexturePacks(this.project);
    data.source ??= data.packId ? "HD pack" : "Original textures";
    if (!this.tabs) {
      const ids = [
        "model:" + modelViewer().selection().key,
        this.catalog.list.find((row) => row.space === 1)?.id,
        this.firstPlayableSound()?.id,
        "scene:1",
        this.catalog.list.find(isCutscene)?.id,
        this.catalog.list.find((row) => row.kind === "program")?.id,
        "builder",
      ];
      this.active = ids.map((id, i) => this.navigation.createTab(i, id!));
      this.tabs = this.active.map((tab) => [tab]);
      this.modelChanged();
    }
    this.refreshProjectViews();
    this.update();
  }
  private firstPlayableSound() {
    const sounds = this.catalog.list.filter((row) => row.space === 2);
    return (
      sounds.find(
        (row) => row.kind === "sound" && this.catalog.audioSource(row.id),
      ) ?? sounds[0]
    );
  }
  modelKeys(event: KeyboardEvent) {
    return (
      this.space === 0 &&
      !this.modal &&
      !(event.target as Element).closest?.("#suite,.studio-dialog")
    );
  }
  modelChanged() {
    if (!this.tabs || this.space !== 0 || this.restoring) return;
    const selection = modelViewer().selection();
    if (this.tab.meshTemp?.model !== selection.key) delete this.tab.meshTemp;
    Object.assign(this.tab, {
      id: "model:" + selection.key,
      route: selection.clip ? routeId(selection.key, selection.clip) : null,
      page: selection.page,
      part: selection.part,
      texture: selection.texture,
    });
    this.update();
  }
  describe(tab: Tab) {
    const row = this.catalog.records.get(tab.id);
    return tab.space === builderSpace
      ? tab.config
      : tab.space === cutsceneSpace && row
        ? `Scene ${row.scene} · Cutscene ${row.native}`
        : row?.kind === "model"
          ? row.review?.name || modelViewer().title(row.key)
          : row?.label || "Missing asset";
  }
  note(
    message: string,
    link: DialogName | null = null,
    action: MessageAction | null = null,
  ) {
    this.messageLink = link;
    this.messageAction = action;
    this.report(message, false);
    // A message with a button stays long enough to reach it.
    this.timeout = setTimeout(
      this.dismissMessage,
      link || action ? 12000 : 5000,
    );
  }
  /** Reports a change just made to the project, with a button to undo it. */
  noteChange(message: string, undoLabel: string, beforeUndo: () => void) {
    const { project } = this;
    this.note(message, null, {
      label: undoLabel,
      icon: "Undo2",
      run: () => {
        if (this.project !== project)
          return this.note("The project has changed since. Use its own Undo.");
        this.dismissMessage();
        beforeUndo();
        return this.edit("undo");
      },
    });
  }
  // Errors stay until dismissed, replaced by a later result, or the same
  // action succeeds.
  private report(
    message: string,
    isError: boolean,
    failedAction: RetryableAction | null = null,
  ) {
    clearTimeout(this.timeout);
    this.failedAction = failedAction;
    this.message = message;
    this.isError = isError;
    this.isMessageForDialog = true;
    this.update();
  }
  dismissMessage = () => {
    clearTimeout(this.timeout);
    this.message = "";
    this.messageLink = null;
    this.messageAction = null;
    this.isError = false;
    this.failedAction = null;
    this.update();
  };
  // Runs work that the user may retry. A `false` result means nothing was done.
  async attempt<T>(
    action: RetryableAction,
    work: () => T | Promise<T>,
  ): Promise<T> {
    try {
      const result = await work();
      if (result !== false) this.resolveFailure(action);
      return result;
    } catch (thrown) {
      // Native commands reject with plain strings.
      const error = thrown instanceof Error ? thrown : Error(String(thrown));
      if (!this.actionsByError.has(error))
        this.actionsByError.set(error, action);
      throw error;
    }
  }
  resolveFailure(action: RetryableAction) {
    if (this.failedAction === action) this.dismissMessage();
  }
  fail = (error: unknown) => {
    const failure = error as Error;
    if (failure?.name === "AbortError") {
      this.note("Cancelled · No output written");
      return;
    }
    const text = failure?.message || String(failure);
    this.issues.unshift(text);
    const failedAction =
      error instanceof Error ? this.actionsByError.get(error) : undefined;
    this.messageLink = null;
    this.messageAction = null;
    this.report(text, true, failedAction);
  };
  run = <T>(action: () => T) => {
    try {
      return Promise.resolve(action()).catch(this.fail);
    } catch (error) {
      this.fail(error);
    }
  };
  // Pass the tab when the work was asynchronous. Another may be active by now.
  set(values: Partial<Tab>, tab = this.tab) {
    if (
      (["query", "kind", "category", "status"] as const).some(
        (key) => Object.hasOwn(values, key) && values[key] !== tab[key],
      )
    )
      Object.assign(tab, { scroll: 0, listLimit: 70 });
    Object.assign(tab, values);
    this.update();
  }
  open(modal: DialogName | null) {
    this.modal = modal;
    this.isMessageForDialog = false;
    this.update();
  }
  ask(type: PromptName, details: PromptDetails = {}) {
    if (this.prompt) return Promise.resolve(false);
    this.isMessageForDialog = false;
    return new Promise<PromptAnswer>((resolve) => {
      this.prompt = { type, ...details, resolve };
      this.update();
    });
  }
  answer(value: PromptAnswer) {
    const pending = this.prompt;
    this.prompt = null;
    pending?.resolve(value);
    this.update();
  }
  go = (id: string) => this.run(() => this.navigate({ id }));
  togglePin() {
    this.pin = this.pin ? null : (this.selected?.id ?? null);
    this.pinTab = "Metadata";
    this.update();
  }
  star(id: string) {
    const isStarred = this.favorites.has(id);
    this.favorites = new Set(
      updateStoredList<string>("studio-stars", (ids) =>
        isStarred
          ? ids.filter((starredId) => starredId !== id)
          : [...new Set([...ids, id])],
      ),
    );
    this.update();
  }
  modelFor = <T extends Mesh>(model: T, preview = false) =>
    meshVariant(
      model,
      preview && this.tab.meshTemp?.model === model.id
        ? this.tab.meshTemp.value
        : (this.edited["model:" + model.id] as
            import("../types.ts").MeshEdit | undefined),
    );
  readHD = (key: string) =>
    window.nativeViewer.read(this.catalog.layers.resolve(key));
  readLayer = async (key: string) =>
    key.startsWith("hd/") && this.pictures.has(key.slice(3))
      ? this.pictures.get(key.slice(3))!.raw.buffer
      : this.readHD(key);
}
