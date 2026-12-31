import type { CutsceneEdit } from "../types.ts";
import {
  AHEAD,
  DEGREE,
  channel,
  directionOf,
  isPlaced,
  lookMode,
  readTrack,
  shotsOf,
  trackKind,
  trackPosition,
  valueAt,
  type Cutscene,
  type CutsceneTrack,
  type StoredKey,
} from "./cutscene.ts";
import {
  cutsceneEditOf,
  cutsceneLength,
  cutsceneStart,
  editedCutscene,
  withCutsceneEdit,
  type CutsceneLists,
} from "./cutsceneEdit.ts";
import {
  filler,
  isSame,
  isSameView,
  keysOf,
  withKeys,
  type Stretch,
} from "./cutsceneKeys.ts";
import { measurePath, type StoredPoint, type Vector } from "./cutscenePath.ts";

/** A point of a camera's path. */
export interface CameraPoint {
  track: number;
  point: number;
}

/**
 * How far from the middle of a level a camera can be. The game's view matrix
 * has no room for much more, and every stored camera is nearer.
 */
export const FARTHEST = 16000;
export const placeProblem = (value: number) =>
  Number.isInteger(value) && Math.abs(value) <= FARTHEST
    ? null
    : "Enter a whole number from -16,000 to 16,000.";
/**
 * The scenes that hide parts of the level by where the camera is
 * (game_13BB20.c). Studio draws all of it.
 */
const hidingScenes = new Set([
  2, 6, 7, 11, 12, 19, 23, 26, 27, 29, 30, 36, 43, 44, 45, 48, 52, 55, 60,
]);
export const hidesByCamera = (scene: number | undefined) =>
  hidingScenes.has(scene ?? -1);

/** A camera films what is within this many degrees of the middle. */
const WIDEST = 25;
/** Nearer than the game films anything. A small move would turn it around. */
const NEAREST = 90;
/** Up from the feet of an actor, whose place is all that the script has. */
const CHEST = 50;
/** Degrees by which the direction can be off. */
const TOLERANCE = 1;
/** Ticks between the times of a shot that are checked, and how many at most. */
const STEP = 6;
const MOST_CHECKS = 80;
/** How many keys one move can add to a camera. */
const MOST_KEYS = 60;

export const isTurnedByKeys = ({ kind, subject }: CutsceneTrack) =>
  kind === trackKind.camera && subject === lookMode.angles;

/** The angles of a direction, in degrees. */
function anglesOf([x, y, z]: Vector) {
  return {
    yaw: Math.atan2(-x, -z) / DEGREE,
    pitch: Math.atan2(y, Math.hypot(x, z)) / DEGREE,
  };
}
interface Shot {
  from: number;
  to: number;
}
/** The times of a shot to check, from its first tick to its last. */
function timesOf({ from, to }: Shot) {
  const last = Math.max(from, to - 1),
    count = Math.min(MOST_CHECKS, Math.ceil((last - from) / STEP));
  return Array.from({ length: count + 1 }, (_, i) =>
    count ? Math.round(from + ((last - from) * i) / count) : from,
  );
}

/** How a camera is placed and turned, with its height. */
const viewOf = (camera: CutsceneTrack) => (time: number) => {
  const read = (id: number) => valueAt(camera, id, time) ?? 0,
    [x, y, z] = trackPosition(camera, time);
  return {
    place: [x, y + read(channel.height), z] as Vector,
    yaw: read(channel.yaw),
    pitch: read(channel.pitch),
  };
};

/** Where an actor is from a camera: how far ahead, and how far off. */
function seen(
  actor: CutsceneTrack,
  time: number,
  { place, yaw, pitch }: ReturnType<ReturnType<typeof viewOf>>,
) {
  const [x, y, z] = trackPosition(actor, time),
    direction = directionOf(yaw, pitch),
    to = [
      x - place[0],
      y + (valueAt(actor, channel.height, time) ?? 0) + CHEST - place[1],
      z - place[2],
    ],
    depth = to.reduce((sum, value, axis) => sum + value * direction[axis], 0),
    cosine = depth / (Math.hypot(...to) || 1);
  return {
    depth,
    angle: Math.acos(Math.max(-1, Math.min(1, cosine))) / DEGREE,
  };
}

/**
 * How far away the thing is that a camera films. It is one actor for a whole
 * shot, because the picture would swing between two.
 */
function depthsOf(
  camera: CutsceneTrack,
  ownShots: Shot[],
  actors: CutsceneTrack[],
) {
  const view = viewOf(camera);
  const filmed = ownShots.map((shot) => {
    const times = timesOf(shot);
    let subject: CutsceneTrack | null = null,
      widest = WIDEST;
    for (const actor of actors) {
      const total = times.reduce(
          (sum, time) => sum + seen(actor, time, view(time)).angle,
          0,
        ),
        mean = total / times.length;
      if (mean >= widest) continue;
      widest = mean;
      subject = actor;
    }
    return { ...shot, subject };
  });
  return (time: number) => {
    // A key outside the shots counts for the next one, or else for the last.
    const shot = filmed.find(({ to }) => time < to) ?? filmed.at(-1);
    if (!shot?.subject) return AHEAD;
    const at = Math.max(shot.from, Math.min(shot.to - 1, time)),
      { depth } = seen(shot.subject, at, view(at));
    return depth > 0 ? Math.max(NEAREST, depth) : AHEAD;
  };
}

const turns: number[] = [channel.yaw, channel.pitch];
const isTurn = (id: number) => turns.includes(id);

/** Keys with the direction of others. What else they change stays. */
const withDirection = (
  keys: StoredKey[],
  from: StoredKey[],
  own: StoredKey[],
) =>
  turns.reduce((list, id) => withKeys(list, id, keysOf(from, id), own), keys);
const hasDirection = (keys: StoredKey[], from: StoredKey[], all: Stretch[]) =>
  turns.every((id) => isSameView(keysOf(keys, id), keysOf(from, id), id, all));

/** Adds a key in the order of time. */
function withKey(keys: StoredKey[], key: StoredKey) {
  const [time, id] = key,
    next = keys.findIndex((each) => each[1] === id && each[0] > time),
    last = keys.findLastIndex((each) => each[1] === id && each[0] < time);
  // The last value of a list can set the length, so that one stays last.
  return keys.toSpliced(next >= 0 ? next : last + 1, 0, key);
}

/**
 * The direction keys with which a camera on another path still looks at what it
 * looked at before. It gets more keys where it would turn away between them.
 */
function aimedKeys(
  keys: StoredKey[],
  before: CutsceneTrack,
  after: CutsceneTrack,
  ownShots: Shot[],
  actors: CutsceneTrack[],
): StoredKey[] {
  const { yaw: YAW, pitch: PITCH } = channel,
    old = viewOf(before),
    now = viewOf(after),
    depthAt = depthsOf(before, ownShots, actors);
  const isShown = (time: number) =>
    ownShots.some(({ from, to }) => time >= from && time < to);
  const times = [
    ...new Set([
      ...keys
        .filter(([time, id]) => isTurn(id) || isShown(time))
        .map(([time]) => time),
      ...ownShots.flatMap(timesOf),
    ]),
  ].sort((a, b) => a - b);
  const wanted = new Map<number, { yaw: number; pitch: number }>();
  let last: { from: number; to: number } | null = null;
  for (const time of times) {
    const { place, yaw, pitch } = old(time),
      next = now(time).place;
    let aim = { yaw, pitch };
    if (next.some((value, axis) => value !== place[axis])) {
      const direction = directionOf(yaw, pitch),
        depth = depthAt(time),
        to = place.map(
          (value, axis) => value + direction[axis] * depth - next[axis],
        ) as Vector;
      // Straight above or on what it looks at, no direction is better.
      if (Math.hypot(to[0], to[2]) >= 1) aim = anglesOf(to);
    }
    // It turns the way it did before, and not the long way around.
    const like = last ? last.to + yaw - last.from : yaw;
    aim.yaw += Math.round((like - aim.yaw) / 360) * 360;
    last = { from: yaw, to: aim.yaw };
    wanted.set(time, aim);
  }

  let list = keys.map((key): StoredKey => {
    const [time, id, value, even] = key;
    if (!isTurn(id)) return key;
    const { yaw, pitch } = wanted.get(time)!,
      next = id === YAW ? yaw : pitch;
    return Math.abs(next - value) < 1e-4
      ? key
      : [time, id, Math.fround(next), even];
  });
  for (let added = 0; added < MOST_KEYS; added++) {
    const values = Map.groupBy(list, ([, id]) => id);
    let worst: StoredKey | null = null,
      most = TOLERANCE;
    for (const [time, aim] of wanted)
      for (const [id, value] of [
        [YAW, aim.yaw],
        [PITCH, aim.pitch],
      ] as const) {
        const off = Math.abs(value - (valueAt({ values }, id, time) ?? 0));
        if (off <= most || values.get(id)?.some((key) => key[0] === time))
          continue;
        most = off;
        worst = filler(time, id, value);
      }
    if (!worst) break;
    list = withKey(list, worst);
  }
  return list;
}

export const cutsceneOf = (lists: CutsceneLists) =>
  editedCutscene(
    { length: cutsceneLength(lists), start: cutsceneStart(lists) },
    lists,
  );
/** The keys for another path, from how a version of the cutscene looks. */
function aimedAlong(
  from: CutsceneLists,
  track: number,
  points: StoredPoint[],
  /** When the camera is live, if that is not as in this version. */
  live?: Shot[],
) {
  const cutscene = cutsceneOf(from),
    camera = cutscene.tracks[track];
  return aimedKeys(
    from.keys[track] ?? [],
    camera,
    { ...camera, points, path: measurePath(points) },
    live?.length ? live : shotsOf(cutscene, track),
    cutscene.tracks.filter(
      (each) => each.kind === trackKind.actor && isPlaced(each),
    ),
  );
}
/**
 * The ROM's keys, turned to what it films there from the path that it has, for
 * the shots that it has now.
 */
export function ownAim(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
) {
  const own = stored.keys[track] ?? [],
    path = lists.paths[track];
  return stored.paths[track]?.length !== path.length ||
    isSame(path, stored.paths[track])
    ? own
    : aimedAlong(stored, track, path, shotsOf(cutsceneOf(lists), track));
}
/**
 * The same, but for the shots of the ROM where the keys are still for those, as
 * in projects from before cuts changed the aim.
 */
export function knownAim(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
) {
  const aim = ownAim(stored, lists, track),
    own = stored.keys[track] ?? [],
    keys = lists.keys[track] ?? [];
  if (
    aim === own ||
    turns.every((id) => isSame(keysOf(keys, id), keysOf(aim, id)))
  )
    return aim;
  const earlier = aimedAlong(stored, track, lists.paths[track]);
  return turns.reduce(
    (list, id) =>
      isSame(keysOf(keys, id), keysOf(earlier, id))
        ? withKeys(list, id, keysOf(earlier, id), own)
        : list,
    aim,
  );
}
/** Keys for new shots. What turned with a path still does, all through them. */
export function keysForShots(
  stored: CutsceneLists,
  before: CutsceneLists,
  after: CutsceneLists,
): StoredKey[][] {
  return after.keys.map((list, track) => {
    const [kind, look] = after.bindings[track] ?? [];
    if (
      kind !== trackKind.camera ||
      look !== lookMode.angles ||
      isSame(after.paths[track], stored.paths[track])
    )
      return list;
    const own = stored.keys[track] ?? [],
      old = knownAim(stored, before, track),
      now = ownAim(stored, after, track),
      isLike = (keys: StoredKey[]) => (id: number) =>
        isSame(keysOf(list, id), keysOf(keys, id)),
      aimed = turns.filter(isLike(old));
    // One that is as in the ROM can be so because the camera was not turned.
    const turning =
      aimed.length === turns.length
        ? aimed
        : aimed.filter((id) => !isLike(own)(id));
    return turning.reduce(
      (keys, id) => withKeys(keys, id, keysOf(now, id), own),
      list,
    );
  });
}

/**
 * Moves one point of a camera's path. A camera that is turned by its own
 * values can go on looking at the same things. With "own" it only does so if
 * nobody turned it by hand.
 */
export function movePoint(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, point }: CameraPoint,
  [x, y, z]: Vector,
  keepsAim: boolean | "own",
): CutsceneEdit | null {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    path = lists.paths[track],
    old = path?.[point];
  if (!old || lists.bindings[track]?.[0] !== trackKind.camera)
    throw Error("This point is no longer there");
  const moved = path.with(point, [x, y, z, old[3]]),
    changed = { ...lists, paths: lists.paths.with(track, moved) };
  const isTurned = isTurnedByKeys(
    readTrack(lists.bindings[track], path, lists.keys[track], track),
  );
  if (keepsAim && isTurned && track in lists.keys) {
    const keys = lists.keys[track],
      own = stored.keys[track] ?? [];
    const all = shotsOf(cutsceneOf(lists), track);
    // From the ROM's own aim, so that a point that goes back leaves no change.
    // A direction that something else set is the one to keep.
    const isOwn =
        stored.paths[track]?.length === path.length &&
        hasDirection(keys, knownAim(stored, lists, track), all),
      isBack =
        isSame(moved, stored.paths[track]) && hasDirection(keys, own, all);
    const next =
      isOwn || isBack
        ? withDirection(keys, ownAim(stored, changed, track), own)
        : keepsAim === "own"
          ? keys
          : aimedAlong(lists, track, moved);
    changed.keys = lists.keys.with(track, next);
  }
  return cutsceneEditOf(stored, changed);
}

/** Whether a point is somewhere else than in the ROM. */
export const isPointMoved = (
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, point }: CameraPoint,
) => {
  const own = stored.paths[track]?.[point],
    now = edit?.paths?.[track]?.[point];
  return !!own && !!now && !isSame(own.slice(0, 3), now.slice(0, 3));
};
/**
 * Puts back one point. The direction goes with it if it came with the path, and
 * stays if it was changed by hand.
 */
export function resetPoint(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: CameraPoint,
): CutsceneEdit | null {
  const own = stored.paths[place.track]?.[place.point];
  if (!own) throw Error("The original has no such point");
  const [x, y, z] = own;
  return movePoint(stored, edit, place, [x, y, z], "own");
}

/** Puts back the path and the values of a camera. */
export function resetCamera(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  track: number,
): CutsceneEdit | null {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    put = <T>(now: T[], own: T[]) =>
      track in own ? now.with(track, own[track]) : now;
  return cutsceneEditOf(stored, {
    ...lists,
    paths: put(lists.paths, stored.paths),
    keys: put(lists.keys, stored.keys),
  });
}

/**
 * When a camera is nearest to a point of its path, in one of its shots. Now, if
 * no other time is nearer.
 */
export function timeAtPoint(
  cutscene: Cutscene,
  { track, point }: CameraPoint,
  now: number,
) {
  const camera = cutscene.tracks[track],
    [x, y, z] = camera.points[point];
  const farFrom = (time: number) => {
    const at = trackPosition(camera, time);
    return Math.hypot(at[0] - x, at[1] - y, at[2] - z);
  };
  const own = shotsOf(cutscene, track);
  let best = now,
    nearest = own.some(({ from, to }) => now >= from && now < to)
      ? farFrom(now) - 0.5
      : Infinity;
  for (const { from, to } of own)
    for (let time = Math.ceil(from); time < to; time++) {
      const distance = farFrom(time);
      if (distance >= nearest) continue;
      nearest = distance;
      best = time;
    }
  return best;
}
