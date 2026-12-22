import type { Asset } from "../types.ts";
// 151150BC, 1511515C and 151151FC use signed 8.8 degrees per VI.
// Two VI intervals pass per nominal US object update.
const spinAxes: Record<string, "x" | "y" | "z"> = {
  "0x151150BC": "z",
  "0x1511515C": "y",
  "0x151151FC": "x",
};
export function spin(
  row: Pick<Asset, "spinRate" | "callbacks">,
  object: {
    rotation: Partial<Record<"x" | "y" | "z", number>>;
    userData: Record<string, unknown>;
  },
) {
  const axis = spinAxes[row.callbacks?.[0]];
  if (!axis || !row.spinRate) return;
  return (tick: number) => {
    const base = (object.userData.baseRotation as Record<string, number>)[axis];
    object.rotation[axis] =
      base +
      (((tick * 2 * row.spinRate) % (360 * 256)) * Math.PI) / (180 * 256);
  };
}

// 15116110 selects a flat texture, or the first load when its ID is zero.
// 15195FF0 steps in 1/32 texels and writes quarter-texel tile origins.
// Studio already inverted V on import. Keep the offsets in original texels
// even when a higher resolution project texture replaces the material.
export function scrollTile(
  row: {
    tileScroll?: Partial<Asset["tileScroll"]>;
    tileOrbit?: Asset["tileOrbit"];
  },
  mesh: Pick<import("three").Mesh, "geometry" | "userData">,
  firstImage: string | null,
) {
  const speed = row.tileScroll,
    orbit = row.tileOrbit;
  const { image, texture, width, height } = mesh.userData;
  if (
    (!speed && !orbit) ||
    !image ||
    !width ||
    !height ||
    (speed &&
      (speed.texture ? speed.texture !== texture : image !== firstImage))
  )
    return;
  const geometry = (mesh.geometry = mesh.geometry.clone());
  const uv = geometry.attributes.uv,
    base = uv.array.slice();
  return (tick: number) => {
    let offsetU, offsetV;
    if (orbit) {
      // 1511D7BC adds offsets directly to signed 10.5 vertex UVs.
      const phase =
        ((Math.floor((tick * orbit.rate) / 8) & 255) * Math.PI) / 128;
      offsetU = Math.trunc(orbit.s * Math.sin(phase)) / (32 * width);
      offsetV = -Math.trunc(orbit.t * Math.cos(phase)) / (32 * height);
    } else {
      offsetU =
        -(Math.floor((tick * speed!.s!) / 4) % (8 * width)) / (4 * width);
      offsetV =
        (Math.floor((tick * speed!.t!) / 4) % (8 * height)) / (4 * height);
    }
    for (let i = 0; i < base.length; i += 2) {
      uv.array[i] = base[i] + offsetU;
      uv.array[i + 1] = base[i + 1] + offsetV;
    }
    uv.needsUpdate = true;
  };
}

export async function loadSequences<P, T>(
  rows: Asset[],
  templates: Map<string, import("three").Object3D>,
  texture: (id: string) => Promise<P>,
  textureMap: (part: { wrap: number[] }, picture: P) => T,
  maps: Map<string, T[]>,
  closed: () => boolean,
) {
  const sources = new Map<string, (P | null)[]>();
  for (const row of rows) {
    const sequence = row.textureSequence;
    if (!sequence) continue;
    const first = String(sequence.frames[0]).padStart(4, "0");
    for (const mesh of templates.get(row.model)?.children || []) {
      const { image, wrap } = mesh.userData;
      if (!image?.startsWith("us-rom-object-animation-" + first + "-"))
        continue;
      const key = first + ":" + wrap.join();
      if (!sources.has(first)) {
        const pictures = await Promise.all(
          sequence.frames.map((id) =>
            texture("flat-" + id + "-0.png").catch(() => null),
          ),
        );
        if (closed()) return;
        sources.set(first, pictures);
      }
      const pictures = sources.get(first)!;
      if (!pictures.every(Boolean)) continue;
      if (!maps.has(key))
        maps.set(
          key,
          pictures.map((picture) => textureMap({ wrap }, picture!)),
        );
      mesh.userData.sequenceKey = key;
    }
  }
}
