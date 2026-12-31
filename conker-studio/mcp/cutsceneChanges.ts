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
  cameraAt,
  camerasAt,
  eventKind,
  shotsOf,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import { FARTHEST, movePoint } from "../src/studio/scenes/cutsceneCameras.ts";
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
import type { BubbleShape } from "../src/studio/scenes/cutsceneSubtitles.ts";
import {
  addCut,
  cutsceneTimes,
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
import { index, text } from "./toolSchemas.ts";

const shapes = ["speech", "thought", "shout"] as const satisfies BubbleShape[];

const coordinate = z.number().int().min(-FARTHEST).max(FARTHEST);
/** One change to a cutscene. Times are in ticks. */
const step = z.union([
  z.strictObject({
    move: text,
    to: index,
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
  /** Takes away a cut, and the shot before it goes on. */
  z.strictObject({ remove: text }),
  z.strictObject({
    text: index,
    shape: z.enum(shapes).optional(),
    pages: z.array(z.string().max(4096)).min(1).max(126).optional(),
  }),
  z.strictObject({
    camera: index,
    point: index,
    to: z.tuple([coordinate, coordinate, coordinate]),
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
export function describeCutscene(
  { catalog, script, stored, spoken }: ProjectCutscene,
  edit?: CutsceneEdit,
) {
  const times = cutsceneTimes(stored, edit),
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
    original,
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
        ? { text: textOf(value) }
        : isSpeech
          ? { stream: value, name: names.speech(value).name }
          : { sound: value, name: names.effect(value).name }),
      time,
      original,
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
  const textOf = (index: number) => ({
    index,
    ...readText(texts[index] ?? ""),
    ...(texts[index] !== stored.texts[index] && {
      original: readText(stored.texts[index] ?? ""),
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
    parts: times.groups.map(part).sort((a, b) => a.time - b.time),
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
      parts,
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
    parts: parts.filter(
      (part) =>
        ("text" in part && part.text.original) || part.events.some(hasMoved),
    ),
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
  { script, stored, spoken }: ProjectCutscene,
  before: CutsceneEdit | undefined,
  steps: Step[],
): CutsceneEdit | null {
  return steps.reduce<CutsceneEdit | null>((current, step) => {
    const edit = current ?? undefined;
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
  requireThat(cut, `There is no cut with the ID ${id}`, "NOT_FOUND", field);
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
  return movePoint(stored, edit, { track: camera, point }, to, aim === "keep");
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
    `Text ${index} has ${now.pages.length} pages, and that cannot change`,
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
