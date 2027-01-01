import type { StudioController } from "../controller/StudioController.ts";
import type { Tab } from "../types.ts";
import type { TransformControls } from "three/addons/controls/TransformControls.js";
import { toggleSelection } from "./placements.ts";
import * as THREE from "three";
import { outlineDistance, radians } from "./sceneGeometry.ts";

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
  isFrozen,
  pick,
}: {
  canvas: HTMLCanvasElement;
  controller: StudioController;
  tab: Tab;
  camera: THREE.PerspectiveCamera;
  handles: TransformControls;
  root: THREE.Group;
  draw: () => void;
  setSpeed: (speed: number) => void;
  /** Whether the view belongs to a cutscene's camera. */
  isFrozen: () => boolean;
  /** What a click does instead of selecting a record. */
  pick?: (event: MouseEvent) => void;
}) {
  let closed = false;
  const held = new Set<string>();
  let lastMove = 0,
    fast = false;
  function canMove() {
    return (
      !closed &&
      !isFrozen() &&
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
  function keyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return stopMoving();
    if (event.defaultPrevented || event.isComposing || !canMove()) return;
    fast = event.shiftKey;
    const key = event.key.toLowerCase();
    if (!/^[wasdqe]$/.test(key) || event.repeat) return;
    event.preventDefault();
    if (!held.size) lastMove = performance.now();
    held.add(key);
    draw();
  }
  function keyUp(event: KeyboardEvent) {
    fast = event.shiftKey;
    held.delete(event.key.toLowerCase());
  }
  function checkFocus() {
    if (!canMove()) resetInput();
  }
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", resetInput);
  document.addEventListener("visibilitychange", resetInput);
  document.addEventListener("focusin", checkFocus);

  function move(now: number, pivot: THREE.Vector3) {
    if (!held.size) return;
    if (!canMove()) return stopMoving();
    const elapsed = THREE.MathUtils.clamp((now - lastMove) / 1000, 0, 0.05);
    lastMove = now;
    const axis = (plus: string, minus: string) =>
      Number(held.has(plus)) - Number(held.has(minus));
    // Move the orbit target with the camera. Height stays world-relative.
    const direction = new THREE.Vector3(
      axis("d", "a"),
      0,
      axis("s", "w"),
    ).applyEuler(new THREE.Euler(-tab.tilt, tab.angle, 0, "YXZ"));
    direction.y += axis("e", "q");
    const speed = walkSpeed * controller.sceneSpeed;
    pivot.addScaledVector(
      direction.normalize(),
      elapsed * speed * (fast ? 3 : 1),
    );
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
  function look(deltaX: number, deltaY: number) {
    if (!canMove()) return resetInput();
    // Keep the eye fixed by compensating for the changed orbit offset.
    // Use the current tab state even when several events precede a draw.
    const offset = () =>
      new THREE.Vector3().setFromSphericalCoords(
        tab.distance || 4600,
        Math.PI / 2 - tab.tilt,
        tab.angle,
      );
    const eye = offset().add(new THREE.Vector3(...(tab.center || [0, 0, 0])));
    const sensitivity = 0.004 * controller.lookSensitivity;
    tab.angle -= deltaX * sensitivity;
    tab.tilt = THREE.MathUtils.clamp(
      tab.tilt + deltaY * sensitivity,
      -1.55,
      1.55,
    );
    tab.center = eye.sub(offset()).toArray();
    draw();
  }
  // Wheel events can target a panel outside the canvas during pointer capture.
  function adjustSpeed(event: WheelEvent) {
    if (!drag?.look || !canMove()) return;
    event.preventDefault();
    event.stopPropagation();
    const units = event.deltaMode === 1 ? 26 : event.deltaMode === 2 ? 240 : 1;
    const delta = THREE.MathUtils.clamp(event.deltaY * units, -240, 240);
    setSpeed(
      THREE.MathUtils.clamp(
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
  function lockedMove(event: MouseEvent) {
    if (drag?.look && document.pointerLockElement === canvas)
      look(event.movementX, event.movementY);
  }
  function releaseLook(event: MouseEvent) {
    if (drag?.look && event.button === 2) endDrag();
  }
  document.addEventListener("pointerlockchange", lockChanged);
  document.addEventListener("mousemove", lockedMove);
  window.addEventListener("mouseup", releaseLook, true);
  canvas.onpointerdown = (event) => {
    const free = event.button === 2;
    if (isFrozen() || handles.dragging || (!free && handles.axis)) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      look: free,
      pan: event.button === 1 || event.altKey,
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
  canvas.onpointermove = (event) => {
    if (!drag) return;
    const x = event.clientX - drag.x,
      y = event.clientY - drag.y;
    if (drag.look) {
      if (document.pointerLockElement !== canvas) look(x, y);
      if (drag) {
        drag.x = event.clientX;
        drag.y = event.clientY;
      }
      return;
    }
    if (!drag.moved && Math.abs(x) + Math.abs(y) < 3) return;
    if (drag.pan) {
      const units =
        ((tab.distance || 4600) * 2 * Math.tan(radians(camera.fov) / 2)) /
        Math.max(1, canvas.clientHeight);
      const delta = new THREE.Vector3(-x * units, y * units, 0).applyQuaternion(
        camera.quaternion,
      );
      tab.center = delta
        .add(new THREE.Vector3(...(tab.center || [0, 0, 0])))
        .toArray();
    } else {
      tab.angle -= x * 0.008;
      tab.tilt = Math.max(-1.52, Math.min(1.52, tab.tilt + y * 0.008));
    }
    drag = { ...drag, x: event.clientX, y: event.clientY, moved: true };
    draw();
  };
  canvas.onpointercancel = endDrag;
  canvas.onpointerup = (event) => {
    const click = drag && !drag.look && !drag.moved && !drag.pan;
    endDrag();
    if (!click) return;
    if (pick) return pick(event);
    const box = canvas.getBoundingClientRect(),
      ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      ),
      camera,
    );
    const visible = root.children.filter((object) => object.visible);
    const isTrigger = (object: THREE.Object3D) =>
      controller.catalog.records.get(object.userData.id)?.kind === "trigger";
    // Nodes show through what covers them, so a click finds them first.
    const nodes = ray.intersectObjects(
      visible.filter(
        (object) => controller.catalog.records.get(object.userData.id)?.node,
      ),
    );
    if (nodes.length)
      return toggleSelection(
        controller,
        nodes[0].object.userData.id,
        event.shiftKey,
      );
    const hit = ray
      .intersectObjects(
        visible.filter((object) => !isTrigger(object)),
        true,
      )
      .find((object) => object.object instanceof THREE.Mesh);
    let id: string | undefined = hit?.object.userData.id,
      nearest = hit?.distance ?? Infinity;
    // Allow a click to miss an outline by five pixels.
    const tolerance = (10 * Math.tan(radians(camera.fov) / 2)) / box.height;
    for (const object of visible.filter(isTrigger)) {
      const distance = outlineDistance(ray.ray, object, tolerance);
      if (distance < nearest) {
        nearest = distance;
        id = object.userData.id;
      }
    }
    if (id && !tab.previewModel)
      toggleSelection(controller, id, event.shiftKey);
  };
  // A camera that has the view still lets its picture be clicked.
  canvas.onclick = (event) => {
    if (isFrozen()) pick?.(event);
  };
  function zoom(factor: number) {
    tab.distance = Math.max(
      30,
      Math.min(80000, (tab.distance || 4600) * factor),
    );
    draw();
  }
  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onwheel = (event) => {
    event.preventDefault();
    if (!isFrozen()) zoom(Math.exp(event.deltaY * 0.002));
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
        canvas.onclick =
        canvas.onwheel =
        canvas.oncontextmenu =
          null;
    },
  };
}
