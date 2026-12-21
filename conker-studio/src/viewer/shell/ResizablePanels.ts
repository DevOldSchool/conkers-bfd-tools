import { closeViewerDialog, viewerDialog } from "../dialogs/ViewerDialog.ts";
import {
  drawTextureMap,
  fitMapCanvas,
  selectedTexture,
  visibleImage,
} from "../inspector/TextureInspector.ts";
import {
  motionFilmstrip,
  mountMotionFilmstrip,
  compactFilmstrip,
} from "../playback/MotionFilmstrip.ts";
import { updateRuler } from "../playback/PlaybackTimeline.ts";
import {
  clearMotionThumbnails,
  stopThumbnailPlayback,
} from "../playback/motionThumbnails.ts";
import { clamp } from "../rendering/cameraProjection.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce, showNotice } from "../ui/ViewerNotice.ts";
import { $, $$ } from "../ui/viewerControls.ts";
import type { PanelAxis, PanelDrag } from "../viewerTypes.ts";
import { cameraDrag, cameraLook } from "../viewport/cameraNavigation.ts";
import { renderViewerLayout } from "./ViewerLayout.ts";
import { compactLayout } from "./compactLayout.ts";

// Persist only the user's preferred sizes. Fit them to the actual window on each layout.
const panelKey = "offline-viewer/panel-sizes-v1";
const panelNames: Record<string, string> = {
  library: "Library width",
  inspector: "Inspector width",
  preview: "Quick look width",
  previewHeight: "Quick look height",
  animation: "Animation browser height",
  curves: "Transform curve height",
  comparison: "Left comparison width",
};
const panelLayout: {
  sizes: Record<string, number>;
  axes: Record<string, PanelAxis>;
  auto: Record<string, number>;
  drag: PanelDrag | null;
  raf: number;
  resize: number;
} = { sizes: {}, axes: {}, auto: {}, drag: null, raf: 0, resize: 0 };
function savePanelSizes() {
  try {
    localStorage.setItem(panelKey, JSON.stringify(panelLayout.sizes));
  } catch {}
}
function resizeHandle(
  key: string,
  target: HTMLElement,
  parent: HTMLElement,
  orientation = "vertical",
  secondary = false,
) {
  const el = document.createElement("div"),
    label = panelNames[key];
  target.id = "pane-" + key;
  el.dataset.resize = key;
  el.className =
    "panelGrip " +
    (orientation === "vertical" ? "upright" : "across") +
    (secondary ? " secondaryGrip" : "");
  el.title = label + " · Drag to resize, double-click to reset";
  if (secondary) el.setAttribute("aria-hidden", "true");
  else {
    el.tabIndex = 0;
    el.setAttribute("role", "separator");
    el.setAttribute("aria-label", label);
    el.setAttribute("aria-orientation", orientation);
    el.setAttribute("aria-controls", target.id);
    el.setAttribute(
      "aria-description",
      "Drag or use the arrow keys to resize. Double-click or press Enter to reset.",
    );
    el.setAttribute(
      "aria-keyshortcuts",
      orientation === "vertical"
        ? "ArrowLeft ArrowRight Home End Enter"
        : "ArrowUp ArrowDown Home End Enter",
    );
  }
  parent.append(el);
  return el;
}
function addGrip(
  key: string,
  target: HTMLElement,
  host: HTMLElement,
  axis = "x",
  dir = 1,
) {
  const el = resizeHandle(
    key,
    target,
    host,
    axis === "x" ? "vertical" : "horizontal",
  );
  panelLayout.axes[key] = {
    el,
    target,
    host,
    axis,
    dir,
    key,
    value: 0,
    min: 0,
    max: 0,
  };
}
function placeGrip(
  key: string,
  value: number,
  min: number,
  max: number,
  position: number,
) {
  const item = panelLayout.axes[key],
    { el, axis } = item;
  Object.assign(item, { value, min, max });
  el.style[axis === "x" ? "left" : "top"] = position + "px";
  el.setAttribute("aria-valuemin", String(Math.round(min)));
  el.setAttribute("aria-valuemax", String(Math.round(max)));
  el.setAttribute("aria-valuenow", String(Math.round(value)));
  el.setAttribute(
    "aria-valuetext",
    key === "animation" && !value ? "Collapsed" : Math.round(value) + " pixels",
  );
  el.hidden = min === max;
}
function mountPanels() {
  if (panelLayout.drag) finishPanelDrag(true);
  const desk = $("#desk"),
    focus = (document.activeElement as HTMLElement | null)?.dataset?.resize;
  for (const el of $$(".panelGrip", desk)) el.remove();
  desk.style.gridTemplateColumns = desk.style.gridTemplateRows = "";
  panelLayout.axes = {};
  panelLayout.auto = {};
  if (
    ["studio", "animation"].includes(viewerState.page) &&
    !viewerState.focus &&
    !compactLayout.matches
  ) {
    const left = $(".catalog, .animationClips", desk),
      right = $(".inspector, .animationSkeleton", desk);
    panelLayout.auto.library = left.offsetWidth;
    panelLayout.auto.inspector = right.offsetWidth;
    addGrip("library", left, desk);
    addGrip("inspector", right, desk, "x", -1);
  } else if (viewerState.page === "gallery") {
    const right = $(".detail", desk),
      stacked = matchMedia("(max-width:670px)").matches;
    if (stacked) {
      panelLayout.auto.previewHeight = right.offsetHeight;
      addGrip("previewHeight", right, desk, "y");
    } else {
      panelLayout.auto.preview = right.offsetWidth;
      addGrip("preview", right, desk, "x", -1);
    }
  } else if (
    viewerState.page === "compare" &&
    viewerState.layout === "side" &&
    desk.clientWidth > 570
  ) {
    const host = $(".compareField", desk);
    panelLayout.auto.comparison = host.clientWidth / 2;
    addGrip("comparison", $(".scene0", host), host);
  }
  if (viewerState.page === "compare" && !panelLayout.axes.comparison) {
    const field = $(".compareField", desk);
    field.style.removeProperty("--split");
    $(".comparisonLabels .glass", field).style.removeProperty("left");
    for (const el of $$(".paneLabel", field))
      el.style.removeProperty("max-width");
  }
  const timeline = $(".timeline", desk);
  timeline?.style.removeProperty("--curveHeight");
  if (
    timeline &&
    viewerState.page === "animation" &&
    $(".curveRow", timeline) &&
    innerWidth > 740
  ) {
    panelLayout.auto.curves = $(".curveRow", timeline).offsetHeight;
    addGrip("curves", timeline, timeline.parentElement!, "y", -1);
  } else if (
    timeline &&
    viewerState.page !== "animation" &&
    !compactFilmstrip.matches &&
    !viewerState.focus
  ) {
    const host = timeline.parentElement;
    addGrip("animation", timeline, host!, "y", -1);
    const extra = resizeHandle(
      "animation",
      timeline,
      host!,
      "horizontal",
      true,
    );
    panelLayout.axes.animation.extra = extra;
    const drawer = $(".filmstrip", host!);
    if (drawer) {
      drawer.style.height = "";
      panelLayout.auto.animation = drawer.offsetHeight;
    }
  }
  applyLayout();
  if (focus) panelLayout.axes[focus]?.el.focus({ preventScroll: true });
}
function applyLayout() {
  const desk = $("#desk"),
    w = desk.clientWidth,
    h = desk.clientHeight,
    { sizes, axes, auto } = panelLayout;
  if (axes.library) {
    const minL = viewerState.page === "animation" ? 234 : 218,
      minR =
        viewerState.page === "animation"
          ? 242
          : reviewState.tab === "texture"
            ? 298
            : reviewState.tab === "parts"
              ? 280
              : 242;
    const room = w - 500;
    const limitL = Math.min(600, Math.floor(w * 0.46)),
      limitR = Math.min(650, Math.floor(w * 0.48));
    let left = clamp(sizes.library ?? auto.library, minL, limitL),
      right = clamp(sizes.inspector ?? auto.inspector, minR, limitR);
    if (panelLayout.drag?.key === "library") right = panelLayout.drag.other;
    if (panelLayout.drag?.key === "inspector") left = panelLayout.drag.other;
    if (left + right > room) {
      const scale =
        (room - minL - minR) / Math.max(1, left + right - minL - minR);
      left = minL + Math.round((left - minL) * scale);
      right = room - left;
    }
    desk.style.gridTemplateColumns = left + "px minmax(0,1fr) " + right + "px";
    placeGrip("library", left, minL, Math.min(limitL, room - right), left);
    placeGrip(
      "inspector",
      right,
      minR,
      Math.min(limitR, room - left),
      w - right,
    );
  }
  if (axes.preview) {
    const min = Math.min(314, auto.preview),
      max = Math.max(min, w - (w > 1080 ? 510 : w > 825 ? 400 : 320));
    const detail = clamp(sizes.preview ?? auto.preview, min, max);
    desk.style.gridTemplateColumns = "minmax(0,1fr) " + detail + "px";
    placeGrip("preview", detail, min, max, w - detail);
  }
  if (axes.previewHeight) {
    const min = 164,
      max = Math.max(min, Math.min(h - 225, Math.floor(h * 0.62)));
    const height = clamp(sizes.previewHeight ?? auto.previewHeight, min, max);
    desk.style.gridTemplateRows = height + "px minmax(0,1fr)";
    placeGrip("previewHeight", height, min, max, height);
  }
  if (axes.comparison) {
    const { host } = axes.comparison,
      width = host.clientWidth;
    const min = Math.min(
      Math.floor(width / 2),
      Math.max(244, Math.ceil(width * 0.2)),
    );
    const split = clamp(
      sizes.comparison == null
        ? width / 2
        : Math.round(width * sizes.comparison),
      min,
      width - min,
    );
    host.style.setProperty("--split", split + "px");
    const labels = $(".comparisonLabels", host),
      x = split - labels.offsetLeft;
    $(".glass", labels).style.left = x + "px";
    $(".leftPaneLabel", labels).style.maxWidth = x - 29 + "px";
    $(".rightPaneLabel", labels).style.maxWidth =
      labels.clientWidth - x - 29 + "px";
    placeGrip("comparison", split, min, width - min, split);
  }
  if (axes.curves) {
    const { target, host } = axes.curves;
    const controls = target.offsetHeight - $(".curveRow", target).offsetHeight;
    const min = Math.min(96, auto.curves);
    const max = Math.max(min, host.clientHeight - controls - 230);
    const height = clamp(sizes.curves ?? auto.curves, min, max);
    target.style.setProperty("--curveHeight", height + "px");
    placeGrip("curves", height, min, max, target.offsetTop);
  }
  if (axes.animation) {
    const { target, host, extra } = axes.animation,
      drawer = $(".filmstrip", host);
    const available =
      host.clientHeight -
      target.offsetHeight -
      ($(".compareTop", host)?.offsetHeight || 0);
    const max = Math.max(181, Math.floor(available - 235));
    const min = Math.min(max, Math.round(clamp(innerHeight * 0.217, 177, 228)));
    axes.animation.openMin = min;
    if (drawer) {
      const height = clamp(
        sizes.animation ?? auto.animation,
        panelLayout.drag?.key === "animation" ? 0 : min,
        max,
      );
      drawer.style.height = height + "px";
      extra!.style.top = drawer.offsetTop + "px";
    }
    extra!.hidden = !drawer;
    placeGrip("animation", drawer?.offsetHeight || 0, 0, max, target.offsetTop);
  }
}
function setDrawer(open: boolean) {
  const item = panelLayout.axes.animation;
  if (!item) return;
  const { host, target } = item,
    old = $(".filmstrip", host);
  if (!!old === open) return;
  reviewState.drawer = open;
  if (open) {
    target.insertAdjacentHTML("afterend", motionFilmstrip());
    panelLayout.auto.animation = $(".filmstrip", host).offsetHeight;
    mountMotionFilmstrip();
  } else {
    reviewState.scroll = $(".filmCards", old).scrollTop;
    clearMotionThumbnails();
    old.remove();
  }
  const b = $(".clip", target);
  b.setAttribute("aria-expanded", String(open));
  b.lastElementChild!.outerHTML = viewerIcon(open ? "up" : "down", 15);
}
function setPanelSize(key: string, value: number, live = false) {
  const { min, max, openMin } = panelLayout.axes[key];
  if (key === "animation") {
    if (!live && value > 0) value = Math.max(value, openMin!);
    if (value > 0) setDrawer(true);
    else if (!live) setDrawer(false);
    if (value === 0 && !live) delete panelLayout.sizes.animation;
    else panelLayout.sizes.animation = clamp(Math.round(value), min, max);
  } else {
    const size = clamp(Math.round(value), min, max);
    panelLayout.sizes[key] =
      key === "comparison"
        ? size / panelLayout.axes[key].host.clientWidth
        : size;
  }
  applyLayout();
  if (live && key === "inspector" && $("#mapCanvas")) {
    const pic = visibleImage(selectedTexture());
    if (pic) fitMapCanvas($("#mapCanvas"), pic);
  }
  if (!live) {
    savePanelSizes();
    updateRuler();
    scheduleViewportRender();
    if (key === "inspector") drawTextureMap();
  }
}
function resetOnePanel(key: string) {
  delete panelLayout.sizes[key];
  const item = panelLayout.axes[key];
  if (key === "animation" && !item.value) setDrawer(true);
  applyLayout();
  savePanelSizes();
  updateRuler();
  scheduleViewportRender();
  if (key === "inspector") drawTextureMap();
  announce(panelNames[key] + " reset");
}
function resetLayout() {
  panelLayout.sizes = {};
  savePanelSizes();
  closeViewerDialog();
  renderViewerLayout();
  showNotice("Panel sizes reset.");
}
function beginPanelDrag(e: PointerEvent) {
  const grip = (e.target as HTMLElement).closest<HTMLElement>(".panelGrip");
  if (
    !grip ||
    e.button !== 0 ||
    panelLayout.drag ||
    cameraDrag ||
    cameraLook ||
    viewerDialog.open ||
    !e.isPrimary
  )
    return;
  const key = grip.dataset.resize!,
    item = panelLayout.axes[key];
  if (!item) return;
  e.preventDefault();
  item.el.focus({ preventScroll: true });
  const other =
    key === "library"
      ? panelLayout.axes.inspector.value
      : key === "inspector"
        ? panelLayout.axes.library.value
        : 0;
  const start = item.axis === "x" ? e.clientX : e.clientY;
  panelLayout.drag = {
    key,
    other,
    grip,
    item,
    old: { ...panelLayout.sizes },
    start,
    startSize: item.value,
    next: item.value,
    pointer: e.pointerId,
    moved: false,
  };
  grip.setPointerCapture(e.pointerId);
  document.body.dataset.resizing = item.axis;
  grip.classList.add("moving");
  stopThumbnailPlayback();
}
function movePanelDrag(e: PointerEvent) {
  const d = panelLayout.drag;
  if (!d || e.pointerId !== d.pointer) return;
  const { item, start, startSize } = d,
    point = item.axis === "x" ? e.clientX : e.clientY;
  if (!d.moved && Math.abs(point - start) < 3) return;
  d.moved = true;
  d.next = clamp(startSize + (point - start) * item.dir, item.min, item.max);
  if (!panelLayout.raf)
    panelLayout.raf = requestAnimationFrame(() => {
      panelLayout.raf = 0;
      if (d === panelLayout.drag) setPanelSize(d.key, d.next, true);
    });
}
function finishPanelDrag(cancel = false) {
  const d = panelLayout.drag;
  if (!d) return;
  cancelAnimationFrame(panelLayout.raf);
  panelLayout.raf = 0;
  panelLayout.drag = null;
  d.grip.classList.remove("moving");
  delete document.body.dataset.resizing;
  if (d.grip.hasPointerCapture(d.pointer))
    d.grip.releasePointerCapture(d.pointer);
  if (!d.grip.isConnected) {
    panelLayout.sizes = d.old;
    return;
  }
  if (d.moved) {
    if (cancel) {
      panelLayout.sizes = d.old;
      if (d.key === "animation") setDrawer(d.startSize > 0);
      applyLayout();
    } else {
      if (
        d.key === "animation" &&
        d.next < (d.startSize === 0 ? 16 : d.item.openMin! * 0.55)
      )
        d.next = 0;
      if (d.other) {
        const key = d.key === "library" ? "inspector" : "library";
        if (d.old[key] != null && d.old[key] !== d.other)
          panelLayout.sizes[key] = d.other;
      }
      setPanelSize(d.key, d.next);
    }
    if (cancel && d.key === "inspector") drawTextureMap();
    scheduleViewportRender();
  }
}
function panelKeydown(e: KeyboardEvent) {
  if (panelLayout.drag && e.key === "Escape") {
    e.preventDefault();
    finishPanelDrag(true);
    return true;
  }
  const key = (e.target as HTMLElement).dataset?.resize!,
    item = panelLayout.axes[key];
  if (!item) return false;
  const { axis, dir, value, min, max, openMin = 0 } = item;
  const before = axis === "x" ? "ArrowLeft" : "ArrowUp",
    after = axis === "x" ? "ArrowRight" : "ArrowDown";
  if (![before, after, "Home", "End", "Enter"].includes(e.key)) return false;
  e.preventDefault();
  if (e.key === "Enter") {
    resetOnePanel(key!);
    return true;
  }
  let n =
    e.key === "Home"
      ? min
      : e.key === "End"
        ? max
        : value + (e.key === before ? -1 : 1) * dir * (e.shiftKey ? 48 : 12);
  if (key === "animation" && e.key !== "Home" && n < openMin && n < value)
    n = value > openMin ? openMin : 0;
  setPanelSize(key!, clamp(n, min, max));
  return true;
}
function bindPanelEvents() {
  try {
    const sizes = JSON.parse(localStorage.getItem(panelKey) ?? "null");
    for (const key of Object.keys(panelNames)) {
      const n = sizes?.[key];
      if (Number.isFinite(n) && n > 0 && n < 10000) panelLayout.sizes[key] = n;
    }
  } catch {}
  document.addEventListener("pointerdown", beginPanelDrag);
  document.addEventListener("pointermove", movePanelDrag);
  for (const type of [
    "pointercancel",
    "pointerup",
    "lostpointercapture",
  ] as const)
    document.addEventListener(type, (e) => {
      if (!panelLayout.drag || e.pointerId !== panelLayout.drag.pointer) return;
      if (type === "pointerup") movePanelDrag(e);
      finishPanelDrag(type !== "pointerup");
    });
  document.addEventListener("dblclick", (e) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>(".panelGrip");
    if (handle) {
      e.preventDefault();
      resetOnePanel(handle.dataset.resize!);
    }
  });
  window.addEventListener("blur", () => finishPanelDrag(true));
  window.addEventListener("resize", () => {
    if (panelLayout.drag) finishPanelDrag(true);
    cancelAnimationFrame(panelLayout.resize);
    panelLayout.resize = requestAnimationFrame(() => {
      if (viewerState.model) {
        mountPanels();
        updateRuler();
        scheduleViewportRender();
        drawTextureMap();
      }
    });
  });
}

export {
  panelLayout,
  finishPanelDrag,
  panelNames,
  savePanelSizes,
  resetLayout,
  mountPanels,
  panelKeydown,
  bindPanelEvents,
};
