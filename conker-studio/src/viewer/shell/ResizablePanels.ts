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
  animationFrame: number;
  resize: number;
} = { sizes: {}, axes: {}, auto: {}, drag: null, animationFrame: 0, resize: 0 };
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
  const element = document.createElement("div"),
    label = panelNames[key];
  target.id = "pane-" + key;
  element.dataset.resize = key;
  element.className =
    "panelGrip " +
    (orientation === "vertical" ? "upright" : "across") +
    (secondary ? " secondaryGrip" : "");
  element.title = label + " · Drag to resize, double-click to reset";
  if (secondary) element.setAttribute("aria-hidden", "true");
  else {
    element.tabIndex = 0;
    element.setAttribute("role", "separator");
    element.setAttribute("aria-label", label);
    element.setAttribute("aria-orientation", orientation);
    element.setAttribute("aria-controls", target.id);
    element.setAttribute(
      "aria-description",
      "Drag or use the arrow keys to resize. Double-click or press Enter to reset.",
    );
    element.setAttribute(
      "aria-keyshortcuts",
      orientation === "vertical"
        ? "ArrowLeft ArrowRight Home End Enter"
        : "ArrowUp ArrowDown Home End Enter",
    );
  }
  parent.append(element);
  return element;
}
function addGrip(
  key: string,
  target: HTMLElement,
  host: HTMLElement,
  axis = "x",
  dir = 1,
) {
  const element = resizeHandle(
    key,
    target,
    host,
    axis === "x" ? "vertical" : "horizontal",
  );
  panelLayout.axes[key] = {
    element,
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
    { element, axis } = item;
  Object.assign(item, { value, min, max });
  element.style[axis === "x" ? "left" : "top"] = position + "px";
  element.setAttribute("aria-valuemin", String(Math.round(min)));
  element.setAttribute("aria-valuemax", String(Math.round(max)));
  element.setAttribute("aria-valuenow", String(Math.round(value)));
  element.setAttribute(
    "aria-valuetext",
    key === "animation" && !value ? "Collapsed" : Math.round(value) + " pixels",
  );
  element.hidden = min === max;
}
function mountPanels() {
  if (panelLayout.drag) finishPanelDrag(true);
  const desk = $("#desk"),
    focus = (document.activeElement as HTMLElement | null)?.dataset?.resize;
  for (const element of $$(".panelGrip", desk)) element.remove();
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
    for (const element of $$(".paneLabel", field))
      element.style.removeProperty("max-width");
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
  if (focus) panelLayout.axes[focus]?.element.focus({ preventScroll: true });
}
function applyLayout() {
  const desk = $("#desk"),
    deskWidth = desk.clientWidth,
    deskHeight = desk.clientHeight,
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
    const room = deskWidth - 500;
    const limitL = Math.min(600, Math.floor(deskWidth * 0.46)),
      limitR = Math.min(650, Math.floor(deskWidth * 0.48));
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
      deskWidth - right,
    );
  }
  if (axes.preview) {
    const min = Math.min(314, auto.preview),
      max = Math.max(
        min,
        deskWidth - (deskWidth > 1080 ? 510 : deskWidth > 825 ? 400 : 320),
      );
    const detail = clamp(sizes.preview ?? auto.preview, min, max);
    desk.style.gridTemplateColumns = "minmax(0,1fr) " + detail + "px";
    placeGrip("preview", detail, min, max, deskWidth - detail);
  }
  if (axes.previewHeight) {
    const min = 164,
      max = Math.max(
        min,
        Math.min(deskHeight - 225, Math.floor(deskHeight * 0.62)),
      );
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
  const element = $(".clip", target);
  element.setAttribute("aria-expanded", String(open));
  element.lastElementChild!.outerHTML = viewerIcon(open ? "up" : "down", 15);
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
    const image = visibleImage(selectedTexture());
    if (image) fitMapCanvas($("#mapCanvas"), image);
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
function beginPanelDrag(event: PointerEvent) {
  const grip = (event.target as HTMLElement).closest<HTMLElement>(".panelGrip");
  if (
    !grip ||
    event.button !== 0 ||
    panelLayout.drag ||
    cameraDrag ||
    cameraLook ||
    viewerDialog.open ||
    !event.isPrimary
  )
    return;
  const key = grip.dataset.resize!,
    item = panelLayout.axes[key];
  if (!item) return;
  event.preventDefault();
  item.element.focus({ preventScroll: true });
  const other =
    key === "library"
      ? panelLayout.axes.inspector.value
      : key === "inspector"
        ? panelLayout.axes.library.value
        : 0;
  const start = item.axis === "x" ? event.clientX : event.clientY;
  panelLayout.drag = {
    key,
    other,
    grip,
    item,
    old: { ...panelLayout.sizes },
    start,
    startSize: item.value,
    next: item.value,
    pointer: event.pointerId,
    moved: false,
  };
  grip.setPointerCapture(event.pointerId);
  document.body.dataset.resizing = item.axis;
  grip.classList.add("moving");
  stopThumbnailPlayback();
}
function movePanelDrag(event: PointerEvent) {
  const drag = panelLayout.drag;
  if (!drag || event.pointerId !== drag.pointer) return;
  const { item, start, startSize } = drag,
    point = item.axis === "x" ? event.clientX : event.clientY;
  if (!drag.moved && Math.abs(point - start) < 3) return;
  drag.moved = true;
  drag.next = clamp(startSize + (point - start) * item.dir, item.min, item.max);
  if (!panelLayout.animationFrame)
    panelLayout.animationFrame = requestAnimationFrame(() => {
      panelLayout.animationFrame = 0;
      if (drag === panelLayout.drag) setPanelSize(drag.key, drag.next, true);
    });
}
function finishPanelDrag(cancel = false) {
  const drag = panelLayout.drag;
  if (!drag) return;
  cancelAnimationFrame(panelLayout.animationFrame);
  panelLayout.animationFrame = 0;
  panelLayout.drag = null;
  drag.grip.classList.remove("moving");
  delete document.body.dataset.resizing;
  if (drag.grip.hasPointerCapture(drag.pointer))
    drag.grip.releasePointerCapture(drag.pointer);
  if (!drag.grip.isConnected) {
    panelLayout.sizes = drag.old;
    return;
  }
  if (drag.moved) {
    if (cancel) {
      panelLayout.sizes = drag.old;
      if (drag.key === "animation") setDrawer(drag.startSize > 0);
      applyLayout();
    } else {
      if (
        drag.key === "animation" &&
        drag.next < (drag.startSize === 0 ? 16 : drag.item.openMin! * 0.55)
      )
        drag.next = 0;
      if (drag.other) {
        const key = drag.key === "library" ? "inspector" : "library";
        if (drag.old[key] != null && drag.old[key] !== drag.other)
          panelLayout.sizes[key] = drag.other;
      }
      setPanelSize(drag.key, drag.next);
    }
    if (cancel && drag.key === "inspector") drawTextureMap();
    scheduleViewportRender();
  }
}
function panelKeydown(event: KeyboardEvent) {
  if (panelLayout.drag && event.key === "Escape") {
    event.preventDefault();
    finishPanelDrag(true);
    return true;
  }
  const key = (event.target as HTMLElement).dataset?.resize!,
    item = panelLayout.axes[key];
  if (!item) return false;
  const { axis, dir, value, min, max, openMin = 0 } = item;
  const before = axis === "x" ? "ArrowLeft" : "ArrowUp",
    after = axis === "x" ? "ArrowRight" : "ArrowDown";
  if (![before, after, "Home", "End", "Enter"].includes(event.key))
    return false;
  event.preventDefault();
  if (event.key === "Enter") {
    resetOnePanel(key!);
    return true;
  }
  let size =
    event.key === "Home"
      ? min
      : event.key === "End"
        ? max
        : value +
          (event.key === before ? -1 : 1) * dir * (event.shiftKey ? 48 : 12);
  if (
    key === "animation" &&
    event.key !== "Home" &&
    size < openMin &&
    size < value
  )
    size = value > openMin ? openMin : 0;
  setPanelSize(key!, clamp(size, min, max));
  return true;
}
function bindPanelEvents() {
  try {
    const sizes = JSON.parse(localStorage.getItem(panelKey) ?? "null");
    for (const key of Object.keys(panelNames)) {
      const size = sizes?.[key];
      if (Number.isFinite(size) && size > 0 && size < 10000)
        panelLayout.sizes[key] = size;
    }
  } catch {}
  document.addEventListener("pointerdown", beginPanelDrag);
  document.addEventListener("pointermove", movePanelDrag);
  for (const type of [
    "pointercancel",
    "pointerup",
    "lostpointercapture",
  ] as const)
    document.addEventListener(type, (event) => {
      if (!panelLayout.drag || event.pointerId !== panelLayout.drag.pointer)
        return;
      if (type === "pointerup") movePanelDrag(event);
      finishPanelDrag(type !== "pointerup");
    });
  document.addEventListener("dblclick", (event) => {
    const handle = (event.target as HTMLElement).closest<HTMLElement>(
      ".panelGrip",
    );
    if (handle) {
      event.preventDefault();
      resetOnePanel(handle.dataset.resize!);
    }
  });
  window.addEventListener("blur", () => finishPanelDrag(true));
  // The Studio frame also resizes the viewer, and hides it in other workspaces.
  new ResizeObserver(() => {
    if (panelLayout.drag) finishPanelDrag(true);
    cancelAnimationFrame(panelLayout.resize);
    panelLayout.resize = requestAnimationFrame(() => {
      if (viewerState.model && $("#desk").clientWidth) {
        mountPanels();
        updateRuler();
        scheduleViewportRender();
        drawTextureMap();
      }
    });
  }).observe($("#desk"));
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
