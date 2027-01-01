import { z } from "zod";
import { requireThat } from "../src/studio/catalog.ts";
import {
  cameraValueNames,
  cameraValuesAt,
  changedValues,
  isOnlyKey,
  keyAt,
  removeKey,
  resetCameraValue,
  setCameraValue,
  shotAt,
  valueRange,
  valueScopes,
  valuesOf,
} from "../src/studio/scenes/cameraValues.ts";
import {
  addAnimation,
  moveAnimation,
  removeAnimation,
  restoreAnimation,
  setAnimation,
  setRun,
} from "../src/studio/scenes/animationEdits.ts";
import {
  isNeverPlayed,
  newAnimationProblem,
  runKinds,
  type AnimationRun,
} from "../src/studio/scenes/animationTimes.ts";
import {
  characterAnimations,
  isRunChanged,
  speedOf,
  type CharacterAnimations,
} from "../src/studio/scenes/characterAnimations.ts";
import {
  cameraAt,
  camerasAt,
  eventKind,
  isPlaced,
  shotsOf,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  FARTHEST,
  movePoint,
  resetPoint,
} from "../src/studio/scenes/cutsceneCameras.ts";
import {
  editedCutscene,
  setText,
  withCutsceneEdit,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import { eventLabel } from "../src/studio/scenes/cutsceneEvents.ts";
import { cutsceneNames } from "../src/studio/scenes/cutsceneLinks.ts";
import {
  spokenParts,
  spokenSeconds,
  type SpokenPart,
} from "../src/studio/scenes/cutsceneSpeech.ts";
import {
  addCut,
  cutsceneTimes,
  isNewId,
  listedCuts,
  lengthRange,
  movableCuts,
  moveCut,
  moveEvents,
  movementOf,
  newCutProblem,
  newCutRange,
  removeCut,
  setCutCamera,
  setLength,
  type CutsceneTimes,
  type EventGroup,
  type EventTime,
  type Moving,
  type TimedRecord,
} from "../src/studio/scenes/cutsceneTimes.ts";
import {
  pageProblem,
  readText,
  writeText,
} from "../src/studio/scenes/subtitleText.ts";
import type {
  Asset,
  Catalog,
  CutsceneEdit,
  CutsceneRecord,
  Project,
} from "../src/studio/types.ts";
import {
  changeParts,
  describeCaptions,
  describeSubtitle,
  isPartStep,
  partSteps,
  removedPart,
  restoredPart,
  shapes,
} from "./cutsceneParts.ts";
import { index, text } from "./toolSchemas.ts";

const coordinate = z.number().int().min(-FARTHEST).max(FARTHEST);
/** One change to a cutscene. Times are in ticks. */
const step = z.union([
  z.strictObject({
    move: text,
    // The ROM has animations before the first tick, which can go back there.
    to: z.number().int(),
    /**
     * A recording takes its subtitles and mouth along, unless it goes alone.
     * With "event", only the first event of a subtitle or sound moves.
     */
    scope: z.enum(["all", "alone", "event"]).default("all"),
  }),
  z.strictObject({ length: index }),
  /** A new cut. Its camera stays until the next one. */
  z.strictObject({ cutTo: index, at: index }),
  /** Another camera for the shot that a cut starts. */
  z.strictObject({ cut: text, camera: index }),
  /** Takes away a cut, animation, subtitle, recording or sound. */
  z.strictObject({ remove: text }),
  /** A new animation of a character, which repeats at normal speed. */
  z.strictObject({ character: index, play: index, at: index }),
  /** Another animation in place of one, as fast as that was. */
  z.strictObject({ animation: text, play: index }),
  z.strictObject({
    animation: text,
    /** Null puts back how the original one runs. */
    run: z.enum(runKinds).nullable(),
    /** How long one run takes, or as long as at normal speed. */
    ticks: index.min(1).optional(),
  }),
  /** Puts back what the original has and is gone. Cuts go back with cutTo. */
  z.strictObject({ restore: text }),
  z.strictObject({
    text: index,
    shape: z.enum(shapes).optional(),
    pages: z.array(z.string().max(4096)).min(1).max(126).optional(),
  }),
  z.strictObject({
    camera: index,
    point: index,
    /** Null puts it back, with what turned along and nobody set since. */
    to: z.tuple([coordinate, coordinate, coordinate]).nullable(),
    /** Whether it turns to look at the same things from there. */
    aim: z.enum(["keep", "leave"]).default("keep"),
  }),
  z.strictObject({
    camera: index,
    set: z.enum(cameraValueNames),
    /**
     * What it is at a time, in degrees. Null puts the value back as it was, or
     * takes away the key with "moment".
     */
    to: z.number().nullable(),
    at: index,
    scope: z.enum(valueScopes).default("shot"),
  }),
  ...partSteps,
]);
export const cutsceneSteps = z.array(step).min(1).max(512);
type Step = z.output<typeof step>;

const groupNames: Record<number, string> = {
  [eventKind.subtitle]: "subtitle",
  [eventKind.speech]: "speech",
  [eventKind.sound]: "sound",
  [eventKind.loop]: "looping sound",
};

/** A cutscene in a project, with what is needed to change it. */
export interface ProjectCutscene {
  catalog: Catalog;
  script: Asset;
  stored: CutsceneLists;
  /** When the ROM has recordings, as long as the project makes them. */
  spoken: SpokenPart[];
}
export async function openCutscene(
  catalog: Catalog,
  id: string,
  edits: Project["edits"],
): Promise<ProjectCutscene> {
  const script = catalog.get(id),
    stored = await catalog.cutscene(id);
  return {
    catalog,
    script,
    stored,
    spoken: spokenParts(
      editedCutscene(script, stored),
      spokenSeconds(catalog.records, edits),
    ),
  };
}

const rangeOf = (
  times: CutsceneTimes,
  moving: Moving,
  spoken: SpokenPart[] | null,
) => {
  const { places, back, forth } = movementOf(times, moving, spoken);
  return { places, min: moving.time + back, max: moving.time + forth };
};

/** The times and texts of a cutscene, and how far each can move. */
export function describeCutscene(opened: ProjectCutscene, edit?: CutsceneEdit) {
  const { catalog, script, stored, spoken } = opened,
    times = cutsceneTimes(stored, edit),
    { texts } = edit ? withCutsceneEdit(stored, edit) : stored,
    names = cutsceneNames(catalog, script),
    [shortest, longest] = lengthRange(times);
  const cutscene = editedCutscene(script, stored, edit),
    movable = new Set(movableCuts(times)),
    placeOf = ([x, y, z]: number[]) => [x, y, z];
  const labelOf = ([kind, , value, ...rest]: CutsceneRecord) =>
    eventLabel({ kind, value, arguments: rest }, texts);
  const event = ({ id, record, time, original, min, max }: EventTime) => ({
    id,
    label: labelOf(record),
    time,
    original: isNewId(id) ? null : original,
    min,
    max,
  });
  const part = (group: EventGroup) => {
    const { events, time, original } = group,
      [{ id, record }] = events,
      [kind, , value] = record,
      isSpeech = kind === eventKind.speech,
      alone = rangeOf(times, group, null),
      { places, min, max } = isSpeech ? rangeOf(times, group, spoken) : alone;
    const isMoving = ({ events: [first] }: EventGroup) =>
      places.some(
        ({ track, position }) =>
          track === first.track && position === first.position,
      );
    return {
      id,
      kind: groupNames[kind],
      ...(kind === eventKind.subtitle
        ? {
            text: textOf(value),
            ...describeSubtitle(opened, edit, events[0], time),
          }
        : isSpeech
          ? { stream: value, name: names.speech(value).name }
          : { sound: value, name: names.effect(value).name }),
      time,
      original: group.isNew ? null : original,
      min,
      max,
      ...(isSpeech && {
        takesAlong: times.groups
          .filter((other) => other !== group && isMoving(other))
          .map(({ events: [first] }) => first.id),
        alone: { min: alone.min, max: alone.max },
      }),
      events: events.map(event),
    };
  };
  /** A character that a cutscene starts animations for. */
  function character(track: number) {
    const { subject } = cutscene.tracks[track],
      own = characterAnimations(catalog, script, subject),
      ofTrack = (one: { track: number }) => one.track === track;
    const named = (animation: number) => ({
      animation,
      ...(own?.name(animation) && { name: own.name(animation) }),
    });
    const running = ({ how, ticks }: AnimationRun, animation: number) => ({
      run: how,
      ticks,
      ...(own &&
        how !== "still" && {
          speed: speedOf(own.lengthOf(animation), ticks),
        }),
    });
    return {
      track,
      ...names.character(subject),
      /** The numbers that it can play. */
      count: own?.numbers.length ?? 0,
      animations: times.animations.filter(ofTrack).map((one) => ({
        id: one.id,
        ...named(one.animation),
        time: one.time,
        original: one.originalAnimation === null ? null : one.original,
        min: one.min,
        max: one.max,
        ...running(one.run, one.animation),
        ...(one.originalAnimation !== null &&
          one.originalAnimation !== one.animation && {
            originalAnimation: one.originalAnimation,
          }),
        ...(isRunChanged(one, own?.lengthOf ?? (() => 1)) && {
          originalRun: running(
            one.originalRun!,
            one.originalAnimation ?? one.animation,
          ),
        }),
        ...(isNeverPlayed(one) && { neverPlays: true }),
        ...(one.time >= times.length && { afterEnd: true }),
      })),
      removed: times.removedAnimations
        .filter(ofTrack)
        .map(({ id, animation, time, problem }) => ({
          id,
          ...named(animation),
          time,
          canGoBack: !problem,
        })),
    };
  }
  const textOf = (index: number) => ({
    index,
    ...readText(texts[index] ?? ""),
    ...(texts[index] !== stored.texts[index] && {
      original: index in stored.texts ? readText(stored.texts[index]) : null,
    }),
  });
  /** Some follow a track that has no place. A cut to those does nothing. */
  const canFilm = (camera: number) => {
    for (let time = times.start; time < times.length; time++)
      if (cameraAt(cutscene, camera, time)) return true;
    return false;
  };
  const passed = (events: (TimedRecord & { track: number })[]) =>
    events.map(({ time, record, track }) => ({
      track,
      time,
      label: labelOf(record),
    }));
  return {
    start: times.start,
    length: times.length,
    originalLength: times.originalLength,
    lengthRange: { min: shortest, max: longest },
    cuts: listedCuts(times).map((cut) => ({
      id: cut.id,
      camera: cut.camera,
      time: cut.time,
      original: cut.originalCamera === null ? null : cut.original,
      ...(cut.originalCamera !== null &&
        cut.originalCamera !== cut.camera && {
          originalCamera: cut.originalCamera,
        }),
      // It comes back if the cutscene gets longer.
      ...(cut.time >= times.length && { afterEnd: true }),
      // The first one only sets the camera that the cutscene opens with.
      ...(movable.has(cut) && { min: cut.min, max: cut.max }),
    })),
    /** Cuts of the original that are gone. */
    removedCuts: times.removed,
    cameras: cutscene.tracks
      .filter(({ kind, points }) => kind === trackKind.camera && points.length)
      .map(({ index, points }) => ({
        track: index,
        ...(!canFilm(index) && { canFilm: false }),
        // What it does in between is in its keys.
        shots: shotsOf(cutscene, index).map(({ from, to }) => ({
          from,
          to,
          ...cameraValuesAt(cutscene.tracks[index], from),
        })),
        points: points.map(placeOf),
        ...(edit?.paths?.[index] && {
          original: stored.paths[index]?.map(placeOf),
        }),
        ...(edit?.keys?.[index] && {
          changed: changedValues(stored, edit, cutscene, index),
        }),
      })),
    characters: cutscene.tracks
      .filter((track) => track.kind === trackKind.actor && isPlaced(track))
      .map(({ index }) => character(index)),
    captions: describeCaptions(opened, edit),
    parts: times.groups.map(part).sort((a, b) => a.time - b.time),
    /** Subtitles, recordings and sounds of the original that are gone. */
    removedParts: times.removedParts.map(
      ({ id, track, time, record, problem }) => ({
        id,
        track,
        kind: groupNames[record[0]],
        time,
        // Its words are those of the original again.
        label: labelOf(record),
        canGoBack: !problem,
      }),
    ),
    /** New ones that a shorter cutscene no longer reaches. */
    lateParts: times.lateParts.map(({ id, track, time, record }) => ({
      id,
      track,
      kind: groupNames[record[0]],
      time,
      label: labelOf(record),
    })),
    /** Events that a shorter cutscene no longer reaches. */
    lost: passed(times.lost),
    /** Events that only a longer one reaches. */
    gained: passed(times.gained),
  };
}

/** Only what differs from the ROM. */
export function describeCutsceneEdit(
  opened: ProjectCutscene,
  edit: CutsceneEdit,
) {
  const {
      cuts,
      cameras,
      characters,
      parts,
      captions,
      lengthRange: _,
      ...rest
    } = describeCutscene(opened, edit),
    hasMoved = ({
      time,
      original,
    }: {
      time: number;
      original: number | null;
    }) => time !== original;
  return {
    kind: edit.kind,
    ...rest,
    cuts: cuts.filter((cut) => "originalCamera" in cut || hasMoved(cut)),
    cameras: cameras.filter(({ original, changed }) => original || changed),
    characters: characters
      .map(({ animations, ...rest }) => ({
        ...rest,
        animations: animations.filter(
          (one) =>
            "originalAnimation" in one || "originalRun" in one || hasMoved(one),
        ),
      }))
      .filter(({ animations, removed }) => animations.length || removed.length),
    parts: parts.filter(
      (part) =>
        ("text" in part &&
          ("original" in part.text || "originalPlace" in part)) ||
        part.events.some(hasMoved),
    ),
    captions: captions.filter((caption) => "original" in caption),
  };
}

function requireTime(
  time: number,
  { min, max }: { min: number; max: number },
  name: string,
) {
  requireThat(
    time >= min && time <= max,
    min === max
      ? `${name} cannot move from ${min}`
      : `${name} can be from ${min} to ${max}`,
    "OUT_OF_RANGE",
  );
}

/** Applies the steps in order. Nothing if all is as in the ROM then. */
export function changeCutscene(
  opened: ProjectCutscene,
  before: CutsceneEdit | undefined,
  steps: Step[],
): CutsceneEdit | null {
  const { script, stored, spoken } = opened;
  return steps.reduce<CutsceneEdit | null>((current, step) => {
    const edit = current ?? undefined;
    if (isPartStep(step)) return changeParts(opened, edit, step);
    if ("restore" in step) {
      const part = restoredPart(opened, edit, step.restore);
      if (part) return part.edit;
    }
    if ("play" in step || "run" in step || "restore" in step)
      return changeAnimations(opened, edit, step);
    if ("remove" in step) {
      const part = removedPart(opened, edit, step.remove);
      if (part) return part.edit;
      const one = cutsceneTimes(stored, edit).animations.find(
        ({ id }) => id === step.remove,
      );
      if (one) return removeAnimation(stored, edit, one);
    }
    if ("text" in step) return changeText(stored, edit, step);
    if ("cutTo" in step || "cut" in step || "remove" in step)
      return changeCuts(script, stored, edit, step);
    if ("set" in step) return changeValue(script, stored, edit, step);
    if ("camera" in step) return changeCamera(stored, edit, step);
    const times = cutsceneTimes(stored, edit);
    if ("length" in step) {
      const [min, max] = lengthRange(times);
      requireTime(step.length, { min, max }, "The length");
      return setLength(stored, edit, step.length);
    }
    const { move, to, scope } = step,
      cut = movableCuts(times).find(({ id }) => id === move);
    if (cut) {
      requireTime(to, cut, "Cut " + move);
      return moveCut(stored, edit, cut, to);
    }
    const animation = times.animations.find(({ id }) => id === move);
    if (animation) {
      requireTime(to, animation, "Animation " + move);
      return moveAnimation(stored, edit, animation, to);
    }
    const group = times.groups.find(({ events: [first] }) => first.id === move),
      moving =
        scope !== "event" && group
          ? group
          : times.groups
              .flatMap(({ events }) => events)
              .find(({ id }) => id === move);
    requireThat(
      moving,
      `Nothing with the ID ${move} can move`,
      "NOT_FOUND",
      "move",
    );
    const range = rangeOf(times, moving, scope === "all" ? spoken : null);
    requireTime(to, range, "Event " + move);
    return moveEvents(stored, edit, range.places, to - moving.time);
  }, before ?? null);
}

function changeAnimations(
  { catalog, script, stored }: ProjectCutscene,
  edit: CutsceneEdit | undefined,
  step: Extract<
    Step,
    { play: number } | { run: unknown } | { restore: string }
  >,
) {
  const times = cutsceneTimes(stored, edit);
  if ("restore" in step) {
    const { restore: id } = step,
      gone = times.removedAnimations.find((one) => one.id === id);
    requireThat(
      gone,
      `Nothing with the ID ${id} was removed`,
      "NOT_FOUND",
      "restore",
    );
    requireThat(
      !gone.problem,
      `Animation ${id} cannot go back to ${gone.time}. ${gone.problem}`,
      "OUT_OF_RANGE",
      "restore",
    );
    return restoreAnimation(stored, edit, id);
  }
  const { bindings } = edit ? withCutsceneEdit(stored, edit) : stored;
  /** What the character of a track can play. */
  function ownOf(track: number, field: string) {
    const [kind, subject] = bindings[track] ?? [],
      own =
        kind === trackKind.actor
          ? characterAnimations(catalog, script, subject)
          : null;
    requireThat(
      own,
      `Track ${track} is not a character that can play animations`,
      "NOT_FOUND",
      field,
    );
    return own;
  }
  function requireAnimation(own: CharacterAnimations, animation: number) {
    requireThat(
      own.numbers.includes(animation),
      `This character has no animation ${animation}`,
      "NOT_FOUND",
      "play",
    );
  }
  if ("character" in step) {
    const { character, play, at } = step,
      own = ownOf(character, "character"),
      problem = newAnimationProblem(times, character, at);
    requireAnimation(own, play);
    requireThat(!problem, `${problem}`, "OUT_OF_RANGE", "at");
    return addAnimation(
      stored,
      edit,
      { track: character, time: at, animation: play },
      own.lengthOf,
    );
  }
  const one = times.animations.find(({ id }) => id === step.animation);
  requireThat(
    one,
    `There is no animation with the ID ${step.animation}`,
    "NOT_FOUND",
    "animation",
  );
  const own = ownOf(one.track, "animation");
  if ("play" in step) {
    if (step.play !== one.originalAnimation) requireAnimation(own, step.play);
    return setAnimation(stored, edit, one, step.play, own.lengthOf);
  }
  const { run: how, ticks } = step;
  if (how === null) {
    requireThat(
      one.originalAnimation !== null && ticks === undefined,
      "Only an animation of the original can go back, without a time",
      "INVALID_INPUT",
      "run",
    );
    return setRun(stored, edit, one, null);
  }
  requireThat(
    how !== "once" || one.run.how === "once" || !own.repeats(one.animation),
    `Animation ${one.animation} starts again where it should hold its last pose. Use repeat or fit`,
    "INVALID_INPUT",
    "run",
  );
  const hasSpeed = how === "repeat" || how === "once";
  requireThat(
    ticks === undefined || (hasSpeed && ticks <= one.room),
    hasSpeed
      ? `A run can take 1 to ${one.room}, until the next animation`
      : `With "${how}" the game sets how long it takes`,
    "OUT_OF_RANGE",
    "ticks",
  );
  return setRun(stored, edit, one, {
    how,
    ticks: ticks ?? own.lengthOf(one.animation),
  });
}

function changeCuts(
  script: Asset,
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  step: Extract<Step, { cutTo: number } | { cut: string } | { remove: string }>,
) {
  const times = cutsceneTimes(stored, edit),
    cutscene = editedCutscene(script, stored, edit);
  function requireCamera(camera: number, time: number, field: string) {
    requireThat(
      camerasAt(cutscene, time).includes(camera),
      `Track ${camera} is not a camera that can film at ${time}`,
      "NOT_FOUND",
      field,
    );
  }
  if ("cutTo" in step) {
    const { cutTo, at } = step,
      problem = newCutProblem(times, at);
    const [min, max] = newCutRange(times);
    requireThat(
      !problem,
      !times.cuts.length || min > max
        ? `${problem}`
        : `${problem}. It can be from ${min} to ${max}`,
      "OUT_OF_RANGE",
      "at",
    );
    requireCamera(cutTo, at, "cutTo");
    return addCut(stored, edit, at, cutTo);
  }
  const id = "cut" in step ? step.cut : step.remove,
    field = "cut" in step ? "cut" : "remove",
    cut = times.cuts.find((cut) => cut.id === id && !cut.isEcho);
  requireThat(
    cut,
    field === "cut"
      ? `There is no cut with the ID ${id}`
      : `Nothing with the ID ${id} can be removed`,
    "NOT_FOUND",
    field,
  );
  if ("cut" in step) {
    requireCamera(step.camera, Math.max(cut.time, times.start), "camera");
    return setCutCamera(stored, edit, cut, step.camera);
  }
  requireThat(
    cut !== times.cuts[0] && cut.time > times.start,
    "A cutscene cannot do without the cut that it opens with. Change its camera instead",
    "INVALID_INPUT",
    field,
  );
  return removeCut(stored, edit, cut);
}

function changeCamera(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { camera, point, to, aim }: Extract<Step, { point: number }>,
) {
  const { bindings, paths } = edit ? withCutsceneEdit(stored, edit) : stored;
  requireThat(
    bindings[camera]?.[0] === trackKind.camera && paths[camera]?.[point],
    `Track ${camera} is not a camera with a point ${point}`,
    "NOT_FOUND",
    "camera",
  );
  const place = { track: camera, point };
  return to
    ? movePoint(stored, edit, place, to, aim === "keep")
    : resetPoint(stored, edit, place);
}

function changeValue(
  script: Asset,
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { camera, set: name, to, at, scope }: Extract<Step, { set: string }>,
) {
  const cutscene = editedCutscene(script, stored, edit),
    track = cutscene.tracks[camera];
  requireThat(
    track?.kind === trackKind.camera && track.points.length,
    `Track ${camera} is not a camera with a path`,
    "NOT_FOUND",
    "camera",
  );
  requireThat(
    valuesOf(track).includes(name),
    `Camera ${camera} follows something, so its ${name} cannot be set`,
    "INVALID_INPUT",
    "set",
  );
  const place = { track: camera, name, time: at };
  if (to === null && scope !== "moment") {
    requireThat(
      scope === "camera",
      "Only all shots of a camera can go back together. Use the scope camera",
      "INVALID_INPUT",
      "scope",
    );
    return resetCameraValue(stored, edit, place);
  }
  requireThat(
    shotAt(cutscene, camera, at),
    `Camera ${camera} is not live at ${at}`,
    "OUT_OF_RANGE",
    "at",
  );
  if (to === null) {
    requireThat(
      keyAt(track, place),
      `The ${name} of camera ${camera} has no key at ${at}`,
      "NOT_FOUND",
      "at",
    );
    requireThat(
      !isOnlyKey(stored, track, name),
      `This is the only key for the ${name} of camera ${camera}`,
    );
    return removeKey(stored, edit, place);
  }
  const [min, max] = valueRange(cutscene, place, scope);
  // A stored value is a float, so the end of a range has more decimals.
  requireThat(
    to >= min - 0.01 && to <= max + 0.01,
    `The ${name} can be from ${min.toFixed(2)} to ${max.toFixed(2)} there`,
    "OUT_OF_RANGE",
    "to",
  );
  return setCameraValue(stored, edit, place, scope, to);
}

function changeText(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { text: index, shape, pages }: Extract<Step, { text: number }>,
) {
  const { texts, events } = edit ? withCutsceneEdit(stored, edit) : stored;
  requireThat(
    events
      .flat()
      .some(
        ([kind, , value]) => kind === eventKind.subtitle && value === index,
      ),
    `No subtitle shows text ${index}`,
    "NOT_FOUND",
    "text",
  );
  const now = readText(texts[index] ?? "");
  // The events that turn them stay as they are.
  requireThat(
    !pages || pages.length === now.pages.length,
    `Text ${index} has ${now.pages.length} pages, and this cannot change that. Use addPageTo or removePageOf`,
  );
  pages?.forEach((page, i) => {
    const problem = pageProblem(page, i);
    requireThat(!problem, `Page ${i} of text ${index}: ${problem}`);
  });
  return setText(
    stored,
    edit,
    index,
    writeText({ shape: shape ?? now.shape, pages: pages ?? now.pages }),
  );
}
