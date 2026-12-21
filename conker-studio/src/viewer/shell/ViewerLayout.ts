import { captureAnimationScroll } from "../animation/AnimationBrowser.ts";
import {
  animationWorkspace,
  mountAnimation,
} from "../animation/AnimationWorkspace.ts";
import { modelGallery } from "../catalog/ModelGallery.ts";
import { modelLibrary, renderModelResults } from "../catalog/ModelLibrary.ts";
import { modelLabel } from "../catalog/modelLabels.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import { modelComparison } from "../comparison/ModelComparison.ts";
import { modelInspector } from "../inspector/ModelInspector.ts";
import {
  updateRuler,
  updatePlaybackTime,
} from "../playback/PlaybackTimeline.ts";
import { pausePlayback } from "../playback/clipPlayback.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import {
  galleryReturn,
  viewerCamera,
  viewerState,
  views,
} from "../state/viewerState.ts";
import { announce } from "../ui/ViewerNotice.ts";
import { $, $$ } from "../ui/viewerControls.ts";
import { updateAxes } from "../viewport/CameraControls.ts";
import { modelStage } from "../viewport/ModelStage.ts";
import {
  cameraDrag,
  cameraLook,
  stopNavigation,
} from "../viewport/cameraNavigation.ts";
import {
  finishPanelDrag,
  mountPanels,
  panelLayout,
} from "./ResizablePanels.ts";
import { compactNavigation, renderViewerHeader } from "./ViewerHeader.ts";
import { compactLayout } from "./compactLayout.ts";
import { mountWorkspaceTools } from "./workspaceActions.ts";

function renderViewerLayout() {
  const el = $("#desk");
  if (!viewerState.model) return;
  if (panelLayout.drag) finishPanelDrag(true);
  if (cameraDrag || cameraLook) stopNavigation();
  const animationScroll =
    viewerState.page === "animation" ? captureAnimationScroll(el) : null;
  const oldList = $(".catalog .results", el),
    oldParts = $(".partList", el);
  if (oldList) {
    if (oldList.closest(".browse")) viewerState.gScroll = oldList.scrollTop;
    else viewerState.scroll = oldList.scrollTop;
  }
  const oldY = oldParts?.scrollTop || 0;
  if (
    $(".filmCards", el) &&
    $(".filmCards", el).dataset.model === viewerState.id
  )
    reviewState.scroll = $(".filmCards", el).scrollTop;
  const mapScroll = $(".texturePanel", el)?.scrollTop || 0;
  const focus = (document.activeElement as HTMLElement | null)?.dataset.do;
  renderViewerHeader();
  el.className = viewerState.page;
  el.innerHTML =
    viewerState.page === "compare"
      ? modelComparison()
      : viewerState.page === "gallery"
        ? modelGallery()
        : viewerState.page === "animation"
          ? animationWorkspace()
          : `${viewerState.focus ? "" : compactLayout.matches ? compactNavigation() : modelLibrary()}${modelStage()}${viewerState.focus || compactLayout.matches ? "" : modelInspector()}`;
  mountPanels();
  if (viewerState.page === "animation") mountAnimation(animationScroll!);
  const list = $(".catalog .results", el);
  if (list) {
    renderModelResults(false);
    list.scrollTop =
      viewerState.page === "gallery" ? viewerState.gScroll : viewerState.scroll;
  }
  if ($(".partList", el)) $(".partList", el).scrollTop = oldY;
  if (focus)
    $$("button[data-do]")
      .find((b) => b.dataset.do === focus && b.offsetWidth)
      ?.focus({ preventScroll: true });
  lastBoxes();
  updateRuler();
  updatePlaybackTime();
  scheduleViewportRender();
  mountWorkspaceTools();
  window.studio?.modelChanged();
  if ($(".texturePanel", el)) $(".texturePanel", el).scrollTop = mapScroll;
}
function lastBoxes() {
  viewerResizeObserver.disconnect();
  for (const c of $$(".scene canvas")) viewerResizeObserver.observe(c);
}
const viewerResizeObserver = new ResizeObserver(() => {
  updateRuler();
  scheduleViewportRender();
});

function refreshControls() {
  const cam = viewerCamera();
  $$(".zoom").forEach(
    (el) => (el.textContent = Math.round(cam.zoom * 100) + "%"),
  );
  updateAxes();
}

function switchViewerPage(page: string) {
  if (!views.some(([v]) => v === page)) return;
  if (viewerState.page === page && !viewerState.focus) return;
  if (
    page === "compare" &&
    viewerState.sides.includes("preview") &&
    (!reviewState.preview ||
      (viewerState.part >= 0 && reviewState.preview.part !== viewerState.part))
  )
    viewerState.sides = ["original", "hd"];
  const previous = viewerState.page;
  viewerState.focus = false;
  viewerState.hover = -1;
  viewerState.page = page;
  if (page === "gallery") {
    pausePlayback();
    galleryReturn.selection = null;
    if (viewerState.part >= 0) {
      galleryReturn.selection = {
        part: viewerState.part,
        cam: { ...viewerCamera() },
        wholeCam: viewerState.wholeCam,
        id: viewerState.id,
      };
      selectModelPart(-1, true);
    }
  } else if (previous === "gallery" && galleryReturn.selection) {
    if (galleryReturn.selection.id === viewerState.id)
      Object.assign(viewerState, {
        part: galleryReturn.selection.part,
        cam: galleryReturn.selection.cam,
        wholeCam: galleryReturn.selection.wholeCam,
      });
    galleryReturn.selection = null;
  }
  renderViewerLayout();
  if (page === "gallery" || page === "studio") revealChosen();
  announce(page + " view, " + modelLabel(viewerState.id));
}
function revealChosen() {
  const el = $("#desk .chosen");
  if (el) {
    const box = el.getBoundingClientRect(),
      bounds = el.parentElement!.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom)
      el.scrollIntoView({ block: "nearest" });
  }
}

export {
  renderViewerLayout,
  switchViewerPage,
  revealChosen,
  viewerResizeObserver,
  refreshControls,
};
