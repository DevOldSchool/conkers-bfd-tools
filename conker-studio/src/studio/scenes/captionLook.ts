import {
  layPage,
  measurePage,
  type Glyph,
  type TextItem,
} from "./bubbleText.ts";
import type { Caption } from "./captions.ts";
import { STEP } from "./cutsceneSubtitles.ts";

interface CaptionLook {
  color: [number, number, number];
  /** Where its first line starts, or has its middle, from the top left. */
  place: [number, number];
  isCentered: boolean;
  /** Of 255, each step that the page before it takes to fade, and how many. */
  fade: { part: number; ticks: number } | null;
  opacity: number;
}
/** What a caption draws on the picture at one moment. */
export interface CaptionText {
  text: string;
  /** 0 to 1. */
  opacity: number;
}

/** The styles that the game has (150D0220, 150D0328 and 150D0530). */
export const captionLooks: Record<number, CaptionLook> = {
  17: {
    color: [206, 196, 97],
    place: [146, 190],
    isCentered: true,
    fade: { part: 31, ticks: 8 },
    opacity: 1,
  },
  18: {
    color: [0, 255, 0],
    place: [15, 190],
    isCentered: false,
    fade: null,
    opacity: 150 / 255,
  },
  21: {
    color: [255, 255, 255],
    place: [20, 20],
    isCentered: false,
    fade: { part: 12, ticks: 20 },
    opacity: 1,
  },
};
const CAPTION_LINE = 11;
/** The shadow is one pixel down and to the right. */
export const CAPTION_SHADOW = 1;
/** Characters that are typed in each step. */
const TYPED = 0.437;
const PROMPT = "C:> ";
/** A block that blinks after what was typed. */
const CURSOR = " \xbb";

/** The page that a caption shows, or null if it is not there. */
export function captionPageAt({ time, until, turns }: Caption, now: number) {
  // Its time runs out in steps, and a part of one does not count.
  const gone = time + Math.floor((until - time) / STEP) * STEP;
  if (now < time || now >= gone) return null;
  const page = turns.filter((turn) => turn <= now).length;
  return { page, since: page ? turns[page - 1] : time };
}

/** What it draws, with the last one on top. */
export function captionAt(caption: Caption, now: number): CaptionText[] {
  const shown = captionPageAt(caption, now);
  if (!shown) return [];
  const { page, since } = shown,
    { pages } = caption,
    { fade, opacity } = captionLooks[caption.style],
    steps = Math.floor((now - since) / STEP);
  if (!fade) {
    // The first step types too, and a letter shows once its part is over 1.
    const typed = Math.ceil(TYPED * (steps + 1)) - 1;
    return [{ text: PROMPT + pages[page].slice(0, typed) + CURSOR, opacity }];
  }
  const old = (Math.max(0, fade.ticks - steps * STEP) * fade.part) / 255;
  return [
    { text: pages[page], opacity: 1 - old },
    { text: page ? pages[page - 1] : "", opacity: old },
  ].filter(({ text, opacity }) => text && opacity);
}

/** Where each line of a caption goes on the picture. */
export function layCaption(
  font: Map<string, Glyph>,
  text: string,
  style: number,
): { place: [number, number]; items: TextItem[] }[] {
  const {
    place: [x, y],
    isCentered,
  } = captionLooks[style];
  return text.split("\n").map((line, i) => ({
    place: [
      isCentered ? x - Math.floor(measurePage(font, line).width / 2) : x,
      y + i * CAPTION_LINE,
    ],
    items: layPage(font, line),
  }));
}
