import type { StudioController } from "../controller/StudioController.ts";
import type { Tab } from "../types.ts";
import type { TransformControls } from "three/addons/controls/TransformControls.js";
import { toggleSelection } from "./placements.ts";
import * as T from "three";
import { radians } from "./sceneGeometry.ts";

// World units per second, independent of the orbit radius and framing.
const walkSpeed = 1340;
export function attachSceneCameraControls({
  canvas,
  controller,
  tab,
  camera,
  handles,
  root,
  draw,
  setSpeed,
}: {
  canvas: HTMLCanvasElement;
  controller: StudioController;
  tab: Tab;
  camera: T.PerspectiveCamera;
  handles: TransformControls;
  root: T.Group;
  draw: () => void;
  setSpeed: (speed: number) => void;
}) {
  let closed = false;
  const held = new Set<string>();
  let lastMove = 0,
    fast = false;
  function canMove() {
    return (
      !closed &&
      controller.space === 3 &&
      controller.tab === tab &&
      !controller.modal &&
      !controller.prompt &&
      !document.hidden &&
      !handles.dragging &&
      !document.querySelector("#dialog[open],.sourceShade") &&
      !document.activeElement?.closest(
        "input,textarea,select,[contenteditable=true]",
      )
    );
  }
  function resetInput() {
    stopMoving();
    endDrag();
  }
  function stopMoving() {
    held.clear();
    fast = false;
  }
  function keyDown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return stopMoving();
    if (e.defaultPrevented || e.isComposing || !canMove()) return;
    fast = e.shiftKey;
    const key = e.key.toLowerCase();
    if (!/^[wasdqe]$/.test(key) || e.repeat) return;
    e.preventDefault();
    if (!held.size) lastMove = performance.now();
    held.add(key);
    draw();
  }
  function keyUp(e: KeyboardEvent) {
    fast = e.shiftKey;
    held.delete(e.key.toLowerCase());
  }
  function checkFocus() {
    if (!canMove()) resetInput();
  }
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", resetInput);
  document.addEventListener("visibilitychange", resetInput);
  document.addEventListener("focusin", checkFocus);

  function move(now: number, pivot: T.Vector3) {
    if (!held.size) return;
    if (!canMove()) return stopMoving();
    const dt = T.MathUtils.clamp((now - lastMove) / 1000, 0, 0.05);
    lastMove = now;
    const axis = (plus: string, minus: string) =>
      Number(held.has(plus)) - Number(held.has(minus));
    // Move the orbit target with the camera. Height stays world-relative.
    const direction = new T.Vector3(
      axis("d", "a"),
      0,
      axis("s", "w"),
    ).applyEuler(new T.Euler(-tab.tilt, tab.angle, 0, "YXZ"));
    direction.y += axis("e", "q");
    const speed = walkSpeed * controller.sceneSpeed;
    pivot.addScaledVector(direction.normalize(), dt * speed * (fast ? 3 : 1));
    tab.center = pivot.toArray();
    draw();
  }

  let drag: {
    x: number;
    y: number;
    moved: boolean;
    look: boolean;
    pan: boolean;
    locked?: boolean;
  } | null;
  function look(dx: number, dy: number) {
    if (!canMove()) return resetInput();
    // Keep the eye fixed by compensating for the changed orbit offset.
    // Use the current tab state even when several events precede a draw.
    const offset = () =>
      new T.Vector3().setFromSphericalCoords(
        tab.distance || 4600,
        Math.PI / 2 - tab.tilt,
        tab.angle,
      );
    const eye = offset().add(new T.Vector3(...(tab.center || [0, 0, 0])));
    const sensitivity = 0.004 * controller.lookSensitivity;
    tab.angle -= dx * sensitivity;
    tab.tilt = T.MathUtils.clamp(tab.tilt + dy * sensitivity, -1.55, 1.55);
    tab.center = eye.sub(offset()).toArray();
    draw();
  }
  // Wheel events can target a panel outside the canvas during pointer capture.
  function adjustSpeed(e: WheelEvent) {
    if (!drag?.look || !canMove()) return;
    e.preventDefault();
    e.stopPropagation();
    const units = e.deltaMode === 1 ? 26 : e.deltaMode === 2 ? 240 : 1;
    const delta = T.MathUtils.clamp(e.deltaY * units, -240, 240);
    setSpeed(
      T.MathUtils.clamp(
        controller.sceneSpeed * Math.exp(-delta * 0.002),
        0.1,
        12,
      ),
    );
  }
  function endDrag() {
    window.removeEventListener("wheel", adjustSpeed, true);
    drag = null;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  function lockChanged() {
    if (document.pointerLockElement === canvas) {
      if (!drag?.look) endDrag();
      else drag.locked = true;
    } else if (drag?.locked) endDrag();
  }
  function lockedMove(e: MouseEvent) {
    if (drag?.look && document.pointerLockElement === canvas)
      look(e.movementX, e.movementY);
  }
  function releaseLook(e: MouseEvent) {
    if (drag?.look && e.button === 2) endDrag();
  }
  document.addEventListener("pointerlockchange", lockChanged);
  document.addEventListener("mousemove", lockedMove);
  window.addEventListener("mouseup", releaseLook, true);
  canvas.onpointerdown = (e) => {
    const free = e.button === 2;
    if (handles.dragging || (!free && handles.axis)) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    drag = {
      x: e.clientX,
      y: e.clientY,
      moved: false,
      look: free,
      pan: e.button === 1 || e.altKey,
    };
    if (free)
      window.addEventListener("wheel", adjustSpeed, {
        capture: true,
        passive: false,
      });
    // Pointer capture remains usable in webviews without pointer lock.
    if (free && canvas.requestPointerLock) {
      try {
        canvas
          .requestPointerLock()
          ?.then(() => {
            if (!drag?.look && document.pointerLockElement === canvas)
              endDrag();
          })
          .catch(() => {});
      } catch {
        // The host denied pointer lock. Continue with captured drag.
      }
    }
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (drag.look) {
      if (document.pointerLockElement !== canvas) look(x, y);
      if (drag) {
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      return;
    }
    if (!drag.moved && Math.abs(x) + Math.abs(y) < 3) return;
    if (drag.pan) {
      const units =
        ((tab.distance || 4600) * 2 * Math.tan(radians(camera.fov) / 2)) /
        Math.max(1, canvas.clientHeight);
      const delta = new T.Vector3(-x * units, y * units, 0).applyQuaternion(
        camera.quaternion,
      );
      tab.center = delta
        .add(new T.Vector3(...(tab.center || [0, 0, 0])))
        .toArray();
    } else {
      tab.angle -= x * 0.008;
      tab.tilt = Math.max(-1.52, Math.min(1.52, tab.tilt + y * 0.008));
    }
    drag = { ...drag, x: e.clientX, y: e.clientY, moved: true };
    draw();
  };
  canvas.onpointercancel = endDrag;
  canvas.onpointerup = (e) => {
    const click = drag && !drag.look && !drag.moved && !drag.pan;
    endDrag();
    if (!click) return;
    const box = canvas.getBoundingClientRect(),
      ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        1 - ((e.clientY - box.top) / box.height) * 2,
      ),
      camera,
    );
    const hit = ray
      .intersectObjects(
        root.children.filter((x) => x.visible),
        true,
      )
      .find((o) => o.object instanceof T.Mesh);
    if (hit && !tab.previewModel)
      toggleSelection(controller, hit.object.userData.id, e.shiftKey);
  };
  function zoom(k: number) {
    tab.distance = Math.max(30, Math.min(80000, (tab.distance || 4600) * k));
    draw();
  }
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.002));
  };
  return {
    move,
    zoom,
    dispose() {
      closed = true;
      endDrag();
      document.removeEventListener("pointerlockchange", lockChanged);
      document.removeEventListener("mousemove", lockedMove);
      window.removeEventListener("mouseup", releaseLook, true);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", resetInput);
      document.removeEventListener("visibilitychange", resetInput);
      document.removeEventListener("focusin", checkFocus);
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onwheel =
        canvas.oncontextmenu =
          null;
    },
  };
}
