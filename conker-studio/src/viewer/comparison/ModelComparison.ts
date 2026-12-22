import {
  formattedModelId,
  modelName,
  modelTitle,
} from "../catalog/modelLabels.ts";
import { hdInfo, partName } from "../inspector/ModelInspector.ts";
import { dimensions } from "../inspector/TextureInspector.ts";
import {
  motionFilmstrip,
  isFilmstripOpen,
} from "../playback/MotionFilmstrip.ts";
import { playbackTimeline } from "../playback/PlaybackTimeline.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  escapeHtml,
  formatNumber,
  segmentedOptions,
  viewerButton,
} from "../ui/viewerControls.ts";
import { viewportMarkup, viewportToolbar } from "../viewport/ModelStage.ts";

const comparisonOptions = [
  ["original", "Original"],
  ["hd", "HD"],
  ["untextured", "Untextured"],
  ["wire", "Wireframe"],
  ["mask", "Alpha mask"],
  ["backs", "Backfaces"],
  ["preview", "PNG preview"],
];
const optionName = (key: string) =>
  comparisonOptions.find(([option]) => key === option)![1];
function comparisonStyle(key: string) {
  return {
    hd: key === "hd",
    untextured: key === "untextured" || key === "wire",
    alpha: key === "mask" ? "mask" : "cutout",
    back: key === "backs" ? "tint" : "auto",
    wire: key === "wire",
  };
}
function optionInfo(key: string) {
  let model = viewerModel(),
    info = hdInfo(model);
  if ((key === "hd" && info.absent) || (key === "original" && info.missing))
    return (key === "hd" ? info.absent : info.missing) === info.howMany
      ? "Vertex colors"
      : "Some images missing";
  if (key === "hd" && info.matched === 0)
    return info.howMany ? "Original only" : "No texture";
  if (key === "hd" && info.matched < info.howMany) return info.desc;
  if (key === "preview")
    return reviewState.preview
      ? dimensions(reviewState.preview) + " · Temporary"
      : "Unavailable";
  if (key === "mask") return "Red marks hidden pixels";
  if (key === "wire") return "Untextured with edges";
  if (key === "backs") return "Purple marks backfaces";
  if (key === "untextured") return "Shaded geometry";
  if (viewerState.part >= 0) {
    const part = model.parts[viewerState.part],
      image = key === "hd" ? part.hd : part.original;
    return image ? image.w + " × " + image.h + " px" : "Vertex colors";
  }
  return key === "original" ? "Source textures" : "Matched textures";
}
function paneLabel(pane: number) {
  const key = viewerState.sides[pane];
  return `<button class="paneLabel ${pane === 0 ? "leftPaneLabel" : "rightPaneLabel"}" data-do="style:${pane}" aria-label="Change ${pane === 0 ? "left" : "right"} view, ${optionName(key)}"><b>${pane === 0 ? "A" : "B"}</b><span>${optionName(key)}<small>${optionInfo(key)}</small></span>${viewerIcon("down", 16)}</button>`;
}

function modelComparison() {
  let model = viewerModel(),
    part = model.parts[viewerState.part];
  return `<section class="comparison">
 <div class="compareTop">
  <div class="compareId"><button class="openModel" data-do="choose">${viewerIcon("cube")}<span class="identity"><strong>${escapeHtml(modelTitle(viewerState.id))}</strong>${modelName(viewerState.id) === viewerState.id ? "" : "<small>" + formattedModelId(viewerState.id) + "</small>"}</span>${viewerIcon("down", 15)}</button>
  ${viewerIcon("right", 16)}
  <button class="choosePart" data-do="parts">${escapeHtml(partName())}${viewerIcon("down", 15)}</button></div>
  ${segmentedOptions("Comparison layout", "layout", viewerState.layout, [
    ["side", "Side by side", "compare"],
    ["wipe", "Wipe", "wipe"],
  ])}
  <span class="locked">${viewerIcon("link", 17)}Camera linked</span>
 </div>
 <div class="viewport compareField ${viewerState.layout === "wipe" ? "wiping" : ""}" style="--wipe:${viewerState.wipe}%">
  ${viewportMarkup(0, true) + viewportMarkup(1, true)}
  <div class="comparisonLabels">${paneLabel(0) + viewerButton("swap", "swap", "Swap sides", "glass") + paneLabel(1)}</div>
  ${viewerState.layout === "wipe" ? `<div class="wipeControl"><span>${viewerIcon("swap", 17)}</span><input type="range" aria-label="Wipe position" min="0" max="100" value="${viewerState.wipe}" id="wipe"></div>` : ""}
  <div class="comparisonFooter"><div class="comparisonDetails">${part ? `<strong>Texture ${part.texture >= 0 ? part.texture : "—"}</strong><span>${part.n} triangles</span>` : `<strong>${formatNumber(model.tris)} triangles</strong><span>${model.parts.length} parts</span>`}</div>
   ${viewportToolbar()}
   <button data-do="under" class="under glass">${viewerIcon("orbit", 17)}Underside</button>
  </div>
 </div>
 ${playbackTimeline()}${isFilmstripOpen() ? motionFilmstrip() : ""}</section>`;
}

export {
  comparisonStyle,
  comparisonOptions,
  modelComparison,
  optionInfo,
  optionName,
};
