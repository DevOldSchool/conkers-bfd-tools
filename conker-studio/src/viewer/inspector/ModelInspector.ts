import { modelLabel, modelPartName } from "../catalog/modelLabels.ts";
import { viewerDialog } from "../dialogs/ViewerDialog.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { panelLayout } from "../shell/ResizablePanels.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  $$,
  escapeHtml,
  formatNumber,
  padNumber,
  pressedAttribute,
  segmentedOptions,
  viewerButton,
} from "../ui/viewerControls.ts";
import type { MeshPart, ViewerModel } from "../viewerTypes.ts";
import { inspectorTop, partInspector, partStatus } from "./PartInspector.ts";
import { drawTextureMap, textureInspector } from "./TextureInspector.ts";

function partName() {
  return viewerState.part === -1
    ? (viewerState.page !== "gallery" && partStatus()) || "Whole model"
    : modelPartName(viewerModel(), viewerModel().parts[viewerState.part]);
}
function partMeta(part: MeshPart) {
  return `${part.texture >= 0 ? "Tex " + part.texture : "Part " + padNumber(part.index + 1)}<span class="dot">·</span>${formatNumber(part.n)} tris`;
}

function modelPartRow(part: MeshPart) {
  const isSelected = part.index === viewerState.part,
    image = part.original || part.hd;
  return `<button class="partRow" data-do="part:${part.index}" ${pressedAttribute(isSelected)} title="${isSelected ? "Return to whole model" : "Isolate " + escapeHtml(modelPartName(viewerModel(), part))}">
  <span class="sample">${image ? `<img alt="" src="${image.src}">` : viewerIcon("cube")}</span>
  <span><strong>${escapeHtml(modelPartName(viewerModel(), part))}</strong><small>${partMeta(part)}</small></span>
  <span class="partNumber">${isSelected ? viewerIcon("check", 16) : padNumber(part.index + 1)}</span></button>`;
}
function toggle(command: string, name: string, value: unknown, svg: string) {
  return `<button class="toggle" role="switch" aria-checked="${value}" data-do="${command}">${viewerIcon(svg, 17)}<span>${name}</span><span class="switch"></span></button>`;
}
function hdInfo(model: ViewerModel) {
  const parts =
    viewerState.part === -1 ? model.parts : [model.parts[viewerState.part]];
  const howMany = parts.filter((part) => part.image).length,
    matched = parts.filter((part) => part.hd).length;
  const missing = parts.filter((part) => part.image && !part.original).length;
  const absent = parts.filter(
    (part) => part.image && !part.original && !part.hd,
  ).length;
  const message = viewerState.untextured
    ? ""
    : !howMany
      ? "Vertex colors only."
      : (viewerState.hd ? absent : missing)
        ? "Missing images use vertex colors."
        : viewerState.hd && matched < howMany
          ? "Original used where HD is missing."
          : "";
  return {
    howMany,
    matched,
    missing,
    absent,
    message,
    desc:
      howMany === 0
        ? "No linked textures"
        : absent === howMany
          ? "No image files"
          : matched === 0
            ? "Original only"
            : howMany === matched
              ? "All textures matched"
              : matched + " of " + howMany + " textured parts in HD",
  };
}
function modelInspector() {
  if (reviewState.tab === "texture") return textureInspector();
  if (reviewState.tab === "parts") return partInspector();
  const model = viewerModel(),
    info = hdInfo(model),
    // Project previews are drawn on the HD surface, even without a pack.
    isHdAvailable = info.matched > 0 || !!window.studio?.projectLayer,
    trial =
      reviewState.layer === "preview" &&
      reviewState.preview &&
      !viewerState.untextured;
  return `<aside class="inspector" aria-label="Inspector">
 ${inspectorTop()}
 <div class="line"><h2>Appearance</h2>${viewerButton("resetStyle", "reset", "Reset display options")}</div>
 <div class="settings">

 <div class="setting"><div class="labelRow"><span>Surface</span><small title="${info.desc}">${info.howMany ? info.matched + " / " + info.howMany + " HD" : "No textures"}</small></div>
 ${segmentedOptions(
   "Surface",
   "texture",
   trial
     ? "preview"
     : viewerState.untextured
       ? "untextured"
       : viewerState.hd && isHdAvailable
         ? "hd"
         : "original",
   [
     ["original", "Original"],
     ["hd", "HD"],
     ["untextured", "Untextured"],
   ],
   "surfaceModes",
   isHdAvailable ? {} : { hd: "No HD textures for this model" },
 )}</div>
 ${trial ? `<button class="trialActive" data-do="tab:texture">${viewerIcon("image", 16)}Preview on part ${reviewState.preview!.part + 1}${viewerIcon("right", 15)}</button>` : ""}
 ${info.message ? `<p class="fallback">${info.message}</p>` : ""}
 <div class="pair">${toggle("wire", "Wireframe overlay", viewerState.wire, "wire")}</div>
 <div class="setting alphaSetting" ${viewerState.untextured ? 'aria-disabled="true"' : ""}><div class="labelRow"><span>Transparency</span>${viewerState.untextured ? "<small>Textures off</small>" : viewerState.alpha === "mask" ? '<small><i class="red"></i>Hidden pixels</small>' : ""}</div>
 ${segmentedOptions(
   "Transparency",
   "alpha",
   viewerState.untextured ? "" : viewerState.alpha,
   [
     ["cutout", "Cutout"],
     ["opaque", "Opaque"],
     ["mask", "Mask"],
   ],
 ).replaceAll(
   "<button",
   viewerState.untextured ? "<button disabled" : "<button",
 )}</div>
 <div class="setting"><div class="labelRow"><span>Backfaces</span>${viewerState.back === "tint" ? '<small><i class="purple"></i>Back faces</small>' : viewerState.back === "auto" ? '<small title="Unspecified faces are shown on both sides">ROM settings</small>' : ""}</div>
 ${segmentedOptions("Backfaces", "back", viewerState.back, [
   ["auto", "Auto"],
   ["show", "Show"],
   ["hide", "Hide"],
   ["tint", "Tint"],
 ])}</div>
 </div>
 <div class="partsHead line"><h2>Parts<span class="count">${model.parts.length}</span></h2>
 ${viewerState.part === -1 ? viewerButton("parts", "search", "Find a part") : viewerButton("part:-1", "", "Show all parts", "link", "", "Show all")}</div>
 <div class="partList" role="region" aria-label="Isolate a material part">${model.order.map(modelPartRow).join("")}</div>
 </aside>`;
}

function refreshInspector() {
  const canvas = $(".scene canvas");
  if (canvas)
    canvas.setAttribute(
      "aria-label",
      modelLabel(viewerState.id) +
        ", " +
        partName() +
        ", " +
        (viewerState.untextured
          ? "Untextured"
          : viewerState.hd
            ? "HD requested"
            : "Original") +
        (viewerState.wire ? ", wireframe" : "") +
        ", " +
        viewerState.alpha +
        ", backfaces " +
        viewerState.back,
    );
  const aside = $(".inspector");
  if (aside) {
    const active = (document.activeElement as HTMLElement | null)?.dataset.do,
      y = $(".partList", aside)?.scrollTop || 0,
      base = aside.scrollTop;
    aside.outerHTML = modelInspector();
    if ($(".inspector .partList")) $(".inspector .partList").scrollTop = y;
    $(".inspector").scrollTop = base;
    if (active)
      $$("button", $(".inspector"))
        .find((button) => button.dataset.do === active)
        ?.focus({ preventScroll: true });
  }
  if (aside && !viewerDialog.open && panelLayout.axes.inspector) {
    const target = $("#desk .inspector");
    target.id = "pane-inspector";
    panelLayout.axes.inspector.target = target;
  }
  drawTextureMap();
  scheduleViewportRender();
}

export {
  hdInfo,
  partName,
  modelPartRow,
  toggle,
  modelInspector,
  refreshInspector,
  partMeta,
};
