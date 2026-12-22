import type { Asset, Part } from "../types.ts";
import * as THREE from "three";

const wrap = (mode: number) =>
  mode === 10497
    ? THREE.RepeatWrapping
    : mode === 33648
      ? THREE.MirroredRepeatWrapping
      : THREE.ClampToEdgeWrapping;
export const radians = (degrees: number) => (degrees * Math.PI) / 180;
export function createSceneTexture(
  part: Pick<Part, "wrap">,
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
export function createSceneMarker(row: Asset) {
  const trigger = row.kind === "trigger",
    sphere = row.kind === "sphere";
  const geometry = trigger
    ? new THREE.BoxGeometry(1, 1, 1)
    : sphere
      ? new THREE.SphereGeometry(1, 16, 10)
      : new THREE.ConeGeometry(24, 80, 8);
  const color = trigger ? 0x56bcfb : sphere ? 0xc997ff : 0xf6da7c;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lines = trigger
    ? new THREE.EdgesGeometry(geometry)
    : new THREE.WireframeGeometry(geometry);
  mesh.add(
    new THREE.LineSegments(
      lines,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }),
    ),
  );
  return mesh;
}
export function disposeSceneResources(scene: THREE.Object3D) {
  const disposed = new Set<{ dispose(): void }>();
  scene.traverse((object) => {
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
