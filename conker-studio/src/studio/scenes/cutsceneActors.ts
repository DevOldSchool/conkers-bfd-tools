import type { Asset, CastActor, Motion } from "../types.ts";
import {
  channel,
  command,
  eventKind,
  isPlaced,
  trackKind,
  trackPosition,
  valueAt,
  type Cutscene,
  type CutsceneEvent,
  type CutsceneTrack,
} from "./cutscene.ts";
import type { Vector } from "./cutscenePath.ts";

/** One frame of an animation. Frames run at 30 a second at normal speed. */
export interface MotionFrame {
  animation: number;
  frame: number;
}
/** An animation from the moment the cutscene picks it. */
interface Take extends MotionFrame {
  from: number;
  duration: number;
  repeats: boolean;
  loops: boolean;
  /** Frames per tick. */
  speed: number;
  /** The pose it takes over from, which fades but no longer moves. */
  old: MotionFrame | null;
  /** How much of the old pose is left, and what it loses each tick. */
  left: number;
  step: number;
}
export interface CastMember {
  track: CutsceneTrack;
  actor: CastActor;
  events: CutsceneEvent[];
  /** Those after the end, which only set how long the last ones take. */
  late: CutsceneEvent[];
  takes: Take[];
}
export type Cast = Map<number, CastMember>;
export interface ActorState {
  id: number;
  position: Vector;
  /** Degrees, in the order of a scene's other records. */
  rotation: Vector;
  scale: Vector;
  /** 0 to 1. */
  opacity: number;
  motion: MotionFrame;
  old: (MotionFrame & { weight: number }) | null;
  /** Degrees. The head turns this far from the body, whatever the clip says. */
  head: { pitch: number; yaw: number; roll: number } | null;
  /** The actor and joint that hold it, in place of its own position. */
  carrier: { id: number; joint: number } | null;
}
export interface ObjectState {
  position: Vector;
  rotation: Vector;
  scale: Vector;
}

/** The game fades poses in 1024ths (1505E130). */
const FULL = 1024;
const START_LEFT = FULL - 1;
/** With more of the old pose left than this, a new one does not replace it. */
const KEEP_OLD = 600;
const DEFAULT_FADE = 5;
/** The game takes 8 of 255 off each frame, and draws a frame in two ticks. */
const DEATH_FADE = 4;
/** The game cannot draw a character with no size, so it uses this. */
const SMALLEST_SCALE = 0.1;
/** What "Turn the head" and "Face along the path" are among turn events. */
const turns = { path: 0, head: 1 };

function motionAt(take: Take, time: number): MotionFrame {
  const { animation, frame, speed, duration, repeats, loops } = take,
    at = frame + speed * (time - take.from),
    last = Math.max(0, duration - 1);
  if (repeats && last) return { animation, frame: at % last };
  return {
    animation,
    frame: loops && duration ? at % duration : Math.min(at, last),
  };
}
const leftAt = ({ left, step, from }: Take, time: number) =>
  Math.max(0, left - step * (time - from));

/** What an animation takes over from the one before it (1505E130). */
function fadeFrom(before: Take, animation: number, time: number, fade: number) {
  const now = motionAt(before, time),
    left = leftAt(before, time);
  if (fade < 1) return { old: null, left: 0, step: 0 };
  const step = Math.trunc(500 / fade);
  if (left > 0 && before.old?.animation === animation)
    return { old: now, left: START_LEFT - left, step };
  if (left < KEEP_OLD) return { old: now, left: START_LEFT, step };
  return { old: before.old, left, step };
}

/** Each animation of a track, stretched to last until the next (15029BB8). */
function readTakes(
  events: CutsceneEvent[],
  motions: Record<number, Motion> = {},
  { start, length }: Cutscene,
) {
  const takes: Take[] = [
    {
      from: start,
      animation: 0,
      frame: 0,
      duration: motions[0]?.[1] ?? 0,
      repeats: false,
      loops: false,
      speed: 0,
      old: null,
      left: 0,
      step: 0,
    },
  ];
  const marks = events.filter(({ kind }) => kind === eventKind.animation);
  for (const [
    index,
    {
      time,
      value,
      arguments: [end, frozen, fade],
    },
  ] of [...marks.entries()]) {
    const motion = motions[value];
    if (end || time < 0 || time > length || !motion) continue;
    const [, duration, repeats] = motion,
      next = marks[index + 1],
      lasts = (next?.time ?? length) - time,
      loops =
        !!next &&
        next.arguments[0] !== 0 &&
        !(next.arguments[0] === 1 && next.arguments[1] === 1),
      from = Math.max(time, start),
      before = takes.at(-1)!,
      same = before.animation === value;
    takes.push({
      from,
      animation: value,
      duration,
      repeats,
      loops,
      speed: lasts > 0 && !frozen ? duration / lasts : 0,
      // The same animation carries on, unless it has to stop at its end.
      frame: same && loops ? motionAt(before, from).frame : 0,
      ...(same
        ? { old: before.old, left: leftAt(before, from), step: before.step }
        : fadeFrom(
            before,
            value,
            from,
            time === start ? 0 : fade > 0 ? fade - 1 : DEFAULT_FADE,
          )),
    });
  }
  return takes;
}

/** Who a cutscene moves, by spawn ID. The game leaves out unknown IDs. */
export function readCast(
  cutscene: Cutscene,
  actors: CastActor[] = [],
  motions: Record<number, Record<number, Motion>> = {},
): Cast {
  const cast: Cast = new Map();
  for (const track of cutscene.tracks) {
    if (track.kind !== trackKind.actor || !track.subject || !isPlaced(track))
      continue;
    const actor = actors.find(({ id }) => id === track.subject);
    if (!actor) continue;
    const isOwn = (event: CutsceneEvent) => event.track === track.index,
      events = cutscene.events.filter(isOwn),
      late = cutscene.late.filter(isOwn);
    cast.set(actor.id, {
      track,
      actor,
      events,
      late,
      takes: readTakes(
        [...events, ...late],
        motions[actor.body ?? -1],
        cutscene,
      ),
    });
  }
  return cast;
}

/** The last event of a kind that has happened, as the game would have it. */
const lastEvent = (
  events: CutsceneEvent[],
  time: number,
  kind: number,
  value: number,
) =>
  events.findLast(
    (event) =>
      event.kind === kind &&
      event.value === value &&
      event.time >= 0 &&
      event.time <= time,
  );

function carrierAt({ events }: CastMember, time: number) {
  const event = lastEvent(events, time, eventKind.command, command.attach);
  if (!event || event.arguments[0] !== 0) return null;
  const [, joint, id] = event.arguments;
  return { id, joint };
}

/** When an actor is told to go, and when it has gone. */
function removal({ actor, events, track }: CastMember) {
  const event = events.find(
    ({ kind, value, time }) =>
      kind === eventKind.command && value === command.remove && time >= 0,
  );
  if (!event) return null;
  const { time } = event,
    fades = !event.arguments[0] && actor.fadesOnDeath;
  return {
    from: time,
    until: fades ? time + trackOpacity(track, time) / DEATH_FADE : time,
  };
}

/** Whether an actor has gone, on its own or with the one that holds it. */
function isRemoved(cast: Cast, id: number, time: number): boolean {
  const member = cast.get(id);
  if (!member) return false;
  const own = removal(member);
  if (own && own.until <= time) return true;
  // The player is only let go (150711FC).
  if (member.actor.character === null) return false;
  return [...cast.values()].some((carrier) => {
    const gone = removal(carrier);
    return (
      !!gone &&
      gone.until <= time &&
      carrierAt(member, gone.until)?.id === carrier.actor.id
    );
  });
}

/** 0 to 255. */
const trackOpacity = (track: CutsceneTrack, time: number) =>
  Math.max(0, Math.min(valueAt(track, channel.zoom, time) ?? 255, 255));
/** A dying actor no longer follows the opacity of its track. */
function opacityAt(member: CastMember, time: number) {
  const gone = removal(member);
  if (!gone || time < gone.from) return trackOpacity(member.track, time);
  return Math.max(
    0,
    trackOpacity(member.track, gone.from) - DEATH_FADE * (time - gone.from),
  );
}

function trackYaw({ track, events }: CastMember, time: number) {
  const facing = lastEvent(events, time, eventKind.turn, turns.path);
  return facing?.arguments[0]
    ? track.path.yaw(valueAt(track, channel.progress, time) ?? 0)
    : (valueAt(track, channel.yaw, time) ?? 0);
}

/** An actor as cutscene_move_actor (15021830) places it. Null once removed. */
export function actorAt(
  cast: Cast,
  id: number,
  time: number,
): ActorState | null {
  const member = cast.get(id);
  if (!member || isRemoved(cast, id, time)) return null;
  const { track, actor, takes, events } = member,
    read = (key: number) => valueAt(track, key, time),
    size = (key: number, stored: number) => {
      const percent = read(key);
      return (percent === undefined ? stored : percent / 100) || SMALLEST_SCALE;
    },
    across = size(channel.scaleX, actor.scale[0]),
    up = size(channel.scaleY, actor.scale[1]),
    [x, y, z] = trackPosition(track, time),
    take = takes.findLast(({ from }) => from <= time) ?? takes[0],
    weight = leftAt(take, time) / FULL,
    head = lastEvent(events, time, eventKind.turn, turns.head);
  return {
    id,
    position: [x, y + (read(channel.height) ?? 0) + up * actor.modelOffsetY, z],
    rotation: [
      read(channel.pitch) ?? 0,
      (trackYaw(member, time) + 180) % 360,
      read(channel.roll) ?? 0,
    ],
    scale: [across, up, across],
    opacity: opacityAt(member, time) / 255,
    motion: motionAt(take, Math.max(time, take.from)),
    old: take.old && weight > 0 ? { ...take.old, weight } : null,
    head: head?.arguments[0]
      ? {
          pitch: read(channel.headPitch) ?? 0,
          yaw: read(channel.headYaw) ?? 0,
          roll: read(channel.headRoll) ?? 0,
        }
      : null,
    carrier: carrierAt(member, time),
  };
}

/** Whether the game has nothing that redraws a level piece once it is loaded. */
export const isFixed = (row: Asset) =>
  !!(row.transformFlags & 1) && !row.callbacks?.some((address) => +address);

const objectKinds = ["scenery", "placement"];
/** The object with an ID, of which the game takes the first. */
export const objectRecord = (rows: Asset[], selector: number) =>
  rows.find(
    (row) => objectKinds.includes(row.kind) && row.selector === selector,
  );
/** The record a track moves. The game takes the first with its ID. */
export const movedRecord = (rows: Asset[], { kind, subject }: CutsceneTrack) =>
  kind === trackKind.actor
    ? rows.find((row) => row.spawn?.id === subject)
    : kind === trackKind.prop
      ? objectRecord(rows, subject)
      : undefined;

/** An object that a cutscene moves, as 15020EC4 places it. */
export function objectAt(
  track: CutsceneTrack,
  row: Asset,
  time: number,
): ObjectState | null {
  if (isFixed(row)) return null;
  const read = (key: number) => valueAt(track, key, time),
    [x, y, z] = trackPosition(track, time),
    size = [channel.scaleX, channel.scaleY, channel.scaleZ].map((key, axis) => {
      const percent = read(key);
      return percent === undefined ? row.scale[axis] : percent / 100;
    });
  return {
    // The game stores whole numbers.
    position: [x, y + (read(channel.height) ?? 0), z].map(Math.trunc) as Vector,
    rotation: [
      read(channel.pitch) ?? 0,
      read(channel.yaw) ?? 0,
      read(channel.roll) ?? 0,
    ],
    scale: size as Vector,
  };
}
