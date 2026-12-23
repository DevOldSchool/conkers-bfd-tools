import { encode } from "fast-png";
import { requireThat } from "../catalog.ts";
import { pixels, replacement } from "../pack/pack.ts";
import {
  adjustPixels,
  enlarge,
  intersect,
  maxEditSize,
  wholeImage,
  type Adjustments,
  type PixelImage,
  type Rect,
} from "./pixelEdits.ts";

type Texture = Parameters<typeof replacement>[0];

export const editScales = [1, 2, 4] as const;

/** Decodes a layer for editing, enlarged by a whole number. */
export function editableImage(bytes: Uint8Array, scale: number): PixelImage {
  const { width, height, data } = pixels(bytes);
  requireThat(
    Math.max(width, height) * scale <= maxEditSize,
    `This image is ${width} × ${height}. Edit it at up to ${maxEditSize} pixels per side.`,
    "OUT_OF_RANGE",
  );
  return enlarge(
    { width, height, data: new Uint8ClampedArray(data.buffer) },
    scale,
  );
}

/** Turns edited pixels into a project override with the usual checks. */
export function encodeReplacement(
  texture: Texture,
  image: PixelImage,
  hashes: string[],
) {
  const png = encode({ ...image, channels: 4, depth: 8 });
  return replacement(texture, png, "preview", hashes);
}

export async function adjustedReplacement(
  texture: Texture,
  bytes: Uint8Array,
  {
    settings,
    hashes,
    scale = 1,
    region,
  }: {
    settings: Adjustments;
    hashes: string[];
    scale?: number;
    region?: Rect;
  },
) {
  const image = editableImage(bytes, scale);
  const area = region ? intersect(wholeImage(image), region) : undefined;
  requireThat(
    area !== null,
    `The region is outside this ${image.width} × ${image.height} image`,
    "OUT_OF_RANGE",
    "region",
  );
  adjustPixels(image, settings, area);
  return encodeReplacement(texture, image, hashes);
}
