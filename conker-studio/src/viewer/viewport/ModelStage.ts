import { animationInspection } from "../animation/animationInspection.ts";
import {
  modelIdCaption,
  modelLabel,
  modelTitle,
  modelTooltip,
  modelVariant,
} from "../catalog/modelLabels.ts";
import { allModelIds } from "../catalog/modelSearch.ts";
import { optionName } from "../comparison/ModelComparison.ts";
import { partMeta, partName } from "../inspector/ModelInspector.ts";
import { visibilityBadge } from "../inspector/PartInspector.ts";
import {
  motionFilmstrip,
  isFilmstripOpen,
} from "../playback/MotionFilmstrip.ts";
import { playbackTimeline } from "../playback/PlaybackTimeline.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { compactLayout } from "../shell/compactLayout.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import {
  viewerCamera,
  viewerModel,
  viewerState,
} from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  escapeHtml,
  formatNumber,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import { viewButton, viewerOrientation } from "./CameraControls.ts";
import { floorMarkup } from "./ViewportGrid.ts";

function viewportToolbar() {
  return `<div class="dock" role="group" aria-label="Camera controls">
 ${viewerButton("mode:orbit", "orbit", "Orbit model", "", pressedAttribute(viewerState.tool === "orbit")) + viewerButton("mode:pan", "pan", "Pan model", "", pressedAttribute(viewerState.tool === "pan"))}
 <i class="rule"></i>
 ${viewerButton("out", "minus", "Zoom out")}<button data-do="fit" class="zoom" title="Fit model" aria-label="Fit model">${Math.round(viewerCamera().zoom * 100)}%</button>${viewerButton("in", "plus", "Zoom in")}
 <i class="rule"></i>
 ${viewerButton("fit", "fit", "Frame selection (F)") + viewerButton("camera", "camera", "Camera views and grid") + viewerButton("grid", "grid", "Ground grid (G)", "", pressedAttribute(viewerState.grid)) + viewerButton("background", "palette", "Viewport background")}
 </div>`;
}

function viewportMarkup(i = 0, comparison = false) {
  return `<div class="scene scene${i} ${viewerState.grid ? "withGrid" : ""} bg-${viewerState.bg}">
 ${floorMarkup}
 <canvas aria-label="${escapeHtml(modelLabel(viewerState.id))}, ${escapeHtml(partName())}, ${comparison ? optionName(viewerState.sides[i]) : viewerState.untextured ? "Untextured" : viewerState.hd ? "HD requested" : "Original"}" data-n="${i}" role="img" tabindex="0"></canvas>
 ${viewerState.page === "animation" && animationInspection.overlay && viewerModel().joints.length && viewerState.part < 0 ? '<svg class="rigOverlay" aria-hidden="true" focusable="false"></svg>' : ""}
 </div>`;
}
function currentTitle() {
  const id = viewerState.id,
    model = viewerModel(),
    sub = modelVariant(id),
    isStarred = viewerState.stars.has(id);
  return `<div class="modelTitle"><div><h1 title="${escapeHtml(modelTooltip(id))}">${escapeHtml(modelTitle(id))}</h1>${viewerButton("star:" + id, "star", isStarred ? "Unstar this model" : "Star this model", "star", pressedAttribute(isStarred)) + viewerButton("details:model", "pen", "Edit model details", "editName")}</div>
 <div class="meta">${sub && !sub.startsWith("segment ") ? "<span>" + escapeHtml(sub[0].toUpperCase() + sub.slice(1)) + "</span>" : ""}${modelIdCaption(id)}<span>${formatNumber(model.tris)} tris</span></div></div>`;
}
function partBadge() {
  if (viewerState.part < 0) return visibilityBadge();
  const part = viewerModel().parts[viewerState.part],
    count =
      part.texture < 0
        ? 0
        : allModelIds().filter((id) =>
            modelCatalog.items[id].tex?.includes(part.texture),
          ).length;
  const uses =
    count > 1 &&
    (reviewState.tab !== "texture" ||
      compactLayout.matches ||
      viewerState.focus)
      ? viewerButton(
          "uses:" + part.texture,
          "search",
          "Find all " +
            formatNumber(count) +
            " models using texture " +
            part.texture,
          "glass usage",
          "",
          "Used by " + formatNumber(count) + " models",
        )
      : "";
  return `<button class="partBadge" data-do="part:-1" aria-label="Show whole model" title="Return to the whole model">${viewerIcon("parts", 16)}${escapeHtml(partName())}<span>${partMeta(part)}</span>${viewerIcon("close", 15)}</button>${uses}`;
}
function modelStage() {
  return `<section class="stage" aria-label="3D inspector">
  <div class="viewport">
  ${viewportMarkup()}
  <div class="stageTop">${currentTitle()}<div class="tools">${viewButton()}${viewerButton("focus", viewerState.focus ? "shrink" : "expand", viewerState.focus ? "Show panels (Shift + Space)" : "Hide panels (Shift + Space)", "glass")}</div></div>
  <div class="badgeBox">${partBadge()}</div>
  ${viewerOrientation()}
  ${viewportToolbar()}
  </div>
  ${playbackTimeline()}${isFilmstripOpen() ? motionFilmstrip() : ""}
 </section>`;
}

export { modelStage, viewportMarkup, currentTitle, viewportToolbar };
