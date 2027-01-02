import {
  catmullRom,
  measurePath,
  type StoredPoint,
  type Vector,
} from "./cutscenePath.ts";

type StoredEvent = [
  track: number,
  position: number,
  kind: number,
  delay: number,
  value: number,
  a: number,
  b: number,
  c: number,
];
export type StoredBinding = [
  kind: number,
  index: number,
  target: number,
  height: number,
];
export type StoredKey = [
  time: number,
  channel: number,
  value: number,
  even: number,
];
/** The file of a scene script. */
export type StoredCutscene = [
  events: StoredEvent[],
  bindings: StoredBinding[],
  paths: StoredPoint[][],
  keys: StoredKey[][],
];

/** What a track moves. */
export const trackKind = {
  none: 0,
  camera: 1,
  actor: 2,
  prop: 3,
  light: 4,
  set: 7,
};
/** How a camera is turned. The game can also follow a prop, but none do. */
export const lookMode = { angles: 0, track: 1, actor: 2 };
/** What a stored value changes. The rest only matter to lights. */
export const channel = {
  headRoll: 0,
  headPitch: 1,
  headYaw: 2,
  scaleZ: 3,
  scaleY: 4,
  scaleX: 5,
  roll: 6,
  yaw: 7,
  pitch: 8,
  zoom: 9,
  progress: 10,
  height: 11,
  zoomY: 12,
  zoomX: 13,
};
export const eventKind = {
  time: 0,
  bodyVersion: 1,
  animation: 2,
  cut: 3,
  mouthShape: 4,
  command: 5,
  sound: 6,
  subtitle: 7,
  music: 8,
  eyes: 9,
  loop: 10,
  speech: 11,
  expression: 12,
  attach: 13,
  turn: 17,
};
/** Commands of 1502460C that Studio plays or changes. */
export const command = {
  fade: 0x01,
  showEveryone: 0x08,
  remove: 0x14,
  animationEvents: 0x15,
  jaw: 0x17,
  showObject: 0x1d,
  nextScript: 0x1e,
  nearLimit: 0x25,
  attach: 0x3d,
  changeScene: 0x44,
  farLimit: 0x58,
  fadeAtEnd: 0x59,
  plainSky: 0x62,
  effectsVolume: 0x63,
  caption: 0x65,
  effect: 0x6c,
  hideLevel: 0x6d,
  facePicture: 0x6f,
  holdAtEnd: 0x70,
  start: 0x77,
  hideSky: 0x7c,
  speaker: 0x7e,
  harbourSky: 0x7f,
  darkSky: 0x84,
};
/** The effect that switches between day and night. */
export const SUNLIGHT = 4;
/** The effects that start and stop a liquid that pours down. */
export const columnAction = { start: 6, stop: 18 };
/** Uses of the caption command that show a text. Others do something else. */
export const captionStyles = [17, 18, 21];
/**
 * What belongs to a shot: the cut, and how near and far its picture reaches.
 * Nobody on the stage follows it.
 */
export const isOfShot = ({ kind, value }: { kind: number; value: number }) =>
  kind === eventKind.cut ||
  (kind === eventKind.command &&
    (value === command.nearLimit || value === command.farLimit));
/**
 * What Studio keeps in the last numbers of a cut. The game reads only its
 * camera, and every stored one has zeros there.
 */
export const cutMark = {
  /** The camera is live already, but it is still a shot of its own. */
  sameCamera: 1,
};
/** All that happens in a cutscene apart from some events, to compare two. */
export const contentKey = (
  { length, start, events, late }: Cutscene,
  isLeftOut: (event: CutsceneEvent) => boolean,
) =>
  JSON.stringify([
    length,
    start,
    [...events, ...late]
      .filter((event) => !isLeftOut(event))
      .map(({ position, ...event }) => event),
  ]);
/** The game's single-player view, in degrees (view_layout, 1501A8A0). */
export const fieldOfView = { x: 60.6, y: 50 };
export const ticksPerSecond = 60;
/** Two decimals are enough to tell one tick from the next. */
export const toSeconds = (ticks: number) =>
  Math.round((ticks * 100) / ticksPerSecond) / 100;

export interface CutsceneEvent {
  track: number;
  position: number;
  time: number;
  kind: number;
  value: number;
  arguments: [number, number, number];
}
export interface CutsceneTrack {
  index: number;
  kind: number;
  /** The actor or prop it moves, or the look mode of a camera. */
  subject: number;
  target: number;
  height: number;
  points: StoredPoint[];
  path: ReturnType<typeof measurePath>;
  values: Map<number, StoredKey[]>;
}
export interface Cutscene {
  length: number;
  start: number;
  tracks: CutsceneTrack[];
  events: CutsceneEvent[];
  /**
   * Those after the end. They never happen, but the game still looks for the
   * next event of a kind among them (cutscene_find_event).
   */
  late: CutsceneEvent[];
  /** Which camera is live from each time on. The first has no time. */
  cuts: { time: number; track: number }[];
}
export interface CutsceneCamera {
  track: number;
  position: Vector;
  /** A unit vector. */
  direction: Vector;
  /** How far away the point is that it looks at. */
  distance: number;
  /** Degrees. Above 0 the camera leans to its left. */
  roll: number;
  /** Degrees, across and down the picture. */
  fieldOfView: { x: number; y: number };
}

function timed(events: StoredEvent[]) {
  const list: CutsceneEvent[] = [];
  let time = 0;
  // The first four records of a track describe it. A command's delay precedes
  // the next one.
  for (const [track, position, kind, delay, value, a, b, c] of events) {
    if (position === 0 || (position >= 4 && kind === eventKind.time))
      time = value;
    else if (position >= 4) {
      list.push({ track, position, time, kind, value, arguments: [a, b, c] });
      time += delay;
    }
  }
  return list.sort((a, b) => a.time - b.time);
}

export const readTrack = (
  [kind, subject, target, height]: StoredBinding,
  points: StoredPoint[],
  keys: StoredKey[] = [],
  index: number,
): CutsceneTrack => ({
  index,
  kind,
  subject,
  target,
  height,
  points,
  path: measurePath(points),
  values: Map.groupBy(keys, (key) => key[1]),
});

export function readCutscene(
  { length = 0, start = 0 }: { length?: number; start?: number },
  [stored, bindings, paths, keys]: StoredCutscene,
): Cutscene {
  // The game's clock stops at the end, so later events never happen.
  const all = timed(stored),
    events = all.filter(({ time }) => time <= length),
    late = all.filter(({ time }) => time > length);
  const tracks = bindings.map((binding, index) =>
    readTrack(binding, paths[index], keys[index], index),
  );
  const isCamera = (track: number) => tracks[track]?.kind === trackKind.camera;
  const changes = events.filter((event) => event.kind === eventKind.cut);
  // It opens on the camera of the first cut, even before that cut (15023264).
  const cuts = [
    {
      time: -Infinity,
      track:
        all.find(({ kind }) => kind === eventKind.cut)?.value ??
        Math.max(
          0,
          tracks.findIndex((_, i) => isCamera(i)),
        ),
    },
  ];
  for (const {
    time,
    value,
    arguments: [mark],
  } of changes)
    if (
      isCamera(value) &&
      (cuts.at(-1)!.track !== value || mark === cutMark.sameCamera)
    )
      cuts.push({ time, track: value });
  return { length, start, tracks, events, late, cuts };
}

/** The value of a channel, held before its first key and after its last. */
export function valueAt(
  track: Pick<CutsceneTrack, "values">,
  id: number,
  time: number,
) {
  const keys = track.values.get(id);
  if (!keys) return undefined;
  const next = keys.findIndex((key) => key[0] >= time);
  if (next <= 0) return keys.at(next)![2];
  const [from, , value, even] = keys[next - 1],
    [to, , end] = keys[next],
    t = (time - from) / (to - from);
  if (even) return value + (end - value) * t;
  return catmullRom(
    [
      (keys[next - 2] || keys[next - 1])[2],
      value,
      end,
      (keys[next + 1] || keys[next])[2],
    ],
    t,
  );
}

/** Where a track is, before the height it adds. */
export function trackPosition(track: CutsceneTrack, time: number) {
  return track.path.position(valueAt(track, channel.progress, time) ?? 0);
}
/** The game skips a track without a path or values. */
export const isPlaced = (track: CutsceneTrack | undefined) =>
  !!track && track.points.length > 0 && track.values.size > 0;

export const liveCamera = (cutscene: Cutscene, time: number) =>
  cutscene.cuts.findLast((cut) => cut.time <= time)!.track;

/** In radians. */
export const DEGREE = Math.PI / 180;
/** The field of view changes by at most this much either way (15020EC4). */
export const zoomRange = { min: -20, max: 40 };
export const zoom = (value = 0) =>
  Math.max(zoomRange.min, Math.min(value, zoomRange.max));

/** Where a camera looks if it has angles instead of a target (80089544). */
export const AHEAD = 400;
/** Where a camera looks that is turned by its own values, in degrees. */
export function directionOf(yaw: number, pitch: number): Vector {
  const across = yaw * DEGREE,
    up = pitch * DEGREE;
  return [
    -Math.sin(across) * Math.cos(up),
    Math.sin(up),
    -Math.cos(across) * Math.cos(up),
  ];
}

/** The camera of a track as cutscene_apply_tracks (15020EC4) places it. */
export function cameraAt(
  { tracks }: Cutscene,
  index: number,
  time: number,
): CutsceneCamera | null {
  const track = tracks[index];
  if (!isPlaced(track) || track.kind !== trackKind.camera) return null;
  const read = (id: number) => valueAt(track, id, time) ?? 0;
  const position: Vector = [...trackPosition(track, time)],
    height = read(channel.height),
    shared = zoom(read(channel.zoom));
  let direction: Vector,
    distance = AHEAD;
  if (track.subject === lookMode.angles) {
    position[1] += height;
    direction = directionOf(read(channel.yaw), read(channel.pitch));
  } else {
    const target = followed(tracks, track, time);
    if (!target) return null;
    const [x, y, z] = target,
      toTarget: Vector = [
        x - position[0],
        y + track.height + height - position[1],
        z - position[2],
      ];
    distance = Math.hypot(...toTarget);
    // The game looks along Z if the camera is on its target.
    direction = distance
      ? (toTarget.map((value) => value / distance) as Vector)
      : [0, 0, 1];
    distance ||= 1;
  }
  return {
    track: index,
    position,
    direction,
    distance,
    roll: read(channel.roll),
    fieldOfView: {
      x: fieldOfView.x + zoom(read(channel.zoomX)) + shared,
      y: fieldOfView.y + zoom(read(channel.zoomY)) + shared,
    },
  };
}

/** The cameras that a cut at a time can go to. The game skips the others. */
export const camerasAt = (cutscene: Cutscene, time: number) =>
  cutscene.tracks.flatMap(({ index }) =>
    cameraAt(cutscene, index, time) ? index : [],
  );
/** When a track has keys. */
export const valueTimes = ({ values }: CutsceneTrack) =>
  [...values.values()].flatMap((keys) => keys.map(([time]) => time));

/** The track that moves an actor or object. The game keeps the last one. */
export const trackOf = ({ tracks }: Cutscene, kind: number, subject: number) =>
  tracks.findLast(
    (track) =>
      track.kind === kind && track.subject === subject && isPlaced(track),
  );

/** The place a camera looks at, which another track of the cutscene moves. */
function followed(
  tracks: CutsceneTrack[],
  camera: CutsceneTrack,
  time: number,
): Vector | null {
  if (camera.subject === lookMode.track) {
    const track = tracks[camera.target];
    return track?.points.length ? trackPosition(track, time) : null;
  }
  if (camera.subject !== lookMode.actor) return null;
  const track = tracks.find(
    (track) =>
      track.kind === trackKind.actor &&
      track.subject === (camera.target & 255) &&
      isPlaced(track),
  );
  if (!track) return null;
  const [x, y, z] = trackPosition(track, time);
  return [x, y + (valueAt(track, channel.height, time) ?? 0), z];
}

/** Objects a cutscene has turned on or off by a time, by their selector. */
export function objectSwitches({ tracks, events }: Cutscene, time: number) {
  const switches = new Map<number, boolean>();
  for (const event of events) {
    const track = tracks[event.track];
    if (
      event.time <= time &&
      event.kind === eventKind.command &&
      event.value === command.showObject &&
      track?.kind === trackKind.prop
    )
      switches.set(track.subject, event.arguments[0] !== 0);
  }
  return switches;
}

/** Characters that a cutscene does not move are hidden, unless it says so. */
export const showsEveryone = ({ events }: Cutscene, time: number) =>
  events.findLast(
    (event) =>
      event.time <= time &&
      event.kind === eventKind.command &&
      event.value === command.showEveryone,
  )?.arguments[0] === 0;

/** An actor that is gone does nothing more, unless it goes on that tick. */
export const isGone = (
  { events, tracks }: Cutscene,
  { track, time }: Pick<CutsceneEvent, "track" | "time">,
) =>
  tracks[track]?.kind === trackKind.actor &&
  events.some(
    (event) =>
      event.time < time &&
      event.kind === eventKind.command &&
      event.value === command.remove &&
      event.arguments[0] !== 0 &&
      tracks[event.track]?.kind === trackKind.actor &&
      tracks[event.track].subject === tracks[track].subject,
  );

/** The stretches between cuts, from where the game starts to the end. */
export function shots({ cuts, start, length, tracks }: Cutscene) {
  return cuts
    .map(({ time, track }, index) => ({
      track,
      from: Math.max(start, time),
      to: Math.min(length, cuts[index + 1]?.time ?? length),
    }))
    .filter(
      ({ track, from, to }) =>
        to > from && tracks[track]?.kind === trackKind.camera,
    );
}

/** When a camera is live. A cut to itself does not end that. */
export function shotsOf(cutscene: Cutscene, track: number) {
  const own: { track: number; from: number; to: number }[] = [];
  for (const shot of shots(cutscene)) {
    if (shot.track !== track) continue;
    const last = own.at(-1);
    if (last?.to === shot.from) last.to = shot.to;
    else own.push(shot);
  }
  return own;
}

/** Minutes, seconds and tenths. */
export function clock(ticks: number): string {
  if (ticks < 0) return "-" + clock(-ticks);
  const tenths = Math.floor((ticks * 10) / ticksPerSecond),
    seconds = String(Math.floor(tenths / 10) % 60).padStart(2, "0");
  return `${Math.floor(tenths / 600)}:${seconds}.${tenths % 10}`;
}
