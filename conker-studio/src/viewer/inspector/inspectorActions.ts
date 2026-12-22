import { selectModelPart } from "../catalog/modelSelection.ts";
import { closeViewerDialog, viewerDialog } from "../dialogs/ViewerDialog.ts";
import { clamp } from "../rendering/cameraProjection.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { switchViewerPage } from "../shell/ViewerLayout.ts";
import { compactLayout } from "../shell/compactLayout.ts";
import { executeViewerCommand } from "../shell/viewerCommands.ts";
import { refreshPreview } from "../shell/workspaceActions.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import { $ } from "../ui/viewerControls.ts";
import {
  leaveSingle,
  partMatches,
  updatePartFilter,
  updateSelection,
} from "./PartInspector.ts";
import {
  cancelTexturePreview,
  selectTexture,
  copyHash,
  drawTextureMap,
  fileError,
  previewPNG,
} from "./TextureInspector.ts";

function openInspectorTab(tab: string) {
  reviewState.tab = tab;
  if (tab === "texture") {
    if (viewerState.untextured) viewerState.untextured = false;
    if (viewerState.part >= 0) reviewState.tex = viewerState.part;
    if (reviewState.layer !== "preview")
      reviewState.layer = viewerState.hd ? "hd" : "original";
  }
  if (compactLayout.matches && !viewerDialog.open)
    executeViewerCommand("settings");
  else refreshPreview();
}
function handleInspectorAction(action: string, value: string, number: number) {
  switch (action) {
    case "tab":
      openInspectorTab(value);
      break;
    case "emptyParts":
      $("#findPart").value = "";
      updatePartFilter("");
      $("#findPart").focus();
      break;
    case "showParts":
    case "unmark":
      leaveSingle();
      reviewState.marked.clear();
      reviewState.vis = "all";
      if (action === "showParts") {
        reviewState.hidden.clear();
        reviewState.findPart = "";
      }
      updateSelection();
      break;
    case "markVisible":
      leaveSingle();
      for (const part of viewerModel().order.filter(partMatches)) {
        reviewState.marked.add(part.index);
        reviewState.hidden.delete(part.index);
      }
      updateSelection();
      break;
    case "visibility":
      leaveSingle();
      if (!reviewState.marked.size && value !== "all") return true;
      reviewState.vis = value;
      updateSelection();
      break;
    case "visible":
      if (
        !reviewState.hidden.has(number) &&
        reviewState.hidden.size >= viewerModel().parts.length - 1
      ) {
        showNotice("One part must remain visible.");
        return true;
      }
      if (viewerState.part >= 0) {
        selectModelPart(-1, true);
        reviewState.vis = "all";
      }
      if (reviewState.hidden.has(number)) reviewState.hidden.delete(number);
      else {
        reviewState.hidden.add(number);
        reviewState.marked.delete(number);
      }
      updateSelection();
      break;
    case "layer":
      reviewState.layer = value;
      viewerState.untextured = false;
      viewerState.hd = value !== "original";
      refreshPreview();
      break;
    case "mapAlpha":
      reviewState.channel = reviewState.channel === "color" ? "alpha" : "color";
      refreshPreview();
      break;
    case "mapUV":
      reviewState.uv = !reviewState.uv;
      refreshPreview();
      break;
    case "mapOut":
    case "mapIn":
    case "mapFit":
      reviewState.zoom =
        action === "mapFit"
          ? 1
          : clamp(reviewState.zoom * (action === "mapOut" ? 0.5 : 2), 1, 8);
      refreshPreview();
      break;
    case "nextImage":
      selectTexture(viewerModel().order.find((part) => part.image)!.index);
      break;
    case "hash":
      copyHash(value);
      break;

    case "browsePNG":
      $("#textureFile").click();
      break;
    case "flipPNG":
      if (reviewState.preview)
        reviewState.preview.flip = !reviewState.preview.flip;
      refreshPreview();
      break;
    case "clearPNG":
      cancelTexturePreview();
      reviewState.preview = null;
      reviewState.layer = viewerState.hd ? "hd" : "original";
      if (viewerState.sides.includes("preview"))
        viewerState.sides = ["original", "hd"];
      refreshPreview();
      break;
    case "comparePNG":
      if (!reviewState.preview) break;
      closeViewerDialog();
      if (viewerState.part !== reviewState.preview.part)
        selectModelPart(reviewState.preview.part, true);
      viewerState.sides = ["original", "preview"];
      viewerState.layout = "side";
      switchViewerPage("compare");
      break;
    default:
      return false;
  }
  return true;
}

function bindInspectorEvents() {
  document.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.id === "partSelect") {
      selectTexture(+input.value);
      $("#partSelect")?.focus({ preventScroll: true });
    }
    if (input.id === "textureFile" && input.files?.length) {
      const file = input.files[0];
      input.value = "";
      previewPNG(file);
    }
    if (input.dataset.check !== undefined) {
      const i = +input.dataset.check;
      leaveSingle();
      if (input.checked) {
        reviewState.marked.add(i);
        reviewState.hidden.delete(i);
      } else reviewState.marked.delete(i);
      updateSelection();
      $('[data-check="' + i + '"]')?.focus({ preventScroll: true });
    }
  });
  document.addEventListener("input", (event) => {
    if ((event.target as HTMLElement).id === "findPart")
      updatePartFilter((event.target as HTMLInputElement).value);
  });
  for (const type of ["dragenter", "dragover", "dragleave", "drop"] as const)
    document.addEventListener(type, (event) => {
      if (!Array.from(event.dataTransfer?.types || []).includes("Files"))
        return;
      event.preventDefault();
      const zone = (event.target as HTMLElement).closest(
          ".dropSection,.mapView,.stage .scene",
        ),
        inDrop = zone && reviewState.tab === "texture" && $(".texturePanel");
      const block = $(".dropSection");
      if (!block) return;
      if (
        type === "dragleave" &&
        zone?.contains(event.relatedTarget as Node | null)
      )
        return;
      block.classList.toggle(
        "dragging",
        !!inDrop && (type === "dragover" || type === "dragenter"),
      );
      if (type === "drop" && inDrop) {
        const files = event.dataTransfer!.files;
        if (files.length !== 1) {
          fileError("Drop one PNG at a time.");
          return;
        }
        previewPNG(files[0]);
      }
    });
  let resizeTimer: ReturnType<typeof setTimeout>;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if ($("#mapCanvas")) drawTextureMap();
    }, 110);
  });
}

export { handleInspectorAction, bindInspectorEvents };
