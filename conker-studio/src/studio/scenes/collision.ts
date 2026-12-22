import * as THREE from "three";
import type { Asset, Part } from "../types.ts";

// US callbacks test strict XZ distance and overlap with the actor's
// vertical span. Neither test multiplies the radius by placement scale.
export function pickupRadius(row: Pick<Asset, "kind" | "callbacks">) {
  if (row.kind !== "placement") {
    return null;
  }
  switch (row.callbacks?.[0]) {
    case "0x15119FC0":
      return 80;
    case "0x1511DF6C":
      // 15082A44 initializes actor scale to 64/64. An active modifier
      // at +0x84 multiplies this by D_800A3304 (1.4).
      return 100;
    default:
      return null;
  }
}

// 1511DF6C saves the stored X scale, then grows all three axes to it.
export const placementScale = (row: Pick<Asset, "callbacks" | "scale">) =>
  row.callbacks?.[0] === "0x1511DF6C"
    ? [row.scale[0], row.scale[0], row.scale[0]]
    : row.scale;
// Turn a dragged scale back into a stored one. Where the game uses only X, any
// handle resizes the whole model.
export function draggedScale(
  row: Pick<Asset, "callbacks" | "scale">,
  scale: number[],
) {
  const before = placementScale(row);
  if (before === row.scale) return scale;
  const size = scale.find((value, axis) => value !== before[axis]) ?? before[0];
  return [size, size, size];
}

export function pickupVolume(radius: number) {
  const geometry = new THREE.CylinderGeometry(radius, radius, radius * 2, 32);
  const color = 0x42ffab;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      opacity: 0.14,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 10),
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    ),
  );
  return mesh;
}

// 15001460 reads TRI1/2/4 from the first list. The US bank 03/04
// layouts cover that single list. Include transparent faces and hidden
// placements, independent of the renderer's draw and material filters.
export function collisionSurface(parts: Part[]) {
  const positions = new Float32Array(
    parts.reduce((total, part) => total + part.indices.length * 3, 0),
  );
  let offset = 0;
  for (const part of parts) {
    for (const index of part.indices) {
      const [x, y, z] = part.vertices[index];
      positions[offset++] = x;
      positions[offset++] = y;
      positions[offset++] = z;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: 0xffbb42,
      wireframe: true,
      depthWrite: false,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
    }),
  );
}
