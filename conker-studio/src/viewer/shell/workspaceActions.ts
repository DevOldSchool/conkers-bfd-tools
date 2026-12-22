import { showCoverageDialog } from "../catalog/ModelCoverage.ts";
import { redrawCatalog } from "../catalog/ModelLibrary.ts";
import { matchingModelIds } from "../catalog/modelSearch.ts";
import { selectModel } from "../catalog/modelSelection.ts";
import {
  closeViewerDialog,
  openViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { refreshInspector } from "../inspector/ModelInspector.ts";
import {
  drawTextureMap,
  previewPNG,
  selectedTexture,
} from "../inspector/TextureInspector.ts";
import {
  bindInspectorEvents,
  handleInspectorAction,
} from "../inspector/inspectorActions.ts";
import {
  bindMotionEvents,
  handleMotionAction,
  mountMotionFilmstrip,
} from "../playback/MotionFilmstrip.ts";
import { applyPlaybackLoop } from "../playback/PlaybackLoopDialog.ts";
import { motionHint } from "../playback/motionSearch.ts";
import {
  downloadReview,
  saveLabel,
  showLabelDialog,
  showReviewDialog,
} from "../reviews/ReviewDialog.ts";
import {
  exampleView,
  recallView,
  saveCurrentView,
  showSavedViewsDialog,
} from "../reviews/SavedViewsDialog.ts";
import { clipReviewKey, reviewState } from "../reviews/reviewState.ts";
import {
  updateLocalReviews,
  loadLocalReviews,
} from "../reviews/reviewStorage.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import {
  galleryReturn,
  launchOptions,
  viewerClip,
  viewerModel,
  viewerState,
} from "../state/viewerState.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import { $, escapeHtml, viewerButton } from "../ui/viewerControls.ts";
import type { ViewerModel } from "../viewerTypes.ts";
import { renderViewerLayout, switchViewerPage } from "./ViewerLayout.ts";
import { compactLayout } from "./compactLayout.ts";
import { executeViewerCommand } from "./viewerCommands.ts";

function refreshPreview() {
  if (!viewerState.model) return;
  const open =
    viewerDialog.open && viewerDialog.classList.contains("inspectorDialog");
  if (open) refreshInspector();
  else renderViewerLayout();
}

function resetInspectorTools(model: ViewerModel) {
  Object.assign(reviewState, {
    hidden: new Set<number>(),
    marked: new Set<number>(),
    vis: "all",
    findPart: "",
    tex: model.order[0].index,
    zoom: 1,
    loop: null as number[] | null,
    scroll: 0,
    search: "",
    onlyStars: false,
    layer: viewerState.hd ? "hd" : "original",
  });
  if (!model.rec.clips.length) reviewState.drawer = false;
  if (reviewState.preview && reviewState.preview.id !== model.id)
    reviewState.preview = null;
  if (viewerState.sides.includes("preview"))
    viewerState.sides = ["original", "hd"];
}
function handleWorkspaceCommand(action: string, value: string, number: number) {
  if (
    handleMotionAction(action, number) ||
    handleInspectorAction(action, value, number)
  )
    return true;
  switch (action) {
    case "details":
      showLabelDialog(value);
      break;
    case "forgetLabel": {
      const key = clipReviewKey(
        viewerModel(),
        $("#reviewLabel").dataset.kind === "clip" ? viewerClip().n : -1,
      );
      updateLocalReviews(() => reviewState.labels.delete(key));
      closeViewerDialog();
      renderViewerLayout();
      showNotice("Local edits cleared.");
      break;
    }
    case "useHint":
      $("#editName").value = motionHint(viewerModel(), viewerClip().n);
      $("#editName").focus();
      break;
    case "proposals":
      showReviewDialog();
      break;
    case "downloadReview":
      downloadReview();
      break;
    case "saved":
      showSavedViewsDialog();
      break;
    case "example":
      exampleView(value);
      break;
    case "restoreView":
      recallView(reviewState.saved[number]);
      break;
    case "deleteView": {
      const item = reviewState.saved[number];
      if (!item) break;
      openViewerDialog(
        "Remove saved view?",
        `<p>Remove “${escapeHtml(item.name)}” from this app?</p><div class="formActions">${viewerButton("saved", "", "Keep view", "soft", "", "Keep view") + viewerButton("removeView:" + number, "trash", "Remove saved view", "soft", "", "Remove")}</div>`,
      );
      break;
    }
    case "removeView": {
      // Another window can change the order, so find the chosen view itself.
      const chosen = JSON.stringify(reviewState.saved[number]);
      updateLocalReviews(() => {
        const index = reviewState.saved.findIndex(
          (view) => JSON.stringify(view) === chosen,
        );
        if (index >= 0) {
          reviewState.saved.splice(index, 1);
        }
      });
      showSavedViewsDialog();
      break;
    }
    case "missing":
      galleryReturn.selection = null;
      reviewState.tab = "parts";
      reviewState.findPart = "missing";
      reviewState.hidden.clear();
      reviewState.marked = new Set(
        viewerModel()
          .parts.filter((part) => part.image && !part.hd)
          .map((part) => part.index),
      );
      reviewState.vis = reviewState.marked.size ? "ghost" : "all";
      if (viewerState.page === "studio") renderViewerLayout();
      else switchViewerPage("studio");
      if (compactLayout.matches) executeViewerCommand("settings");
      break;
    case "cover":
      showCoverageDialog();
      break;
    case "coverage":
      closeViewerDialog();
      reviewState.coverage = value;
      redrawCatalog();
      if (
        !matchingModelIds().includes(viewerState.id) &&
        matchingModelIds().length
      )
        selectModel(matchingModelIds()[0]);
      break;
    default:
      return false;
  }
  return true;
}
function bindWorkspaceEvents() {
  loadLocalReviews();
  bindMotionEvents();
  bindInspectorEvents();
  document.addEventListener("input", (event) => {
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement
    )
      event.target.setCustomValidity("");
  });
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    if ((event.target as HTMLElement).id === "saveView") saveCurrentView();
    if ((event.target as HTMLElement).id === "reviewLabel") saveLabel();
    if ((event.target as HTMLElement).id === "loopForm") applyPlaybackLoop();
  });
}
function mountWorkspaceTools() {
  mountMotionFilmstrip();
  drawTextureMap();
}
async function restoreWorkspace() {
  const name = launchOptions.get("panel");
  if (!name) return;
  if (name === "motion" || name === "loop" || name === "label") {
    if (viewerModel().rec.clips.length) {
      if (name === "motion" || name === "label") executeViewerCommand("clips");
      if (name === "loop") {
        reviewState.loop = [8, 31];
        renderViewerLayout();
        executeViewerCommand("range");
      }
      if (name === "label" && viewerState.clip)
        executeViewerCommand("details:clip");
    }
  }
  if (name === "saved") showSavedViewsDialog();
  if (name === "details") showLabelDialog("model");
  if (name === "gaps") {
    await selectModel("01-0118-00");
    executeViewerCommand("missing");
  }
  if (name === "coverage") {
    reviewState.coverage = "missing";
    const first = matchingModelIds()[0];
    if (first) await selectModel(first);
    else renderViewerLayout();
  }
  if (name === "parts") {
    reviewState.marked = new Set(
      viewerModel()
        .order.slice(0, 3)
        .map((part) => part.index),
    );
    reviewState.vis = "ghost";
    executeViewerCommand("tab:parts");
  }
  if (name === "trial" || name === "trialCompare") {
    reviewState.tab = "texture";
    const part = selectedTexture();
    if (part.hd && part.image) {
      const key = "hd/" + part.image;
      const bytes = await window.nativeViewer.read(
        modelCatalog.hdFiles?.[key] || key,
      );
      if (selectedTexture() !== part) return;
      await previewPNG(
        new File([bytes], part.image, { type: "image/png" }),
        true,
      );
    } else {
      refreshPreview();
    }
    if (name === "trialCompare" && reviewState.preview)
      executeViewerCommand("comparePNG");
    if (name === "trial" && compactLayout.matches)
      executeViewerCommand("settings");
  }
  if (name === "texture" || name === "alpha") {
    reviewState.uv = name === "texture";
    reviewState.channel = name === "alpha" ? "alpha" : "color";
    executeViewerCommand("tab:texture");
  }
}

// Only IDs and settings persist. Recreate the thumbnail from the open library on demand.

export {
  restoreWorkspace,
  resetInspectorTools,
  refreshPreview,
  mountWorkspaceTools,
  handleWorkspaceCommand,
  bindWorkspaceEvents,
};
