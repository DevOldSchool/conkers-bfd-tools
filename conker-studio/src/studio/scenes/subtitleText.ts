import {
  bubbleCodes,
  PAGE_END,
  pagesOf,
  shapeOf,
  type BubbleShape,
} from "./cutsceneSubtitles.ts";

/** The codes in a stored text, as a user reads and types them (1506ED50). */
const names: Record<string, string> = {
  "\xa1": "plain",
  "\xa2": "red",
  "\xa3": "green",
  "\xa4": "blue",
  "\xa5": "yellow",
  "\xa6": "pulse",
  "\xa9": "B",
  "\xaf": "L",
  "\xb2": "@",
  "\xb3": "#",
  "\xb4": "!",
  "\xb5": "%",
};
const codes = new Map(
  Object.entries(names).map(([code, name]) => [name.toLowerCase(), code]),
);
/** A code without a name goes by its number, so that none gets lost. */
const NUMBER = /^x[0-9a-f]{2}$/;
const CODE = /\{([^{}]*)\}/g;
/** What the font has. For other characters, the game draws from stray memory. */
const LETTERS =
  /^[\nA-Za-z0-9 &\\^:,$"=!.>#{(\[<\-%+?})\];/~'@\xc4\xe4\xd6\xf6\xdc\xfc\xdf\xc0\xe0\xc2\xe2\xc7\xe7\xc9\xe9\xc8\xeb\xca\xea\xcb\xce\xee\xcf\xef\xd4\xf4\xdb\xd9\xfa]$/;
/** Colors, effects and pictures. */
const PICTURE_CODE = /^[\xa1-\xbb]$/;

/** The game copies each line to a place for 80 characters (1516C934). */
const LONGEST_LINE = 79;
/** It counts the pages of a text in a signed byte. */
export const MOST_PAGES = 126;
const captionLimits = {
  /** The one that is typed gets a prompt before it. */
  line: (style: number) => (style === 18 ? 57 : 63),
  page: 255,
};

/** A stored text, taken apart. */
export interface SubtitleText {
  shape: BubbleShape;
  /** With names in braces for the codes. */
  pages: string[];
}

export function readText(text: string): SubtitleText {
  return {
    shape: shapeOf(text),
    pages: pagesOf(text).map(readPage),
  };
}
/** One stored page, without the code for its shape. */
export const readPage = (page: string) =>
  page.replace(/[^\n -z|~\xbc-\xff]/g, nameOf);
const nameOf = (code: string) =>
  `{${names[code] ?? "x" + code.charCodeAt(0).toString(16).padStart(2, "0")}}`;

function codeOf(name: string) {
  const known = codes.get(name.toLowerCase());
  if (known) return known;
  return NUMBER.test(name)
    ? String.fromCharCode(parseInt(name.slice(1), 16))
    : undefined;
}
export const writePage = (page: string) =>
  page.replace(CODE, (all, name) => codeOf(name) ?? all);

/** The text as the game stores it. */
export const writeText = ({ shape, pages }: SubtitleText) =>
  (shape === "speech" ? "" : bubbleCodes[shape]) +
  pages.map(writePage).join(PAGE_END);

/** Why the game cannot show a page that was typed, or null if it can. */
export function pageProblem(page: string, index: number) {
  for (const [code, name] of page.matchAll(CODE))
    if (!codeOf(name))
      return `There is no ${code}. Codes are ${[...codes.keys()].map((name) => `{${name}}`).join(" ")}.`;
  if (/[{}]/.test(page.replace(CODE, "")))
    return "Braces are only for codes, such as {red}.";
  if (!page)
    return index
      ? "Only the first page can be empty. Enter a space instead."
      : "Enter some text, or a space.";
  return lettersProblem(writePage(page));
}

function lettersProblem(page: string) {
  const unknown = [...page].find(
    (letter) => !LETTERS.test(letter) && !PICTURE_CODE.test(letter),
  );
  if (unknown) return `The game has no letter “${unknown}”.`;
  return page.split("\n").some((line) => line.length > LONGEST_LINE)
    ? `A line can have ${LONGEST_LINE} characters. Start a new one.`
    : null;
}

/** Why the game cannot show a stored text in a bubble. */
export function textProblem(text: string | undefined) {
  if (!text) return "is missing or empty";
  const [first, ...others] = pagesOf(text);
  if (others.length >= MOST_PAGES) return `has more than ${MOST_PAGES} pages`;
  // The game would go on to the next text.
  if (others.includes("")) return "has an empty page after the first";
  const problem = [first, ...others].map(lettersProblem).find(Boolean);
  return problem ? `does not work. ${problem}` : null;
}

/** The same for a caption, which has no bubble (150FD1D0). */
export function captionProblem(text: string | undefined, style: number) {
  if (!text) return "is missing or empty";
  // The game takes these for places to fill in.
  if (/[%#]/.test(text)) return "has a % or # in a caption";
  const longest = captionLimits.line(style),
    pages = text.split(PAGE_END);
  return pages.some(
    (page) =>
      page.length > captionLimits.page ||
      page.split("\n").some((line) => line.length > longest),
  )
    ? `has a line over ${longest} characters in a caption`
    : null;
}

/** Why the game cannot show a page that was typed for a caption. */
export function captionPageProblem(page: string, style: number) {
  const unknown = [...page].find((letter) => !LETTERS.test(letter)),
    longest = captionLimits.line(style);
  // The game takes these for places to fill in.
  if (/[%#]/.test(page)) return "A caption cannot have a % or #.";
  if (/[{}]/.test(page)) return "A caption has no codes, so leave out braces.";
  if (unknown) return `The game has no letter “${unknown}”.`;
  if (page.split("\n").some((line) => line.length > longest))
    return `A line can have ${longest} characters. Start a new one.`;
  return page.length > captionLimits.page
    ? `A page can have ${captionLimits.page} characters.`
    : null;
}
