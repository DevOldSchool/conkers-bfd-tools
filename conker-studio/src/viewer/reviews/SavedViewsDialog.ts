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
    cam,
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
  } = cam!;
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
function isValidSavedView(v: SavedViewerView) {
  const seq = (a: unknown, n: number) =>
    Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  const c = v?.cam;
  return !!(
    isId(v?.id) &&
    clean(v.name, 80) &&
    c &&
    seq(c.center, 3) &&
    seq(c.extent, 2) &&
    seq(c.perspectiveExtent, 2) &&
    [
      c.zoom,
      c.radius,
      c.distance,
      c.yaw,
      c.pitch,
      c.x,
      c.y,
      v.gridAlpha,
      v.wipe,
      v.speed,
    ].every(Number.isFinite) &&
    c.zoom > 0 &&
    c.radius > 0 &&
    c.distance > 0 &&
    [v.part, v.frame, v.tex].every(Number.isInteger) &&
    (v.clip === null || typeof v.clip === "string") &&
    views.some(([key]) => key === v.page) &&
    ["studio", "checker", "dark", "light"].includes(v.bg) &&
    ["auto", "show", "hide", "tint"].includes(v.back) &&
    ["cutout", "opaque", "mask"].includes(v.alpha) &&
    ["side", "wipe"].includes(v.layout) &&
    ["display", "parts", "texture"].includes(v.tab) &&
    ["original", "hd"].includes(v.layer) &&
    ["alpha", "color"].includes(v.channel) &&
    [v.uv, v.loop, v.hd, v.grid, v.perspective, v.wire, v.untextured].every(
      (x) => typeof x === "boolean",
    ) &&
    Array.isArray(v.sides) &&
    v.sides.length === 2 &&
    v.sides.every((k) =>
      comparisonOptions.some((a) => a[0] === k && k !== "preview"),
    ) &&
    [v.hidden, v.marked].every(
      (a) => Array.isArray(a) && a.every(Number.isInteger),
    ) &&
    ["all", "isolate", "ghost"].includes(v.vis) &&
    (v.range === null ||
      (seq(v.range, 2) &&
        v.range.every(Number.isInteger) &&
        v.range[0] >= 0 &&
        v.range[0] <= v.range[1]))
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
         .map((v, i) => {
           const exists = Object.hasOwn(modelCatalog.items, v.id);
           return savedRow(
             v.id,
             "restoreView:" + i,
             clean(v.name, 80),
             exists
               ? modelTitle(v.id) +
                   " · " +
                   (v.perspective ? "Perspective" : "Orthographic") +
                   (v.clip ? " · Frame " + (v.frame + 1) : "")
               : "Open the library for " + formattedModelId(v.id),
             exists,
             viewerButton(
               "deleteView:" + i,
               "trash",
               "Remove " + clean(v.name, 80),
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
  cmd: string,
  name: string,
  meta: string,
  available = true,
  extra = "",
) {
  return `<div class="savedRow"><button class="restoreView" data-do="${cmd}" ${available ? "" : "disabled"}><span class="thumb" ${available ? 'data-thumb="' + id + '"' : ""}>${!available ? viewerIcon("folder") : ""}</span><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(meta)}</small></span>${extra ? "" : viewerIcon("right", 15)}</button>${extra}</div>`;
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
async function recallView(v: SavedViewerView, quiet = false) {
  if (!isValidSavedView(v) || !Object.hasOwn(modelCatalog.items, v.id)) return;
  const req = ++viewerRequests.model;
  viewerRequests.clip++;
  pausePlayback();
  try {
    const m = await loadViewerModel(v.id),
      index = v.clip === null ? -1 : m.clips.indexOf(v.clip);
    if (req !== viewerRequests.model) return;
    if ((v.clip !== null && index < 0) || (v.part !== -1 && !m.parts[v.part]))
      throw Error("Selection unavailable");
    const [clip] = await Promise.all([
      loadAnimationClip(m, index),
      loadHighResolutionTextures(m),
    ]);
    if (req !== viewerRequests.model) return;
    closeViewerDialog();
    galleryReturn.selection = null;
    resetInspectorTools(m);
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
      Object.assign(viewerState, { [key]: v[key] });
    Object.assign(viewerState, {
      cam: JSON.parse(JSON.stringify(v.cam)),
      sides: v.sides.slice(),
      focus: false,
      hover: -1,
      wholeCam: null,
      clip,
      model: m,
      frame: clamp(v.frame, 0, clip ? clip.frames - 1 : 0),
      query: "",
      bank: "all",
      filter: "all",
    });
    for (const key of ["vis", "tab", "tex", "layer", "uv", "channel"] as const)
      Object.assign(reviewState, { [key]: v[key] });
    reviewState.marked = new Set(v.marked.filter((n) => m.parts[n]));
    reviewState.hidden = new Set(v.hidden.filter((n) => m.parts[n]));
    if (reviewState.hidden.size >= m.parts.length) reviewState.hidden.clear();
    reviewState.loop =
      clip && v.range && v.range[1] < clip.frames ? v.range.slice() : null;
    reviewState.coverage = "all";
    reviewState.drawer = false;
    if (v.page === "animation") resetInspection(v.inspection);
    renderViewerLayout();
    revealChosen();
    if (!quiet) showNotice("Opened “" + clean(v.name, 80) + "”");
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
    const p = viewerModel().parts.find((p) => isBlade(id, p));
    if (p) selectModelPart(p.index);
  } else setCamera("under");
}

let bookmarkObserver: IntersectionObserver;
function watchViews() {
  bookmarkObserver?.disconnect();
  bookmarkObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          bookmarkObserver.unobserve(e.target);
          paintView(e.target as HTMLElement);
        }
    },
    { root: $(".dialogBody", viewerDialog), rootMargin: "40px" },
  );
  for (const el of $$(".thumb[data-thumb]", viewerDialog))
    bookmarkObserver.observe(el);
}
async function paintView(el: HTMLElement) {
  const lib = modelCatalog,
    id = el.dataset.thumb,
    [action, arg] = el.closest("button")!.dataset.do!.split(":");
  const snapshot = action === "restoreView" ? reviewState.saved[+arg] : null;
  try {
    const m = await loadViewerModel(id!);
    if (!el.isConnected || lib !== modelCatalog) return;
    const [, , k = 0, f = 6] = preset(id!);
    const i = snapshot
      ? snapshot.clip == null
        ? -1
        : m.clips.indexOf(snapshot.clip)
      : m.rec.clips.length
        ? k
        : -1;
    if (i < 0 && snapshot?.clip != null) throw Error("Clip unavailable");
    const [clip] = await Promise.all([
      loadAnimationClip(m, i),
      loadHighResolutionTextures(m),
    ]);
    if (!el.isConnected || lib !== modelCatalog) return;
    const blade = arg === "blade",
      part =
        snapshot?.part ??
        (blade ? m.parts.find((x) => isBlade(id!, x))?.index : -1);
    const page = snapshot?.page || "studio";
    if (part == null || (part !== -1 && !m.parts[part]))
      throw Error("Part unavailable");
    const g = geometryOf(
      m,
      clip,
      clip ? clamp(snapshot?.frame ?? f, 0, clip.frames - 1) : 0,
      part,
      {
        marked: new Set(snapshot?.marked),
        hidden: new Set(snapshot?.hidden),
        vis: snapshot?.vis || "all",
      },
      page,
    );
    const cam =
      snapshot?.cam ||
      (blade ? makeCamera(m, g, part) : fitCamera(g, { yaw: 0, pitch: -48 }));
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
      drawSoftwareMesh(pane, g, cam, {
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
    el.replaceChildren(canvas);
  } catch {
    if (el.isConnected) el.innerHTML = viewerIcon("cube", 18);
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
