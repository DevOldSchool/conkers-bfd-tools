import * as THREE from "three";
import { picture } from "./bubbleBox.ts";

const { width: WIDTH, height: HEIGHT } = picture;
/** The game leaves out the outermost columns. */
const EDGE = 2;
/** Finer than this is not visible, and takes long to draw. */
const LARGEST_SCALE = 3;

/** A canvas over the picture of a cutscene, in the pixels of the game. */
export function createPictureCanvas() {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d")!,
    map = new THREE.CanvasTexture(canvas),
    material = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // Three.js leaves a flip turned on, and WebGL then refuses its 3D textures.
  map.flipY = false;
  map.repeat.y = -1;
  map.offset.y = 1;
  plane.frustumCulled = false;
  /** What the canvas holds, as sending it to the graphics card is slow. */
  let drawn: { source: unknown; look: string } | null = null;

  function repaint(size: number[], paint: () => void) {
    if (canvas.width !== size[0] || canvas.height !== size[1]) {
      [canvas.width, canvas.height] = size;
      // A texture keeps the size it was first sent with.
      map.dispose();
    }
    ctx.setTransform(size[0] / WIDTH, 0, 0, size[1] / HEIGHT, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.beginPath();
    ctx.rect(EDGE, 0, WIDTH - 2 * EDGE, HEIGHT);
    ctx.clip();
    paint();
    ctx.restore();
    map.needsUpdate = true;
  }

  return {
    ctx,
    /**
     * Draws into the part of the view that holds the picture. It paints again
     * only for another source or look.
     */
    draw(
      renderer: THREE.WebGLRenderer,
      [, , width, height]: readonly number[],
      source: unknown,
      look: unknown,
      paint: () => void,
    ) {
      const ratio = renderer.getPixelRatio(),
        size = [
          Math.min(width * ratio, LARGEST_SCALE * WIDTH),
          Math.min(height * ratio, LARGEST_SCALE * HEIGHT),
        ].map((side) => Math.max(1, Math.round(side))),
        now = JSON.stringify([size, look]);
      if (drawn?.source !== source || drawn?.look !== now) {
        repaint(size, paint);
        drawn = { source, look: now };
      }
      const { autoClear } = renderer;
      renderer.autoClear = false;
      renderer.render(plane, lens);
      renderer.autoClear = autoClear;
    },
    close() {
      map.dispose();
      material.dispose();
      plane.geometry.dispose();
    },
  };
}
