import * as THREE from "three";
import type { Fade } from "./cutsceneFades.ts";

/** Draws a fade over the picture of a cutscene, as the last thing in it. */
export function createFadeOverlay() {
  const material = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  plane.frustumCulled = false;
  return {
    /** Covers the part of the view that is set. */
    draw(renderer: THREE.WebGLRenderer, fade: Fade | null) {
      if (!fade) return;
      const [red, green, blue] = fade.color,
        { autoClear } = renderer;
      material.color.setRGB(red / 255, green / 255, blue / 255);
      material.opacity = fade.opacity;
      renderer.autoClear = false;
      renderer.render(plane, lens);
      renderer.autoClear = autoClear;
    },
    close() {
      material.dispose();
      plane.geometry.dispose();
    },
  };
}
