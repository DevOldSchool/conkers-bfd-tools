import { z } from "zod";
import { requireThat } from "../src/studio/catalog.ts";
import { captionsOf, setCaption } from "../src/studio/scenes/captions.ts";
import { eventKind } from "../src/studio/scenes/cutscene.ts";
import { editedCutscene } from "../src/studio/scenes/cutsceneEdit.ts";
import { soundRecord } from "../src/studio/scenes/cutsceneSounds.ts";
import {
  PAGE_END,
  type BubbleShape,
} from "../src/studio/scenes/cutsceneSubtitles.ts";
import {
  cutsceneTimes,
  type EventPlace,
} from "../src/studio/scenes/cutsceneTimes.ts";
import {
  addSound,
  addSpeech,
  addSubtitle,
  isHeld,
  removePart,
  restorePart,
  soundSources,
} from "../src/studio/scenes/partEdits.ts";
import {
  addPage,
  placeRange,
  placeSubtitle,
  removePage,
  restorePage,
  subtitlePages,
  subtitlePlace,
} from "../src/studio/scenes/subtitlePages.ts";
import type { Place } from "../src/studio/scenes/subtitlePlaces.ts";
import {
  pageProblem,
  readPage,
  writePage,
  writeText,
} from "../src/studio/scenes/subtitleText.ts";
import type { CutsceneEdit } from "../src/studio/types.ts";
import type { ProjectCutscene } from "./cutsceneChanges.ts";
import { index, text } from "./toolSchemas.ts";

export const shapes = [
  "speech",
  "thought",
  "shout",
] as const satisfies BubbleShape[];
const words = z.string().max(4096),
  percent = z.number().min(placeRange.min).max(placeRange.max).optional();

/** Steps that add, take away or place subtitles and sounds. */
export const partSteps = [
  /** A new subtitle with one page. */
  z.strictObject({
    subtitle: words,
    at: index,
    /** When it starts to close. Without it, it stays for about two seconds. */
    until: index.optional(),
    shape: z.enum(shapes).default("speech"),
  }),
  /** Another page of a subtitle, from a time on. */
  z.strictObject({ addPageTo: text, at: index, words }),
  /** Takes away a page, counted from 0. */
  z.strictObject({ removePageOf: text, page: index }),
  /** Puts back a page of the original, by its number there. */
  z.strictObject({ restorePageOf: text, page: index }),
  /** Where the bubble of a subtitle is at a time, in percent. */
  z.strictObject({
    place: text,
    at: index,
    /** Null puts it back to where the original has it. */
    to: z
      .strictObject({ across: percent, up: percent, lean: percent })
      .nullable(),
  }),
  z.strictObject({
    sound: index,
    track: index,
    at: index,
    until: index.optional(),
  }),
  z.strictObject({ speech: index, track: index, at: index }),
  /** The words of a caption, which has no bubble. */
  z.strictObject({ caption: index, pages: z.array(words).min(1).max(126) }),
] as const;
export type PartStep = z.output<(typeof partSteps)[number]>;
const names = [
  "subtitle",
  "addPageTo",
  "removePageOf",
  "restorePageOf",
  "place",
  "sound",
  "speech",
  "caption",
];
export const isPartStep = (step: object): step is PartStep =>
  names.some((name) => name in step);

/** What Studio refuses is an answer for the agent, not a fault. */
function allowed<T>(field: string, code: string, change: () => T) {
  try {
    return change();
  } catch (error) {
    requireThat(false, (error as Error).message, code, field);
  }
}

function findSubtitle(
  { stored }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  id: string,
  field: string,
): EventPlace {
  const [first] =
    cutsceneTimes(stored, edit).groups.find(
      ({ events: [first] }) =>
        first.id === id && first.record[0] === eventKind.subtitle,
    )?.events ?? [];
  requireThat(
    first,
    `There is no subtitle with the ID ${id}`,
    "NOT_FOUND",
    field,
  );
  return first;
}
function requirePage(page: string, i: number, field: string) {
  const problem = pageProblem(page, i);
  requireThat(!problem, `${problem}`, "INVALID_INPUT", field);
}

export function changeParts(
  opened: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  step: PartStep,
): CutsceneEdit | null {
  const { catalog, script, stored } = opened;
  if ("subtitle" in step) {
    const { subtitle, at: time, until, shape } = step;
    requirePage(subtitle, 0, "subtitle");
    return allowed("at", "OUT_OF_RANGE", () =>
      addSubtitle(stored, edit, {
        time,
        until,
        text: writeText({ shape, pages: [subtitle] }),
      }),
    );
  }
  if ("addPageTo" in step) {
    const place = findSubtitle(opened, edit, step.addPageTo, "addPageTo");
    requirePage(step.words, 1, "words");
    return allowed("at", "OUT_OF_RANGE", () =>
      addPage(stored, edit, place, {
        time: step.at,
        text: writePage(step.words),
      }),
    );
  }
  if ("removePageOf" in step) {
    const place = findSubtitle(opened, edit, step.removePageOf, "removePageOf");
    return allowed("page", "INVALID_INPUT", () =>
      removePage(stored, edit, place, step.page),
    );
  }
  if ("restorePageOf" in step) {
    const place = findSubtitle(
      opened,
      edit,
      step.restorePageOf,
      "restorePageOf",
    );
    return allowed("page", "INVALID_INPUT", () =>
      restorePage(stored, edit, place, step.page),
    );
  }
  if ("place" in step) {
    const place = findSubtitle(opened, edit, step.place, "place");
    return allowed("to", "INVALID_INPUT", () =>
      placeSubtitle(stored, edit, place, step.at, step.to),
    );
  }
  if ("caption" in step) {
    requireThat(
      captionsOf(stored, edit).some(({ index }) => index === step.caption),
      `No caption shows text ${step.caption}`,
      "NOT_FOUND",
      "caption",
    );
    return allowed("pages", "INVALID_INPUT", () =>
      setCaption(stored, edit, step.caption, step.pages),
    );
  }
  const { track, at: time } = step,
    sources = soundSources(editedCutscene(script, stored, edit), time);
  requireThat(
    sources.some(({ index }) => index === track),
    `Nothing of track ${track} is there at ${time} for a sound to come from`,
    "NOT_FOUND",
    "track",
  );
  if ("speech" in step) {
    const { speech: stream } = step;
    requireThat(
      catalog.records.get(`stream:${stream}`)?.frames,
      `There is no recording ${stream}`,
      "NOT_FOUND",
      "speech",
    );
    return allowed("at", "OUT_OF_RANGE", () =>
      addSpeech(stored, edit, { track, time, stream }),
    );
  }
  const { sound, until } = step,
    record = catalog.records.get(soundRecord(sound));
  requireThat(record, `There is no sound ${sound}`, "NOT_FOUND", "sound");
  return allowed("at", "OUT_OF_RANGE", () =>
    addSound(stored, edit, { track, time, sound, until }, isHeld(record)),
  );
}

/** Takes away a subtitle, recording or sound, if that is what an ID names. */
export function removedPart(
  { stored, spoken }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  id: string,
) {
  const { groups, lateParts } = cutsceneTimes(stored, edit),
    place =
      groups.map(({ events: [first] }) => first).find((one) => one.id === id) ??
      lateParts.find((one) => one.id === id);
  return place && { edit: removePart(stored, edit, place, spoken) };
}
/** Puts one of the original back, if that is what an ID names. */
export function restoredPart(
  { stored }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  id: string,
) {
  const removed = cutsceneTimes(stored, edit).removedParts.find(
    (one) => one.id === id,
  );
  if (!removed) return;
  requireThat(
    !removed.problem,
    `${id} cannot go back. ${removed.problem}`,
    "OUT_OF_RANGE",
    "restore",
  );
  return { edit: restorePart(stored, edit, id) };
}

const named = ([across, up, lean]: Place) => ({ across, up, lean });
/** The pages and the place of a subtitle, and what can be done with them. */
export function describeSubtitle(
  { stored }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  time: number,
) {
  const { originals, removed, room, problem } = subtitlePages(
      stored,
      edit,
      place,
    ),
    { now, original } = subtitlePlace(stored, edit, place, time),
    isMoved = !!original && original.some((value, i) => value !== now[i]),
    added = originals.flatMap((page, i) => (page === null ? i : []));
  return {
    /** When a new page can start. */
    pageRoom: room.map(([min, max]) => ({ min, max })),
    ...(problem && { fixedPages: true }),
    ...(original && added.length && { newPages: added }),
    ...(removed.length && {
      removedPages: removed.map(({ page, text, problem }) => ({
        page,
        text: readPage(text),
        canGoBack: !problem,
      })),
    }),
    place: named(now),
    ...(isMoved && { originalPlace: named(original) }),
  };
}

/** The words that a cutscene shows without a bubble. */
export const describeCaptions = (
  { stored }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
) =>
  captionsOf(stored, edit).map(({ index, time, turns, pages, originals }) => ({
    text: index,
    time,
    turns,
    pages,
    ...(pages.join(PAGE_END) !== originals.join(PAGE_END) && {
      original: originals,
    }),
  }));
