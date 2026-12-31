import type { FaceModel } from "../types.ts";
import {
  command,
  eventKind,
  trackKind,
  type Cutscene,
  type CutsceneEvent,
} from "./cutscene.ts";
import type { CastMember } from "./cutsceneActors.ts";
import type { MouthCue } from "./cutsceneSpeech.ts";

/** The pictures of eye 1, eye 2 and two more, by their number in the model. */
type Pictures = [number, number, number, number];
/** A mouth on its way from one shape to the next. */
interface Blend {
  time: number;
  from: number;
  to: number;
  ticks: number;
}
const jawMove = { close: 0, open: 1, flap: 2 };
interface JawMove {
  time: number;
  move: number;
  degrees: number;
}
/** All that the face of an actor does in a cutscene. */
export interface Face {
  looks: { time: number; pictures: Pictures }[];
  blends: Blend[];
  /** The set of parts that each expression adds. 0 is none. */
  parts: { time: number; set: number }[];
  jaw: JawMove[];
  /** How many times faster than usual its jaw moves. */
  jawRate: number;
}
export interface FaceState {
  pictures: Pictures;
  mouth: {
    from: number;
    to: number;
    /** 0 to 1. */
    amount: number;
  };
  /** How far a command opens the jaw, in degrees. */
  jaw: number;
}

/** Ticks that a face takes to go back to its usual expression (150AB760). */
const RESTORE = 10;
/** Ticks that a speech record of the usual face lasts. */
const REST = 20;
const PLAYER = 1;
/**
 * Actors that a cutscene before these made the speaker (1502460C). The game
 * carries on from one to the next, but Studio opens each on its own.
 */
const speakers: Record<string, number> = Object.fromEntries([
  ...[2, 3, 4, 5, 6, 7].map((slot) => ["script:60:" + slot, 11]),
  ...[11, 12, 13, 14, 15, 16, 17, 19].map((slot) => ["script:64:" + slot, 26]),
]);

/** The events of a track that happen, in the order that the game runs them. */
export const inOrder = (events: CutsceneEvent[]) =>
  events
    .filter(({ time }) => time >= 0)
    .toReversed()
    .toSorted((a, b) => a.time - b.time);

/** The speech records that each actor gets. Only one speaks at a time. */
export function speakerCues(id: string, cutscene: Cutscene, cues: MouthCue[]) {
  const changes = inOrder(cutscene.events).filter(
    ({ kind, value, track }) =>
      kind === eventKind.command &&
      value === command.speaker &&
      cutscene.tracks[track]?.kind === trackKind.actor,
  );
  return Map.groupBy(cues, ({ time }) => {
    const change = changes.findLast((change) => change.time < time);
    return change
      ? cutscene.tracks[change.track].subject
      : (speakers[id] ?? PLAYER);
  });
}

interface PictureRule {
  /** The usual two pictures after the eyes, in place of the stored ones. */
  usual?: [number, number];
  /** The picture that each eye takes along. Commands cannot change it. */
  follows?: Partial<Record<number, number>>;
}
/** Models that the game picks pictures for as it draws (150F1CB0, game_83300). */
const pictureRules: Record<number, PictureRule> = {
  69: { follows: { 1: 2 } },
  91: { usual: [18, 18], follows: { 0: 2, 1: 3 } },
  123: { usual: [12, 19] },
};

/** The state that 150AB760 keeps of a face. */
function createFace(
  { expressions, eyes, pictures: stored }: FaceModel,
  { usual = stored, follows = {} }: PictureRule = {},
) {
  let pictures: Pictures = [...eyes, ...usual];
  const face = {
    expression: 0,
    /** The expression that it goes back to. */
    usual: 0,
    until: Infinity,
    shape: 0,
    ticks: RESTORE,
    /** Another each time that an expression adds or removes parts. */
    parts: { set: 0 },
    get pictures() {
      return pictures;
    },
    show(slot: number, picture: number) {
      pictures = pictures.with(slot, picture) as Pictures;
    },
    look(eye: number, picture: number) {
      face.show(eye, picture);
      const other = follows[eye];
      if (other !== undefined) face.show(other, picture);
    },
    /** Whether an eye decides a picture, so that a command cannot. */
    follows: (slot: number) => Object.values(follows).includes(slot),
    /** Shows an expression, if the model has it. 0 ticks means its own. */
    apply(expression: number, ticks: number, until: number) {
      const row = expressions[expression];
      if (!row) return;
      const [eye1, eye2, shape, own, picture1, picture2, set] = row,
        // The game leaves everything as it is if nothing changes.
        carriesOn = expression === face.expression && until === face.until;
      if (!carriesOn && (set || face.parts.set)) face.parts = { set };
      Object.assign(face, { expression, until });
      if (shape !== face.shape) {
        face.shape = shape;
        face.ticks = ticks || own;
      }
      pictures = [eye1, eye2, picture1 || usual[0], picture2 || usual[1]];
    },
    restore() {
      face.apply(face.usual, RESTORE, Infinity);
      // The usual face has eyes of its own, whatever its record says.
      if (!face.usual && expressions.length)
        pictures = [...eyes, pictures[2], pictures[3]];
      face.until = Infinity;
    },
    hear({ time, expression, ticks }: MouthCue) {
      if (!expressions.length) return;
      if (expression === 0) return face.apply(0, RESTORE, time + REST);
      face.until = Infinity;
      if (expression > 1) face.apply(expression, ticks, Infinity);
    },
  };
  face.apply(0, RESTORE, Infinity);
  return face;
}

function readJaw(events: CutsceneEvent[], start: number) {
  const USUAL_DEGREES = 45,
    moves: JawMove[] = [];
  for (const event of events) {
    if (event.kind !== eventKind.command || event.value !== command.jaw)
      continue;
    const [closes, how, degrees] = event.arguments;
    moves.push({
      time: Math.max(event.time, start),
      move: closes ? jawMove.close : how === 1 ? jawMove.open : jawMove.flap,
      degrees: closes
        ? (moves.at(-1)?.degrees ?? USUAL_DEGREES)
        : degrees || USUAL_DEGREES,
    });
  }
  return moves;
}

/** Replays what changes the face of an actor, from the first tick to the last. */
export function readFace(
  { actor, events, late }: CastMember,
  model: FaceModel,
  cutscene: Cutscene,
  cues: MouthCue[] = [],
): Face {
  const { start, length } = cutscene,
    face = createFace(model, pictureRules[actor.body ?? -1]),
    looks: Face["looks"] = [],
    blends: Blend[] = [{ time: start, from: 0, to: 0, ticks: 1 }],
    parts: Face["parts"] = [];
  let version = 1,
    worn = face.parts;
  function run(event: CutsceneEvent, time: number) {
    const { kind, value } = event,
      [a, b, c] = event.arguments,
      next =
        [...events, ...late].find(
          (next) => next.kind === kind && next.position > event.position,
        )?.time ?? length,
      left = next - event.time;
    if (kind === eventKind.expression && value) {
      if (!c) face.apply(value, a, b ? Infinity : time + left);
      else if (value !== face.usual) {
        face.usual = value;
        face.restore();
      }
    } else if (kind === eventKind.mouthShape && a === 0) {
      face.shape = value;
      face.ticks = Math.min(255, Math.max(1, Math.trunc(left / 2)));
    } else if (kind === eventKind.eyes && a < 2) face.look(a, value);
    else if (
      kind === eventKind.command &&
      value === command.facePicture &&
      a < 2 &&
      !face.follows(2 + a)
    )
      face.show(2 + a, b);
  }
  function commit(time: number) {
    const { to } = blends.at(-1)!;
    if (model.shapes && face.shape !== to)
      blends.push({
        time,
        from: to,
        to: face.shape,
        ticks: Math.max(1, face.ticks),
      });
    if (looks.at(-1)?.pictures !== face.pictures)
      looks.push({ time, pictures: face.pictures });
    if (worn !== face.parts) parts.push({ time, set: face.parts.set });
    worn = face.parts;
  }

  const ordered = inOrder(events),
    due = ordered.map((event) => ({
      time: Math.max(event.time, start),
      event,
    }));
  commit(start);
  // At one time the game reads speech, ends expressions and then runs events.
  for (let cue = 0, next = 0; ;) {
    const time = Math.min(
      cues[cue]?.time ?? Infinity,
      due[next]?.time ?? Infinity,
      face.until,
    );
    if (time > length) break;
    while (cues[cue]?.time === time) face.hear(cues[cue++]);
    if (face.until <= time) {
      face.until = Infinity;
      if (face.expression !== face.usual) face.restore();
    }
    const before = version;
    for (; due[next]?.time === time; next++) {
      const { event } = due[next];
      if (event.kind === eventKind.bodyVersion) version = event.value || 1;
      else run(event, time);
    }
    if (version !== before) face.restore();
    commit(time);
  }
  return {
    looks,
    blends,
    parts,
    jaw: readJaw(ordered, start),
    jawRate: actor.body === FAST_JAW ? 2 : 1,
  };
}

/** The model that 15061D10 moves the jaw of twice as fast. */
const FAST_JAW = 66;
/** How wide a jaw is open goes from 0 to this. */
const OPEN = 255;
/**
 * What it gains or loses each tick. The game changes it once a frame, by 60 or
 * by a random 40 to 59 to flap, and draws a frame in about three ticks.
 */
const JAW_SPEED = 20;
const FLAP_SPEED = 17;

function jawAt({ jaw, jawRate }: Face, time: number) {
  let open = 0,
    degrees = 0;
  for (const [index, move] of jaw.entries()) {
    if (move.time > time) break;
    const until = Math.min(time, jaw[index + 1]?.time ?? Infinity),
      ticks = (until - move.time) * jawRate;
    ({ degrees } = move);
    if (move.move === jawMove.close)
      open = Math.max(0, open - JAW_SPEED * ticks);
    else if (move.move === jawMove.open)
      open = Math.min(OPEN, open + JAW_SPEED * ticks);
    else {
      const way = (open + FLAP_SPEED * ticks) % (2 * OPEN);
      open = way > OPEN ? 2 * OPEN - way : way;
    }
  }
  return (open / OPEN) * degrees;
}

export function faceAt(face: Face, time: number): FaceState {
  const before = <T extends { time: number }>(list: T[]) =>
      list.findLast((item) => item.time <= time) ?? list[0],
    { from, to, ticks, time: since } = before(face.blends);
  return {
    pictures: before(face.looks).pictures,
    mouth: {
      from,
      to,
      amount: Math.min(1, Math.max(0, (time - since) / ticks)),
    },
    jaw: jawAt(face, time),
  };
}
