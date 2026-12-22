import { motionInfo } from "./animationNames.ts";
import { zipSync, strToU8 } from "fflate";
type Part = {
  vertices: number[][];
  indices: number[];
  image: string;
  wrap: number[];
  texture: number;
  hd?: unknown;
};
type Model = {
  id: string;
  parts: Part[];
  joints: [number, number[], number[]][];
  clips: string[];
  blenderNames?: boolean;
  reviewedNames?: (string | undefined)[];
};
type Clip = { n: number; tracks: [number, string, number[], number[][]][] };
type Read = (key: string) => Promise<ArrayBuffer> | Uint8Array;
type Row = Record<string, unknown>;
const align = (byteLength: number) => (byteLength + 3) & ~3;
export async function pngZip(
  model: Model,
  read: Read,
  selected: Record<string, string> = {},
) {
  const files: Record<string, Uint8Array> = {};
  const parts = [];
  for (const [i, part] of model.parts.entries()) {
    if (!part.image) continue;
    const image = part.image;
    if (!/^[\w.-]+\.png$/i.test(image))
      throw Error("Unexpected texture filename");
    files["original/" + image] ??= new Uint8Array(await read(image));
    if (part.hd)
      files["hd/" + image] ??= new Uint8Array(await read("hd/" + image));
    parts.push({
      part: i + 1,
      texture: part.texture,
      image,
      hd: !!part.hd,
      rt64: selected[image],
    });
  }
  files["materials.json"] = strToU8(
    JSON.stringify(
      { model: model.id, orientation: "preview UVs", parts },
      null,
      2,
    ),
  );
  return zipSync(files, { level: 0 });
}

// Write glTF directly from the bind mesh. Viewport transforms and inspection
// shaders must not be baked into the skeleton or the texture images.
export async function glb(
  model: Model,
  clips: Clip | Clip[] | AsyncIterable<Clip> | null,
  hd: boolean,
  read: Read,
) {
  const views: Row[] = [],
    accessors: Row[] = [],
    images: Row[] = [],
    samplers: Row[] = [],
    textures: Row[] = [],
    materials: Row[] = [],
    primitives: Row[] = [],
    nodes: Row[] = [];
  const chunks: Uint8Array[] = [];
  let length = 0;
  function view(bytes: Uint8Array) {
    const index =
      views.push({
        buffer: 0,
        byteOffset: length,
        byteLength: bytes.byteLength,
      }) - 1;
    chunks.push(bytes);
    length += align(bytes.byteLength);
    return index;
  }
  function accessor(
    values: number[],
    type: string,
    componentType = 5126,
    bounds = false,
  ) {
    const width: Record<string, number> = {
      SCALAR: 1,
      VEC2: 2,
      VEC3: 3,
      VEC4: 4,
      MAT4: 16,
    };
    const componentCount = width[type];
    const typed =
      componentType === 5126
        ? new Float32Array(values)
        : componentType === 5123
          ? new Uint16Array(values)
          : new Uint32Array(values);
    const item: Row = {
      bufferView: view(new Uint8Array(typed.buffer)),
      type,
      componentType,
      count: values.length / componentCount,
    };
    if (bounds) {
      const min = Array(componentCount).fill(Infinity),
        max = Array(componentCount).fill(-Infinity);
      typed.forEach((value, i) => {
        min[i % componentCount] = Math.min(min[i % componentCount], value);
        max[i % componentCount] = Math.max(max[i % componentCount], value);
      });
      Object.assign(item, { min, max });
    }
    return accessors.push(item) - 1;
  }
  const cached = new Map<string, number>();
  const skinned = model.joints.length > 0;
  for (const [i, part] of model.parts.entries()) {
    // Blender discards a second polygon sharing the same vertex indices.
    // Give repeated faces independent corners without changing the source.
    const vertices = part.vertices.slice(),
      indices = part.indices.slice();
    const seen = new Set<string>();
    for (let corner = 0; corner < indices.length; corner += 3) {
      const key = indices
        .slice(corner, corner + 3)
        .sort((a, b) => a - b)
        .join(",");
      if (seen.has(key)) {
        for (let j = 0; j < 3; j++)
          indices[corner + j] =
            vertices.push(vertices[indices[corner + j]]) - 1;
      }
      seen.add(key);
    }
    const attributes: Record<string, number> = {
      POSITION: accessor(
        vertices.flatMap((vertex) => vertex.slice(0, 3)),
        "VEC3",
        5126,
        true,
      ),
      COLOR_0: accessor(
        vertices.flatMap((vertex) =>
          vertex.slice(5, 8).map((channel) => channel / 255),
        ),
        "VEC3",
      ),
    };
    if (skinned) {
      attributes.JOINTS_0 = accessor(
        vertices.flatMap((vertex) => [vertex[8], 0, 0, 0]),
        "VEC4",
        5123,
      );
      attributes.WEIGHTS_0 = accessor(
        vertices.flatMap(() => [1, 0, 0, 0]),
        "VEC4",
      );
    }
    const pbr: Row = { metallicFactor: 0, roughnessFactor: 1 };
    if (part.image) {
      attributes.TEXCOORD_0 = accessor(
        vertices.flatMap((vertex) => vertex.slice(3, 5)),
        "VEC2",
      );
      const key = (hd && part.hd ? "hd/" : "") + part.image;
      let source = cached.get(key);
      if (source === undefined) {
        source =
          images.push({
            name: key,
            bufferView: view(new Uint8Array(await read(key))),
            mimeType: "image/png",
          }) - 1;
        cached.set(key, source);
      }
      const sampler =
        samplers.push({
          wrapS: part.wrap[0],
          wrapT: part.wrap[1],
          minFilter: 9728,
          magFilter: 9728,
        }) - 1;
      pbr.baseColorTexture = { index: textures.push({ source, sampler }) - 1 };
    }
    const material =
      materials.push({
        name: "Part " + (i + 1) + " · " + part.texture,
        pbrMetallicRoughness: pbr,
        doubleSided: true,
        alphaMode: "MASK",
        alphaCutoff: 0.5,
      }) - 1;
    primitives.push({
      attributes,
      material,
      indices: accessor(
        indices,
        "SCALAR",
        vertices.length < 65536 ? 5123 : 5125,
      ),
    });
  }
  const roots: number[] = [];
  const doc: Row = {
    asset: { version: "2.0", generator: "Conker Studio" },
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes,
    meshes: [{ name: model.id, primitives }],
    materials,
    accessors,
    bufferViews: views,
  };
  if (images.length) Object.assign(doc, { images, samplers, textures });
  if (skinned) {
    const matrices: number[] = [];
    model.joints.forEach(([parent, translation, [x, y, z]], i) => {
      nodes.push({ name: "Joint_" + String(i).padStart(3, "0"), translation });
      if (parent < 0) roots.push(i);
      else ((nodes[parent].children ??= []) as number[]).push(i);
      matrices.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1);
    });
    doc.skins = [
      {
        joints: model.joints.map((_, i) => i),
        inverseBindMatrices: accessor(matrices, "MAT4"),
      },
    ];
    const animations: Row[] = [];
    const timelines = new Map<string, number>();
    function timeline(times: number[]) {
      const key = times.join(",");
      let id = timelines.get(key);
      if (id === undefined) {
        id = accessor(times, "SCALAR", 5126, true);
        timelines.set(key, id);
      }
      return id;
    }
    const selected = clips === null ? [] : "tracks" in clips ? [clips] : clips;
    for await (const clip of selected) {
      if (!clip.tracks.length)
        throw Error("Missing animation tracks for " + model.clips[clip.n]);
      const channels: Row[] = [],
        animSamplers: Row[] = [];
      for (const [node, path, times, values] of clip.tracks) {
        const rotation = path === "rotation";
        const data = rotation
          ? values.map((quaternion) => {
              const magnitude = Math.hypot(...quaternion);
              return magnitude
                ? quaternion.map((component) => component / magnitude)
                : [0, 0, 0, 1];
            })
          : values;
        const sampler =
          animSamplers.push({
            input: timeline(times),
            output: accessor(data.flat(), rotation ? "VEC4" : "VEC3"),
            interpolation: "LINEAR",
          }) - 1;
        channels.push({ sampler, target: { node, path } });
      }
      const source = model.clips[clip.n];
      const info = motionInfo(model.id, source);
      const reviewed = model.reviewedNames?.[clip.n];
      const label = reviewed || info?.name;
      const confidence = reviewed ? "Reviewed" : info?.confidence;
      // Blender action names have a 63-byte UTF-8 limit. Keep the unique
      // route and pair intact even when a descriptive name must be shortened.
      const fullName = label
        ? label +
          (confidence === "Inferred" ? " (inferred)" : "") +
          " · " +
          source
        : source;
      let name = fullName;
      if (model.blenderNames && label && strToU8(fullName).length > 63) {
        const suffix =
          (confidence === "Inferred" ? " (?)" : "") + " · " + source;
        let short = "";
        for (const letter of label) {
          if (strToU8(short + letter + suffix).length > 63) break;
          short += letter;
        }
        name = short.trimEnd() + suffix;
      }
      animations.push({
        name,
        ...(label && {
          extras: {
            source,
            label,
            confidence,
            group: info?.group,
            ...(!reviewed &&
              info && { detail: info.detail, evidence: info.evidence }),
          },
        }),
        channels,
        samplers: animSamplers,
      });
    }
    if (animations.length) doc.animations = animations;
  }
  roots.push(
    nodes.push({ name: model.id, mesh: 0, ...(skinned ? { skin: 0 } : {}) }) -
      1,
  );
  doc.buffers = [{ byteLength: length }];
  const json = strToU8(JSON.stringify(doc)),
    size = align(json.length);
  const out = new Uint8Array(28 + size + length),
    header = new DataView(out.buffer);
  const u32 = (offset: number, value: number) =>
    header.setUint32(offset, value, true);
  u32(0, 0x46546c67);
  u32(4, 2);
  u32(8, out.length);
  u32(12, size);
  u32(16, 0x4e4f534a);
  out.fill(32, 20, 20 + size);
  out.set(json, 20);
  u32(20 + size, length);
  u32(24 + size, 0x004e4942);
  let offset = 28 + size;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += align(chunk.length);
  }
  return out;
}
