import { modelPartName } from "../catalog/modelLabels.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { refreshPreview } from "../shell/workspaceActions.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import {
  $,
  $$,
  escapeHtml,
  padNumber,
  pressedAttribute,
  segmentedOptions,
  viewerButton,
} from "../ui/viewerControls.ts";
import type { MeshPart } from "../viewerTypes.ts";
import { modelPartRow } from "./ModelInspector.ts";

function inspectorTop() {
  return `<div class="inspectNav">${segmentedOptions(
    "Inspector tools",
    "tab",
    reviewState.tab,
    [
      ["display", "Display"],
      ["parts", "Parts"],
      ["texture", "Texture"],
    ],
    "inspectSwitch",
  )}</div>`;
}

function partStatus() {
  if (reviewState.vis === "ghost" && reviewState.marked.size)
    return reviewState.marked.size + " highlighted";
  if (reviewState.vis === "isolate" && reviewState.marked.size)
    return reviewState.marked.size + " isolated";
  if (reviewState.hidden.size) return reviewState.hidden.size + " hidden";
  return "";
}
function visibilityBadge() {
  const status = partStatus();
  return status
    ? `<button class="partBadge" data-do="showParts" title="Show all parts">${viewerIcon("parts", 16)}${status}<span>Show all</span>${viewerIcon("close", 15)}</button>`
    : "";
}
function partMatches(part: MeshPart) {
  const query = reviewState.findPart.trim().toLowerCase();
  return (
    !query ||
    query
      .split(/\s+/)
      .every((term) =>
        [
          modelPartName(viewerModel(), part),
          padNumber(part.index + 1),
          "tex",
          part.texture,
          part.hd ? "hd" : "",
          part.image && !part.hd ? "missing original" : "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(term),
      )
  );
}
function layerRow(part: MeshPart) {
  const i = part.index,
    selected = reviewState.marked.has(i),
    hidden = reviewState.hidden.has(i),
    name = modelPartName(viewerModel(), part);
  return `<div class="partLayer ${selected ? "marked" : ""} ${hidden ? "hiddenPart" : ""}" data-layer="${i}" ${partMatches(part) ? "" : "hidden"}>
 <label class="selectPart" title="Select ${escapeHtml(name)}"><input type="checkbox" data-check="${i}" aria-label="Select ${escapeHtml(name)}, part ${i + 1}" ${selected ? "checked" : ""}></label>
 ${modelPartRow(part)}
 ${viewerButton("visible:" + i, hidden ? "eyeOff" : "eye", (hidden ? "Show " : "Hide ") + name + ", part " + (i + 1), "visibilityButton", pressedAttribute(!hidden))}
 </div>`;
}
function partInspector() {
  const model = viewerModel(),
    markedCount = reviewState.marked.size,
    active = viewerState.part >= 0;
  return `<aside class="inspector partEditor" aria-label="Inspector">${inspectorTop()}
  <div class="line"><h2>Parts <span class="count">${model.parts.length}</span></h2>${viewerButton("showParts", "reset", "Show all parts and reset selection", "link", "", "Reset")}</div>
  <div class="selectionTools">
   <div class="search">${viewerIcon("search", 16)}<input id="findPart" type="search" autocorrect="off" autocapitalize="off" autocomplete="off" value="${escapeHtml(reviewState.findPart)}" placeholder="Part or texture ID" aria-label="Filter parts">${viewerButton("emptyParts", "close", "Clear part search", "", reviewState.findPart ? "" : "hidden")}</div>
   <div class="selectLine"><strong>${active ? "One part isolated" : markedCount ? markedCount + " selected" : "Select parts"}</strong>${active ? viewerButton("part:-1", "", "Show all parts", "link", "", "Show all") : markedCount ? viewerButton("unmark", "", "Clear part selection", "link", "", "Clear") : viewerButton("markVisible", "", "Select matching parts", "link", "", "Select all")}</div>
   ${segmentedOptions(
     "Part visibility",
     "visibility",
     active ? "isolate" : reviewState.vis,
     [
       ["all", "All"],
       ["isolate", "Isolate"],
       ["ghost", "Ghost others"],
     ],
     "visibilityModes",
   ).replaceAll(
     '<button data-do="visibility:',
     "<button " +
       (!markedCount && !active ? "disabled " : "") +
       'data-do="visibility:',
   )}
   <small>${active ? "Choose a row to inspect a different part." : markedCount ? "Check more parts or use the eye to hide one." : "Check several parts or click a row to isolate it."}</small>
  </div>
  <div class="partList" role="region" aria-label="Select and hide parts">${model.order.map(layerRow).join("")}<div class="empty" id="noParts" ${model.order.some(partMatches) ? "hidden" : ""}><strong>No matching parts</strong>${viewerButton("emptyParts", "", "Show all parts", "link", "", "Clear search")}</div></div>
  <div class="partSummary"><span>${active ? "1 visible" : reviewState.vis === "isolate" && markedCount ? markedCount + " visible" : model.parts.length - reviewState.hidden.size + " visible"}</span><span>${reviewState.hidden.size + " hidden"}</span></div>
 </aside>`;
}
function leaveSingle() {
  if (viewerState.part >= 0) {
    const i = viewerState.part;
    selectModelPart(-1, true);
    reviewState.marked.add(i);
  }
}
function updateSelection() {
  if (!reviewState.marked.size) reviewState.vis = "all";
  if (reviewState.hidden.size >= viewerModel().parts.length) {
    reviewState.hidden.clear();
    showNotice("Showing all parts. One part must stay visible.");
  }
  viewerState.hover = -1;
  refreshPreview();
}
function updatePartFilter(value: string) {
  reviewState.findPart = value;
  for (const layer of $$(".partLayer"))
    layer.hidden = !partMatches(viewerModel().parts[+layer.dataset.layer!]);
  $(".selectionTools [data-do=emptyParts]").hidden = !value;
  $("#noParts").hidden = !!$(".partLayer:not([hidden])");
}

export {
  partStatus,
  partInspector,
  inspectorTop,
  updatePartFilter,
  leaveSingle,
  updateSelection,
  partMatches,
  visibilityBadge,
};
