import { pickJoint } from "../animation/SkeletonInspector.ts";
import { modelTitle } from "../catalog/modelLabels.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import { showCameraDialog } from "../dialogs/CameraDialog.ts";
import { viewerDialog } from "../dialogs/ViewerDialog.ts";
import { partName } from "../inspector/ModelInspector.ts";
import { cameraView, clamp } from "../rendering/cameraProjection.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { panelLayout } from "../shell/ResizablePanels.ts";
import { executeViewerCommand } from "../shell/viewerCommands.ts";
import { viewerCamera, viewerState } from "../state/viewerState.ts";
import { announce } from "../ui/ViewerNotice.ts";
import { $ } from "../ui/viewerControls.ts";
import type { CameraDrag, ViewerCamera, ViewerCanvas } from "../viewerTypes.ts";
import { reverseView, setCamera, setLens } from "./CameraControls.ts";
import { cameraLayout, layoutProjection } from "./ViewportGrid.ts";

function zoomAt(
  c: ViewerCanvas,
  factor: number,
  x: number,
  y: number,
  cam = viewerCamera(),
) {
  const r = c.getBoundingClientRect(),
    layout = cameraLayout(c);
  const u = (x - r.left - r.width / 2) / layout.panWidth,
    v = (y - r.top - (layout.inset[1] - layout.inset[2]) / 2) / r.height - 0.5;
  const z = clamp(cam.zoom * factor, 0.12, 24),
    k = z / cam.zoom;
  viewerCamera().x = u + (cam.x - u) * k;
  viewerCamera().y = v + (cam.y - v) * k;
  viewerCamera().zoom = z;
  scheduleViewportRender();
}
function orbitPivot(c: ViewerCanvas, cam: ViewerCamera) {
  if (viewerState.perspective || (!cam.x && !cam.y)) return;
  const p = layoutProjection(c, cam);
  cam.center = cam.center.map(
    (n: number, i: number) =>
      n +
      (-p.mat[i] * p.panWidth * cam.x + p.mat[4 + i] * p.h * cam.y) / p.scale,
  );
  cam.x = cam.y = 0;
}
function turn(c: ViewerCanvas, previous: ViewerCamera, dx: number, dy: number) {
  const base = { ...previous };
  orbitPivot(c, base);
  Object.assign(viewerCamera(), {
    center: base.center,
    x: base.x,
    y: base.y,
    yaw: base.yaw + dx * 0.48,
    pitch: base.pitch + dy * 0.48,
  });
  scheduleViewportRender();
}
let cameraDrag: CameraDrag | null = null,
  cameraLook: {
    c: ViewerCanvas;
    held: Set<string>;
    updated: number;
    raf: number;
  } | null = null,
  flySpeed = 1,
  pinch: {
    old: ViewerCamera;
    c: ViewerCanvas;
    x: number;
    y: number;
    dist: number;
  } | null = null;
const contacts = new Map<number, { x: number; y: number }>();
function lookIndicator() {
  const box = $(".lookStatus");
  if (box)
    box.innerHTML = `<span>Free look &nbsp; ${+flySpeed.toFixed(2)}×</span><small>WASD to move · Q / E down and up</small>`;
}
function beginLook(c: ViewerCanvas) {
  endLook();
  const lookState = (cameraLook = {
    c,
    held: new Set<string>(),
    updated: performance.now(),
    raf: 0,
  });
  const stage = c.closest(".viewport");
  stage!.insertAdjacentHTML(
    "beforeend",
    '<div class="lookStatus" role="status"></div>',
  );
  lookIndicator();
  function fly(now: number) {
    if (cameraLook !== lookState) return;
    if (!c.isConnected || document.hidden || viewerDialog.open) {
      endLook();
      return;
    }
    const dt = clamp((now - cameraLook.updated) / 1000, 0, 0.09);
    cameraLook.updated = now;
    const held = (key: string) => Number(cameraLook!.held.has(key)),
      dx = held("d") - held("a"),
      dy = held("e") - held("q"),
      dz = held("s") - held("w");
    const cam = viewerCamera(),
      a = cameraView(cam),
      step =
        (cam.radius *
          dt *
          1.1 *
          flySpeed *
          (held("shift") ? 3 : held("alt") ? 0.25 : 1)) /
        Math.max(1, Math.hypot(dx, dy, dz));
    if (dx || dy || dz) {
      cam.center = cam.center.map(
        (v, i) => v + step * (dx * a[i] + dz * a[i + 8] + (i === 1 ? dy : 0)),
      );
      scheduleViewportRender();
    }
    cameraLook.raf = requestAnimationFrame(fly);
  }
  cameraLook.raf = requestAnimationFrame(fly);
}
function endLook() {
  if (cameraLook) {
    cancelAnimationFrame(cameraLook.raf);
    cameraLook = null;
  }
  $(".lookStatus")?.remove();
}
function lookAround(dx: number, dy: number) {
  const cam = viewerCamera(),
    a = cameraView(cam),
    eye = cam.center.map((n, i) => n + a[i + 8] * cam.distance);
  cam.yaw += dx * 0.17;
  cam.pitch += dy * 0.17;
  const b = cameraView(cam);
  cam.center = eye.map((v, i) => v - b[i + 8] * cam.distance);
  scheduleViewportRender();
}
function stopNavigation() {
  const prev = cameraDrag;
  cameraDrag = null;
  pinch = null;
  contacts.clear();
  endLook();
  if (prev?.captor?.hasPointerCapture(prev.id))
    prev.captor.releasePointerCapture(prev.id);
  scheduleViewportRender();
}
function pointerStart(e: PointerEvent) {
  if (panelLayout.drag) return;
  const axes = (e.target as HTMLElement).closest(".orientation");
  const c = axes
    ? $("canvas", axes.closest(".viewport")!)
    : (e.target as ViewerCanvas);
  if (
    !c?.matches(".scene canvas") ||
    !viewerState.model ||
    e.button > 2 ||
    viewerDialog.open
  )
    return;
  const captor = axes || c;
  if (e.pointerType === "touch" && !axes) {
    if ((cameraDrag && cameraDrag.c !== c) || contacts.size >= 2) return;
    contacts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    captor.setPointerCapture(e.pointerId);
    if (contacts.size === 2) {
      const [a, b] = contacts.values();
      pinch = {
        old: { ...viewerCamera() },
        c,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      };
      if (cameraDrag) cameraDrag.moved = true;
      return;
    }
  }
  if (cameraDrag) return;
  if (e.button === 1 || e.button === 2) e.preventDefault();
  captor.setPointerCapture(e.pointerId);
  if (!axes) c.focus({ preventScroll: true });
  let kind = "orbit";
  if (!axes) {
    if (e.button === 2) kind = viewerState.perspective ? "look" : "pan";
    else if (e.ctrlKey || e.metaKey) kind = "zoom";
    else if (
      e.shiftKey ||
      (e.button === 0 && viewerState.tool === "pan" && !e.altKey)
    )
      kind = "pan";
  }
  cameraDrag = {
    id: e.pointerId,
    c,
    captor,
    axis: axes
      ? (e.target as HTMLElement).closest<HTMLElement>("[data-axis]")?.dataset
          .axis
      : null,
    axes,
    kind,
    x: e.clientX,
    y: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    old: { ...viewerCamera() },
    button: e.button,
    selectable:
      e.button === 0 &&
      !axes &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      kind === "orbit",
    moved: false,
  };
  if (kind === "look") beginLook(c);
}
function pointerMove(e: PointerEvent) {
  if (contacts.has(e.pointerId)) {
    contacts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && contacts.size === 2) {
      const [a, b] = contacts.values(),
        { c, old, x, y, dist } = pinch;
      zoomAt(c, Math.hypot(a.x - b.x, a.y - b.y) / dist, x, y, old);
      viewerCamera().x += ((a.x + b.x) / 2 - x) / cameraLayout(c).panWidth;
      viewerCamera().y += ((a.y + b.y) / 2 - y) / c.clientHeight;
      return;
    }
  }
  if (!cameraDrag || cameraDrag.id !== e.pointerId) return;
  const dx = e.clientX - cameraDrag.x,
    dy = e.clientY - cameraDrag.y;
  if (!cameraDrag.moved && Math.hypot(dx, dy) < 4) return;
  cameraDrag.moved = true;
  const { old, c, kind } = cameraDrag;
  if (kind === "pan") {
    viewerCamera().x = old.x + dx / cameraLayout(c).panWidth;
    viewerCamera().y = old.y + dy / c.clientHeight;
  } else if (kind === "zoom")
    zoomAt(
      c,
      Math.exp(clamp(-dy * 0.009, -6, 6)),
      cameraDrag.x,
      cameraDrag.y,
      old,
    );
  else if (kind === "look")
    lookAround(e.clientX - cameraDrag.lastX, e.clientY - cameraDrag.lastY);
  else turn(c, old, dx, dy);
  cameraDrag.lastX = e.clientX;
  cameraDrag.lastY = e.clientY;
  scheduleViewportRender();
}
function pointerEnd(e: PointerEvent) {
  if (contacts.delete(e.pointerId) && pinch) {
    const c = pinch.c;
    pinch = null;
    if (contacts.size) {
      const [id, t] = contacts.entries().next().value!;
      cameraDrag = {
        id,
        c,
        captor: c,
        x: t.x,
        y: t.y,
        lastX: t.x,
        lastY: t.y,
        old: { ...viewerCamera() },
        kind: "orbit",
        selectable: false,
        moved: true,
      };
      return;
    }
  }
  if (!cameraDrag || cameraDrag.id !== e.pointerId) return;
  const { c, moved, selectable, axis, axes, kind, button } = cameraDrag;
  cameraDrag = null;
  if (kind === "look") endLook();
  if (e.type === "pointerup" && !moved && button === 0) {
    if (axes) {
      if (axis) {
        setCamera(axis);
        c.focus({ preventScroll: true });
      } else showCameraDialog();
    } else if (selectable && c.pick && viewerState.page !== "gallery") {
      if (pickJoint(c, e)) return;
      const r = c.getBoundingClientRect(),
        x = Math.floor(((e.clientX - r.left) * c.width) / r.width),
        y = Math.floor(((e.clientY - r.top) * c.height) / r.height);
      if (x >= 0 && y >= 0 && x < c.width && y < c.height) {
        const n = c.pick(x, y);
        if (n >= 0) {
          selectModelPart(n);
          $(".scene canvas")?.focus({ preventScroll: true });
        }
      }
    }
  }
  scheduleViewportRender();
}
function onWheel(e: WheelEvent) {
  if (panelLayout.drag) return;
  const c = e.target as ViewerCanvas;
  if (!c.matches(".scene canvas") || !viewerState.cam || e.metaKey) return;
  if (e.ctrlKey && e.deltaMode !== 0) return;
  e.preventDefault();
  const delta = clamp(
    e.deltaY * (e.deltaMode === 1 ? 26 : e.deltaMode === 2 ? 240 : 1),
    -240,
    240,
  );
  if (cameraLook) {
    flySpeed = clamp(flySpeed * Math.exp(-delta * 0.002), 0.1, 12);
    lookIndicator();
    return;
  }
  if (cameraDrag) return;
  zoomAt(
    c,
    Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)),
    e.clientX,
    e.clientY,
  );
}
function bindCameraEvents() {
  document.addEventListener("pointerdown", pointerStart);
  document.addEventListener("pointermove", pointerMove);
  for (const type of [
    "pointercancel",
    "pointerup",
    "lostpointercapture",
  ] as const)
    document.addEventListener(type, pointerEnd);
  document.addEventListener("contextmenu", (e) => {
    if ((e.target as HTMLElement).closest(".scene canvas,.orientation"))
      e.preventDefault();
  });
  document.addEventListener("auxclick", (e) => {
    if ((e.target as HTMLElement).closest(".scene canvas,.orientation"))
      e.preventDefault();
  });
  document.addEventListener("click", (e) => {
    if (e.detail === 0 && (e.target as HTMLElement).closest(".orientation"))
      showCameraDialog();
  });
  document.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("blur", stopNavigation);
  document.addEventListener("keyup", (e) =>
    cameraLook?.held.delete(e.key.toLowerCase()),
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopNavigation();
  });
}

function handleCameraKey(e: KeyboardEvent) {
  const k = e.key.toLowerCase(),
    t = e.target as HTMLInputElement;
  if (
    panelLayout.drag ||
    !viewerState.model ||
    viewerDialog.open ||
    t.matches("input,select,textarea,[contenteditable]") ||
    e.isComposing
  )
    return false;
  if (cameraLook) {
    if (k === "escape") {
      stopNavigation();
      e.preventDefault();
      return true;
    }
    if (["a", "d", "w", "s", "q", "e", "shift", "alt"].includes(k)) {
      if (!e.metaKey && !e.ctrlKey) {
        cameraLook.held.add(k);
        e.preventDefault();
      }
      return true;
    }
    return true;
  }
  if (cameraDrag) return false;
  const num = e.code.startsWith("Numpad") ? e.code.slice(6) : "";
  const digit = num || (/^Digit[1357]$/.test(e.code) ? e.code.at(-1) : k);
  if (e.metaKey || e.altKey || (e.ctrlKey && !num)) return false;
  let action;
  const views: Record<string, string> = { 1: "front", 3: "right", 7: "above" };
  if (Object.hasOwn(views, digit!)) {
    const side = views[digit!];
    action = e.shiftKey || e.ctrlKey ? reverseView[side] : side;
  }
  if (action) {
    setCamera(action);
    $(".scene canvas")?.focus({ preventScroll: true });
  } else if (digit === "5") {
    if (!e.repeat) setLens(!viewerState.perspective);
  } else if (k === "f") {
    if (!e.repeat) {
      setCamera("fit");
      announce(
        "Framed " +
          (viewerState.part < 0 ? modelTitle(viewerState.id) : partName()),
      );
    }
  } else if (k === "g") {
    if (!e.repeat) executeViewerCommand("grid");
  } else if (
    k === " " &&
    e.shiftKey &&
    ["studio", "animation"].includes(viewerState.page)
  ) {
    if (!e.repeat) {
      executeViewerCommand("focus");
      $(".scene canvas")?.focus({ preventScroll: true });
    }
  } else return false;
  e.preventDefault();
  return true;
}

export {
  cameraDrag,
  cameraLook,
  stopNavigation,
  handleCameraKey,
  bindCameraEvents,
  endLook,
  orbitPivot,
};
