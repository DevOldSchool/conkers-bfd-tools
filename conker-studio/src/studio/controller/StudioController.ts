import type { DialogName, PromptName } from "../dialogs/dialogTitles.ts";
import {
  readStoredList,
  readStoredRecord,
  updateStoredList,
} from "../storedList.ts";
import type {
  Tab,
  Mesh,
  Project,
  Draft,
  Change,
  Data,
  Catalog,
} from "../types.ts";
import { meshVariant } from "../models/mesh.ts";
import { createCatalog, routeId } from "../catalog.ts";
import type { Session } from "../project.ts";
import { modelViewer, readViewerBytes } from "../desktopViewer.ts";
import { createWorkspaceNavigation } from "./workspaceNavigation.ts";
import {
  createProjectLifecycle,
  type ProjectFileHandle,
} from "./projectLifecycle.ts";
import { createTexturePacks } from "./texturePacks.ts";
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
  "save" | "edit" | "project" | "import" | "package" | "packs";
type PromptAnswer = string | boolean;
export interface AssetCollection {
  name: string;
  ids: string[];
}
interface WorkspaceSize {
  left: number;
  right: number;
  hideLeft?: boolean;
  hideRight?: boolean;
}
interface PromptDetails {
  snapshot?: Project;
  modified?: number;
}
function preference(key: string, max: number) {
  const value = Number(localStorage.getItem(key));
  return value >= 0.1 && value <= max ? value : 1;
}
export class StudioController {
  readonly navigation = createWorkspaceNavigation(this);
  readonly projects = createProjectLifecycle(this);
  readonly texturePacks = createTexturePacks(this);
  readonly packages = createPackageJobs(this);

  readonly navigate = this.navigation.navigate;
  readonly edit = this.projects.edit;
  readonly save = this.projects.saveProject;
  readonly switchProject = this.projects.switchProject;
  cat!: Catalog;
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
  runtime?: PlaytestSettings;
  test?: PlaytestState | null;
  testBuild?: PackageBuild | null;
  missingSelection!: { entry: Tab; direction?: "forward" | "back" | "closed" };
  stopAudio?: (() => void) | null;
  stopCues?: (() => void) | null;
  advanceCues?: ((first: number, last: number, speed: number) => void) | null;
  seekAudio?: ((x: number) => void) | null;
  audition?: string | null;
  sceneReady?: Promise<unknown>;
  frameScene?: (() => void) | null;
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
  mainNavigate!: (q: NavigationRequest) => Promise<void>;
  remoteView!: (
    q: WindowActionRequest,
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
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = () => this.version;
  update = () => {
    this.version++;
    this.listeners.forEach((fn) => fn());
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
  get tab() {
    return this.active[this.space];
  }
  get row() {
    return this.cat.records.get(this.tab.id);
  }
  get project() {
    return this.session?.current;
  }
  get dirty() {
    return !!this.session?.dirty;
  }
  get layout() {
    return (this.layouts[this.space] ??= { left: 256, right: 320 });
  }
  get revision() {
    return this.project?.revision;
  }
  get edited() {
    return this.project?.edits || {};
  }
  get selected() {
    return this.space === 0 && this.tab.route
      ? this.cat.records.get(this.tab.route) || this.row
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
    this.cat = createCatalog(
      data,
      index,
      await readViewerBytes("sequence-bank"),
    );
    this.layerStamp = null;
    if (this.project) await this.texturePacks.relinkTexturePacks(this.project);
    data.source ??= data.packId ? "HD pack" : "Original textures";
    if (!this.tabs) {
      const ids = [
        "model:" + modelViewer().selection().key,
        this.cat.list.find((r) => r.space === 1)?.id,
        this.firstPlayableSound()?.id,
        "scene:1",
        "builder",
      ];
      this.active = ids.map((id, i) => this.navigation.createTab(i, id!));
      this.tabs = this.active.map((t) => [t]);
      this.modelChanged();
    }
    this.refreshProjectViews();
    this.update();
  }
  private firstPlayableSound() {
    const sounds = this.cat.list.filter((r) => r.space === 2);
    return (
      sounds.find((r) => r.kind === "sound" && this.cat.audioSource(r.id)) ??
      sounds[0]
    );
  }
  modelKeys(e: KeyboardEvent) {
    return (
      this.space === 0 &&
      !this.modal &&
      !(e.target as Element).closest?.("#suite,.studio-dialog")
    );
  }
  modelChanged() {
    if (!this.tabs || this.space !== 0 || this.restoring) return;
    const s = modelViewer().selection();
    if (this.tab.meshTemp?.model !== s.key) delete this.tab.meshTemp;
    Object.assign(this.tab, {
      id: "model:" + s.key,
      route: s.clip ? routeId(s.key, s.clip) : null,
      page: s.page,
      part: s.part,
      texture: s.texture,
    });
    this.update();
  }
  describe(t: Tab) {
    const r = this.cat.records.get(t.id);
    return t.space === 4
      ? t.config
      : r?.kind === "model"
        ? r.review?.name || modelViewer().title(r.key)
        : r?.label || "Missing asset";
  }
  note(msg: string) {
    this.report(msg, false);
    this.timeout = setTimeout(this.dismissMessage, 5000);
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
    } catch (e) {
      // Native commands reject with plain strings.
      const error = e instanceof Error ? e : Error(String(e));
      if (!this.actionsByError.has(error))
        this.actionsByError.set(error, action);
      throw error;
    }
  }
  resolveFailure(action: RetryableAction) {
    if (this.failedAction === action) this.dismissMessage();
  }
  fail = (error: unknown) => {
    const e = error as Error;
    if (e?.name === "AbortError") {
      this.note("Cancelled · No output written");
      return;
    }
    const text = e?.message || String(e);
    this.issues.unshift(text);
    const failedAction =
      error instanceof Error ? this.actionsByError.get(error) : undefined;
    this.report(text, true, failedAction);
  };
  run = <T>(fn: () => T) => {
    try {
      return Promise.resolve(fn()).catch(this.fail);
    } catch (e) {
      this.fail(e);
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
  star(id: string) {
    const isStarred = this.favorites.has(id);
    this.favorites = new Set(
      updateStoredList<string>("studio-stars", (ids) =>
        isStarred ? ids.filter((k) => k !== id) : [...new Set([...ids, id])],
      ),
    );
    this.update();
  }
  modelFor = <T extends Mesh>(m: T, preview = false) =>
    meshVariant(
      m,
      preview && this.tab.meshTemp?.model === m.id
        ? this.tab.meshTemp.value
        : (this.edited["model:" + m.id] as
            import("../types.ts").MeshEdit | undefined),
    );
  readHD = (key: string) =>
    window.nativeViewer.read(this.cat.layers.resolve(key));
  readLayer = async (key: string) =>
    key.startsWith("hd/") && this.pictures.has(key.slice(3))
      ? this.pictures.get(key.slice(3))!.raw.buffer
      : this.readHD(key);
}
