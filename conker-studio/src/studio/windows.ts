import type { Layer, Project, Change } from "./types.ts";
// Independent cameras and playback state. The main window alone owns project
// history, validation and persistence. A secondary never saves a stale copy.
import { Channel, invoke } from "@tauri-apps/api/core";
import { cutsceneSpace, sceneSpace } from "./catalog.ts";
import { setupAgents, viewAction } from "./agents.ts";
import { Session } from "./project.ts";
import type {
  StudioController,
  WindowActionRequest,
  NavigationRequest,
  WorkspaceWindowState,
} from "./controller/StudioController.ts";
type Response = {
  type: "reply" | "result";
  token: string;
  error?: string;
  value?: Awaited<ReturnType<typeof viewAction>>;
};
type Message =
  | Response
  | { type: "stop" | "closed" | "play" | "join" }
  | { type: "remote"; token: string; query: WindowActionRequest }
  | { type: "selection"; id: string }
  | ({ type: "navigate" } & NavigationRequest)
  | {
      type: "edit" | "save";
      label?: string;
      changes?: Change[];
      token: string;
      id?: string;
      revision?: number;
    }
  | ({
      type: "state";
      project?: Project;
      saved?: Project;
      readOnly: boolean;
      sequence: number;
      packs: Layer[];
      undo?: string;
      redo?: string;
    } & Partial<WorkspaceWindowState>);
type Envelope = { from: string; message: Message };
import { modelViewer } from "./desktopViewer.ts";

export async function connectViews(studio: StudioController) {
  if (
    !(
      window as Window & {
        __TAURI_INTERNALS__?: { transformCallback?: unknown };
      }
    ).__TAURI_INTERNALS__?.transformCallback
  )
    return;
  const channel = new Channel<Envelope>();
  const views = new Map<string, WorkspaceWindowState>(),
    pending = new Map<string, (response: Response) => void>();
  const post = (target: string, message: Message) =>
    invoke<void>("post_view", { target, message });
  // Resolves with the matching reply, or rejects on its error or a timeout.
  function request(
    target: string,
    createMessage: (token: string) => Message,
    timeout: number,
    timeoutMessage: string,
  ) {
    const token = crypto.randomUUID();
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(timeoutMessage)), timeout);
      pending.set(token, (reply) => {
        clearTimeout(timer);
        if (reply.error) reject(Error(reply.error));
        else resolve(reply);
      });
      post(target, createMessage(token)).catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
    }).finally(() => pending.delete(token));
  }
  let sequence = 0,
    latest = 0;
  function state() {
    const session = studio.session;
    return {
      type: "state" as const,
      sequence: ++sequence,
      packs: [...studio.catalog.layers.local.values()].filter(
        (layer) => layer.id !== studio.catalog.pack,
      ),
      project: session?.current,
      saved: session?.saved,
      readOnly: !!studio.readOnly,
      undo: session?.undo.at(-1)?.label,
      redo: session?.redo.at(-1)?.label,
    };
  }
  async function receive({ from, message }: Envelope) {
    if (message.type === "stop") {
      studio.stopAudio?.();
      modelViewer().stop();
      return;
    }
    if (studio.secondary) {
      if (message.type === "remote") {
        try {
          await post("main", {
            type: "result",
            token: message.token,
            value: await viewAction(studio, message.query),
          });
        } catch (error) {
          await post("main", {
            type: "result",
            token: message.token,
            error: String(error),
          });
        }
        return;
      }
      if (message.type === "reply") {
        pending.get(message.token)?.(message);
        return;
      }
      if (message.type === "selection") {
        studio.pin = message.id;
        studio.update();
        return;
      }
      if (message.type !== "state" || message.sequence < latest) return;
      latest = message.sequence;
      const changed = studio.project?.id !== message.project?.id;
      if (message.packs) {
        const stack = studio.catalog.layers;
        for (const id of stack.local.keys())
          if (id !== studio.catalog.pack) stack.local.delete(id);
        message.packs.forEach((layer) => stack.add(layer));
        studio.layerStamp = null;
      }
      studio.readOnly = message.readOnly;
      studio.session = message.project
        ? new Session(studio.catalog, message.project, message.saved)
        : null;
      if (message.undo) studio.session!.undo.push({ label: message.undo });
      if (message.redo) studio.session!.redo.push({ label: message.redo });
      if (changed)
        for (const tab of [
          ...studio.tabs[sceneSpace],
          ...studio.tabs[cutsceneSpace],
        ]) {
          tab.edit = false;
          if (!message.project && tab.surface === "Project")
            tab.surface = "Original";
        }
      studio.refreshProjectViews();
      studio.projectLayer =
        !!studio.pictures.size ||
        Object.values(studio.edited).some((edit) => edit.kind === "mesh");
      if (message.view) {
        studio.panel = !!message.panel;
        studio.pin = studio.panel ? (message.pin ?? null) : null;
        if (!studio.panel)
          await studio.navigate({
            space: message.view.space,
            restore: message.view,
            history: false,
          });
        else document.body.classList.add("inspector-window");
      }
      studio.update();
      return;
    }
    if (message.type === "closed") {
      views.delete(from);
      studio.update();
      return;
    }
    if (message.type === "join") {
      const description = views.get(from);
      if (!description) return;
      description.ready = true;
      await post(from, { ...state(), ...description });
      studio.update();
      return;
    }
    if (!views.has(from)) return;
    if (message.type === "result") {
      pending.get(message.token)?.(message);
      return;
    }
    if (message.type === "navigate") {
      await studio.navigate({
        space: message.space,
        id: message.id,
        time: message.time,
        part: message.part,
        timeline: message.timeline,
      });
      return;
    }
    if (message.type === "play") {
      studio.stopAudio?.();
      modelViewer().stop();
      studio.broadcastStop(from);
      return;
    }
    if (message.type === "edit" || message.type === "save") {
      try {
        studio.session?.assert(message.id!, message.revision!);
        if (
          !studio.session ||
          studio.busy ||
          studio.prompt ||
          studio.closing ||
          studio.readOnly
        )
          throw Error("Main project unavailable or busy");
        if (message.type === "save") await studio.save();
        else if (
          !(await studio.edit(message.label!, message.changes, studio.project))
        )
          throw Error("The main window did not apply the change. Try again.");
        await post(from, { type: "reply", token: message.token });
      } catch (error) {
        await post(from, { ...state() });
        await post(from, {
          type: "reply",
          token: message.token,
          error: String(error),
        });
      }
    }
  }
  channel.onmessage = (event) => studio.run(() => receive(event));
  studio.windowLabel = await invoke("join_views", { channel });
  studio.secondary = studio.windowLabel !== "main";
  studio.views = views;
  if (studio.secondary) {
    studio.relay = (type, label, changes) =>
      request(
        "main",
        (token) => ({
          type,
          label,
          changes,
          token,
          id: studio.project?.id,
          revision: studio.revision,
        }),
        30000,
        "No reply. Check the main window before retrying.",
      ).then(() => true);
    studio.mainNavigate = ({ space, id, time, part, timeline }) =>
      post("main", { type: "navigate", space, id, time, part, timeline });
    studio.claimAudio = () => post("main", { type: "play" }).catch(studio.fail);
    await post("main", { type: "join" });
  } else {
    setupAgents(studio);
    studio.remoteView = async (query) => {
      const reply = await request(
        query.window,
        (token) => ({ type: "remote", token, query }),
        // A capture waits for its cutscene to load.
        query.action === "capture" ? 20000 : 10000,
        "View disconnected",
      );
      return reply.value!;
    };
    studio.newWindow = async (panel = false) => {
      const view = studio.navigation.captureTab();
      delete view.temp;
      delete view.audioTemp;
      delete view.meshTemp;
      delete view.timing;
      if (view.audioLayer === "Temporary") {
        view.audioLayer = null;
        view.range = null;
      }
      const description = {
        view: {
          ...view,
          edit: false,
          layer: ["Temporary", "Edit"].includes(view.layer)
            ? "Compare"
            : view.layer,
        },
        panel,
        pin: studio.pin || studio.selected?.id,
      };
      const label = await invoke<string>("open_view", { panel });
      views.set(label, description);
      studio.open(null);
    };
    studio.recoverViews = () => invoke("recover_views");
    studio.publish = () => {
      if (!views.size) return;
      const message = state();
      for (const [target, view] of views)
        if (view.ready) post(target, message).catch(studio.fail);
    };
    studio.broadcastStop = (except) => {
      for (const [target, view] of views)
        if (view.ready && target !== except)
          post(target, { type: "stop" }).catch(studio.fail);
    };
    studio.claimAudio = () => studio.broadcastStop();
  }
}
