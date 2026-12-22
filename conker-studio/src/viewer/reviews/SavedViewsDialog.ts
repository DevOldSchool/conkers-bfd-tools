import { jointName } from "../animation/SkeletonInspector.ts";
import {
  animationInspection,
  inspectionSnapshot,
  resetInspection,
} from "../animation/animationInspection.ts";
import { formattedModelId, modelTitle } from "../catalog/modelLabels.ts";
import { selectModel, selectModelPart } from "../catalog/modelSelection.ts";
import {
  comparisonOptions,
  comparisonStyle,
} from "../comparison/ModelComparison.ts";
import {
  closeViewerDialog,
  openViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { partName } from "../inspector/ModelInspector.ts";
import { pausePlayback } from "../playback/clipPlayback.ts";
import { clipName } from "../playback/motionSearch.ts";
import { clamp, fitCamera } from "../rendering/cameraProjection.ts";
import {
  loadAnimationClip,
  loadHighResolutionTextures,
  loadViewerModel,
} from "../rendering/modelLoader.ts";
import { drawSoftwareMesh } from "../rendering/softwareRenderer.ts";
import { renderViewerLayout, revealChosen } from "../shell/ViewerLayout.ts";
import { resetInspectorTools } from "../shell/workspaceActions.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import {
  galleryReturn,
  isBlade,
  scytheCharacterId,
  viewerModel,
  viewerRequests,
  viewerState,
  views,
} from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import { $, $$, escapeHtml, viewerButton } from "../ui/viewerControls.ts";
import type { RenderOptions, SavedViewerView } from "../viewerTypes.ts";
import { makeCamera, preset, setCamera } from "../viewport/CameraControls.ts";
import { geometryOf } from "../viewport/visibleGeometry.ts";
import { clean, isId, reviewState } from "./reviewState.ts";
import {
  refreshLocalReviews,
  reviewStorageHint,
  updateLocalReviews,
} from "./reviewStorage.ts";

function viewSnapshot(name: string): SavedViewerView {
  const {
    id,
    part,
    page,
    cam: camera,
    frame,
    clip,
    grid,
    gridAlpha,
    perspective,
    bg,
    hd,
    untextured,
    wire,
    alpha,
    back,
    sides,
    layout,
    wipe,
    loop,
    speed,
  } = viewerState;
  const {
    yaw,
    pitch,
    x,
    y,
    zoom,
    center,
    extent,
    radius,
    distance,
    perspectiveExtent,
  } = camera!;
  return {
    name,
    id,
    part,
    page,
    frame,
    inspection: page === "animation" ? inspectionSnapshot() : undefined,
    clip: clip ? viewerModel().clips[clip.n] : null,
    cam: {
      yaw,
      pitch,
      x,
      y,
      zoom,
      center,
      extent,
      radius,
      distance,
      perspectiveExtent,
    },
    grid,
    gridAlpha,
    perspective,
    bg,
    hd,
    untextured,
    wire,
    alpha,
    back,
    sides: sides.includes("preview") ? ["original", "hd"] : sides.slice(),
    layout,
    wipe,
    loop,
    speed,
    hidden: [...reviewState.hidden],
    marked: [...reviewState.marked],
    vis: reviewState.vis,
    range: reviewState.loop?.slice() || null,
    tab: reviewState.tab,
    tex: reviewState.tex,
    layer: reviewState.layer === "preview" ? "hd" : reviewState.layer,
    uv: reviewState.uv,
    channel: reviewState.channel,
  };
}
function isValidSavedView(view: SavedViewerView) {
  const isNumberList = (value: unknown, length: number) =>
    Array.isArray(value) &&
    value.length === length &&
    value.every(Number.isFinite);
  const camera = view?.cam;
  return !!(
    isId(view?.id) &&
    clean(view.name, 80) &&
    camera &&
    isNumberList(camera.center, 3) &&
    isNumberList(camera.extent, 2) &&
    isNumberList(camera.perspectiveExtent, 2) &&
    [
      camera.zoom,
      camera.radius,
      camera.distance,
      camera.yaw,
      camera.pitch,
      camera.x,
      camera.y,
      view.gridAlpha,
      view.wipe,
      view.speed,
    ].every(Number.isFinite) &&
    camera.zoom > 0 &&
    camera.radius > 0 &&
    camera.distance > 0 &&
    [view.part, view.frame, view.tex].every(Number.isInteger) &&
    (view.clip === null || typeof view.clip === "string") &&
    views.some(([key]) => key === view.page) &&
    ["studio", "checker", "dark", "light"].includes(view.bg) &&
    ["auto", "show", "hide", "tint"].includes(view.back) &&
    ["cutout", "opaque", "mask"].includes(view.alpha) &&
    ["side", "wipe"].includes(view.layout) &&
    ["display", "parts", "texture"].includes(view.tab) &&
    ["original", "hd"].includes(view.layer) &&
    ["alpha", "color"].includes(view.channel) &&
    [
      view.uv,
      view.loop,
      view.hd,
      view.grid,
      view.perspective,
      view.wire,
      view.untextured,
    ].every((flag) => typeof flag === "boolean") &&
    Array.isArray(view.sides) &&
    view.sides.length === 2 &&
    view.sides.every((side) =>
      comparisonOptions.some(
        (option) => option[0] === side && side !== "preview",
      ),
    ) &&
    [view.hidden, view.marked].every(
      (indices) => Array.isArray(indices) && indices.every(Number.isInteger),
    ) &&
    ["all", "isolate", "ghost"].includes(view.vis) &&
    (view.range === null ||
      (isNumberList(view.range, 2) &&
        view.range.every(Number.isInteger) &&
        view.range[0] >= 0 &&
        view.range[0] <= view.range[1]))
  );
}
function showSavedViewsDialog() {
  pausePlayback();
  refreshLocalReviews();
  const label =
    modelTitle(viewerState.id) +
    (viewerState.part >= 0
      ? " · " + partName()
      : viewerState.page === "compare"
        ? " · Compare"
        : viewerState.page === "animation" && viewerModel().joints.length
          ? " · " + jointName(animationInspection.joint)
          : "") +
    (viewerState.clip ? " · Frame " + (viewerState.frame + 1) : "");
  const example =
    modelCatalog.items[scytheCharacterId] && modelCatalog.items["01-0000-00"];
  openViewerDialog(
    "Saved views",
    `<form id="saveView">
 <label for="viewTitle">Save the current view</label>
 <div class="newView"><input class="field" id="viewTitle" required maxlength="80" autocomplete="off" value="${escapeHtml(label.slice(0, 80))}"><button class="primary labeled" type="submit">${viewerIcon("saveAdd")}Save</button></div>
 <small>${viewerState.perspective ? "Perspective" : "Orthographic"} · ${formattedModelId(viewerState.id)} · ${escapeHtml(partName())}${viewerState.clip ? " · " + escapeHtml(clipName(viewerModel(), viewerState.clip.n)) + " · Frame " + (viewerState.frame + 1) : ""}</small>
 ${reviewState.preview ? '<p class="supportingText">Temporary PNGs are excluded. Saved views reopen using library textures.</p>' : ""}
 </form>
 <h3>My views <span class="count">${reviewState.saved.length}</span></h3>
 <div class="savedList">${
   reviewState.saved.length
     ? reviewState.saved
         .map((view, i) => {
           const exists = Object.hasOwn(modelCatalog.items, view.id);
           return savedRow(
             view.id,
             "restoreView:" + i,
             clean(view.name, 80),
             exists
               ? modelTitle(view.id) +
                   " · " +
                   (view.perspective ? "Perspective" : "Orthographic") +
                   (view.clip ? " · Frame " + (view.frame + 1) : "")
               : "Open the library for " + formattedModelId(view.id),
             exists,
             viewerButton(
               "deleteView:" + i,
               "trash",
               "Remove " + clean(view.name, 80),
             ),
           );
         })
         .join("")
     : '<p class="supportingText">Save an angle, pose and display settings to return to them here.</p>'
 }</div>
 ${
   example
     ? `<h3>Examples</h3><div class="savedList">
 ${savedRow(scytheCharacterId, "example:blade", "Under the scythe", "Gregg · Alpha mask and wireframe")}
 ${savedRow("01-0000-00", "example:below", "Below the grid", "Conker · Perspective")}
 </div>`
     : ""
 }
 <div class="reviewFooter"><small>${reviewStorageHint()}</small></div>`,
    "savedDialog",
  );
  watchViews();
  $("#viewTitle").select();
}
function savedRow(
  id: string,
  command: string,
  name: string,
  meta: string,
  available = true,
  extra = "",
) {
  return `<div class="savedRow"><button class="restoreView" data-do="${command}" ${available ? "" : "disabled"}><span class="thumb" ${available ? 'data-thumb="' + id + '"' : ""}>${!available ? viewerIcon("folder") : ""}</span><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(meta)}</small></span>${extra ? "" : viewerIcon("right", 15)}</button>${extra}</div>`;
}
function saveCurrentView() {
  refreshLocalReviews();
  const input = $("#viewTitle"),
    name = input.value.trim();
  if (!name || reviewState.saved.length >= 200) {
    input.setCustomValidity(
      name ? "Remove a view before saving another." : "Enter a view name.",
    );
    input.reportValidity();
    return;
  }
  updateLocalReviews(() => reviewState.saved.unshift(viewSnapshot(name)));
  closeViewerDialog();
  showNotice(
    reviewState.disk
      ? "Saved view “" + name + "”"
      : "Saved view for this session.",
  );
}
async function recallView(view: SavedViewerView, quiet = false) {
  if (!isValidSavedView(view) || !Object.hasOwn(modelCatalog.items, view.id))
    return;
  const req = ++viewerRequests.model;
  viewerRequests.clip++;
  pausePlayback();
  try {
    const model = await loadViewerModel(view.id),
      index = view.clip === null ? -1 : model.clips.indexOf(view.clip);
    if (req !== viewerRequests.model) return;
    if (
      (view.clip !== null && index < 0) ||
      (view.part !== -1 && !model.parts[view.part])
    )
      throw Error("Selection unavailable");
    const [clip] = await Promise.all([
      loadAnimationClip(model, index),
      loadHighResolutionTextures(model),
    ]);
    if (req !== viewerRequests.model) return;
    closeViewerDialog();
    galleryReturn.selection = null;
    resetInspectorTools(model);
    for (const key of [
      "id",
      "part",
      "page",
      "grid",
      "gridAlpha",
      "perspective",
      "bg",
      "hd",
      "untextured",
      "wire",
      "alpha",
      "back",
      "layout",
      "wipe",
      "loop",
      "speed",
    ] as const)
      Object.assign(viewerState, { [key]: view[key] });
    Object.assign(viewerState, {
      cam: JSON.parse(JSON.stringify(view.cam)),
      sides: view.sides.slice(),
      focus: false,
      hover: -1,
      wholeCam: null,
      clip,
      model,
      frame: clamp(view.frame, 0, clip ? clip.frames - 1 : 0),
      query: "",
      bank: "all",
      filter: "all",
    });
    for (const key of ["vis", "tab", "tex", "layer", "uv", "channel"] as const)
      Object.assign(reviewState, { [key]: view[key] });
    reviewState.marked = new Set(
      view.marked.filter((index) => model.parts[index]),
    );
    reviewState.hidden = new Set(
      view.hidden.filter((index) => model.parts[index]),
    );
    if (reviewState.hidden.size >= model.parts.length)
      reviewState.hidden.clear();
    reviewState.loop =
      clip && view.range && view.range[1] < clip.frames
        ? view.range.slice()
        : null;
    reviewState.coverage = "all";
    reviewState.drawer = false;
    if (view.page === "animation") resetInspection(view.inspection);
    renderViewerLayout();
    revealChosen();
    if (!quiet) showNotice("Opened “" + clean(view.name, 80) + "”");
  } catch {
    if (req === viewerRequests.model) {
      closeViewerDialog();
      showNotice(
        "This pose is missing. Open the library used to save the view.",
      );
    }
  }
}
async function exampleView(which: string) {
  closeViewerDialog();
  const blade = which === "blade",
    id = blade ? scytheCharacterId : "01-0000-00";
  Object.assign(viewerState, {
    page: "studio",
    hd: true,
    wire: blade,
    untextured: false,
    alpha: blade ? "mask" : "cutout",
    back: "auto",
    bg: "studio",
    grid: true,
    gridAlpha: 25,
    perspective: true,
    focus: false,
  });
  reviewState.drawer = false;
  reviewState.tab = "display";
  await selectModel(id);
  if (viewerState.id !== id) return;
  if (blade) {
    const bladePart = viewerModel().parts.find((part) => isBlade(id, part));
    if (bladePart) selectModelPart(bladePart.index);
  } else setCamera("under");
}

let bookmarkObserver: IntersectionObserver;
function watchViews() {
  bookmarkObserver?.disconnect();
  bookmarkObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          bookmarkObserver.unobserve(entry.target);
          paintView(entry.target as HTMLElement);
        }
    },
    { root: $(".dialogBody", viewerDialog), rootMargin: "40px" },
  );
  for (const element of $$(".thumb[data-thumb]", viewerDialog))
    bookmarkObserver.observe(element);
}
async function paintView(element: HTMLElement) {
  const catalog = modelCatalog,
    id = element.dataset.thumb,
    [action, arg] = element.closest("button")!.dataset.do!.split(":");
  const snapshot = action === "restoreView" ? reviewState.saved[+arg] : null;
  try {
    const model = await loadViewerModel(id!);
    if (!element.isConnected || catalog !== modelCatalog) return;
    const [, , clipIndex = 0, frame = 6] = preset(id!);
    const i = snapshot
      ? snapshot.clip == null
        ? -1
        : model.clips.indexOf(snapshot.clip)
      : model.rec.clips.length
        ? clipIndex
        : -1;
    if (i < 0 && snapshot?.clip != null) throw Error("Clip unavailable");
    const [clip] = await Promise.all([
      loadAnimationClip(model, i),
      loadHighResolutionTextures(model),
    ]);
    if (!element.isConnected || catalog !== modelCatalog) return;
    const blade = arg === "blade",
      part =
        snapshot?.part ??
        (blade ? model.parts.find((part) => isBlade(id!, part))?.index : -1);
    const page = snapshot?.page || "studio";
    if (part == null || (part !== -1 && !model.parts[part]))
      throw Error("Part unavailable");
    const pose = geometryOf(
      model,
      clip,
      clip ? clamp(snapshot?.frame ?? frame, 0, clip.frames - 1) : 0,
      part,
      {
        marked: new Set(snapshot?.marked),
        hidden: new Set(snapshot?.hidden),
        vis: snapshot?.vis || "all",
      },
      page,
    );
    const camera =
      snapshot?.cam ||
      (blade
        ? makeCamera(model, pose, part)
        : fitCamera(pose, { yaw: 0, pitch: -48 }));
    const style: RenderOptions = snapshot || {
      hd: true,
      wire: blade,
      alpha: blade ? "mask" : "cutout",
    };
    const perspective = snapshot?.perspective ?? true;
    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 152;
    const ctx = canvas.getContext("2d")!;
    const modes =
      page === "compare" && snapshot
        ? snapshot.sides.map(comparisonStyle)
        : [style];
    for (const [index, mode] of modes.entries()) {
      const pane = document.createElement("canvas");
      pane.width = canvas.width / modes.length;
      pane.height = canvas.height;
      drawSoftwareMesh(pane, pose, camera, {
        hd: mode.hd,
        wire: mode.wire,
        untextured: mode.untextured,
        alpha: mode.alpha,
        back: mode.back,
        perspective,
        margin: 0.93,
      });
      ctx.drawImage(pane, index * pane.width, 0);
    }
    canvas.setAttribute("aria-hidden", "true");
    element.replaceChildren(canvas);
  } catch {
    if (element.isConnected) element.innerHTML = viewerIcon("cube", 18);
  }
}

export {
  viewSnapshot,
  recallView,
  bookmarkObserver,
  isValidSavedView,
  showSavedViewsDialog,
  exampleView,
  saveCurrentView,
};
