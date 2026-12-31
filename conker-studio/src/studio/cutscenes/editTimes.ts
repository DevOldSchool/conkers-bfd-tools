import type { StudioController } from "../controller/StudioController.ts";
import { clock, ticksPerSecond } from "../scenes/cutscene.ts";
import {
  moveCut,
  setLength,
  type CutTime,
  type CutsceneTimes,
} from "../scenes/cutsceneTimes.ts";
import type { Asset, CutsceneEdit } from "../types.ts";
import type { OpenCutscene } from "./loadCutscene.ts";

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
