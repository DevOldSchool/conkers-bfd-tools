// Pixel operations shared by the editor, the batch dialog and MCP. They work on
// straight RGBA bytes. A browser canvas premultiplies alpha, so reading pixels
// back from one can lose the color of transparent texels.

export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Rgba = readonly [number, number, number, number];
export type Point = readonly [number, number];
export interface Brush {
  size: number;
  /** Null erases: alpha becomes zero and the stored color stays. */
  color: Rgba | null;
  /** Paint past one edge continues from the opposite edge. */
  wrap?: boolean;
  /** Repeats each pixel on the opposite half. */
  mirror?: Mirror;
  /** Limits painting to this area. */
  selection?: Rect | null;
}
export const mirrors = [
  "Off",
  "Left and right",
  "Top and bottom",
  "Both",
] as const;
export type Mirror = (typeof mirrors)[number];
export type ClipTransform =
  "flipHorizontal" | "flipVertical" | "rotateLeft" | "rotateRight";
export interface ColorReplacement {
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  /** Largest difference per channel. Shades keep their distance from `from`. */
  tolerance: number;
}
export interface Adjustments {
  /** Runs before the other adjustments. */
  replaceColor: ColorReplacement | null;
  /** Degrees, -180 to 180. */
  hue: number;
  /** Percentages, -100 to 100. */
  saturation: number;
  brightness: number;
  contrast: number;
  tint: readonly [number, number, number];
  /** Percentage of the tint to mix in, 0 to 100. */
  tintAmount: number;
  /** Alpha at or above this becomes opaque and the rest clear. Zero is off. */
  alphaThreshold: number;
}

export const maxEditSize = 4096;
export const maxBrushSize = 64;
export const neutralAdjustments: Adjustments = {
  replaceColor: null,
  hue: 0,
  saturation: 0,
  brightness: 0,
  contrast: 0,
  tint: [255, 255, 255],
  tintAmount: 0,
  alphaThreshold: 0,
};

/** Whether these settings leave every pixel as it is. */
export const isNeutral = ({
  replaceColor,
  hue,
  saturation,
  brightness,
  contrast,
  tintAmount,
  alphaThreshold,
}: Adjustments) =>
  !(
    hue ||
    saturation ||
    brightness ||
    contrast ||
    tintAmount ||
    alphaThreshold
  ) &&
  (!replaceColor || replaceColor.from.join() === replaceColor.to.join());

export const wholeImage = ({ width, height }: PixelImage): Rect => ({
  x: 0,
  y: 0,
  width,
  height,
});

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y),
    width = Math.min(a.x + a.width, b.x + b.width) - x,
    height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function union(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** The rectangle covering two corner pixels, limited to the image. */
export function rectBetween(
  image: PixelImage,
  [x1, y1]: Point,
  [x2, y2]: Point,
) {
  return intersect(wholeImage(image), {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1) + 1,
    height: Math.abs(y2 - y1) + 1,
  });
}

export function hasAlpha({ data }: PixelImage) {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/** Repeats each pixel, so hard edges and alpha cutouts stay exact. */
export function enlarge(image: PixelImage, scale: number): PixelImage {
  const { width, height } = image;
  const source = new Uint32Array(image.data.buffer),
    output = new Uint32Array(width * scale * height * scale);
  const stride = width * scale;
  for (let y = 0; y < height; y++) {
    const start = y * scale * stride;
    for (let x = 0; x < width; x++)
      output.fill(
        source[y * width + x],
        start + x * scale,
        start + (x + 1) * scale,
      );
    for (let row = 1; row < scale; row++)
      output.copyWithin(start + row * stride, start, start + stride);
  }
  return {
    width: stride,
    height: height * scale,
    data: new Uint8ClampedArray(output.buffer),
  };
}

/** Reads the size from the start of a PNG without decoding it. */
export function pngSize(bytes: Uint8Array) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || signature.some((value, i) => bytes[i] !== value))
    return null;
  const header = new DataView(bytes.buffer, bytes.byteOffset);
  return { width: header.getUint32(16), height: header.getUint32(20) };
}

/** A small copy for a thumbnail, made of pixels that are really there. */
export function shrink(image: PixelImage, longestSide: number): PixelImage {
  const ratio = Math.max(image.width, image.height) / longestSide;
  if (ratio <= 1) return { ...image, data: image.data.slice() };
  const width = Math.max(1, Math.round(image.width / ratio)),
    height = Math.max(1, Math.round(image.height / ratio));
  const source = new Uint32Array(image.data.buffer),
    output = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * image.height) / height) * image.width;
    for (let x = 0; x < width; x++)
      output[y * width + x] =
        source[row + Math.floor(((x + 0.5) * image.width) / width)];
  }
  return { width, height, data: new Uint8ClampedArray(output.buffer) };
}

export function readPixel(image: PixelImage, [x, y]: Point): Rgba {
  const i = (y * image.width + x) * 4;
  const [red, green, blue, alpha] = image.data.subarray(i, i + 4);
  return [red, green, blue, alpha];
}

export function copyRect(image: PixelImage, rect: Rect): PixelImage {
  const data = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * image.width + rect.x) * 4;
    data.set(
      image.data.subarray(from, from + rect.width * 4),
      y * rect.width * 4,
    );
  }
  return { width: rect.width, height: rect.height, data };
}

/** Writes a copied rectangle back exactly. It must fit inside the image. */
export function restoreRect(
  image: PixelImage,
  { x, y }: { x: number; y: number },
  clip: PixelImage,
) {
  for (let row = 0; row < clip.height; row++)
    image.data.set(
      clip.data.subarray(row * clip.width * 4, (row + 1) * clip.width * 4),
      ((y + row) * image.width + x) * 4,
    );
}

/** Places a clip anywhere. Its fully clear pixels leave the image showing. */
export function pasteClip(
  image: PixelImage,
  clip: PixelImage,
  { x, y }: { x: number; y: number },
) {
  const area = intersect(wholeImage(image), { ...wholeImage(clip), x, y });
  if (!area) return;
  for (let row = area.y; row < area.y + area.height; row++)
    for (let column = area.x; column < area.x + area.width; column++) {
      const from = ((row - y) * clip.width + column - x) * 4;
      if (clip.data[from + 3] === 0) continue;
      image.data.set(
        clip.data.subarray(from, from + 4),
        (row * image.width + column) * 4,
      );
    }
}

export function eraseRect(image: PixelImage, rect: Rect) {
  for (let y = rect.y; y < rect.y + rect.height; y++)
    for (let x = rect.x; x < rect.x + rect.width; x++)
      image.data[(y * image.width + x) * 4 + 3] = 0;
}

const wrapped = (value: number, size: number) => ((value % size) + size) % size;

const mirrorsColumns = (mirror?: Mirror) =>
  mirror === "Left and right" || mirror === "Both";
const mirrorsRows = (mirror?: Mirror) =>
  mirror === "Top and bottom" || mirror === "Both";

/** A point and its mirrored copies. */
export function mirroredPoints(
  { width, height }: PixelImage,
  [x, y]: Point,
  mirror?: Mirror,
): Point[] {
  const columns = mirrorsColumns(mirror) ? [x, width - 1 - x] : [x],
    rows = mirrorsRows(mirror) ? [y, height - 1 - y] : [y];
  return rows.flatMap((row) => columns.map((column): Point => [column, row]));
}

function mirroredArea(image: PixelImage, area: Rect, mirror?: Mirror) {
  let covered = area;
  if (mirrorsColumns(mirror))
    covered = union(covered, {
      ...covered,
      x: image.width - covered.x - covered.width,
    });
  if (mirrorsRows(mirror))
    covered = union(covered, {
      ...covered,
      y: image.height - covered.y - covered.height,
    });
  return covered;
}

/** Writes one pixel and its mirrored copies inside the image and selection. */
function paintPixel(image: PixelImage, x: number, y: number, brush: Brush) {
  const { width, data } = image,
    { color } = brush,
    limit = brush.selection ?? wholeImage(image);
  for (const [px, py] of mirroredPoints(image, [x, y], brush.mirror)) {
    if (
      px < limit.x ||
      py < limit.y ||
      px >= limit.x + limit.width ||
      py >= limit.y + limit.height
    )
      continue;
    const i = (py * width + px) * 4;
    if (color) data.set(color, i);
    else data[i + 3] = 0;
  }
}

function stamp(image: PixelImage, [x, y]: Point, brush: Brush): Rect | null {
  const { width, height } = image;
  const { size, wrap } = brush;
  const left = x - Math.floor((size - 1) / 2),
    top = y - Math.floor((size - 1) / 2);
  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const dx = column + 0.5 - size / 2,
        dy = row + 0.5 - size / 2;
      if (dx * dx + dy * dy > (size * size) / 4) continue;
      let px = left + column,
        py = top + row;
      if (wrap) {
        px = wrapped(px, width);
        py = wrapped(py, height);
      }
      paintPixel(image, px, py, brush);
    }
  const bounds = { x: left, y: top, width: size, height: size },
    visible = intersect(wholeImage(image), bounds);
  const crossesEdge =
    visible?.width !== bounds.width || visible.height !== bounds.height;
  if (wrap && crossesEdge) return wholeImage(image);
  return visible && mirroredArea(image, visible, brush.mirror);
}

/** Stamps the brush along a line. Returns the area that may have changed. */
export function paintLine(
  image: PixelImage,
  [fromX, fromY]: Point,
  [toX, toY]: Point,
  brush: Brush,
): Rect | null {
  const steps = Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY));
  let changed: Rect | null = null;
  for (let step = 0; step <= steps; step++) {
    const progress = steps ? step / steps : 0;
    const area = stamp(
      image,
      [
        Math.round(fromX + (toX - fromX) * progress),
        Math.round(fromY + (toY - fromY) * progress),
      ],
      brush,
    );
    if (area) changed = union(changed, area);
  }
  return changed;
}

/** Paints a rectangle between two corners. Returns the area that changed. */
export function paintRectangle(
  image: PixelImage,
  from: Point,
  to: Point,
  brush: Brush,
  isFilled: boolean,
): Rect | null {
  const [left, right] = [from[0], to[0]].sort((a, b) => a - b),
    [top, bottom] = [from[1], to[1]].sort((a, b) => a - b);
  let changed: Rect | null = null;
  for (const [start, end] of [
    [
      [left, top],
      [right, top],
    ],
    [
      [right, top],
      [right, bottom],
    ],
    [
      [right, bottom],
      [left, bottom],
    ],
    [
      [left, bottom],
      [left, top],
    ],
  ] as const) {
    const area = paintLine(image, start, end, brush);
    if (area) changed = union(changed, area);
  }
  const inside = rectBetween(image, from, to);
  if (isFilled && inside) {
    for (let y = inside.y; y < inside.y + inside.height; y++)
      for (let x = inside.x; x < inside.x + inside.width; x++)
        paintPixel(image, x, y, brush);
    changed = union(changed, mirroredArea(image, inside, brush.mirror));
  }
  return changed;
}

/** Moves an end point so the line runs at 45° steps or the area is square. */
export function constrain(
  [fromX, fromY]: Point,
  [toX, toY]: Point,
  isLine: boolean,
): Point {
  const dx = toX - fromX,
    dy = toY - fromY,
    size = Math.max(Math.abs(dx), Math.abs(dy));
  if (isLine && Math.min(Math.abs(dx), Math.abs(dy)) * 2 < size)
    return Math.abs(dx) > Math.abs(dy) ? [toX, fromY] : [fromX, toY];
  return [fromX + (dx < 0 ? -size : size), fromY + (dy < 0 ? -size : size)];
}

/** Flips or turns a copied rectangle. Every byte is kept. */
export function transformClip(
  clip: PixelImage,
  change: ClipTransform,
): PixelImage {
  const { width, height } = clip,
    isTurned = change === "rotateLeft" || change === "rotateRight";
  const source = new Uint32Array(clip.data.buffer),
    output = new Uint32Array(width * height),
    stride = isTurned ? height : width;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let column = change === "flipHorizontal" ? width - 1 - x : x,
        row = change === "flipVertical" ? height - 1 - y : y;
      if (isTurned)
        [column, row] =
          change === "rotateLeft" ? [y, width - 1 - x] : [height - 1 - y, x];
      output[row * stride + column] = source[y * width + x];
    }
  return {
    width: stride,
    height: isTurned ? width : height,
    data: new Uint8ClampedArray(output.buffer),
  };
}

const maxPaletteSamples = 262144;
const maxPaletteColors = 4096;

/**
 * The colors an image uses most, dark to light. Similar colors in detailed
 * images share one entry, which is always a color that is really there.
 */
export function imagePalette({ data }: PixelImage, limit: number): Rgba[] {
  const pixels = new Uint32Array(data.buffer),
    step = Math.ceil(pixels.length / maxPaletteSamples);
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += step)
    if (data[i * 4 + 3])
      counts.set(pixels[i], (counts.get(pixels[i]) ?? 0) + 1);
  const channels = (pixel: number) =>
    [...new Uint8Array(Uint32Array.of(pixel).buffer)] as unknown as Rgba;
  const colors = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxPaletteColors)
    .map(([pixel]) => channels(pixel));
  let chosen = colors;
  // Widen the distance between entries until the rest fit.
  for (let distance = 8; chosen.length > limit; distance *= 1.5) {
    const kept: Rgba[] = [];
    for (const color of colors) {
      if (
        kept.every((other) =>
          other.some(
            (value, channel) => Math.abs(value - color[channel]) >= distance,
          ),
        )
      )
        kept.push(color);
      if (kept.length > limit) break;
    }
    chosen = kept;
  }
  const lightness = ([red, green, blue]: Rgba) =>
    red * 0.299 + green * 0.587 + blue * 0.114;
  return chosen.sort((a, b) => lightness(a) - lightness(b) || a[3] - b[3]);
}

/** Fills the connected area whose channels are within `tolerance` of a pixel. */
export function fillArea(
  image: PixelImage,
  start: Point,
  color: Rgba,
  {
    tolerance = 0,
    selection,
  }: { tolerance?: number; selection?: Rect | null } = {},
) {
  const { width, data } = image,
    limit = selection ?? wholeImage(image);
  const [startX, startY] = start;
  if (!intersect(limit, { x: startX, y: startY, width: 1, height: 1 })) return;
  const target = readPixel(image, start);
  const matches = (pixel: number) => {
    const i = pixel * 4;
    // The hidden color of a clear pixel must not stop a fill.
    if (target[3] === 0 && data[i + 3] === 0) return true;
    return target.every(
      (value, channel) => Math.abs(data[i + channel] - value) <= tolerance,
    );
  };
  const visited = new Uint8Array(width * image.height);
  const pending = [startY * width + startX];
  const filled: number[] = [];
  visited[pending[0]] = 1;
  const visit = (pixel: number) => {
    if (visited[pixel]) return;
    visited[pixel] = 1;
    if (matches(pixel)) pending.push(pixel);
  };
  while (pending.length) {
    const pixel = pending.pop()!,
      x = pixel % width,
      y = (pixel - x) / width;
    filled.push(pixel);
    if (x > limit.x) visit(pixel - 1);
    if (x < limit.x + limit.width - 1) visit(pixel + 1);
    if (y > limit.y) visit(pixel - width);
    if (y < limit.y + limit.height - 1) visit(pixel + width);
  }
  for (const pixel of filled) data.set(color, pixel * 4);
}

function rotateHue(
  red: number,
  green: number,
  blue: number,
  degrees: number,
  saturation: number,
) {
  const max = Math.max(red, green, blue),
    min = Math.min(red, green, blue),
    range = max - min;
  if (!range) return [red, green, blue];
  const lightness = (max + min) / 2;
  let hue =
    max === red
      ? (green - blue) / range
      : max === green
        ? (blue - red) / range + 2
        : (red - green) / range + 4;
  hue = wrapped(hue + degrees / 60, 6);
  const available = 255 - Math.abs(2 * lightness - 255);
  const chroma = Math.min(available, range * (1 + saturation / 100));
  const second = chroma * (1 - Math.abs((hue % 2) - 1)),
    base = lightness - chroma / 2;
  const [r, g, b] = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ][Math.floor(hue)];
  return [r + base, g + base, b + base];
}

/** Changes colors in place. Untouched settings leave channels exactly as is. */
export function adjustPixels(
  image: PixelImage,
  settings: Adjustments,
  area: Rect = wholeImage(image),
) {
  const { data, width } = image;
  const { hue, saturation, brightness, contrast, tint, tintAmount } = settings,
    replaced = settings.replaceColor;
  const offset = (brightness / 100) * 255,
    slope = contrast > 0 ? 1 + (contrast / 100) * 3 : 1 + contrast / 100,
    mix = tintAmount / 100;
  for (let y = area.y; y < area.y + area.height; y++)
    for (let x = area.x; x < area.x + area.width; x++) {
      const i = (y * width + x) * 4;
      let color = [data[i], data[i + 1], data[i + 2]];
      if (
        replaced &&
        color.every(
          (value, channel) =>
            Math.abs(value - replaced.from[channel]) <= replaced.tolerance,
        )
      )
        color = color.map((value, channel) =>
          Math.min(
            255,
            Math.max(0, value - replaced.from[channel] + replaced.to[channel]),
          ),
        );
      if (hue || saturation)
        color = rotateHue(color[0], color[1], color[2], hue, saturation);
      if (offset || slope !== 1)
        color = color.map((value) =>
          Math.min(255, Math.max(0, (value - 127.5) * slope + 127.5 + offset)),
        );
      if (mix) {
        const light = color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
        color = color.map(
          (value, channel) =>
            value * (1 - mix) + ((light * tint[channel]) / 255) * mix,
        );
      }
      data[i] = Math.round(color[0]);
      data[i + 1] = Math.round(color[1]);
      data[i + 2] = Math.round(color[2]);
      if (settings.alphaThreshold)
        data[i + 3] = data[i + 3] >= settings.alphaThreshold ? 255 : 0;
    }
}

/** The smallest area where two images of the same size differ. */
export function changedArea(
  before: Uint8ClampedArray<ArrayBuffer>,
  image: PixelImage,
): Rect | null {
  const { width, height } = image;
  const old = new Uint32Array(before.buffer),
    current = new Uint32Array(image.data.buffer);
  let left = width,
    right = -1,
    top = -1,
    bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (old[i] === current[i]) continue;
      if (top < 0) top = y;
      bottom = y;
      if (x < left) left = x;
      if (x > right) right = x;
    }
  return right < 0
    ? null
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
