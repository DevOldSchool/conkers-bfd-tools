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
const optionName = (k: string) => comparisonOptions.find(([v]) => k === v)![1];
function comparisonStyle(k: string) {
  return {
    hd: k === "hd",
    untextured: k === "untextured" || k === "wire",
    alpha: k === "mask" ? "mask" : "cutout",
    back: k === "backs" ? "tint" : "auto",
    wire: k === "wire",
  };
}
function optionInfo(k: string) {
  let m = viewerModel(),
    info = hdInfo(m);
  if ((k === "hd" && info.absent) || (k === "original" && info.missing))
    return (k === "hd" ? info.absent : info.missing) === info.howMany
      ? "Vertex colors"
      : "Some images missing";
  if (k === "hd" && info.matched === 0)
    return info.howMany ? "Original only" : "No texture";
  if (k === "hd" && info.matched < info.howMany) return info.desc;
  if (k === "preview")
    return reviewState.preview
      ? dimensions(reviewState.preview) + " · Temporary"
      : "Unavailable";
  if (k === "mask") return "Red marks hidden pixels";
  if (k === "wire") return "Untextured with edges";
  if (k === "backs") return "Purple marks backfaces";
  if (k === "untextured") return "Shaded geometry";
  if (viewerState.part >= 0) {
    const p = m.parts[viewerState.part],
      img = k === "hd" ? p.hd : p.original;
    return img ? img.w + " × " + img.h + " px" : "Vertex colors";
  }
  return k === "original" ? "Source textures" : "Matched textures";
}
function paneLabel(i: number) {
  const k = viewerState.sides[i];
  return `<button class="paneLabel ${i === 0 ? "leftPaneLabel" : "rightPaneLabel"}" data-do="style:${i}" aria-label="Change ${i === 0 ? "left" : "right"} view, ${optionName(k)}"><b>${i === 0 ? "A" : "B"}</b><span>${optionName(k)}<small>${optionInfo(k)}</small></span>${viewerIcon("down", 16)}</button>`;
}

function modelComparison() {
  let m = viewerModel(),
    p = m.parts[viewerState.part];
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
  <div class="comparisonFooter"><div class="comparisonDetails">${p ? `<strong>Texture ${p.texture >= 0 ? p.texture : "—"}</strong><span>${p.n} triangles</span>` : `<strong>${formatNumber(m.tris)} triangles</strong><span>${m.parts.length} parts</span>`}</div>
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
