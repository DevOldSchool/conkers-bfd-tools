import type { StudioController } from "../controller/StudioController.ts";
import { clock, eventKind, ticksPerSecond } from "../scenes/cutscene.ts";
import { setText } from "../scenes/cutsceneEdit.ts";
import { spokenParts } from "../scenes/cutsceneSpeech.ts";
import {
  moveCut,
  moveEvents,
  movementOf,
  setLength,
  withSpeech,
  type CutTime,
  type CutsceneTimes,
  type Movement,
} from "../scenes/cutsceneTimes.ts";
import type { Asset, CutsceneEdit } from "../types.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { spokenSeconds, type Moving } from "./timelineRows.ts";

/** Two decimals are enough to tell one tick from the next. */
export const toSeconds = (ticks: number) =>
  Math.round((ticks * 100) / ticksPerSecond) / 100;
export const toTicks = (seconds: number) =>
  Math.round(seconds * ticksPerSecond);

/** Says which numbers fit, or null if this one does. */
export function timeProblem(
  seconds: number,
  [min, max]: [min: number, max: number],
  where = "",
) {
  const ticks = toTicks(seconds);
  return ticks >= min && ticks <= max
    ? null
    : `Enter ${toSeconds(min)} to ${toSeconds(max)} seconds${where}.`;
}

/** The cut that a shot starts with. The first shot has none to move. */
export const cutOf = (
  { cuts, start }: CutsceneTimes,
  shot: { track: number; from: number },
) =>
  cuts.find(
    ({ time, camera, min, max }) =>
      time === shot.from && camera === shot.track && time > start && min <= max,
  );

function change(
  studio: StudioController,
  script: Asset,
  { edit }: OpenCutscene,
  label: string,
  value: CutsceneEdit | null,
) {
  if (JSON.stringify(edit) !== JSON.stringify(studio.edited[script.id]))
    throw Error("This cutscene has just changed. Try that again.");
  return studio.edit(`Cutscene ${script.native} · ${label}`, [
    { target: script.id, value },
  ]);
}
export const changeCut = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  cut: CutTime,
  time: number,
) =>
  change(
    studio,
    script,
    opened,
    `Cut to camera ${cut.camera} at ${clock(time)}`,
    moveCut(opened.stored, opened.edit, cut, time),
  );
export const changeLength = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  length: number,
) =>
  change(
    studio,
    script,
    opened,
    `Length ${clock(length - opened.times.start)}`,
    setLength(opened.stored, opened.edit, length),
  );

/** What moves when the user moves something, and how far it can go. */
export function movementFor(
  { catalog, edited, tab }: StudioController,
  { original, times }: OpenCutscene,
  moving: Moving,
): Movement {
  if (!("events" in moving))
    return {
      places: [moving],
      back: moving.min - moving.time,
      forth: moving.max - moving.time,
    };
  return moving.events[0].record[0] === eventKind.speech && !tab.isSpeechAlone
    ? withSpeech(
        times,
        spokenParts(original, spokenSeconds(catalog.records, edited)),
        moving,
      )
    : movementOf(times, [moving]);
}
/** What a change is called in the history. */
function movedName(moving: Moving) {
  const { record } = "events" in moving ? moving.events[0] : moving;
  if (record[0] === eventKind.subtitle)
    return "events" in moving ? "Subtitle" : "Subtitle event";
  return record[0] === eventKind.speech
    ? `Speech ${record[2]}`
    : `Sound effect ${record[2]}`;
}
/** Moves something, and what goes with it, so that it is at a time. */
export const moveTo = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  moving: Moving,
  time: number,
) =>
  change(
    studio,
    script,
    opened,
    `${movedName(moving)} at ${clock(time)}`,
    moveEvents(
      opened.stored,
      opened.edit,
      movementFor(studio, opened, moving).places,
      time - moving.time,
    ),
  );
export const changeText = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  index: number,
  text: string,
) =>
  change(
    studio,
    script,
    opened,
    `Subtitle text ${index}`,
    setText(opened.stored, opened.edit, index, text),
  );
