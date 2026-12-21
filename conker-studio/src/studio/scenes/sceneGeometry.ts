import type { Asset, Part } from "../types.ts";
import * as T from "three";

const wrap = (n: number) =>
  n === 10497
    ? T.RepeatWrapping
    : n === 33648
      ? T.MirroredRepeatWrapping
      : T.ClampToEdgeWrapping;
export const radians = (n: number) => (n * Math.PI) / 180;
export function createSceneTexture(
  p: Pick<Part, "wrap">,
  pic: Part["original"],
) {
  if (!pic) return null;
  const map = new T.DataTexture(
    new Uint8Array(pic.data.buffer, pic.data.byteOffset, pic.data.byteLength),
    pic.w,
    pic.h,
  );
  map.wrapS = wrap(p.wrap[0]);
  map.wrapT = wrap(p.wrap[1]);
  map.needsUpdate = true;
  return map;
}
export function createPartMesh(p: Part, alpha?: number[] | null) {
  const g = new T.BufferGeometry();
  // Alpha is stored per face corner. Expand only blended parts to preserve
  // the native order even if cached vertices share position and UV.
  const vertices = alpha ? p.indices.map((i) => p.vertices[i]) : p.vertices;
  for (const [name, off, n] of [
    ["position", 0, 3],
    ["uv", 3, 2],
    ["color", 5, alpha ? 4 : 3],
  ] as const) {
    const vals = new Float32Array(vertices.length * n);
    vertices.forEach((v, i) => {
      for (let j = 0; j < n; j++)
        vals[i * n + j] =
          (j === 3 ? alpha![i] : v[j + off]) / (off === 5 ? 255 : 1);
    });
    g.setAttribute(name, new T.BufferAttribute(vals, n));
  }
  if (!alpha) g.setIndex(p.indices);
  return new T.Mesh(
    g,
    new T.MeshBasicMaterial({
      map: createSceneTexture(p, p.original),
      vertexColors: true,
      alphaTest: alpha ? 0 : 0.5,
      transparent: !!alpha,
      depthWrite: !alpha,
      forceSinglePass: !!alpha,
      side: T.DoubleSide,
    }),
  );
}
export function createSceneMarker(r: Asset) {
  const trigger = r.kind === "trigger",
    sphere = r.kind === "sphere";
  const geometry = trigger
    ? new T.BoxGeometry(1, 1, 1)
    : sphere
      ? new T.SphereGeometry(1, 16, 10)
      : new T.ConeGeometry(24, 80, 8);
  const color = trigger ? 0x56bcfb : sphere ? 0xc997ff : 0xf6da7c;
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  const lines = trigger
    ? new T.EdgesGeometry(geometry)
    : new T.WireframeGeometry(geometry);
  mesh.add(
    new T.LineSegments(
      lines,
      new T.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }),
    ),
  );
  return mesh;
}
export function disposeSceneResources(scene: T.Object3D) {
  const disposed = new Set<{ dispose(): void }>();
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh || o instanceof T.Line)) return;
    const materials: T.Material[] = Array.isArray(o.material)
      ? o.material
      : [o.material];
    for (const x of [
      o.geometry,
      ...materials.flatMap<T.Material | T.Texture | null>((m) =>
        m instanceof T.MeshBasicMaterial ? [m.map, m] : [m],
      ),
    ])
      if (x && !disposed.has(x)) {
        x.dispose();
        disposed.add(x);
      }
  });
}
