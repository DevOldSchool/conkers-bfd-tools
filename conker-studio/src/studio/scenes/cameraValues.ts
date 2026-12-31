import type { CutsceneEdit } from "../types.ts";
import {
  channel,
  fieldOfView,
  lookMode,
  readTrack,
  shots,
  trackKind,
  valueAt,
  zoom,
  zoomRange,
  type Cutscene,
  type CutsceneTrack,
  type StoredKey,
} from "./cutscene.ts";
import { isTurnedByKeys, ownAim } from "./cutsceneCameras.ts";
import {
  cutsceneEditOf,
  cutsceneLength,
  cutsceneStart,
  editedCutscene,
  withCutsceneEdit,
  type CutsceneLists,
} from "./cutsceneEdit.ts";
import {
  dropKey,
  isSame,
  SAME,
  isSameView,
  isTurningPoint,
  keysOf,
  landOf,
  momentOf,
  readKeys,
  setKey,
  shiftKeys,
  strangeness,
  withKeys,
  type Stretch,
} from "./cutsceneKeys.ts";

/** What can be set by hand, in degrees. */
export const cameraValues = {
  /** To the left. */
  yaw: channel.yaw,
  /** Up. */
  pitch: channel.pitch,
  /** Leans to the left. */
  roll: channel.roll,
  /** How much the picture shows from top to bottom. */
  fieldOfView: channel.zoom,
};
export type CameraValue = keyof typeof cameraValues;
export const cameraValueNames = Object.keys(cameraValues) as CameraValue[];

/** What a change of a value is for. A moment gets a key of its own. */
export const valueScopes = ["shot", "camera", "moment"] as const;
export type ValueScope = (typeof valueScopes)[number];

/** A value of a camera at a time when it is live. */
export interface ValuePlace {
  track: number;
  name: CameraValue;
  time: number;
}

/** A camera that follows something turns by itself. */
export const valuesOf = (camera: CutsceneTrack) =>
  cameraValueNames.filter(
    (name) => isTurnedByKeys(camera) || !isDirection(name),
  );
const viewUp = (camera: CutsceneTrack, time: number) =>
  fieldOfView.y + zoom(valueAt(camera, channel.zoomY, time));
/** What the game makes of a value. It limits how far a camera can zoom. */
export function cameraValue(
  camera: CutsceneTrack,
  name: CameraValue,
  time: number,
) {
  const value = valueAt(camera, cameraValues[name], time) ?? 0;
  return name === "fieldOfView" ? viewUp(camera, time) + zoom(value) : value;
}

/** Whole turns are fine, since some stored cameras make them. */
const MOST_TURNS = 3600;
const STRAIGHT_UP = 90;

const stretchesOf = (cutscene: Cutscene, track: number): Stretch[] =>
  shots(cutscene).filter((shot) => shot.track === track);
const isIn = ({ from, to }: Stretch, time: number) => time >= from && time < to;
/** The shot of a camera at a time. The last one includes the end. */
export const shotAt = (cutscene: Cutscene, track: number, time: number) =>
  stretchesOf(cutscene, track).find(
    (shot) =>
      isIn(shot, time) || (time === shot.to && time === cutscene.length),
  );

/** From and to which number a value can go, with all that changes with it. */
export function valueRange(
  cutscene: Cutscene,
  { track, name, time }: ValuePlace,
  scope: ValueScope,
): [min: number, max: number] {
  const camera = cutscene.tracks[track];
  if (name === "fieldOfView") {
    const middle = viewUp(camera, time);
    return [middle + zoomRange.min, middle + zoomRange.max];
  }
  if (name !== "pitch") return [-MOST_TURNS, MOST_TURNS];
  const now = cameraValue(camera, name, time),
    all = stretchesOf(cutscene, track),
    shot = shotAt(cutscene, track, time),
    own = camera.values.get(cameraValues[name]) ?? [],
    share =
      scope === "moment" && shot
        ? momentOf(own, time, shot, landOf(all, shot)).share
        : () => 1;
  let [down, up] = [-Infinity, Infinity];
  for (const { from, to } of scope === "camera" || !shot ? all : [shot])
    for (let at = from; at <= to; at++) {
      const part = share(at),
        value = cameraValue(camera, name, at);
      if (!part) continue;
      // One that is past straight up already can stay there.
      up = Math.min(up, Math.max(0, STRAIGHT_UP - value) / part);
      down = Math.max(down, Math.min(0, -STRAIGHT_UP - value) / part);
    }
  return [now + Math.max(down, -MOST_TURNS), now + Math.min(up, MOST_TURNS)];
}

const isDirection = (name: CameraValue) => name === "yaw" || name === "pitch";
const romKeys = (stored: CutsceneLists, track: number, name: CameraValue) =>
  keysOf(stored.keys[track] ?? [], cameraValues[name]);
/** With which a camera on another path looks at what the ROM shows there. */
const aimedKeys = (
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
  name: CameraValue,
) =>
  isDirection(name) && lists.bindings[track]?.[1] === lookMode.angles
    ? keysOf(ownAim(stored, lists, track), cameraValues[name])
    : romKeys(stored, track, name);
/**
 * The keys to go back to. An edit does not say whether the camera turned with
 * its path, but the shape of its turn and tilt does.
 */
function originalKeys(
  stored: CutsceneLists,
  lists: CutsceneLists,
  all: Stretch[],
  track: number,
  name: CameraValue,
) {
  const directions = (["yaw", "pitch"] as const).map((each) => ({
      each,
      id: cameraValues[each],
      now: keysOf(lists.keys[track] ?? [], cameraValues[each]),
      rom: romKeys(stored, track, each),
      aimed: aimedKeys(stored, lists, track, each),
    })),
    own = directions.find(({ each }) => each === name);
  if (!own) return romKeys(stored, track, name);
  // One that nobody changed since tells it for sure.
  const known = directions.find(
    ({ now, rom, aimed }) => isSame(now, rom) !== isSame(now, aimed),
  );
  if (known) return isSame(known.now, known.aimed) ? own.aimed : own.rom;
  const [rom, aimed] = (["rom", "aimed"] as const).map((from) =>
    directions.reduce(
      (sum, each) => sum + strangeness(each.now, each[from], each.id, all),
      0,
    ),
  );
  return aimed <= rom ? own.aimed : own.rom;
}

const cutsceneOf = (lists: CutsceneLists) =>
  editedCutscene(
    { length: cutsceneLength(lists), start: cutsceneStart(lists) },
    lists,
  );
function open(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, name }: Omit<ValuePlace, "time">,
) {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored;
  if (lists.bindings[track]?.[0] !== trackKind.camera || !lists.keys[track])
    throw Error("This camera is no longer there");
  const cutscene = cutsceneOf(lists),
    id = cameraValues[name],
    keys = lists.keys[track],
    own = stored.keys[track] ?? [],
    all = stretchesOf(cutscene, track),
    original = originalKeys(stored, lists, all, track, name);
  const put = (next: StoredKey[]) =>
    cutsceneEditOf(stored, {
      ...lists,
      keys: lists.keys.with(track, withKeys(keys, id, next, own)),
    });
  return {
    cutscene,
    all,
    id,
    original,
    now: keysOf(keys, id),
    put,
    /**
     * One that looks like an original is that one, unless it has keys that the
     * original does not have. They were added for later.
     */
    settle: (next: StoredKey[], time?: number) =>
      put(
        [
          original,
          romKeys(stored, track, name),
          aimedKeys(stored, lists, track, name),
        ].find((list) => {
          const known = new Set(list.map(([at]) => at));
          return (
            next.every(
              (key) =>
                !isTurningPoint(key) || key[0] === time || known.has(key[0]),
            ) && isSameView(next, list, id, all)
          );
        }) ?? next,
      ),
  };
}

/** Changes a value for all of a shot or camera, or at one time. */
export function setCameraValue(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: ValuePlace,
  scope: ValueScope,
  value: number,
): CutsceneEdit | null {
  const { cutscene, all, id, now, settle } = open(stored, edit, place),
    { track, name, time } = place,
    camera = cutscene.tracks[track],
    shot = shotAt(cutscene, track, time);
  if (!shot && scope !== "camera")
    throw Error("This camera is not live at that time");
  const raw = readKeys(now, id, time),
    // Past the limit, the game would show no change until it is reached.
    stands = name === "fieldOfView" ? zoom(raw) : raw,
    by = stands + value - cameraValue(camera, name, time) - raw;
  if (scope === "moment") {
    // It asks for a key, also if that only holds the value for now.
    if (Math.abs(by) < SAME && !keyAt(camera, place))
      return addKey(stored, edit, place);
    return settle(setKey(now, id, time, by, shot!, landOf(all, shot!)), time);
  }
  const everywhere = { from: -Infinity, to: Infinity },
    land = scope === "camera" ? everywhere : landOf(all, shot!);
  return settle(shiftKeys(now, id, by, land, cutscene.start));
}

const pointsOf = (camera: CutsceneTrack, name: CameraValue) =>
  (camera.values.get(cameraValues[name]) ?? []).filter(isTurningPoint);
/** The key of a value at a time, if there is one. */
export const keyAt = (
  camera: CutsceneTrack,
  { name, time }: Pick<ValuePlace, "name" | "time">,
) => pointsOf(camera, name).find((key) => key[0] === time);
/** Without its only key, a camera would look along Z. */
export const isOnlyKey = (
  stored: CutsceneLists,
  camera: CutsceneTrack,
  name: CameraValue,
) =>
  pointsOf(camera, name).length < 2 &&
  romKeys(stored, camera.index, name).length > 0;

/** Holds the value that a camera has at a time with a key. */
export function addKey(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: ValuePlace,
) {
  const { cutscene, all, id, now, put } = open(stored, edit, place),
    shot = shotAt(cutscene, place.track, place.time);
  if (!shot) throw Error("This camera is not live at that time");
  return put(setKey(now, id, place.time, 0, shot, landOf(all, shot)));
}
/** Takes away one key. */
export function removeKey(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: ValuePlace,
) {
  const opened = open(stored, edit, place),
    { cutscene, all, id, original, now, put, settle } = opened,
    { track, name, time } = place,
    shot = shotAt(cutscene, track, time);
  if (!shot) throw Error("This camera is not live at that time");
  if (isOnlyKey(stored, cutscene.tracks[track], name))
    throw Error("This is the only key of this value");
  const next = dropKey(now, id, time, original, shot, landOf(all, shot)),
    // The ROM can have a key that changes nothing. Without it, it is gone.
    isOwn = original.some((key) => key[0] === time && isTurningPoint(key));
  return (isOwn ? put : settle)(next);
}

/**
 * The values of a camera that were changed by hand, and not only by moving its
 * path, with the camera as it was without that.
 */
export function handmadeValues(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  track: number,
) {
  const found = new Map<CameraValue, CutsceneTrack>(),
    changed = edit?.keys?.[track];
  if (!edit || !changed) return found;
  const lists = withCutsceneEdit(stored, edit),
    camera = readTrack(
      lists.bindings[track],
      lists.paths[track],
      changed,
      track,
    ),
    all = stretchesOf(cutsceneOf(lists), track);
  for (const name of valuesOf(camera)) {
    const id = cameraValues[name],
      now = keysOf(changed, id),
      stay = romKeys(stored, track, name);
    if (isSame(now, stay)) continue;
    if (isSame(now, aimedKeys(stored, lists, track, name))) continue;
    const keys = originalKeys(stored, lists, all, track, name),
      values = new Map(camera.values);
    if (keys.length) values.set(id, keys);
    else values.delete(id);
    found.set(name, { ...camera, values });
  }
  return found;
}

/** Less than this is not worth a mention. */
export const LEAST = 0.05;
/** A value that was changed by hand, at the time when that shows most. */
export interface ChangedValue {
  name: CameraValue;
  time: number;
  before: number;
  after: number;
}
export function changedValues(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  cutscene: Cutscene,
  track: number,
): ChangedValue[] {
  const camera = cutscene.tracks[track];
  return [...handmadeValues(stored, edit, track)].map(([name, original]) => {
    const at = (time: number) => ({
        name,
        time,
        before: cameraValue(original, name, time),
        after: cameraValue(camera, name, time),
      }),
      by = ({ before, after }: ChangedValue) => Math.abs(after - before);
    let most = at(stretchesOf(cutscene, track)[0]?.from ?? cutscene.start);
    for (const { from, to } of stretchesOf(cutscene, track))
      for (let time = from; time < to; time++) {
        const next = at(time);
        if (by(next) > by(most)) most = next;
      }
    if (by(most) >= LEAST) return most;
    // A key can hold a value that did not change yet.
    const known = new Set(pointsOf(original, name).map(([time]) => time)),
      added = pointsOf(camera, name).find(([time]) => !known.has(time));
    return added ? at(added[0]) : most;
  });
}

/** Puts back one value of a camera in all of its shots. */
export function resetCameraValue(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: Omit<ValuePlace, "time">,
) {
  const { original, put } = open(stored, edit, place);
  return put(original);
}

/** The values of a camera at a time, by the names that can be set. */
export const cameraValuesAt = (camera: CutsceneTrack, time: number) =>
  Object.fromEntries(
    valuesOf(camera).map((name) => [name, cameraValue(camera, name, time)]),
  ) as Partial<Record<CameraValue, number>>;
