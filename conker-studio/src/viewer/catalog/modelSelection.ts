import {
  inspectionSnapshot,
  resetInspection,
} from "../animation/animationInspection.ts";
import { partName } from "../inspector/ModelInspector.ts";
import { localTexture } from "../inspector/TextureInspector.ts";
import { pausePlayback } from "../playback/clipPlayback.ts";
import { fitCamera } from "../rendering/cameraProjection.ts";
import {
  loadAnimationClip,
  loadHighResolutionTextures,
  loadModelMesh,
} from "../rendering/modelLoader.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { updateLocalReviews } from "../reviews/reviewStorage.ts";
import { renderViewerLayout, revealChosen } from "../shell/ViewerLayout.ts";
import { resetInspectorTools } from "../shell/workspaceActions.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import {
  galleryReturn,
  isBlade,
  launchOptions,
  viewerCamera,
  viewerModel,
  viewerRequests,
  viewerState,
} from "../state/viewerState.ts";
import { announce, showNotice } from "../ui/ViewerNotice.ts";
import { $, $$ } from "../ui/viewerControls.ts";
import {
  makeCamera,
  preset,
  setCamera,
  viewNames,
} from "../viewport/CameraControls.ts";
import { currentGeometry } from "../viewport/visibleGeometry.ts";
import { renderModelResults } from "./ModelLibrary.ts";
import { modelName, modelTitle } from "./modelLabels.ts";

function toggleFavoriteModel(id: string) {
  const on = !viewerState.stars.has(id);
  updateLocalReviews(() => {
    if (on) {
      viewerState.stars.add(id);
    } else {
      viewerState.stars.delete(id);
    }
  });
  $$('[data-do="star:' + id + '"]').forEach((b) => {
    b.setAttribute("aria-pressed", String(on));
    b.title = (on ? "Unstar " : "Star ") + modelTitle(id);
    b.setAttribute("aria-label", b.title);
    b.closest(".asset")?.classList.toggle("isFavorite", on);
  });
  if (viewerState.filter === "stars") {
    const row = document.activeElement?.closest(".asset"),
      prev = row && [...row.parentElement!.children].indexOf(row);
    renderModelResults();
    if (row)
      (
        $$(".asset .row")[prev!] ||
        $$(".asset .row").at(-1) ||
        $('[data-do="clearAll"]')
      )?.focus();
  }
  announce(modelTitle(id) + (on ? " starred" : " removed from starred"));
}

function selectModelPart(n: number, initial = false) {
  if (n !== -1 && !viewerModel().parts[n]) return;
  if (n === viewerState.part && n !== -1) n = -1;
  if (viewerState.part === -1 && n >= 0)
    viewerState.wholeCam = {
      ...viewerCamera(),
      frame: viewerState.frame,
      clip: viewerState.clip,
    };
  viewerState.hover = -1;
  viewerState.part = n;
  if (n >= 0) {
    reviewState.tex = n;
    reviewState.zoom = 1;
    if (
      viewerState.sides.includes("preview") &&
      reviewState.preview?.part !== n
    )
      viewerState.sides = ["original", "hd"];
    if (
      !localTexture(viewerModel().parts[n]) &&
      reviewState.layer === "preview"
    )
      reviewState.layer = viewerState.hd ? "hd" : "original";
  }
  const canRestore =
    n < 0 &&
    viewerState.wholeCam &&
    viewerState.wholeCam.frame === viewerState.frame &&
    viewerState.wholeCam.clip === viewerState.clip;
  viewerState.cam = canRestore
    ? viewerState.wholeCam
    : makeCamera(viewerModel(), currentGeometry(), n);
  if (!initial) renderViewerLayout();
  announce(
    n < 0
      ? "Whole model"
      : partName() + " isolated, " + viewerModel().parts[n].n + " triangles",
  );
}

async function selectModel(
  id: string,
  initial = false,
  route: { file: string; key: string } | null = null,
) {
  if (!Object.hasOwn(modelCatalog.items, id)) return;
  const token = ++viewerRequests.model;
  const request = ++viewerRequests.clip;
  pausePlayback();
  const old = (document.activeElement as HTMLElement | null)?.dataset.do;
  try {
    const m = await loadModelMesh(id);
    if (
      token !== viewerRequests.model ||
      (route && request !== viewerRequests.clip)
    )
      return;
    const [, , k = 0, f = 6] = preset(id);
    const slot = route
      ? m.clips.indexOf(route.key)
      : Math.min(k, m.rec.clips.length - 1);
    if (route && (slot < 0 || m.rec.clips[slot] !== route.file))
      throw Error("Shared route unavailable");
    const sameMotion =
      route &&
      route.file === viewerModel().rec.clips[viewerState.clip?.n ?? -1];
    const [clip] = await Promise.all([
      route
        ? loadAnimationClip(m, slot)
        : loadAnimationClip(m, slot).catch(() => null),
      loadHighResolutionTextures(m),
      m.originalReady,
    ]);
    if (
      token !== viewerRequests.model ||
      (route && request !== viewerRequests.clip)
    )
      return;
    galleryReturn.selection = null;
    viewerState.id = id;
    viewerState.model = m;
    viewerState.clip = clip;
    viewerState.frame = clip
      ? Math.min(
          sameMotion ? viewerState.frame : route ? 0 : f,
          clip.frames - 1,
        )
      : 0;
    viewerState.hover = viewerState.part = -1;
    viewerState.wholeCam = null;
    const range = sameMotion ? reviewState.loop : null;
    resetInspectorTools(m);
    reviewState.loop = range;
    if (sameMotion) {
      const { yaw, pitch, x, y, zoom } = viewerCamera();
      viewerState.cam = {
        ...fitCamera(currentGeometry(), { yaw, pitch }),
        x,
        y,
        zoom,
      };
      if (viewerState.page === "animation")
        resetInspection(inspectionSnapshot());
    } else viewerState.cam = makeCamera(m, currentGeometry());
    if (initial && launchOptions.get("part") === "blade") {
      const part = m.parts.find((p) => isBlade(id, p));
      if (part) selectModelPart(part.index, true);
    }
    if (initial && launchOptions.get("mask")) {
      viewerState.alpha = "mask";
      viewerState.wire = true;
    }
    if (initial && launchOptions.get("display") === "untextured")
      viewerState.untextured = true;
    if (initial && Object.hasOwn(viewNames, launchOptions.get("angle")!))
      setCamera(launchOptions.get("angle")!);
    if (initial && launchOptions.get("wipe")) viewerState.layout = "wipe";
    renderViewerLayout();
    revealChosen();
    if (old?.startsWith("select:"))
      $("#desk .chosen .row")?.focus({ preventScroll: true });
    if (m.missing) showNotice("Some original images are missing.");
    announce(modelName(id) + " selected, " + m.parts.length + " parts");
  } catch (ex) {
    if (token === viewerRequests.model) {
      console.warn(String(ex));
      showNotice(
        "Could not read this preview. Try another model or reopen the library.",
      );
    }
  }
}

export { selectModel, selectModelPart, toggleFavoriteModel };
