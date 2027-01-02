import type { Asset, Part } from "../types.ts";
import * as THREE from "three";
import { triggerGeometry } from "./volumes.ts";

export const REPEAT = 10497;
const wrap = (mode: number) =>
  mode === REPEAT
    ? THREE.RepeatWrapping
    : mode === 33648
      ? THREE.MirroredRepeatWrapping
      : THREE.ClampToEdgeWrapping;
export const radians = (degrees: number) => (degrees * Math.PI) / 180;
export function createSceneTexture(
  part: Pick<Part, "wrap"> & { isSmooth?: boolean },
  image: Part["original"],
) {
  if (!image) return null;
  const map = new THREE.DataTexture(
    new Uint8Array(
      image.data.buffer,
      image.data.byteOffset,
      image.data.byteLength,
    ),
    image.w,
    image.h,
  );
  map.wrapS = wrap(part.wrap[0]);
  map.wrapT = wrap(part.wrap[1]);
  if (part.isSmooth) map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
export function createPartMesh(part: Part, alpha?: number[] | null) {
  const geometry = new THREE.BufferGeometry();
  // Alpha is stored per face corner. Expand only blended parts to preserve
  // the native order even if cached vertices share position and UV.
  const vertices = alpha
    ? part.indices.map((i) => part.vertices[i])
    : part.vertices;
  for (const [name, off, itemSize] of [
    ["position", 0, 3],
    ["uv", 3, 2],
    ["color", 5, alpha ? 4 : 3],
  ] as const) {
    const values = new Float32Array(vertices.length * itemSize);
    vertices.forEach((vertex, i) => {
      for (let j = 0; j < itemSize; j++)
        values[i * itemSize + j] =
          (j === 3 ? alpha![i] : vertex[j + off]) / (off === 5 ? 255 : 1);
    });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  if (!alpha) geometry.setIndex(part.indices);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: createSceneTexture(part, part.original),
      vertexColors: true,
      alphaTest: alpha ? 0 : 0.5,
      transparent: !!alpha,
      depthWrite: !alpha,
      forceSinglePass: !!alpha,
      side: THREE.DoubleSide,
    }),
  );
}
// One circle around each axis, since a full sphere mesh hides what is inside it.
function sphereRings() {
  const segments = 48,
    points: THREE.Vector3[] = [];
  const add = (axis: number, step: number) => {
    const angle = (step / segments) * Math.PI * 2,
      point = [0, 0, 0];
    point[(axis + 1) % 3] = Math.cos(angle);
    point[(axis + 2) % 3] = Math.sin(angle);
    points.push(new THREE.Vector3(...point));
  };
  for (let axis = 0; axis < 3; axis++)
    for (let step = 0; step < segments; step++) {
      add(axis, step);
      add(axis, step + 1);
    }
  return new THREE.BufferGeometry().setFromPoints(points);
}
export function createSceneMarker(row: Asset) {
  const trigger = row.kind === "trigger",
    sphere = row.kind === "sphere";
  const geometry = trigger
    ? triggerGeometry(row.shape)
    : sphere
      ? new THREE.SphereGeometry(1, 16, 10)
      : new THREE.ConeGeometry(24, 80, 8);
  // These positions are at a character's feet, so stand the cone on them.
  if (row.kind === "spawn" || row.kind === "character")
    geometry.translate(0, 40, 0);
  const color = trigger ? 0x56bcfb : sphere ? 0xc997ff : 0xf6da7c;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      // Triggers are filled only while selected, so theirs can be stronger.
      opacity: trigger ? 0.18 : 0.09,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lines = trigger
    ? geometry instanceof THREE.SphereGeometry
      ? sphereRings()
      : new THREE.EdgesGeometry(geometry)
    : new THREE.WireframeGeometry(geometry);
  mesh.add(
    new THREE.LineSegments(
      lines,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }),
    ),
  );
  return mesh;
}
// Triggers enclose most of a scene, so a click selects one only on its outline.
// Returns the distance along the ray to the nearest edge under the pointer.
export function outlineDistance(
  ray: THREE.Ray,
  marker: THREE.Object3D,
  /** Largest miss that still counts, as a fraction of the distance. */
  tolerance: number,
) {
  let nearest = Infinity;
  const start = new THREE.Vector3(),
    end = new THREE.Vector3(),
    point = new THREE.Vector3();
  for (const lines of marker.children) {
    if (!(lines instanceof THREE.LineSegments)) continue;
    const vertices = lines.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i += 2) {
      start.fromBufferAttribute(vertices, i).applyMatrix4(lines.matrixWorld);
      end.fromBufferAttribute(vertices, i + 1).applyMatrix4(lines.matrixWorld);
      const miss = Math.sqrt(
        ray.distanceSqToSegment(start, end, undefined, point),
      );
      const distance = point.distanceTo(ray.origin);
      if (miss <= distance * tolerance) nearest = Math.min(nearest, distance);
    }
  }
  return nearest;
}
export function disposeSceneResources(scene: THREE.Object3D) {
  const disposed = new Set<{ dispose(): void }>();
  scene.traverse((object) => {
    if (object instanceof THREE.Sprite) {
      // Every sprite shares one geometry, so only its picture is its own.
      object.material.map?.dispose();
      object.material.dispose();
      return;
    }
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
    const materials: THREE.Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const resource of [
      object.geometry,
      ...materials.flatMap<THREE.Material | THREE.Texture | null>((material) =>
        material instanceof THREE.MeshBasicMaterial
          ? [material.map, material]
          : [material],
      ),
    ])
      if (resource && !disposed.has(resource)) {
        resource.dispose();
        disposed.add(resource);
      }
  });
}
