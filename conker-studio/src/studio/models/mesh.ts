import type { Mesh, MeshEdit, Asset, Catalog } from "../types.ts";
import { requireThat } from "../catalog.ts";
import { digest } from "../pack/pack.ts";
const fits = (a: number[], b: number[], t = 1e-4) =>
  a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= t);
function check(ok: unknown, text: string, field = "glb"): asserts ok {
  requireThat(ok, text, "INCOMPATIBLE", field);
}

// Inspect embedded buffers only. Do not fetch URIs or interpret untrusted
// scene hierarchies, textures, extensions or code from a dropped file.
function readGlb(bytes: Uint8Array) {
  check(
    bytes.length >= 28 && bytes.length <= 64 * 1024 * 1024,
    "Choose a GLB up to 64 MiB",
  );
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (i: number) => v.getUint32(i, true);
  check(
    u32(0) === 0x46546c67 &&
      u32(4) === 2 &&
      u32(8) === bytes.length &&
      u32(16) === 0x4e4f534a,
    "Expected a binary glTF 2.0 file",
  );
  const length = u32(12),
    start = 28 + length;
  check(
    length % 4 === 0 &&
      start <= bytes.length &&
      u32(start - 4) === 0x004e4942 &&
      start + u32(start - 8) === bytes.length,
    "Missing or damaged binary chunk",
  );
  const doc: Glb = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, start - 8)),
  );
  check(
    doc.asset?.version === "2.0" &&
      doc.buffers?.length === 1 &&
      !doc.buffers[0].uri &&
      doc.buffers[0].byteLength <= bytes.length - start &&
      !(doc.images || []).some((x) => x.uri) &&
      !doc.extensionsRequired?.length,
    "External resources and required extensions are unsupported",
  );
  const formats: Record<
    number,
    [number, "getUint8" | "getUint16" | "getUint32" | "getFloat32"]
  > = {
    5121: [1, "getUint8"],
    5123: [2, "getUint16"],
    5125: [4, "getUint32"],
    5126: [4, "getFloat32"],
  };
  function accessor(
    index: number,
    type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4",
    count?: number,
  ) {
    const a = doc.accessors?.[index],
      view = doc.bufferViews?.[a?.bufferView],
      fmt = formats[a?.componentType];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    check(
      view?.buffer === 0 &&
        a.type === type &&
        fmt &&
        !a.sparse &&
        !a.normalized &&
        Number.isSafeInteger(a.count) &&
        a.count > 0 &&
        a.count <= 2_000_000 &&
        (count == null || a.count === count),
      "Unsupported accessor or changed element count",
    );
    const stride = view.byteStride ?? n * fmt[0],
      base = view.byteOffset ?? 0,
      off = a.byteOffset ?? 0;
    check(
      [stride, base, off, view.byteLength].every(
        (x) => Number.isSafeInteger(x) && x >= 0,
      ) &&
        stride >= n * fmt[0] &&
        base + view.byteLength <= doc.buffers[0].byteLength &&
        off + stride * (a.count - 1) + n * fmt[0] <= view.byteLength,
      "Accessor exceeds the embedded buffer",
    );
    return (i: number) => {
      check(
        Number.isInteger(i) && i >= 0 && i < a.count,
        "Index outside the vertex array",
      );
      const values = Array.from({ length: n }, (_, j) =>
        v[fmt[1]](start + base + off + i * stride + j * fmt[0], true),
      );
      check(values.every(Number.isFinite), "Non-finite vertex or matrix");
      return values;
    };
  }
  return { doc, accessor };
}

export async function compareGlb(m: Mesh, bytes: Uint8Array) {
  const { doc, accessor } = readGlb(bytes);
  const mesh = doc.meshes?.[0],
    node = doc.nodes?.find((n) => n.mesh === 0);
  check(
    doc.meshes?.length === 1 &&
      node &&
      (mesh.name === m.id || node.name === m.id),
    "Select the GLB for " + m.id,
    "model",
  );
  const rig = doc.skins?.[node.skin],
    expected = m.joints.length;
  check(
    (rig?.joints?.length || 0) === expected,
    "Joint count mismatch. Expected " +
      expected +
      ", found " +
      (rig?.joints?.length || 0) +
      ".",
    "joints",
  );
  const parents = new Map<number, number>();
  for (const [i, n] of doc.nodes.entries())
    for (const child of n.children || []) {
      check(!parents.has(child), "A joint has multiple parents", "joints");
      parents.set(child, i);
    }
  const unit = (n: GlbNode) =>
    !n.matrix &&
    fits(n.scale || [1, 1, 1], [1, 1, 1]) &&
    fits(n.rotation || [0, 0, 0, 1], [0, 0, 0, 1]);
  check(
    unit(node) &&
      fits(node.translation || [0, 0, 0], [0, 0, 0]) &&
      !parents.has(doc.nodes.indexOf(node)),
    "Apply object transforms and preserve native scale",
    "scale",
  );
  if (expected) {
    const inverse = accessor(rig.inverseBindMatrices, "MAT4", expected);
    m.joints.forEach(([parent, translation, point], i) => {
      const name = "Joint_" + String(i).padStart(3, "0"),
        id = rig.joints[i],
        joint = doc.nodes[id];
      check(joint?.name === name, "Missing or reordered " + name, "joints");
      check(
        parents.get(id) === (parent < 0 ? undefined : rig.joints[parent]),
        "Parent changed on " + name,
        "joints",
      );
      check(
        unit(joint) &&
          fits(joint.translation || [0, 0, 0], translation) &&
          fits(inverse(i), [
            1,
            0,
            0,
            0,
            0,
            1,
            0,
            0,
            0,
            0,
            1,
            0,
            ...point.map((n) => -n),
            1,
          ]),
        "Bind transform changed on " + name,
        "bind",
      );
    });
  }
  check(
    mesh.primitives?.length === m.parts.length,
    "Material part count changed",
    "materials",
  );
  const points: number[][] = [];
  for (const [part, p] of m.parts.entries()) {
    const g = mesh.primitives[part],
      a = g.attributes,
      mat = doc.materials?.[g.material];
    const field = "Part " + (part + 1);
    check(
      mat?.name === field + " · " + p.texture,
      "Material assignment changed on " + field,
      "materials",
    );
    check(
      (g.mode ?? 4) === 4 && !g.targets,
      "Use triangles without morph targets",
      field,
    );
    const count = p.indices.length;
    const index = accessor(g.indices, "SCALAR", count),
      position = accessor(a.POSITION, "VEC3"),
      color = accessor(a.COLOR_0, "VEC3");
    const joints = expected && accessor(a.JOINTS_0, "VEC4"),
      weights = expected && accessor(a.WEIGHTS_0, "VEC4");
    const uv = p.image && accessor(a.TEXCOORD_0, "VEC2");
    if (p.image) {
      const source =
        doc.textures?.[mat.pbrMetallicRoughness?.baseColorTexture?.index]
          ?.source;
      const name = doc.images?.[source]?.name;
      check(
        name === p.image || name === "hd/" + p.image,
        "Texture assignment changed on " + field,
        "materials",
      );
    }
    const visited = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const idx = index(i)[0],
        original = p.indices[i],
        v = p.vertices[original],
        xyz = position(idx);
      check(
        xyz.every((n) => n >= -32768 && n <= 32767),
        "Position outside the native range",
        field,
      );
      check(
        fits(
          color(idx),
          v.slice(5, 8).map((c) => c / 255),
        ) &&
          (!uv || fits(uv(idx), v.slice(3, 5))),
        "Colour, UV or triangle order differs on " + field,
        field,
      );
      if (expected && joints && weights)
        check(
          fits(joints(idx), [v[8], 0, 0, 0]) &&
            fits(weights(idx), [1, 0, 0, 0]),
          "Joint binding changed on " + field,
          "weights",
        );
      if (visited.has(original))
        check(
          fits(xyz, visited.get(original)!),
          "A shared vertex was split on " + field,
          field,
        );
      else {
        visited.set(original, xyz);
        if (!fits(xyz, v.slice(0, 3))) points.push([part, original, ...xyz]);
      }
    }
  }
  const clips = (doc.animations || []).map((a) => a.extras?.source || a.name);
  for (const source of clips)
    check(
      typeof source === "string" &&
        m.clips.some((k) => source === k || source.endsWith(" · " + k)),
      "Clip does not belong to this rig",
      "clips",
    );
  return {
    model: m.id,
    parts: m.parts.length,
    joints: expected,
    triangles: m.parts.reduce((n, p) => n + p.indices.length / 3, 0),
    clips: clips.length,
    changed: points.length,
    value: { kind: "mesh" as const, sha256: await digest(bytes), points },
  };
}

export function validateMesh(
  cat: Catalog,
  r: Asset,
  v: import("../types.ts").Edit,
) {
  const sizes = cat.data.items[r.key].vertexCounts;
  check(
    v?.kind === "mesh" &&
      Object.keys(v).every((k) => ["kind", "sha256", "points"].includes(k)) &&
      /^[0-9a-f]{64}$/.test(v.sha256) &&
      Array.isArray(v.points) &&
      v.points.length > 0 &&
      v.points.length <= 100000,
    "Expected a compatible mesh edit",
  );
  const changed = new Set<string>();
  for (const row of v.points) {
    check(Array.isArray(row) && row.length === 5, "Invalid position");
    const [p, i, ...xyz] = row;
    check(
      Number.isInteger(p) &&
        Number.isInteger(i) &&
        p >= 0 &&
        i >= 0 &&
        i < sizes?.[p] &&
        xyz.every((n) => Number.isFinite(n) && n >= -32768 && n <= 32767),
      "Vertex outside the selected model",
    );
    const id = p + "." + i;
    check(!changed.has(id), "Duplicate vertex");
    changed.add(id);
  }
}
const variants = new WeakMap<Mesh, { value: MeshEdit; model: Mesh }>();
export function meshVariant<T extends Mesh>(m: T, v?: MeshEdit | null): T {
  if (!v?.points?.length) return m;
  if (variants.get(m)?.value === v) return variants.get(m)!.model as T;
  const parts = m.parts.slice();
  for (const [p, i, ...xyz] of v.points) {
    if (parts[p] === m.parts[p])
      parts[p] = { ...parts[p], vertices: parts[p].vertices.slice() };
    parts[p].vertices[i] = [...xyz, ...parts[p].vertices[i].slice(3)];
  }
  const model = { ...m, parts };
  variants.set(m, { model, value: v });
  return model;
}
interface GlbNode {
  mesh: number;
  skin: number;
  name: string;
  children?: number[];
  matrix?: number[];
  scale?: number[];
  rotation?: number[];
  translation?: number[];
}
interface Glb {
  asset: { version: string };
  buffers: { uri?: string; byteLength: number }[];
  images: { uri?: string; name: string }[];
  extensionsRequired?: string[];
  accessors: {
    bufferView: number;
    componentType: number;
    type: string;
    sparse?: object;
    normalized?: boolean;
    count: number;
    byteOffset?: number;
  }[];
  bufferViews: {
    buffer: number;
    byteStride?: number;
    byteOffset?: number;
    byteLength: number;
  }[];
  meshes: {
    name: string;
    primitives: {
      attributes: Record<string, number>;
      indices: number;
      material: number;
      mode?: number;
      targets?: object[];
    }[];
  }[];
  nodes: GlbNode[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  materials: {
    name: string;
    pbrMetallicRoughness: { baseColorTexture: { index: number } };
  }[];
  textures: { source: number }[];
  animations: { name: string; extras?: { source?: string } }[];
}
