import type { ViewerTexture } from "../../viewer/viewerTypes.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { modelViewer } from "../desktopViewer.ts";
import { readFont } from "./bubbleBox.ts";
import { iconResources, type TextColor, type TextItem } from "./bubbleText.ts";

export type Color = [number, number, number];
export const BLACK: Color = [0, 0, 0];
export const WHITE: Color = [255, 255, 255];
const textColors: Record<Exclude<TextColor, "text">, Color> = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
};
/** Ticks for the pulse of a text. */
const PULSE = 32;

export const resource = (native: number) => `flat-${native}-0.png`;

/** The font of the game and other pictures, to draw on a canvas with. */
export function createGameLetters(
  { catalog }: StudioController,
  pictures: string[],
  changed: () => void,
) {
  const sources = new Map<
      string,
      { texture: ViewerTexture; flipped: boolean }
    >(),
    stamps = new Map<string, HTMLCanvasElement>(),
    font = readFont(catalog.list);
  let loading: Promise<void> | null = null,
    isReady = false;

  async function load() {
    const glyphs = catalog.list.filter((row) => row.family === "font");
    await Promise.all(
      [
        ...glyphs.map(({ image }) => image),
        ...iconResources.map(resource),
        ...pictures,
      ].map(async (image) => {
        const texture = await modelViewer().texture(image),
          row = catalog.records.get("texture:" + image.replace(".png", ""));
        if (texture) sources.set(image, { texture, flipped: !!row?.bottom });
      }),
    );
    isReady = true;
    changed();
  }

  /** A picture in a color. A glyph has its shape in its gray value. */
  function stamp(image: string, color: Color, isShape: boolean) {
    const key = [image, isShape, ...color].join(),
      source = sources.get(image);
    if (stamps.has(key) || !source) return stamps.get(key);
    const { w, h, data } = source.texture,
      drawn = document.createElement("canvas"),
      isGlyph = image.startsWith("glyph-"),
      pixels = new ImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // The game keeps these rows from the bottom up, and so draws them.
        const from = 4 * ((source.flipped ? h - 1 - y : y) * w + x),
          to = 4 * (y * w + x);
        for (let part = 0; part < 3; part++)
          pixels.data[to + part] = isShape
            ? color[part]
            : (data[from + part] * color[part]) / 255;
        pixels.data[to + 3] = data[from + (isGlyph ? 0 : 3)];
      }
    drawn.width = w;
    drawn.height = h;
    drawn.getContext("2d")!.putImageData(pixels, 0, 0);
    stamps.set(key, drawn);
    return drawn;
  }

  return {
    font,
    stamp,
    /** Whether they are there. The first call loads them. */
    ready() {
      loading ??= load();
      return isReady;
    },
    drawText(
      ctx: CanvasRenderingContext2D,
      items: TextItem[],
      [left, top]: number[],
      own: Color,
      opacity: number,
      time: number,
      /** Each code for a pulse on the page moves it on once more. */
      pulseCodes = 1,
    ) {
      const pulse = PULSE / Math.max(1, pulseCodes),
        wave = (Math.cos((2 * Math.PI * time) / pulse) + 1) / 2,
        low = Math.min(opacity, 127 / 255);
      for (const { x, y, glyph, icon, color, pulses } of items) {
        const image =
            glyph?.image ??
            resource(
              icon!.frames[
                Math.floor(time / icon!.ticks) % icon!.frames.length
              ],
            ),
          rgb = color === "text" ? own : textColors[color],
          drawn = stamp(
            image,
            icon?.tinted === false ? WHITE : rgb,
            !icon || icon.tinted,
          );
        if (!drawn) continue;
        ctx.globalAlpha = pulses ? low + (opacity - low) * wave : opacity;
        // The game skips the first row and column of an icon.
        ctx.drawImage(
          drawn,
          left + x - (icon ? drawn.width / 2 + 1 : 0),
          top + y - (icon ? drawn.height / 2 + 1 : 0),
        );
      }
      ctx.globalAlpha = 1;
    },
  };
}
export type GameLetters = ReturnType<typeof createGameLetters>;
