import { encode } from "fast-png";
import { requireThat } from "../catalog.ts";
import { pixels } from "../pack/pack.ts";
import { maxEditSize, type PixelImage } from "./pixelEdits.ts";

/** Puts pixels on the system clipboard. Call it directly from a user action. */
export async function writeClipboardImage(image: PixelImage) {
  const png = encode({ ...image, channels: 4, depth: 8 });
  await navigator.clipboard.write([
    new ClipboardItem({
      "image/png": new Blob([png as Uint8Array<ArrayBuffer>], {
        type: "image/png",
      }),
    }),
  ]);
}

export const pastedImage = (event: ClipboardEvent) =>
  [...(event.clipboardData?.files ?? [])].find((file) =>
    file.type.startsWith("image/"),
  );

/** The image on the system clipboard, or null when it holds something else. */
export async function readClipboardImage() {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((type) => type.startsWith("image/"));
    if (type) return item.getType(type);
  }
  return null;
}

export async function decodeImage(file: Blob): Promise<PixelImage> {
  const image =
    (file.type === "image/png" && (await decodePng(file))) ||
    (await decodeWithBrowser(file));
  requireThat(
    Math.max(image.width, image.height) <= maxEditSize,
    `The copied image is ${image.width} × ${image.height}. Paste one up to ${maxEditSize} pixels per side.`,
    "OUT_OF_RANGE",
  );
  return image;
}
/** Reads exact bytes. Null when only the browser can read this PNG. */
async function decodePng(file: Blob): Promise<PixelImage | null> {
  try {
    const { width, height, data } = pixels(
      new Uint8Array(await file.arrayBuffer()),
    );
    return { width, height, data: new Uint8ClampedArray(data.buffer) };
  } catch {
    return null;
  }
}
async function decodeWithBrowser(file: Blob): Promise<PixelImage> {
  const bitmap = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const { width, height, data } = context.getImageData(
    0,
    0,
    bitmap.width,
    bitmap.height,
  );
  bitmap.close();
  return { width, height, data: new Uint8ClampedArray(data) };
}

/**
 * Whether two pictures look the same. The system may re-encode what Studio
 * copied and lose the color of clear pixels, so the original copy is better.
 */
export function looksSame(a: PixelImage, b: PixelImage) {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.data.length; i += 4) {
    const alpha = a.data[i + 3];
    if (Math.abs(alpha - b.data[i + 3]) > 1) return false;
    // Rounding from premultiplied color grows as alpha falls.
    const allowed = alpha ? 2 + 255 / alpha : 255;
    for (let channel = 0; channel < 3; channel++)
      if (Math.abs(a.data[i + channel] - b.data[i + channel]) > allowed)
        return false;
  }
  return true;
}
