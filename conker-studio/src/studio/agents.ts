import type { Change } from "./types.ts";
import { invoke, Channel } from "@tauri-apps/api/core";
import { requireThat } from "./catalog.ts";
import type {
  StudioController,
  WindowActionRequest,
} from "./controller/StudioController.ts";
interface ViewResult {
  window: string;
  space: number;
  id: string;
  route?: string | null;
  revision?: number;
  project?: string;
  previewModel?: string | null;
  png?: string;
}
import { modelViewer } from "./desktopViewer.ts";

function waitForDraw() {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          Object.assign(Error("Show this window and try again"), {
            code: "UNAVAILABLE",
          }),
        ),
      3000,
    );
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
}
export async function viewAction(
  c: StudioController,
  request: Omit<WindowActionRequest, "window"> & { window?: string },
) {
  const { action, id, space } = request;
  if (action === "focus") {
    const row = c.cat.get(id!);
    requireThat(
      space === row.space,
      "Target workspace does not match asset",
      "INVALID_INPUT",
    );
    await c.navigate({ id, time: request.time });
    if (!c.space) modelViewer().frame();
    if (c.space === 3) await c.frameScene?.();
    await waitForDraw();
  }
  if (c.space === 3 && action === "capture") {
    await c.sceneReady;
    await waitForDraw();
  }
  const view = modelViewer().snapshot()!,
    result: ViewResult = {
      window: c.windowLabel,
      space: c.space,
      id: c.tab.id,
      route: c.space === 0 ? c.tab.route : null,
      revision: c.revision,
      project: c.project?.id,
    };
  if (c.space === 0)
    Object.assign(result, {
      camera: view.cam,
      frame: view.frame,
      layer: view.hd ? (c.projectLayer ? "Project" : "HD") : "Original",
    });
  if (c.space === 3)
    Object.assign(result, {
      previewModel: c.tab.previewModel,
      camera: {
        center: c.tab.center,
        distance: c.tab.distance,
        angle: c.tab.angle,
        tilt: c.tab.tilt,
      },
      layer: c.tab.surface || "Original",
    });
  if (action === "capture") {
    requireThat(
      !result.previewModel,
      "Exit isolated preview or focus a placement first",
      "UNSUPPORTED",
    );
    requireThat(
      (id === result.id || id === result.route) && space === result.space,
      "Refresh the selected view before capture",
      "STALE",
    );
    requireThat(
      [0, 3].includes(space),
      "Only model and scene viewports support capture",
      "UNSUPPORTED",
    );
    result.png =
      space === 0
        ? ((await modelViewer().capture()) as string)
        : document
            .querySelector<HTMLCanvasElement>(".scene-viewport")
            ?.toDataURL("image/png")
            .split(",")[1];
    requireThat(
      result.png &&
        result.revision === c.revision &&
        result.project === c.project?.id &&
        result.id === c.tab.id &&
        result.space === c.space &&
        (space !== 0 || result.route === c.tab.route),
      "View changed during capture",
      "STALE",
    );
  }
  return result;
}
export function setupAgents(c: StudioController) {
  c.agentLog = [];
  c.agentSettings = async (scopes) => {
    const channel = new Channel<{
      id: number;
      request: WindowActionRequest & {
        source: string;
        project: string;
        revision: number;
        changes: Change[];
      };
    }>();
    const grant = scopes
      ? {
          scopes,
          project: c.project?.id,
          channel,
          path: undefined as string | undefined,
        }
      : null;
    c.grant = null;
    channel.onmessage = async ({ id, request: q }) => {
      let result;
      try {
        requireThat(
          grant && c.grant === grant && grant.project === c.project?.id,
          "Attachment expired",
          "DENIED",
        );
        const action = q.action;
        const scope =
          action === "capture"
            ? "capture"
            : action === "focus"
              ? "control"
              : ["edit", "save", "undo", "redo"].includes(action)
                ? "write"
                : "inspect";
        requireThat(
          grant.scopes.includes(scope),
          "Enable " + scope + " in the desktop app",
          "DENIED",
        );
        requireThat(!c.busy && !c.prompt && !c.closing, "Editor busy", "BUSY");
        requireThat(
          q.source === c.cat.source,
          "Different source",
          "SOURCE_MISMATCH",
        );
        if (action !== "session" && action !== "observe") {
          requireThat(c.session, "Open a project first", "NO_PROJECT");
          c.session.assert(q.project, q.revision);
        }
        if (action === "observe") {
          const selection = ({ id, space, route, window }: ViewResult) => ({
            id,
            space,
            route,
            window,
          });
          const views = [
            selection(await viewAction(c, { action: "selection" })),
          ];
          for (const [window, v] of c.views)
            if (!v.panel && v.ready) {
              try {
                views.push(
                  selection(
                    await c.remoteView({ action: "selection", window }),
                  ),
                );
              } catch {}
            }
          result = {
            project: c.project?.id,
            revision: c.revision,
            dirty: c.dirty,
            affected: c.affected || [],
            job: c.job?.label,
            views,
          };
        } else if (["focus", "capture", "selection"].includes(action)) {
          requireThat(
            q.window === "main" ||
              (c.views.get(q.window)?.ready && !c.views.get(q.window)!.panel),
            "Window unavailable",
            "UNAVAILABLE",
          );
          result =
            q.window === "main"
              ? await viewAction(c, q)
              : await c.remoteView(q);
        } else {
          if (scope === "write") {
            requireThat(!c.readOnly, "Read-only project", "DENIED");
            if (action === "save") await c.save();
            else if (action === "edit") {
              requireThat(
                Array.isArray(q.changes) && q.changes.length,
                "Expected changes",
              );
              requireThat(
                await c.edit(
                  "Agent · " + q.changes.length + " changes",
                  q.changes,
                  c.project,
                  "Agent",
                ),
                "Editor busy",
                "BUSY",
              );
            } else requireThat(await c.edit(action), "Editor busy", "BUSY");
          }
          result = {
            current: c.project,
            saved: c.session?.saved,
            undo: c.session?.undo.at(-1)?.label,
            redo: c.session?.redo.at(-1)?.label,
            windows: [
              "main",
              ...[...c.views]
                .filter(([, v]) => !v.panel && v.ready)
                .map(([key]) => key),
            ],
          };
        }
        if (action !== "observe") {
          c.agentLog.unshift(action + " · r" + (c.revision ?? "—"));
          c.agentLog.length = Math.min(25, c.agentLog.length);
          c.update();
        }
      } catch (error) {
        const e = error as Error & { code?: string };
        result = {
          error: {
            code: e.code || "INVALID_INPUT",
            message: e.message || String(e),
            revision: c.revision,
          },
        };
      }
      await invoke("agent_reply", { id, result });
    };
    const path = await invoke<string>("grant_agent", {
      channel,
      enabled: !!scopes,
    });
    c.grant = grant ? { ...grant, path } : null;
    if (grant) {
      grant.path = path;
      c.grant = grant;
    }
    c.update();
  };
}
