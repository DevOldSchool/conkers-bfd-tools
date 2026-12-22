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
  const isStarred = !viewerState.stars.has(id);
  updateLocalReviews(() => {
    if (isStarred) {
      viewerState.stars.add(id);
    } else {
      viewerState.stars.delete(id);
    }
  });
  $$('[data-do="star:' + id + '"]').forEach((element) => {
    element.setAttribute("aria-pressed", String(isStarred));
    element.title = (isStarred ? "Unstar " : "Star ") + modelTitle(id);
    element.setAttribute("aria-label", element.title);
    element.closest(".asset")?.classList.toggle("isFavorite", isStarred);
  });
  if (viewerState.filter === "stars") {
    const row = document.activeElement?.closest(".asset"),
      previousIndex = row && [...row.parentElement!.children].indexOf(row);
    renderModelResults();
    if (row)
      (
        $$(".asset .row")[previousIndex!] ||
        $$(".asset .row").at(-1) ||
        $('[data-do="clearAll"]')
      )?.focus();
  }
  announce(modelTitle(id) + (isStarred ? " starred" : " removed from starred"));
}

function selectModelPart(index: number, initial = false) {
  if (index !== -1 && !viewerModel().parts[index]) return;
  if (index === viewerState.part && index !== -1) index = -1;
  if (viewerState.part === -1 && index >= 0)
    viewerState.wholeCam = {
      ...viewerCamera(),
      frame: viewerState.frame,
      clip: viewerState.clip,
    };
  viewerState.hover = -1;
  viewerState.part = index;
  if (index >= 0) {
    reviewState.tex = index;
    reviewState.zoom = 1;
    if (
      viewerState.sides.includes("preview") &&
      reviewState.preview?.part !== index
    )
      viewerState.sides = ["original", "hd"];
    if (
      !localTexture(viewerModel().parts[index]) &&
      reviewState.layer === "preview"
    )
      reviewState.layer = viewerState.hd ? "hd" : "original";
  }
  const canRestore =
    index < 0 &&
    viewerState.wholeCam &&
    viewerState.wholeCam.frame === viewerState.frame &&
    viewerState.wholeCam.clip === viewerState.clip;
  viewerState.cam = canRestore
    ? viewerState.wholeCam
    : makeCamera(viewerModel(), currentGeometry(), index);
  if (!initial) renderViewerLayout();
  announce(
    index < 0
      ? "Whole model"
      : partName() +
          " isolated, " +
          viewerModel().parts[index].n +
          " triangles",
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
    const model = await loadModelMesh(id);
    if (
      token !== viewerRequests.model ||
      (route && request !== viewerRequests.clip)
    )
      return;
    const [, , clipIndex = 0, frame = 6] = preset(id);
    const slot = route
      ? model.clips.indexOf(route.key)
      : Math.min(clipIndex, model.rec.clips.length - 1);
    if (route && (slot < 0 || model.rec.clips[slot] !== route.file))
      throw Error("Shared route unavailable");
    const sameMotion =
      route &&
      route.file === viewerModel().rec.clips[viewerState.clip?.n ?? -1];
    const [clip] = await Promise.all([
      route
        ? loadAnimationClip(model, slot)
        : loadAnimationClip(model, slot).catch(() => null),
      loadHighResolutionTextures(model),
      model.originalReady,
    ]);
    if (
      token !== viewerRequests.model ||
      (route && request !== viewerRequests.clip)
    )
      return;
    galleryReturn.selection = null;
    viewerState.id = id;
    viewerState.model = model;
    viewerState.clip = clip;
    viewerState.frame = clip
      ? Math.min(
          sameMotion ? viewerState.frame : route ? 0 : frame,
          clip.frames - 1,
        )
      : 0;
    viewerState.hover = viewerState.part = -1;
    viewerState.wholeCam = null;
    const range = sameMotion ? reviewState.loop : null;
    resetInspectorTools(model);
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
    } else viewerState.cam = makeCamera(model, currentGeometry());
    if (initial && launchOptions.get("part") === "blade") {
      const part = model.parts.find((part) => isBlade(id, part));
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
    if (model.missing) showNotice("Some original images are missing.");
    announce(modelName(id) + " selected, " + model.parts.length + " parts");
  } catch (error) {
    if (token === viewerRequests.model) {
      console.warn(String(error));
      showNotice(
        "Could not read this preview. Try another model or reopen the library.",
      );
    }
  }
}

export { selectModel, selectModelPart, toggleFavoriteModel };
