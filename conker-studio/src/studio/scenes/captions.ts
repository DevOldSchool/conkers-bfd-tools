import type { CutsceneEdit } from "../types.ts";
import { captionStyles, command, eventKind } from "./cutscene.ts";
import { setText, type CutsceneLists } from "./cutsceneEdit.ts";
import { PAGE_END, subtitleAction } from "./cutsceneSubtitles.ts";
import { inOrder, open } from "./cutsceneTimes.ts";
import { captionPageProblem, captionProblem } from "./subtitleText.ts";

/** Words that a command writes at the edge of the picture, without a bubble. */
export interface Caption {
  track: number;
  time: number;
  /** Which of the looks of the game it has. */
  style: number;
  /** The number of its text. */
  index: number;
  /** The game stores them without codes. An empty one shows nothing. */
  pages: string[];
  originals: string[];
  /** When each page after the first comes. Some never do. */
  turns: number[];
  /** When it goes. */
  until: number;
}

export function captionsOf(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
): Caption[] {
  const { events, lists, end } = open(stored, edit);
  return events
    .flatMap((own, track) =>
      inOrder(own).flatMap(({ record, time }, i, all) => {
        const [kind, , value, action, style, index] = record,
          isCaption =
            kind === eventKind.command &&
            value === command.caption &&
            action === subtitleAction.open &&
            captionStyles.includes(style);
        if (!isCaption) return [];
        const pages = (lists.texts[index] ?? "").split(PAGE_END),
          others = all
            .slice(i + 1)
            .filter(
              ({ record: [kind, , value, , other] }) =>
                kind === eventKind.command &&
                value === command.caption &&
                other === style,
            ),
          ends = others.findIndex(
            ({ record }) => record[3] <= subtitleAction.close,
          );
        return [
          {
            track,
            time,
            style,
            index,
            pages,
            originals: (stored.texts[index] ?? "").split(PAGE_END),
            turns: others
              .slice(0, ends < 0 ? others.length : ends)
              .slice(0, pages.length - 1)
              .map(({ time }) => time),
            until: ends < 0 ? end : others[ends].time,
          },
        ];
      }),
    )
    .sort((a, b) => a.time - b.time);
}

/** Changes the words of a caption. Its events turn the pages that it has. */
export function setCaption(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  index: number,
  pages: string[],
): CutsceneEdit | null {
  const caption = captionsOf(stored, edit).find((one) => one.index === index);
  if (!caption) throw Error(`No caption shows text ${index}`);
  const { originals, style } = caption;
  if (pages.length !== originals.length)
    throw Error(
      `This caption has ${originals.length} pages, and that cannot change`,
    );
  const text = pages.join(PAGE_END),
    // What the ROM has can go back, whatever it is.
    problem = pages.some((page, i) => page !== originals[i])
      ? (pages
          .map((page) => captionPageProblem(page, style))
          .find((problem) => problem !== null) ??
        (captionProblem(text, style) && "Enter some text, or a space."))
      : null;
  if (problem) throw Error(problem);
  return setText(stored, edit, index, text);
}
