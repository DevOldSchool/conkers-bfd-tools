import { cutsceneLength, withCutsceneEdit } from "./scenes/cutsceneEdit.ts";
import type { Asset, Change, CutsceneEdit } from "./types.ts";
import { invoke, Channel } from "@tauri-apps/api/core";
import {
  cutsceneSpace,
  isCutscene,
  requireThat,
  sceneSpace,
} from "./catalog.ts";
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
  /** Textures drawn with edits that are not in the project. */
  unstagedTextures?: string[];
}
import { modelViewer } from "./desktopViewer.ts";
import { isInCamera } from "./cutscenes/openCutscene.ts";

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
const STAGE_WAIT = 15000;
/** A cutscene reads its files and characters after its scene is there. */
async function waitForStage(studio: StudioController) {
  const { id } = studio.tab,
    limit = performance.now() + STAGE_WAIT;
  while (studio.stagedCutscene !== id) {
    requireThat(
      studio.tab.id === id && performance.now() < limit,
      "The cutscene did not finish loading",
      "UNAVAILABLE",
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
/** When a cutscene ends in the project. */
async function endOf({ catalog, edited }: StudioController, row: Asset) {
  const edit = edited[row.id] as CutsceneEdit | undefined;
  if (!edit) return row.length;
  return cutsceneLength(withCutsceneEdit(await catalog.cutscene(row.id), edit));
}
export async function viewAction(
  studio: StudioController,
  request: Omit<WindowActionRequest, "window"> & { window?: string },
) {
  const { action, id, space } = request;
  if (action === "focus") {
    const row = studio.catalog.get(id!);
    requireThat(
      space === row.space || (space === cutsceneSpace && isCutscene(row)),
      "Target workspace does not match asset",
      "INVALID_INPUT",
    );
    await studio.navigate({ space, id, time: request.time });
    if (!studio.space) modelViewer().frame();
    if (studio.space === sceneSpace) await studio.frameScene?.();
    if (studio.space === cutsceneSpace) {
      const length = await endOf(studio, row);
      studio.set({
        cutsceneView: "Camera",
        ...(request.time != null && {
          cutsceneTime: Math.max(row.start, Math.min(request.time, length)),
        }),
      });
    }
    await waitForDraw();
  }
  const showsScene = [sceneSpace, cutsceneSpace].includes(studio.space);
  if (showsScene && action === "capture") {
    await studio.sceneReady;
    if (studio.space === cutsceneSpace) await waitForStage(studio);
    await waitForDraw();
  }
  const view = modelViewer().snapshot()!,
    result: ViewResult = {
      window: studio.windowLabel,
      space: studio.space,
      id: studio.tab.id,
      route: studio.space === 0 ? studio.tab.route : null,
      revision: studio.revision,
      project: studio.project?.id,
    };
  if (studio.space === 0)
    Object.assign(result, {
      camera: view.cam,
      frame: view.frame,
      layer: view.hd ? (studio.projectLayer ? "Project" : "HD") : "Original",
    });
  const shown = studio.catalog.get(studio.tab.id);
  if (showsScene)
    Object.assign(result, {
      previewModel: studio.tab.previewModel,
      // cutscene_tracks gives the camera of a cutscene at this time.
      ...(isInCamera(studio.tab)
        ? {
            cutscene: studio.tab.id,
            // The project can have made it shorter since.
            cutsceneTime: Math.min(
              Math.floor(studio.tab.cutsceneTime ?? shown.start),
              await endOf(studio, shown),
            ),
          }
        : {
            camera: {
              center: studio.tab.center,
              distance: studio.tab.distance,
              angle: studio.tab.angle,
              tilt: studio.tab.tilt,
            },
          }),
      layer: studio.tab.surface || "Original",
    });
  if ("layer" in result && result.layer === "Project") {
    const unstaged = studio.textureDrafts.unstaged();
    if (unstaged.length)
      result.unstagedTextures = unstaged.map((draft) => draft.id);
  }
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
      [0, sceneSpace, cutsceneSpace].includes(space),
      "Only model, scene and cutscene viewports support capture",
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
        result.revision === studio.revision &&
        result.project === studio.project?.id &&
        result.id === studio.tab.id &&
        result.space === studio.space &&
        (space !== 0 || result.route === studio.tab.route),
      "View changed during capture",
      "STALE",
    );
  }
  return result;
}
export function setupAgents(studio: StudioController) {
  const { textureDrafts } = studio;
  const unstagedTextures = () => textureDrafts.unstaged().map(({ id }) => id);
  studio.agentLog = [];
  studio.agentSettings = async (scopes) => {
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
          project: studio.project?.id,
          channel,
          path: undefined as string | undefined,
        }
      : null;
    studio.grant = null;
    channel.onmessage = async ({ id, request }) => {
      let result;
      try {
        requireThat(
          grant &&
            studio.grant === grant &&
            grant.project === studio.project?.id,
          "Attachment expired",
          "DENIED",
        );
        const action = request.action;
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
        requireThat(
          !studio.busy && !studio.prompt && !studio.closing,
          "Editor busy",
          "BUSY",
        );
        requireThat(
          request.source === studio.catalog.source,
          "Different source",
          "SOURCE_MISMATCH",
        );
        if (action !== "session" && action !== "observe") {
          requireThat(studio.session, "Open a project first", "NO_PROJECT");
          studio.session.assert(request.project, request.revision);
        }
        if (action === "observe") {
          const selection = ({ id, space, route, window }: ViewResult) => ({
            id,
            space,
            route,
            window,
          });
          const views = [
            selection(await viewAction(studio, { action: "selection" })),
          ];
          for (const [window, view] of studio.views)
            if (!view.panel && view.ready) {
              try {
                views.push(
                  selection(
                    await studio.remoteView({ action: "selection", window }),
                  ),
                );
              } catch {}
            }
          result = {
            project: studio.project?.id,
            revision: studio.revision,
            dirty: studio.dirty,
            affected: studio.affected || [],
            job: studio.job?.label,
            unstagedTextures: unstagedTextures(),
            views,
          };
        } else if (["focus", "capture", "selection"].includes(action)) {
          requireThat(
            request.window === "main" ||
              (studio.views.get(request.window)?.ready &&
                !studio.views.get(request.window)!.panel),
            "Window unavailable",
            "UNAVAILABLE",
          );
          result =
            request.window === "main"
              ? await viewAction(studio, request)
              : await studio.remoteView(request);
        } else {
          if (scope === "write") {
            requireThat(!studio.readOnly, "Read-only project", "DENIED");
            if (action === "save") await studio.save();
            else if (action === "edit") {
              requireThat(
                Array.isArray(request.changes) && request.changes.length,
                "Expected changes",
              );
              requireThat(
                await textureDrafts.duringAgentChange(() =>
                  studio.edit(
                    "Agent · " + request.changes.length + " changes",
                    request.changes,
                    studio.project,
                    "Agent",
                  ),
                ),
                "Editor busy",
                "BUSY",
              );
            } else
              requireThat(
                await textureDrafts.duringAgentChange(() =>
                  studio.edit(action),
                ),
                "Editor busy",
                "BUSY",
              );
          }
          result = {
            current: studio.project,
            saved: studio.session?.saved,
            undo: studio.session?.undo.at(-1)?.label,
            redo: studio.session?.redo.at(-1)?.label,
            unstagedTextures: unstagedTextures(),
            windows: [
              "main",
              ...[...studio.views]
                .filter(([, view]) => !view.panel && view.ready)
                .map(([key]) => key),
            ],
          };
        }
        if (action !== "observe") {
          studio.agentLog.unshift(action + " · r" + (studio.revision ?? "—"));
          studio.agentLog.length = Math.min(25, studio.agentLog.length);
          studio.update();
        }
      } catch (error) {
        const failure = error as Error & { code?: string };
        result = {
          error: {
            code: failure.code || "INVALID_INPUT",
            message: failure.message || String(failure),
            revision: studio.revision,
          },
        };
      }
      await invoke("agent_reply", { id, result });
    };
    const path = await invoke<string>("grant_agent", {
      channel,
      enabled: !!scopes,
    });
    studio.grant = grant ? { ...grant, path } : null;
    if (grant) {
      grant.path = path;
      studio.grant = grant;
    }
    studio.update();
  };
}
