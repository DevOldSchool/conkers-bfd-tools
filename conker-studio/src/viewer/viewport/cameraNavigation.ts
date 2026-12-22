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
  canvas: ViewerCanvas,
  factor: number,
  x: number,
  y: number,
  camera = viewerCamera(),
) {
  const bounds = canvas.getBoundingClientRect(),
    layout = cameraLayout(canvas);
  const anchorX = (x - bounds.left - bounds.width / 2) / layout.panWidth,
    anchorY =
      (y - bounds.top - (layout.inset[1] - layout.inset[2]) / 2) /
        bounds.height -
      0.5;
  const zoom = clamp(camera.zoom * factor, 0.12, 24),
    ratio = zoom / camera.zoom;
  viewerCamera().x = anchorX + (camera.x - anchorX) * ratio;
  viewerCamera().y = anchorY + (camera.y - anchorY) * ratio;
  viewerCamera().zoom = zoom;
  scheduleViewportRender();
}
function orbitPivot(canvas: ViewerCanvas, camera: ViewerCamera) {
  if (viewerState.perspective || (!camera.x && !camera.y)) return;
  const projection = layoutProjection(canvas, camera);
  camera.center = camera.center.map(
    (coordinate: number, axis: number) =>
      coordinate +
      (-projection.mat[axis] * projection.panWidth * camera.x +
        projection.mat[4 + axis] * projection.h * camera.y) /
        projection.scale,
  );
  camera.x = camera.y = 0;
}
function turn(
  canvas: ViewerCanvas,
  previous: ViewerCamera,
  deltaX: number,
  deltaY: number,
) {
  const base = { ...previous };
  orbitPivot(canvas, base);
  Object.assign(viewerCamera(), {
    center: base.center,
    x: base.x,
    y: base.y,
    yaw: base.yaw + deltaX * 0.48,
    pitch: base.pitch + deltaY * 0.48,
  });
  scheduleViewportRender();
}
let cameraDrag: CameraDrag | null = null,
  cameraLook: {
    canvas: ViewerCanvas;
    held: Set<string>;
    updated: number;
    animationFrame: number;
  } | null = null,
  flySpeed = 1,
  pinch: {
    old: ViewerCamera;
    canvas: ViewerCanvas;
    x: number;
    y: number;
    distance: number;
  } | null = null;
const contacts = new Map<number, { x: number; y: number }>();
function lookIndicator() {
  const box = $(".lookStatus");
  if (box)
    box.innerHTML = `<span>Free look &nbsp; ${+flySpeed.toFixed(2)}×</span><small>WASD to move · Q / E down and up</small>`;
}
function beginLook(canvas: ViewerCanvas) {
  endLook();
  const lookState = (cameraLook = {
    canvas,
    held: new Set<string>(),
    updated: performance.now(),
    animationFrame: 0,
  });
  const stage = canvas.closest(".viewport");
  stage!.insertAdjacentHTML(
    "beforeend",
    '<div class="lookStatus" role="status"></div>',
  );
  lookIndicator();
  function fly(now: number) {
    if (cameraLook !== lookState) return;
    if (!canvas.isConnected || document.hidden || viewerDialog.open) {
      endLook();
      return;
    }
    const elapsed = clamp((now - cameraLook.updated) / 1000, 0, 0.09);
    cameraLook.updated = now;
    const held = (key: string) => Number(cameraLook!.held.has(key)),
      moveX = held("d") - held("a"),
      moveY = held("e") - held("q"),
      moveZ = held("s") - held("w");
    const camera = viewerCamera(),
      view = cameraView(camera),
      step =
        (camera.radius *
          elapsed *
          1.1 *
          flySpeed *
          (held("shift") ? 3 : held("alt") ? 0.25 : 1)) /
        Math.max(1, Math.hypot(moveX, moveY, moveZ));
    if (moveX || moveY || moveZ) {
      camera.center = camera.center.map(
        (coordinate, axis) =>
          coordinate +
          step *
            (moveX * view[axis] +
              moveZ * view[axis + 8] +
              (axis === 1 ? moveY : 0)),
      );
      scheduleViewportRender();
    }
    cameraLook.animationFrame = requestAnimationFrame(fly);
  }
  cameraLook.animationFrame = requestAnimationFrame(fly);
}
function endLook() {
  if (cameraLook) {
    cancelAnimationFrame(cameraLook.animationFrame);
    cameraLook = null;
  }
  $(".lookStatus")?.remove();
}
function lookAround(deltaX: number, deltaY: number) {
  const camera = viewerCamera(),
    view = cameraView(camera),
    eye = camera.center.map(
      (coordinate, axis) => coordinate + view[axis + 8] * camera.distance,
    );
  camera.yaw += deltaX * 0.17;
  camera.pitch += deltaY * 0.17;
  const nextView = cameraView(camera);
  camera.center = eye.map(
    (coordinate, axis) => coordinate - nextView[axis + 8] * camera.distance,
  );
  scheduleViewportRender();
}
function stopNavigation() {
  const previousDrag = cameraDrag;
  cameraDrag = null;
  pinch = null;
  contacts.clear();
  endLook();
  if (previousDrag?.captor?.hasPointerCapture(previousDrag.id))
    previousDrag.captor.releasePointerCapture(previousDrag.id);
  scheduleViewportRender();
}
function pointerStart(event: PointerEvent) {
  if (panelLayout.drag) return;
  const axes = (event.target as HTMLElement).closest(".orientation");
  const canvas = axes
    ? $("canvas", axes.closest(".viewport")!)
    : (event.target as ViewerCanvas);
  if (
    !canvas?.matches(".scene canvas") ||
    !viewerState.model ||
    event.button > 2 ||
    viewerDialog.open
  )
    return;
  const captor = axes || canvas;
  if (event.pointerType === "touch" && !axes) {
    if ((cameraDrag && cameraDrag.canvas !== canvas) || contacts.size >= 2)
      return;
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    captor.setPointerCapture(event.pointerId);
    if (contacts.size === 2) {
      const [first, second] = contacts.values();
      pinch = {
        old: { ...viewerCamera() },
        canvas,
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
        distance: Math.max(
          1,
          Math.hypot(first.x - second.x, first.y - second.y),
        ),
      };
      if (cameraDrag) cameraDrag.moved = true;
      return;
    }
  }
  if (cameraDrag) return;
  if (event.button === 1 || event.button === 2) event.preventDefault();
  captor.setPointerCapture(event.pointerId);
  if (!axes) canvas.focus({ preventScroll: true });
  let kind = "orbit";
  if (!axes) {
    if (event.button === 2) kind = viewerState.perspective ? "look" : "pan";
    else if (event.ctrlKey || event.metaKey) kind = "zoom";
    else if (
      event.shiftKey ||
      (event.button === 0 && viewerState.tool === "pan" && !event.altKey)
    )
      kind = "pan";
  }
  cameraDrag = {
    id: event.pointerId,
    canvas,
    captor,
    axis: axes
      ? (event.target as HTMLElement).closest<HTMLElement>("[data-axis]")
          ?.dataset.axis
      : null,
    axes,
    kind,
    x: event.clientX,
    y: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    old: { ...viewerCamera() },
    button: event.button,
    selectable:
      event.button === 0 &&
      !axes &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      kind === "orbit",
    moved: false,
  };
  if (kind === "look") beginLook(canvas);
}
function pointerMove(event: PointerEvent) {
  if (contacts.has(event.pointerId)) {
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && contacts.size === 2) {
      const [first, second] = contacts.values(),
        { canvas, old, x, y, distance: previousDistance } = pinch;
      zoomAt(
        canvas,
        Math.hypot(first.x - second.x, first.y - second.y) / previousDistance,
        x,
        y,
        old,
      );
      viewerCamera().x +=
        ((first.x + second.x) / 2 - x) / cameraLayout(canvas).panWidth;
      viewerCamera().y += ((first.y + second.y) / 2 - y) / canvas.clientHeight;
      return;
    }
  }
  if (!cameraDrag || cameraDrag.id !== event.pointerId) return;
  const deltaX = event.clientX - cameraDrag.x,
    deltaY = event.clientY - cameraDrag.y;
  if (!cameraDrag.moved && Math.hypot(deltaX, deltaY) < 4) return;
  cameraDrag.moved = true;
  const { old, canvas, kind } = cameraDrag;
  if (kind === "pan") {
    viewerCamera().x = old.x + deltaX / cameraLayout(canvas).panWidth;
    viewerCamera().y = old.y + deltaY / canvas.clientHeight;
  } else if (kind === "zoom")
    zoomAt(
      canvas,
      Math.exp(clamp(-deltaY * 0.009, -6, 6)),
      cameraDrag.x,
      cameraDrag.y,
      old,
    );
  else if (kind === "look")
    lookAround(
      event.clientX - cameraDrag.lastX,
      event.clientY - cameraDrag.lastY,
    );
  else turn(canvas, old, deltaX, deltaY);
  cameraDrag.lastX = event.clientX;
  cameraDrag.lastY = event.clientY;
  scheduleViewportRender();
}
function pointerEnd(event: PointerEvent) {
  if (contacts.delete(event.pointerId) && pinch) {
    const canvas = pinch.canvas;
    pinch = null;
    if (contacts.size) {
      const [id, contact] = contacts.entries().next().value!;
      cameraDrag = {
        id,
        canvas,
        captor: canvas,
        x: contact.x,
        y: contact.y,
        lastX: contact.x,
        lastY: contact.y,
        old: { ...viewerCamera() },
        kind: "orbit",
        selectable: false,
        moved: true,
      };
      return;
    }
  }
  if (!cameraDrag || cameraDrag.id !== event.pointerId) return;
  const { canvas, moved, selectable, axis, axes, kind, button } = cameraDrag;
  cameraDrag = null;
  if (kind === "look") endLook();
  if (event.type === "pointerup" && !moved && button === 0) {
    if (axes) {
      if (axis) {
        setCamera(axis);
        canvas.focus({ preventScroll: true });
      } else showCameraDialog();
    } else if (selectable && canvas.pick && viewerState.page !== "gallery") {
      if (pickJoint(canvas, event)) return;
      const bounds = canvas.getBoundingClientRect(),
        x = Math.floor(
          ((event.clientX - bounds.left) * canvas.width) / bounds.width,
        ),
        y = Math.floor(
          ((event.clientY - bounds.top) * canvas.height) / bounds.height,
        );
      if (x >= 0 && y >= 0 && x < canvas.width && y < canvas.height) {
        const partIndex = canvas.pick(x, y);
        if (partIndex >= 0) {
          selectModelPart(partIndex);
          $(".scene canvas")?.focus({ preventScroll: true });
        }
      }
    }
  }
  scheduleViewportRender();
}
function onWheel(event: WheelEvent) {
  if (panelLayout.drag) return;
  const canvas = event.target as ViewerCanvas;
  if (!canvas.matches(".scene canvas") || !viewerState.cam || event.metaKey)
    return;
  if (event.ctrlKey && event.deltaMode !== 0) return;
  event.preventDefault();
  const delta = clamp(
    event.deltaY *
      (event.deltaMode === 1 ? 26 : event.deltaMode === 2 ? 240 : 1),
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
    canvas,
    Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002)),
    event.clientX,
    event.clientY,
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
  document.addEventListener("contextmenu", (event) => {
    if ((event.target as HTMLElement).closest(".scene canvas,.orientation"))
      event.preventDefault();
  });
  document.addEventListener("auxclick", (event) => {
    if ((event.target as HTMLElement).closest(".scene canvas,.orientation"))
      event.preventDefault();
  });
  document.addEventListener("click", (event) => {
    if (
      event.detail === 0 &&
      (event.target as HTMLElement).closest(".orientation")
    )
      showCameraDialog();
  });
  document.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("blur", stopNavigation);
  document.addEventListener("keyup", (event) =>
    cameraLook?.held.delete(event.key.toLowerCase()),
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopNavigation();
  });
}

function handleCameraKey(event: KeyboardEvent) {
  const key = event.key.toLowerCase(),
    input = event.target as HTMLInputElement;
  if (
    panelLayout.drag ||
    !viewerState.model ||
    viewerDialog.open ||
    input.matches("input,select,textarea,[contenteditable]") ||
    event.isComposing
  )
    return false;
  if (cameraLook) {
    if (key === "escape") {
      stopNavigation();
      event.preventDefault();
      return true;
    }
    if (["a", "d", "w", "s", "q", "e", "shift", "alt"].includes(key)) {
      if (!event.metaKey && !event.ctrlKey) {
        cameraLook.held.add(key);
        event.preventDefault();
      }
      return true;
    }
    return true;
  }
  if (cameraDrag) return false;
  const numpadKey = event.code.startsWith("Numpad") ? event.code.slice(6) : "";
  const digit =
    numpadKey || (/^Digit[1357]$/.test(event.code) ? event.code.at(-1) : key);
  if (event.metaKey || event.altKey || (event.ctrlKey && !numpadKey))
    return false;
  let action;
  const views: Record<string, string> = { 1: "front", 3: "right", 7: "above" };
  if (Object.hasOwn(views, digit!)) {
    const side = views[digit!];
    action = event.shiftKey || event.ctrlKey ? reverseView[side] : side;
  }
  if (action) {
    setCamera(action);
    $(".scene canvas")?.focus({ preventScroll: true });
  } else if (digit === "5") {
    if (!event.repeat) setLens(!viewerState.perspective);
  } else if (key === "f") {
    if (!event.repeat) {
      setCamera("fit");
      announce(
        "Framed " +
          (viewerState.part < 0 ? modelTitle(viewerState.id) : partName()),
      );
    }
  } else if (key === "g") {
    if (!event.repeat) executeViewerCommand("grid");
  } else if (
    key === " " &&
    event.shiftKey &&
    ["studio", "animation"].includes(viewerState.page)
  ) {
    if (!event.repeat) {
      executeViewerCommand("focus");
      $(".scene canvas")?.focus({ preventScroll: true });
    }
  } else return false;
  event.preventDefault();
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
