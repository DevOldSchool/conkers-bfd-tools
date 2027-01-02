/** A character of the game's font. */
export interface Glyph {
  image: string;
  w: number;
  h: number;
  bearing: [number, number];
}
/** Pictures among the text, by their resource. */
interface Icon {
  frames: number[];
  /** How long each frame stays. */
  ticks: number;
  /** The space it takes in a measured line. */
  width: number;
  height: number;
  /** How far it is above the middle of the line. */
  lift: number;
  /** A sign takes the color of the text. A button keeps its own. */
  tinted: boolean;
}
export type TextColor = "text" | "red" | "green" | "blue" | "yellow";
export interface TextItem {
  /** The left edge of a glyph, or the middle of an icon. */
  x: number;
  y: number;
  glyph?: Glyph;
  icon?: Icon;
  color: TextColor;
  pulses: boolean;
}
interface Line {
  width: number;
  height: number;
  /** What icons add below the line. */
  drop: number;
}

const SPACE = 4;
const LINE = 12;
const sign = (...frames: number[]): Icon => ({
  frames,
  ticks: 4,
  width: 12,
  height: 16,
  lift: 2,
  tinted: true,
});
/** The codes that stored texts use (1506ED50). */
const icons: Record<string, Icon> = {
  "\xa9": {
    frames: [0x878],
    ticks: 4,
    width: 32,
    height: 18,
    lift: 3.1,
    tinted: false,
  },
  "\xaf": {
    frames: [0xb7d],
    ticks: 4,
    width: 46,
    height: 16,
    lift: 2,
    tinted: false,
  },
  "\xb2": sign(0x1000, 0x1001, 0x1002, 0x1003),
  "\xb3": sign(0x10e0, 0x10e1, 0x10e2, 0x10e3),
  "\xb4": sign(0x108b, 0x108c, 0x108d, 0x108e),
  "\xb5": sign(0xbfd, 0xbfe, 0xbff, 0xc00),
  // The cursor of a caption that is typed.
  "\xbb": { ...sign(0x67b, 0x67c), ticks: 16 },
};
export const iconResources = Object.values(icons).flatMap(
  ({ frames }) => frames,
);
const colors: Record<string, TextColor> = {
  "\xa1": "text",
  "\xa2": "red",
  "\xa3": "green",
  "\xa4": "blue",
  "\xa5": "yellow",
};
const PULSE = "\xa6";

/** The font has no small letters. */
const glyphOf = (font: Map<string, Glyph>, character: string) =>
  font.get(/[a-z]/.test(character) ? character.toUpperCase() : character);

function measureLine(font: Map<string, Glyph>, line: string): Line {
  let width = 0,
    height = 0,
    drop = 0;
  for (const character of line) {
    const icon = icons[character],
      glyph = glyphOf(font, character);
    if (character === " ") {
      width += SPACE;
      height = Math.max(height, LINE);
    } else if (icon) {
      width += icon.width;
      height = Math.max(height, Math.trunc(icon.height - icon.lift) + 1);
      drop = Math.max(drop, Math.trunc(icon.lift));
    } else if (glyph) {
      width += glyph.bearing[0] + glyph.w;
      height = Math.max(height, glyph.h + 1 + glyph.bearing[1]);
    }
  }
  return { width, height, drop };
}

/** The room a page takes. Only stored line ends break its lines. */
export function measurePage(font: Map<string, Glyph>, page: string) {
  if (!page) return { width: 0, height: LINE };
  const lines = page.split("\n").map((line) => measureLine(font, line)),
    last = lines.pop()!;
  return {
    width: Math.max(last.width, ...lines.map(({ width }) => width)),
    height: lines.reduce(
      (sum, { height }) => sum + Math.max(height, LINE),
      last.height,
    ),
  };
}

/** Where each character of a page goes, from its top left corner. */
export function layPage(font: Map<string, Glyph>, page: string): TextItem[] {
  const items: TextItem[] = [];
  let y = 0;
  for (const [index, line] of page.replace(/^\n+/, "").split("\n").entries()) {
    const { height, drop } = measureLine(font, line);
    if (index) y += line ? height : LINE;
    // Colors and effects end with the line.
    let x = 0,
      color: TextColor = "text",
      pulses = false;
    for (const character of line) {
      const icon = icons[character],
        glyph = glyphOf(font, character);
      if (character === " ") x += SPACE;
      else if (character in colors) {
        color = colors[character];
        if (color === "text") pulses = false;
      } else if (character === PULSE) pulses = true;
      else if (icon) {
        const middle = x + icon.width / 2;
        items.push({
          x: middle,
          y: y + icon.height / 2 - icon.lift,
          icon,
          color,
          pulses,
        });
        x = middle + icon.width / 4;
      } else if (glyph) {
        const [right, down] = glyph.bearing;
        // The stored picture leaves out an empty first row and column. The game
        // skips that row but draws the column.
        items.push({
          x: x + right + 1,
          y: y + down,
          glyph,
          color,
          pulses,
        });
        x += right + glyph.w;
      }
    }
    y += drop;
  }
  return items;
}
