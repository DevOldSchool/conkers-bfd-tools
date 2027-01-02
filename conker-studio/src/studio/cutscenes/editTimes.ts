import type { StudioController } from "../controller/StudioController.ts";
import {
  addAnimation,
  moveAnimation,
  removeAnimation,
  restoreAnimation,
  setAnimation,
  setRun,
} from "../scenes/animationEdits.ts";
import type {
  AnimationRun,
  AnimationTime,
  RemovedAnimation,
} from "../scenes/animationTimes.ts";
import {
  runText,
  type CharacterAnimations,
} from "../scenes/characterAnimations.ts";
import {
  clock,
  eventKind,
  ticksPerSecond,
  toSeconds,
} from "../scenes/cutscene.ts";
import {
  addKey,
  removeKey,
  resetCameraValue,
  setCameraValue,
  type CameraValue,
  type ValuePlace,
  type ValueScope,
} from "../scenes/cameraValues.ts";
import {
  movePoint,
  resetCamera,
  resetPoint,
  type CameraPoint,
} from "../scenes/cutsceneCameras.ts";
import { setCaption } from "../scenes/captions.ts";
import { setText } from "../scenes/cutsceneEdit.ts";
import type { Vector } from "../scenes/cutscenePath.ts";
import { spokenParts, spokenSeconds } from "../scenes/cutsceneSpeech.ts";
import {
  addCut,
  cutsceneTimes,
  moveCut,
  moveEvents,
  movableCuts,
  movementOf,
  removeCut,
  setCutCamera,
  setLength,
  type CutTime,
  type CutsceneTimes,
  type EventPlace,
  type EventTime,
  type Movement,
  type Moving,
  type RemovedPart,
  type TimedRecord,
} from "../scenes/cutsceneTimes.ts";
import type { Asset, CutsceneEdit } from "../types.ts";
import {
  addSound,
  addSpeech,
  addSubtitle,
  removePart,
  restorePart,
  type NewSound,
} from "../scenes/partEdits.ts";
import {
  addPage,
  placeSubtitle,
  removePage,
  restorePage,
} from "../scenes/subtitlePages.ts";
import type { OpenCutscene } from "./loadCutscene.ts";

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
  times: CutsceneTimes,
  shot: { track: number; from: number },
) =>
  movableCuts(times).find(
    ({ time, camera }) => time === shot.from && camera === shot.track,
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
export const newCut = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  time: number,
  camera: number,
) =>
  change(
    studio,
    script,
    opened,
    `New cut to camera ${camera} at ${clock(time)}`,
    addCut(opened.stored, opened.edit, time, camera),
  );
export const takeCut = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  cut: CutTime,
) =>
  change(
    studio,
    script,
    opened,
    `Cut at ${clock(cut.time)} removed`,
    removeCut(opened.stored, opened.edit, cut),
  );
export const changeCutCamera = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  cut: CutTime,
  camera: number,
) =>
  change(
    studio,
    script,
    opened,
    `Shot at ${clock(Math.max(cut.time, opened.times.start))} with camera ${camera}`,
    setCutCamera(opened.stored, opened.edit, cut, camera),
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
  return movementOf(
    times,
    moving,
    tab.isSpeechAlone
      ? null
      : spokenParts(original, spokenSeconds(catalog.records, edited)),
  );
}
/** What a change is called in the history. */
function movedName(moving: Moving) {
  if ("animation" in moving) return `Animation ${moving.animation}`;
  if ("events" in moving) return partName(moving.events[0]);
  const { record } = moving;
  return record[0] === eventKind.subtitle
    ? "Subtitle event"
    : partName({ record });
}
/** What a subtitle, recording or sound is called there. */
function partName({ record: [kind, , value] }: Pick<TimedRecord, "record">) {
  if (kind === eventKind.subtitle) return "Subtitle";
  return kind === eventKind.speech
    ? `Speech ${value}`
    : `Sound effect ${value}`;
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
    "animation" in moving
      ? moveAnimation(opened.stored, opened.edit, moving, time)
      : moveEvents(
          opened.stored,
          opened.edit,
          movementFor(studio, opened, moving).places,
          time - moving.time,
        ),
  );
export const newAnimation = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: { track: number; time: number; animation: number },
  { lengthOf }: CharacterAnimations,
) =>
  change(
    studio,
    script,
    opened,
    `New animation ${place.animation} at ${clock(place.time)}`,
    addAnimation(opened.stored, opened.edit, place, lengthOf),
  );
export const takeAnimation = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  one: AnimationTime,
) =>
  change(
    studio,
    script,
    opened,
    `Animation ${one.animation} at ${clock(one.time)} removed`,
    removeAnimation(opened.stored, opened.edit, one),
  );
export const putAnimationBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  { id, animation, time }: RemovedAnimation,
) =>
  change(
    studio,
    script,
    opened,
    `Animation ${animation} at ${clock(time)} put back`,
    restoreAnimation(opened.stored, opened.edit, id),
  );
export const changeAnimation = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  one: AnimationTime,
  animation: number,
  { lengthOf }: CharacterAnimations,
) =>
  change(
    studio,
    script,
    opened,
    `Animation ${animation} instead of ${one.animation} at ${clock(one.time)}`,
    setAnimation(opened.stored, opened.edit, one, animation, lengthOf),
  );
/** Changes how an animation runs. Null puts back what the ROM has. */
export const changeRun = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  one: AnimationTime,
  run: AnimationRun | null,
  { lengthOf }: CharacterAnimations,
) =>
  change(
    studio,
    script,
    opened,
    `Animation ${one.animation} at ${clock(one.time)} · ${
      !run
        ? "plays as in the original"
        : run.how === "fit"
          ? "once, until the next one"
          : runText(run, lengthOf(one.animation)).toLowerCase()
    }`,
    setRun(opened.stored, opened.edit, one, run),
  );
/** The cutscene with a point of a camera somewhere else. */
export const movedPoint = (
  { tab }: StudioController,
  { stored, edit }: OpenCutscene,
  place: CameraPoint,
  to: Vector,
) => movePoint(stored, edit, place, to, !tab.isAimFixed);
export const changePoint = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: CameraPoint,
  to: Vector,
) =>
  change(
    studio,
    script,
    opened,
    `Camera ${place.track} · point ${place.point + 1}`,
    movedPoint(studio, opened, place, to),
  );
export const putPointBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: CameraPoint,
) =>
  change(
    studio,
    script,
    opened,
    `Camera ${place.track} · point ${place.point + 1} back to the original`,
    resetPoint(opened.stored, opened.edit, place),
  );
export const putCameraBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  track: number,
) =>
  change(
    studio,
    script,
    opened,
    `Camera ${track} back to the original`,
    resetCamera(opened.stored, opened.edit, track),
  );
/** What a value of a camera is called. */
export const valueNames: Record<CameraValue, string> = {
  yaw: "Turn",
  pitch: "Tilt",
  roll: "Roll",
  fieldOfView: "Field of view",
};
const valueLabel = ({ track, name }: Omit<ValuePlace, "time">) =>
  `Camera ${track} · ${valueNames[name].toLowerCase()}`;
export const changeValue = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: ValuePlace,
  scope: ValueScope,
  value: number,
) =>
  change(
    studio,
    script,
    opened,
    valueLabel(place),
    setCameraValue(opened.stored, opened.edit, place, scope, value),
  );
/** Adds a key at a time, or takes away the one that is there. */
export const toggleKey = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: ValuePlace,
  hasKey: boolean,
) =>
  change(
    studio,
    script,
    opened,
    `${valueLabel(place)} · ${hasKey ? "key removed" : "new key"}`,
    (hasKey ? removeKey : addKey)(opened.stored, opened.edit, place),
  );
export const putValueBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  place: Omit<ValuePlace, "time">,
) =>
  change(
    studio,
    script,
    opened,
    `${valueLabel(place)} back to the original`,
    resetCameraValue(opened.stored, opened.edit, place),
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
export const changeCaption = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  index: number,
  pages: string[],
) =>
  change(
    studio,
    script,
    opened,
    `Caption text ${index}`,
    setCaption(opened.stored, opened.edit, index, pages),
  );

/** What a new subtitle or page says until the user types its words. */
const PLACEHOLDER = "...";
/** Adds something, and gives the ID of what is new if the project has it. */
async function addNew(
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  label: string,
  value: CutsceneEdit | null,
) {
  const idsOf = ({ groups }: CutsceneTimes) =>
      groups.map(({ events: [first] }) => first.id),
    before = new Set(idsOf(opened.times)),
    isAdded = await change(studio, script, opened, label, value);
  if (!isAdded) return null;
  const now = cutsceneTimes(opened.stored, value ?? undefined);
  return idsOf(now).find((id) => !before.has(id)) ?? null;
}
export const newSubtitle = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  time: number,
) =>
  addNew(
    studio,
    script,
    opened,
    `New subtitle at ${clock(time)}`,
    addSubtitle(opened.stored, opened.edit, { time, text: PLACEHOLDER }),
  );
export const newSound = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  sound: NewSound,
  /** Whether it plays until something stops it. */
  isHeld: boolean,
) =>
  addNew(
    studio,
    script,
    opened,
    `New sound effect ${sound.sound} at ${clock(sound.time)}`,
    addSound(opened.stored, opened.edit, sound, isHeld),
  );
export const newSpeech = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  speech: { track: number; time: number; stream: number },
) =>
  addNew(
    studio,
    script,
    opened,
    `New speech ${speech.stream} at ${clock(speech.time)}`,
    addSpeech(opened.stored, opened.edit, speech),
  );
/** Takes away a subtitle, recording or sound, by what starts it. */
export const takePart = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  first: EventPlace & TimedRecord,
) =>
  change(
    studio,
    script,
    opened,
    `${partName(first)} at ${clock(first.time)} removed`,
    removePart(
      opened.stored,
      opened.edit,
      first,
      spokenParts(
        opened.original,
        spokenSeconds(studio.catalog.records, studio.edited),
      ),
    ),
  );
export const putPartBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  part: RemovedPart,
) =>
  change(
    studio,
    script,
    opened,
    `${partName(part)} at ${clock(part.time)} put back`,
    restorePart(opened.stored, opened.edit, part.id),
  );
export const newPage = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  subtitle: EventPlace,
  time: number,
) =>
  change(
    studio,
    script,
    opened,
    `New page of a subtitle at ${clock(time)}`,
    addPage(opened.stored, opened.edit, subtitle, { time, text: PLACEHOLDER }),
  );
export const takePage = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  subtitle: EventPlace,
  page: number,
) =>
  change(
    studio,
    script,
    opened,
    `Page ${page + 1} of a subtitle removed`,
    removePage(opened.stored, opened.edit, subtitle, page),
  );
export const putPageBack = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  subtitle: EventPlace,
  page: number,
) =>
  change(
    studio,
    script,
    opened,
    "Page of a subtitle put back",
    restorePage(opened.stored, opened.edit, subtitle, page),
  );
/** Moves a bubble. Nothing puts it back to where the ROM has it. */
export const changePlace = (
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
  { track, position, time: from }: EventTime,
  time: number,
  to: Parameters<typeof placeSubtitle>[4],
) =>
  change(
    studio,
    script,
    opened,
    `Place of the subtitle at ${clock(from)}${to ? "" : " back to the original"}`,
    placeSubtitle(opened.stored, opened.edit, { track, position }, time, to),
  );
