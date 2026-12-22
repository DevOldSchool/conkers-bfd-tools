import type { Mesh, MeshEdit, Asset, Catalog } from "../types.ts";
import { requireThat } from "../catalog.ts";
import { digest } from "../pack/pack.ts";
const fits = (actual: number[], expected: number[], tolerance = 1e-4) =>
  actual.length === expected.length &&
  actual.every((value, i) => Math.abs(value - expected[i]) <= tolerance);
function check(
  condition: unknown,
  text: string,
  field = "glb",
): asserts condition {
  requireThat(condition, text, "INCOMPATIBLE", field);
}

// Inspect embedded buffers only. Do not fetch URIs or interpret untrusted
// scene hierarchies, textures, extensions or code from a dropped file.
function readGlb(bytes: Uint8Array) {
  check(
    bytes.length >= 28 && bytes.length <= 64 * 1024 * 1024,
    "Choose a GLB up to 64 MiB",
  );
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (offset: number) => data.getUint32(offset, true);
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
      !(doc.images || []).some((image) => image.uri) &&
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
    const descriptor = doc.accessors?.[index],
      view = doc.bufferViews?.[descriptor?.bufferView],
      componentFormat = formats[descriptor?.componentType];
    const componentCount = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[
      type
    ];
    check(
      view?.buffer === 0 &&
        descriptor.type === type &&
        componentFormat &&
        !descriptor.sparse &&
        !descriptor.normalized &&
        Number.isSafeInteger(descriptor.count) &&
        descriptor.count > 0 &&
        descriptor.count <= 2_000_000 &&
        (count == null || descriptor.count === count),
      "Unsupported accessor or changed element count",
    );
    const stride = view.byteStride ?? componentCount * componentFormat[0],
      base = view.byteOffset ?? 0,
      off = descriptor.byteOffset ?? 0;
    check(
      [stride, base, off, view.byteLength].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      ) &&
        stride >= componentCount * componentFormat[0] &&
        base + view.byteLength <= doc.buffers[0].byteLength &&
        off +
          stride * (descriptor.count - 1) +
          componentCount * componentFormat[0] <=
          view.byteLength,
      "Accessor exceeds the embedded buffer",
    );
    return (element: number) => {
      check(
        Number.isInteger(element) && element >= 0 && element < descriptor.count,
        "Index outside the vertex array",
      );
      const values = Array.from({ length: componentCount }, (_, j) =>
        data[componentFormat[1]](
          start + base + off + element * stride + j * componentFormat[0],
          true,
        ),
      );
      check(values.every(Number.isFinite), "Non-finite vertex or matrix");
      return values;
    };
  }
  return { doc, accessor };
}

export async function compareGlb(model: Mesh, bytes: Uint8Array) {
  const { doc, accessor } = readGlb(bytes);
  const mesh = doc.meshes?.[0],
    node = doc.nodes?.find((node) => node.mesh === 0);
  check(
    doc.meshes?.length === 1 &&
      node &&
      (mesh.name === model.id || node.name === model.id),
    "Select the GLB for " + model.id,
    "model",
  );
  const rig = doc.skins?.[node.skin],
    expected = model.joints.length;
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
  for (const [i, node] of doc.nodes.entries())
    for (const child of node.children || []) {
      check(!parents.has(child), "A joint has multiple parents", "joints");
      parents.set(child, i);
    }
  const unit = (node: GlbNode) =>
    !node.matrix &&
    fits(node.scale || [1, 1, 1], [1, 1, 1]) &&
    fits(node.rotation || [0, 0, 0, 1], [0, 0, 0, 1]);
  check(
    unit(node) &&
      fits(node.translation || [0, 0, 0], [0, 0, 0]) &&
      !parents.has(doc.nodes.indexOf(node)),
    "Apply object transforms and preserve native scale",
    "scale",
  );
  if (expected) {
    const inverse = accessor(rig.inverseBindMatrices, "MAT4", expected);
    model.joints.forEach(([parent, translation, point], i) => {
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
            ...point.map((value) => -value),
            1,
          ]),
        "Bind transform changed on " + name,
        "bind",
      );
    });
  }
  check(
    mesh.primitives?.length === model.parts.length,
    "Material part count changed",
    "materials",
  );
  const points: number[][] = [];
  for (const [part, meshPart] of model.parts.entries()) {
    const primitive = mesh.primitives[part],
      attributes = primitive.attributes,
      material = doc.materials?.[primitive.material];
    const field = "Part " + (part + 1);
    check(
      material?.name === field + " · " + meshPart.texture,
      "Material assignment changed on " + field,
      "materials",
    );
    check(
      (primitive.mode ?? 4) === 4 && !primitive.targets,
      "Use triangles without morph targets",
      field,
    );
    const count = meshPart.indices.length;
    const index = accessor(primitive.indices, "SCALAR", count),
      position = accessor(attributes.POSITION, "VEC3"),
      color = accessor(attributes.COLOR_0, "VEC3");
    const joints = expected && accessor(attributes.JOINTS_0, "VEC4"),
      weights = expected && accessor(attributes.WEIGHTS_0, "VEC4");
    const uv = meshPart.image && accessor(attributes.TEXCOORD_0, "VEC2");
    if (meshPart.image) {
      const source =
        doc.textures?.[material.pbrMetallicRoughness?.baseColorTexture?.index]
          ?.source;
      const name = doc.images?.[source]?.name;
      check(
        name === meshPart.image || name === "hd/" + meshPart.image,
        "Texture assignment changed on " + field,
        "materials",
      );
    }
    const visited = new Map<number, number[]>();
    for (let i = 0; i < count; i++) {
      const vertexIndex = index(i)[0],
        original = meshPart.indices[i],
        vertex = meshPart.vertices[original],
        xyz = position(vertexIndex);
      check(
        xyz.every((coordinate) => coordinate >= -32768 && coordinate <= 32767),
        "Position outside the native range",
        field,
      );
      check(
        fits(
          color(vertexIndex),
          vertex.slice(5, 8).map((channel) => channel / 255),
        ) &&
          (!uv || fits(uv(vertexIndex), vertex.slice(3, 5))),
        "Colour, UV or triangle order differs on " + field,
        field,
      );
      if (expected && joints && weights)
        check(
          fits(joints(vertexIndex), [vertex[8], 0, 0, 0]) &&
            fits(weights(vertexIndex), [1, 0, 0, 0]),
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
        if (!fits(xyz, vertex.slice(0, 3)))
          points.push([part, original, ...xyz]);
      }
    }
  }
  const clips = (doc.animations || []).map(
    (animation) => animation.extras?.source || animation.name,
  );
  for (const source of clips)
    check(
      typeof source === "string" &&
        model.clips.some(
          (clip) => source === clip || source.endsWith(" · " + clip),
        ),
      "Clip does not belong to this rig",
      "clips",
    );
  return {
    model: model.id,
    parts: model.parts.length,
    joints: expected,
    triangles: model.parts.reduce(
      (total, part) => total + part.indices.length / 3,
      0,
    ),
    clips: clips.length,
    changed: points.length,
    value: { kind: "mesh" as const, sha256: await digest(bytes), points },
  };
}

export function validateMesh(
  catalog: Catalog,
  asset: Asset,
  edit: import("../types.ts").Edit,
) {
  const sizes = catalog.data.items[asset.key].vertexCounts;
  check(
    edit?.kind === "mesh" &&
      Object.keys(edit).every((key) =>
        ["kind", "sha256", "points"].includes(key),
      ) &&
      /^[0-9a-f]{64}$/.test(edit.sha256) &&
      Array.isArray(edit.points) &&
      edit.points.length > 0 &&
      edit.points.length <= 100000,
    "Expected a compatible mesh edit",
  );
  const changed = new Set<string>();
  for (const row of edit.points) {
    check(Array.isArray(row) && row.length === 5, "Invalid position");
    const [part, vertex, ...xyz] = row;
    check(
      Number.isInteger(part) &&
        Number.isInteger(vertex) &&
        part >= 0 &&
        vertex >= 0 &&
        vertex < sizes?.[part] &&
        xyz.every(
          (coordinate) =>
            Number.isFinite(coordinate) &&
            coordinate >= -32768 &&
            coordinate <= 32767,
        ),
      "Vertex outside the selected model",
    );
    const id = part + "." + vertex;
    check(!changed.has(id), "Duplicate vertex");
    changed.add(id);
  }
}
const variants = new WeakMap<Mesh, { value: MeshEdit; model: Mesh }>();
export function meshVariant<T extends Mesh>(
  mesh: T,
  edit?: MeshEdit | null,
): T {
  if (!edit?.points?.length) return mesh;
  if (variants.get(mesh)?.value === edit) return variants.get(mesh)!.model as T;
  const parts = mesh.parts.slice();
  for (const [part, vertex, ...xyz] of edit.points) {
    if (parts[part] === mesh.parts[part])
      parts[part] = { ...parts[part], vertices: parts[part].vertices.slice() };
    parts[part].vertices[vertex] = [
      ...xyz,
      ...parts[part].vertices[vertex].slice(3),
    ];
  }
  const model = { ...mesh, parts };
  variants.set(mesh, { model, value: edit });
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
