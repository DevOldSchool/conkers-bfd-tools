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
import { $, $$, viewerButton } from "../ui/viewerControls.ts";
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
import { compactLayout } from "./compactLayout.ts";
import { switchTheme } from "./theme.ts";
import { mountWorkspaceTools } from "./workspaceActions.ts";

// Styles for the page and hidden panels hang off the document.
function applyPageState() {
  document.body.dataset.view = viewerState.page;
  document.body.classList.toggle("zen", viewerState.focus);
}

function toggleTheme() {
  // The grid takes its colour from the theme.
  scheduleViewportRender();
  switchTheme();
}

function togglePanels() {
  viewerState.focus = !viewerState.focus;
  renderViewerLayout();
}

function compactNavigation() {
  return `<div class="compactNav">${viewerButton("choose", "gallery", "Choose a model", "soft", "", "Models") + viewerButton("settings", "filter", "Display settings and parts", "soft", "", "Inspector")}</div>`;
}

function renderViewerLayout() {
  const root = $("#desk");
  if (!viewerState.model) return;
  if (panelLayout.drag) finishPanelDrag(true);
  if (cameraDrag || cameraLook) stopNavigation();
  const animationScroll =
    viewerState.page === "animation" ? captureAnimationScroll(root) : null;
  const oldList = $(".catalog .results", root),
    oldParts = $(".partList", root);
  if (oldList) {
    if (oldList.closest(".browse")) viewerState.gScroll = oldList.scrollTop;
    else viewerState.scroll = oldList.scrollTop;
  }
  const oldY = oldParts?.scrollTop || 0;
  if (
    $(".filmCards", root) &&
    $(".filmCards", root).dataset.model === viewerState.id
  )
    reviewState.scroll = $(".filmCards", root).scrollTop;
  const mapScroll = $(".texturePanel", root)?.scrollTop || 0;
  const focus = (document.activeElement as HTMLElement | null)?.dataset.do;
  applyPageState();
  root.className = viewerState.page;
  root.innerHTML =
    viewerState.page === "compare"
      ? modelComparison()
      : viewerState.page === "gallery"
        ? modelGallery()
        : viewerState.page === "animation"
          ? animationWorkspace()
          : `${viewerState.focus ? "" : compactLayout.matches ? compactNavigation() : modelLibrary()}${modelStage()}${viewerState.focus || compactLayout.matches ? "" : modelInspector()}`;
  mountPanels();
  if (viewerState.page === "animation") mountAnimation(animationScroll!);
  const list = $(".catalog .results", root);
  if (list) {
    renderModelResults(false);
    list.scrollTop =
      viewerState.page === "gallery" ? viewerState.gScroll : viewerState.scroll;
  }
  if ($(".partList", root)) $(".partList", root).scrollTop = oldY;
  if (focus)
    $$("button[data-do]")
      .find((element) => element.dataset.do === focus && element.offsetWidth)
      ?.focus({ preventScroll: true });
  lastBoxes();
  updateRuler();
  updatePlaybackTime();
  scheduleViewportRender();
  mountWorkspaceTools();
  window.studio?.modelChanged();
  if ($(".texturePanel", root)) $(".texturePanel", root).scrollTop = mapScroll;
}
function lastBoxes() {
  viewerResizeObserver.disconnect();
  for (const canvas of $$(".scene canvas"))
    viewerResizeObserver.observe(canvas);
}
const viewerResizeObserver = new ResizeObserver(() => {
  updateRuler();
  scheduleViewportRender();
});

function refreshControls() {
  const camera = viewerCamera();
  $$(".zoom").forEach(
    (element) => (element.textContent = Math.round(camera.zoom * 100) + "%"),
  );
  updateAxes();
}

function switchViewerPage(page: string) {
  if (!views.some(([view]) => view === page)) return;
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
  const label = views.find(([view]) => view === page)![1];
  announce(label + " view, " + modelLabel(viewerState.id));
}
function revealChosen() {
  const element = $("#desk .chosen");
  if (element) {
    const box = element.getBoundingClientRect(),
      bounds = element.parentElement!.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom)
      element.scrollIntoView({ block: "nearest" });
  }
}

export {
  applyPageState,
  toggleTheme,
  togglePanels,
  renderViewerLayout,
  switchViewerPage,
  revealChosen,
  viewerResizeObserver,
  refreshControls,
};
