import type { Layer, Project, Change } from "./types.ts";
// Independent cameras and playback state. The main window alone owns project
// history, validation and persistence. A secondary never saves a stale copy.
import { Channel, invoke } from "@tauri-apps/api/core";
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

export async function connectViews(c: StudioController) {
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
    const s = c.session;
    return {
      type: "state" as const,
      sequence: ++sequence,
      packs: [...c.cat.layers.local.values()].filter(
        (x) => x.id !== c.cat.pack,
      ),
      project: s?.current,
      saved: s?.saved,
      readOnly: !!c.readOnly,
      undo: s?.undo.at(-1)?.label,
      redo: s?.redo.at(-1)?.label,
    };
  }
  async function receive({ from, message: m }: Envelope) {
    if (m.type === "stop") {
      c.stopAudio?.();
      modelViewer().stop();
      return;
    }
    if (c.secondary) {
      if (m.type === "remote") {
        try {
          await post("main", {
            type: "result",
            token: m.token,
            value: await viewAction(c, m.query),
          });
        } catch (e) {
          await post("main", {
            type: "result",
            token: m.token,
            error: String(e),
          });
        }
        return;
      }
      if (m.type === "reply") {
        pending.get(m.token)?.(m);
        return;
      }
      if (m.type === "selection") {
        c.pin = m.id;
        c.update();
        return;
      }
      if (m.type !== "state" || m.sequence < latest) return;
      latest = m.sequence;
      const changed = c.project?.id !== m.project?.id;
      if (m.packs) {
        const stack = c.cat.layers;
        for (const id of stack.local.keys())
          if (id !== c.cat.pack) stack.local.delete(id);
        m.packs.forEach((layer) => stack.add(layer));
        c.layerStamp = null;
      }
      c.readOnly = m.readOnly;
      c.session = m.project ? new Session(c.cat, m.project, m.saved) : null;
      if (m.undo) c.session!.undo.push({ label: m.undo });
      if (m.redo) c.session!.redo.push({ label: m.redo });
      if (changed) c.tabs[3].forEach((t) => (t.edit = false));
      c.refreshProjectViews();
      c.projectLayer =
        !!c.pictures.size ||
        Object.values(c.edited).some((v) => v.kind === "mesh");
      if (m.view) {
        c.panel = !!m.panel;
        c.pin = c.panel ? (m.pin ?? null) : null;
        if (!c.panel)
          await c.navigate({
            space: m.view.space,
            restore: m.view,
            history: false,
          });
        else document.body.classList.add("inspector-window");
      }
      c.update();
      return;
    }
    if (m.type === "closed") {
      views.delete(from);
      c.update();
      return;
    }
    if (m.type === "join") {
      const desc = views.get(from);
      if (!desc) return;
      desc.ready = true;
      await post(from, { ...state(), ...desc });
      c.update();
      return;
    }
    if (!views.has(from)) return;
    if (m.type === "result") {
      pending.get(m.token)?.(m);
      return;
    }
    if (m.type === "navigate") {
      await c.navigate({ id: m.id, time: m.time, part: m.part });
      return;
    }
    if (m.type === "play") {
      c.stopAudio?.();
      modelViewer().stop();
      c.broadcastStop(from);
      return;
    }
    if (m.type === "edit" || m.type === "save") {
      try {
        c.session?.assert(m.id!, m.revision!);
        if (!c.session || c.busy || c.prompt || c.closing || c.readOnly)
          throw Error("Main project unavailable or busy");
        if (m.type === "save") await c.save();
        else if (!(await c.edit(m.label!, m.changes, c.project)))
          throw Error("The main window did not apply the change. Try again.");
        await post(from, { type: "reply", token: m.token });
      } catch (e) {
        await post(from, { ...state() });
        await post(from, { type: "reply", token: m.token, error: String(e) });
      }
    }
  }
  channel.onmessage = (event) => c.run(() => receive(event));
  c.windowLabel = await invoke("join_views", { channel });
  c.secondary = c.windowLabel !== "main";
  c.views = views;
  if (c.secondary) {
    c.relay = (type, label, changes) =>
      request(
        "main",
        (token) => ({
          type,
          label,
          changes,
          token,
          id: c.project?.id,
          revision: c.revision,
        }),
        30000,
        "No reply. Check the main window before retrying.",
      ).then(() => true);
    c.mainNavigate = ({ id, time, part }) =>
      post("main", { type: "navigate", id, time, part });
    c.claimAudio = () => post("main", { type: "play" }).catch(c.fail);
    await post("main", { type: "join" });
  } else {
    setupAgents(c);
    c.remoteView = async (query) => {
      const reply = await request(
        query.window,
        (token) => ({ type: "remote", token, query }),
        10000,
        "View disconnected",
      );
      return reply.value!;
    };
    c.newWindow = async (panel = false) => {
      const view = c.navigation.captureTab();
      delete view.temp;
      delete view.audioTemp;
      delete view.meshTemp;
      delete view.timing;
      if (view.audioLayer === "Temporary") {
        view.audioLayer = null;
        view.range = null;
      }
      const desc = {
        view: {
          ...view,
          edit: false,
          layer: view.layer === "Temporary" ? "Compare" : view.layer,
        },
        panel,
        pin: c.pin || c.selected?.id,
      };
      const label = await invoke<string>("open_view", { panel });
      views.set(label, desc);
      c.open(null);
    };
    c.recoverViews = () => invoke("recover_views");
    c.publish = () => {
      if (!views.size) return;
      const message = state();
      for (const [target, v] of views)
        if (v.ready) post(target, message).catch(c.fail);
    };
    c.broadcastStop = (except) => {
      for (const [target, v] of views)
        if (v.ready && target !== except)
          post(target, { type: "stop" }).catch(c.fail);
    };
    c.claimAudio = () => c.broadcastStop();
  }
}
