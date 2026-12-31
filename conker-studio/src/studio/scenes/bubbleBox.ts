import type { Asset } from "../types.ts";
import { measurePage, type Glyph } from "./bubbleText.ts";
import {
  bubbleAt,
  STEP,
  type Bubble,
  type BubbleState,
} from "./cutsceneSubtitles.ts";
import { radians } from "./sceneGeometry.ts";

/** The picture that the game draws bubbles on, in pixels. */
export const picture = { width: 292, height: 216 };

/** Some characters have two glyphs. The game takes the first. */
export function readFont(rows: Asset[]) {
  const font = new Map<string, Glyph>();
  for (const row of rows)
    if (row.family === "font" && !font.has(row.character))
      font.set(row.character, row);
  return font;
}

/** The room around the text, and the size of the box for it (15197C20). */
export function boxSize(
  font: Map<string, Glyph>,
  { pages, shape }: Pick<Bubble, "pages" | "shape">,
) {
  const sizes = pages.map((page) => measurePage(font, page)),
    margin = shape === "thought" ? 25 : 18;
  return [
    (Math.max(...sizes.map(({ width }) => width)) + margin / 2) * 1.15,
    (Math.max(...sizes.map(({ height }) => height)) + margin) * 1.04,
  ];
}

/** Where the tip and the box of a bubble are. */
export function placeBox(
  [w, h]: number[],
  { scale, tip, angle }: Pick<BubbleState, "scale" | "tip" | "angle">,
) {
  const x = (picture.width * tip[0]) / 100,
    y = picture.height * (1 - tip[1] / 100),
    // From the tip up to the middle of the box.
    across = -Math.cos(radians(angle)) * 0.575 * w,
    up = -Math.sin(radians(angle)) * 0.52 * h,
    right = (w / 16) * scale,
    above = (h / 8) * scale;
  return {
    tip: [x, y],
    /** What the text is placed by, whatever the scale is. */
    over: [x + across, y + up],
    right,
    above,
    middle: [x + across * scale - right, y + up * scale - above],
    size: [1.15 * w * scale, 1.04 * h * scale],
  };
}

/** The pages whose text is not all in the picture. The game cuts it off. */
export function pagesOutside(font: Map<string, Glyph>, bubble: Bubble) {
  const outside = new Set<number>(),
    box = boxSize(font, bubble),
    sizes = bubble.pages.map((page) => measurePage(font, page));
  for (let time = bubble.from; time < bubble.until; time += STEP) {
    const state = bubbleAt(bubble, time);
    if (!state || state.text < 1 || outside.has(state.page)) continue;
    const [x, y] = placeBox(box, { ...state, scale: 1 }).middle,
      { width, height } = sizes[state.page];
    if (
      x < width / 2 ||
      x > picture.width - width / 2 ||
      y < height / 2 ||
      y > picture.height - height / 2
    )
      outside.add(state.page);
  }
  return outside;
}
