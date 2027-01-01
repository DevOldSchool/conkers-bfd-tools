import type { CameraAim, CutsceneEdit } from "../types.ts";
import {
  AHEAD,
  DEGREE,
  channel,
  directionOf,
  isPlaced,
  lookMode,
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
  keysOf,
  strangeness,
  withKeys,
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

/** What turns a camera up, down and around. */
export const directions = ["yaw", "pitch"] as const;
type Direction = CameraAim["byHand"][number];
const isTurn = (id: number) => directions.some((name) => channel[name] === id);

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
const isPathOwn = (
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
) => isSame(lists.paths[track], stored.paths[track]);

/** How a camera looks without what was set by hand. */
export function originalAim(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
  { followsPath }: Pick<CameraAim, "followsPath">,
) {
  return followsPath && lists.bindings[track]?.[1] === lookMode.angles
    ? ownAim(stored, lists, track)
    : (stored.keys[track] ?? []);
}
/** Whether two lists turn a camera in the same way. */
const isSameTurn = (a: StoredKey[], b: StoredKey[], name: Direction) =>
  isSame(keysOf(a, channel[name]), keysOf(b, channel[name]));

/** Why a camera looks where it does, as far as the project says. */
export function aimOf(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
): CameraAim {
  const own = stored.keys[track] ?? [],
    keys = lists.keys[track] ?? [];
  if (isPathOwn(stored, lists, track))
    return {
      followsPath: false,
      byHand: directions.filter((name) => !isSameTurn(keys, own, name)),
    };
  return lists.aims?.[track] ?? guessAim(stored, lists, track);
}
/**
 * Projects from before this was stored do not say whether a camera turned with
 * its path, but the shape of its turn and tilt does.
 */
function guessAim(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
): CameraAim {
  const own = stored.keys[track] ?? [],
    keys = lists.keys[track] ?? [],
    aimed = originalAim(stored, lists, track, { followsPath: true }),
    byHand = directions.filter(
      (name) => !isSameTurn(keys, own, name) && !isSameTurn(keys, aimed, name),
    );
  // One that nobody changed since tells it for sure.
  const known = directions.find(
    (name) => isSameTurn(keys, own, name) !== isSameTurn(keys, aimed, name),
  );
  if (known) return { followsPath: isSameTurn(keys, aimed, known), byHand };
  const all = shotsOf(cutsceneOf(lists), track);
  const [still, turned] = [own, aimed].map((from) =>
    directions.reduce((sum, name) => {
      const id = channel[name];
      return sum + strangeness(keysOf(keys, id), keysOf(from, id), id, all);
    }, 0),
  );
  return { followsPath: turned <= still, byHand };
}

/** Gives a camera new keys, and the original ones for what is not by hand. */
export function withAim(
  stored: CutsceneLists,
  lists: CutsceneLists,
  track: number,
  keys: StoredKey[],
  aim: CameraAim,
): CutsceneLists {
  const own = stored.keys[track] ?? [],
    original = originalAim(stored, lists, track, aim),
    next = directions
      .filter((name) => !aim.byHand.includes(name))
      .reduce((list, name) => {
        const id = channel[name];
        return withKeys(list, id, keysOf(original, id), own);
      }, keys);
  return {
    ...lists,
    keys: lists.keys.with(track, next),
    aims: { ...lists.aims, [track]: aim },
  };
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
      isPathOwn(stored, after, track)
    )
      return list;
    const { followsPath, byHand } = aimOf(stored, before, track);
    if (!followsPath) return list;
    const own = stored.keys[track] ?? [],
      old = ownAim(stored, before, track),
      now = ownAim(stored, after, track);
    return directions
      .filter((name) => !byHand.includes(name) && isSameTurn(list, old, name))
      .reduce((keys, name) => {
        const id = channel[name];
        return withKeys(keys, id, keysOf(now, id), own);
      }, list);
  });
}

interface CameraPath {
  lists: CutsceneLists;
  path: StoredPoint[];
  /** Null for a camera that turns by itself. */
  keys: StoredKey[] | null;
}
/** Finds a camera, and gives the lists with one of its points elsewhere. */
function withPoint(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, point }: CameraPoint,
  [x, y, z]: Vector,
): CameraPath & { changed: CutsceneLists } {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    path = lists.paths[track],
    old = path?.[point];
  if (!old || lists.bindings[track]?.[0] !== trackKind.camera)
    throw Error("This point is no longer there");
  const moved = path.with(point, [x, y, z, old[3]]),
    keys = lists.keys[track];
  return {
    lists,
    path: moved,
    keys: keys && lists.bindings[track][1] === lookMode.angles ? keys : null,
    changed: { ...lists, paths: lists.paths.with(track, moved) },
  };
}

/**
 * Moves one point of a camera's path. A camera that is turned by its own
 * values can go on looking at the same things.
 */
export function movePoint(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: CameraPoint,
  to: Vector,
  keepsAim: boolean,
): CutsceneEdit | null {
  const { track } = place,
    { lists, path, keys, changed } = withPoint(stored, edit, place, to);
  if (!keys) return cutsceneEditOf(stored, changed);
  const aim = aimOf(stored, lists, track),
    isAtHome = isPathOwn(stored, changed, track),
    // Without a turn before, or with the same choice as for the last move.
    isLikeBefore =
      aim.followsPath === keepsAim || isPathOwn(stored, lists, track),
    now = { followsPath: keepsAim, byHand: aim.byHand };
  // From the ROM's own aim, so that a point that goes back leaves no change.
  if (!aim.byHand.length && (isLikeBefore || (isAtHome && keepsAim)))
    return cutsceneEditOf(stored, withAim(stored, changed, track, keys, now));
  // A direction that something else set is the one to keep.
  const next = keepsAim ? aimedAlong(lists, track, path) : keys;
  if (!isLikeBefore) {
    // What an earlier move left behind stays until it is put back.
    const original = originalAim(stored, changed, track, now);
    now.byHand = directions.filter(
      (name) => aim.byHand.includes(name) || !isSameTurn(next, original, name),
    );
  }
  return cutsceneEditOf(
    stored,
    isAtHome
      ? withAim(stored, changed, track, next, now)
      : {
          ...changed,
          keys: lists.keys.with(track, next),
          aims: { ...lists.aims, [track]: now },
        },
  );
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
  const { track, point } = place,
    own = stored.paths[track]?.[point];
  if (!own) throw Error("The original has no such point");
  const [x, y, z] = own,
    { lists, keys, changed } = withPoint(stored, edit, place, [x, y, z]);
  return cutsceneEditOf(
    stored,
    keys
      ? withAim(stored, changed, track, keys, aimOf(stored, lists, track))
      : changed,
  );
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
