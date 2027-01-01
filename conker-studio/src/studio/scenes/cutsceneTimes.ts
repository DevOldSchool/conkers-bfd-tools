import type { CutsceneEdit, CutsceneRecord } from "../types.ts";
import {
  findAnimations,
  type AnimationTime,
  type RemovedAnimation,
} from "./animationTimes.ts";
import {
  endOfAnimation,
  isAnimation,
  isNewStart,
  isStart,
  keepsRomPace,
  matchAnimations,
  ownMark,
  nameAnimations,
  playsOf,
  romPace,
  settleAnimations,
  storedPlays,
} from "./animationMarks.ts";
import {
  command,
  cutMark,
  eventKind,
  isOfShot,
  toSeconds,
  trackKind,
} from "./cutscene.ts";
import { keysForShots } from "./cutsceneCameras.ts";
import {
  cutsceneEditOf,
  cutsceneLength,
  cutsceneStart,
  withCutsceneEdit,
  headersFor,
  HEADERS,
  LAST_TICK,
  LENGTH,
  NO_LENGTH,
  type CutsceneLists,
} from "./cutsceneEdit.ts";
import type { SpokenPart } from "./cutsceneSpeech.ts";
import {
  openingTicks,
  PAGE_TURN,
  shapeOf,
  STEP,
  subtitleAction,
} from "./cutsceneSubtitles.ts";
import {
  loopAction,
  mostNew,
  newNumber,
  newPartOf,
  newTrackKeys,
  withNumber,
  withoutUnused,
  type NewPart,
} from "./newParts.ts";
import {
  placeKeys,
  readPlaces,
  spansOf,
  unmoved,
  type Place,
} from "./subtitlePlaces.ts";

/** A record at the time it happens, whatever its delay says. */
export interface TimedRecord {
  time: number;
  record: CutsceneRecord;
  /**
   * The record that sets its time, if a delay cannot. Its last numbers mean
   * nothing, but an event that is back in its place has to match the ROM.
   */
  mark?: CutsceneRecord;
}
export interface StoredEvent extends TimedRecord {
  order: number;
  /** When it happens if the cutscene ends at another time. */
  at: (end: number) => number;
}
export interface OwnEvent extends TimedRecord {
  position: number;
  order: number;
  /** What it was in the ROM. */
  stored?: StoredEvent;
  /** The number of a subtitle, page, recording or sound that is new. */
  number?: number;
  /** The start of the animation that a mark ends. */
  of?: OwnEvent;
  /** How long a run was when a mark without a length of its own was read. */
  lasts?: number;
}
/** Where an event is in the edited script. */
export interface EventPlace {
  track: number;
  position: number;
}
/**
 * Its track and which event of that the ROM has it as. Moves keep it, but two
 * identical ones that pass each other swap theirs.
 */
export function idOf(
  track: number,
  { stored, position, record, number }: OwnEvent,
) {
  if (stored) return `${track}:${stored.order}`;
  if (isCut(record)) return `new:${-record[5]}`;
  if (number) return newId(record, number);
  return isNewStart({ record })
    ? `animation:${-record[5]}`
    : `${track}:+${position}`;
}
/** Whether the project added what an ID names. */
export const isNewId = (id: string) => !/^\d/.test(id);
function newId(record: CutsceneRecord, number: number) {
  const part: NewPart = newPartOf(record) ?? "loop",
    isEnd =
      (part === "subtitle" && record[3] === subtitleAction.close) ||
      (part === "loop" && record[3] === loopAction.end);
  return `${part}:${number}${isEnd ? ":end" : ""}`;
}
export interface Movable {
  time: number;
  /** Its time in the ROM. */
  original: number;
  /** The times it can move to. */
  min: number;
  max: number;
}
export interface CutTime extends EventPlace, Movable {
  id: string;
  /** The track it cuts to. */
  camera: number;
  /** The one in the ROM, if it has this cut. */
  originalCamera: number | null;
  /** Whether it only repeats the camera of the shot that it is in. */
  isEcho: boolean;
}
/** A cut of the ROM that the project does not have. */
export type RemovedCut = Pick<CutTime, "camera" | "time">;
export interface EventTime extends EventPlace, Movable {
  id: string;
  record: CutsceneRecord;
}
/**
 * The events of one subtitle, recording or sound, which the first one starts.
 * Its times are for moving all of them together.
 */
export interface EventGroup extends Movable {
  /** Those that happen before the end. */
  events: EventTime[];
  /** Also those that do not. They move along. */
  places: EventPlace[];
  /** Whether the project added it. */
  isNew: boolean;
  /** The ones of the same kind beside it, which it cannot pass. */
  before?: EventGroup;
  after?: EventGroup;
}
/** A subtitle, recording or sound of the ROM that the project took away. */
export interface RemovedPart {
  id: string;
  track: number;
  /** When it goes back to. */
  time: number;
  /** What starts it. */
  record: CutsceneRecord;
  /** Why it cannot go back now, or null if it can. */
  problem: string | null;
}
/** Something that a user moves: all of a group, one event or an animation. */
export type Moving = EventGroup | EventTime | AnimationTime;
interface MouthTime extends EventPlace, Pick<Movable, "time" | "original"> {
  record: CutsceneRecord;
}
export interface CutsceneTimes {
  start: number;
  length: number;
  originalLength: number;
  /** In order. The game ignores one to the camera that is already live. */
  cuts: CutTime[];
  removed: RemovedCut[];
  /** Subtitles, speech and sounds, track by track. */
  groups: EventGroup[];
  removedParts: RemovedPart[];
  /** New ones that a shorter cutscene no longer reaches. */
  lateParts: (EventPlace & { id: string } & TimedRecord)[];
  /** What the characters do, track by track. */
  animations: AnimationTime[];
  removedAnimations: RemovedAnimation[];
  /** What the script stores of the faces of those who speak. */
  mouths: MouthTime[];
  /** Events of the original that are now after the end. */
  lost: (TimedRecord & { track: number })[];
  /** Events that the original stores after its end, and that now happen. */
  gained: (TimedRecord & { track: number })[];
}

const LONGEST_DELAY = 0xff;
/** Commands that only matter once the cutscene is over. */
const leadsOn: number[] = [
  command.nextScript,
  command.changeScene,
  command.fadeAtEnd,
  command.holdAtEnd,
];

export function readEvents(list: CutsceneRecord[]): TimedRecord[] {
  const events: TimedRecord[] = [];
  let time = list[0]?.[2] ?? 0,
    mark: CutsceneRecord | undefined;
  for (const record of list.slice(HEADERS)) {
    const [kind, delay, value] = record;
    if (kind === eventKind.time && delay === 0) {
      time = value;
      mark = record;
    } else {
      events.push({ time, record, mark });
      time += delay;
      mark = undefined;
    }
  }
  return events;
}

/** Writes the times as the game's own scripts do. The events are in order. */
export function writeEvents(
  list: CutsceneRecord[],
  events: TimedRecord[],
): CutsceneRecord[] {
  const headers = list.slice(0, HEADERS);
  if (!events.length) return headers;
  const [kind, delay, , ...rest] = headers[0];
  headers[0] = [kind, delay, events[0].time, ...rest];
  const written = events.flatMap(({ time, record }, i): CutsceneRecord[] => {
    const [kind, , ...rest] = record,
      { time: next, mark } = events[i + 1] ?? { time };
    if (next - time <= LONGEST_DELAY) return [[kind, next - time, ...rest]];
    const [, , , ...unread] = mark ?? [0, 0, 0, 0, 0, 0];
    return [
      [kind, 0, ...rest],
      [eventKind.time, 0, next, ...unread],
    ];
  });
  return [...headers, ...written];
}

const isCommand = ([kind, , value]: CutsceneRecord, id: number) =>
  kind === eventKind.command && value === id;
const isCut = ([kind]: CutsceneRecord) => kind === eventKind.cut;
const {
  subtitle: SUBTITLE,
  speech: SPEECH,
  sound: SOUND,
  loop: LOOP,
} = eventKind;
/** What a user moves by itself, apart from cuts. */
export const isSoundOrText = ([kind]: CutsceneRecord) =>
  kind === SUBTITLE || kind === SPEECH || kind === SOUND || kind === LOOP;
/** These cannot pass each other. */
const isOrdered = (record: CutsceneRecord) =>
  isSoundOrText(record) && record[0] !== SOUND;
/** What a script itself stores of the face of who speaks. */
const isOfMouth = (record: CutsceneRecord) =>
  isOfFace(record) || isCommand(record, command.speaker);
const isJaw = (record: CutsceneRecord) => isCommand(record, command.jaw);
/** What moves with the words of who speaks. */
export const isMouth = (record: CutsceneRecord) =>
  record[0] === eventKind.mouthShape || isJaw(record);
const isOfFace = (record: CutsceneRecord) =>
  record[0] === eventKind.mouthShape ||
  record[0] === eventKind.expression ||
  isCommand(record, command.jaw);
/** These start a subtitle, a recording or a looping sound. */
export const starts = ([kind, , , a]: CutsceneRecord) =>
  kind === SOUND || a === 0;
const isShotRecord = ([kind, , value]: CutsceneRecord) =>
  isOfShot({ kind, value });
/** The game plays these to fit the time until the next one of their kind. */
const isPaced = ([kind]: CutsceneRecord) =>
  kind === eventKind.animation || kind === eventKind.mouthShape;

/** Whether one event undoes what another did. */
function undoes(
  [kind, , value, a]: CutsceneRecord,
  [otherKind, , otherValue, other]: CutsceneRecord,
) {
  if (kind !== otherKind || value !== otherValue) return false;
  if (kind === eventKind.loop || kind === eventKind.attach)
    return a === 1 && other === 0;
  if (kind === eventKind.turn) return a === 0 && other !== 0;
  return kind === eventKind.command && value === command.attach
    ? a !== 0 && other === 0
    : false;
}

/**
 * When an event happens if the cutscene gets another end. Most keep their
 * time. What the end itself does moves with it.
 */
function timing(
  events: TimedRecord[],
  index: number,
  start: number,
  end: number,
): StoredEvent["at"] {
  const { time, record } = events[index],
    [kind, , value, a] = record,
    stays = () => time;
  if (time === end)
    // The mark that ends an animation keeps its speed.
    return isPaced(record) && a !== 0 ? stays : (end) => end;
  if (time > end) return stays;
  if (isCommand(record, command.fade) && a === 0) {
    const next = events
      .slice(index + 1)
      .find(({ record }) => isCommand(record, command.fade));
    return next?.time === end
      ? (now) => Math.max(start, now - (end - time))
      : stays;
  }
  const soon = (end: number) => Math.min(time, end);
  // The game hangs or stays dark if it cannot go on when a player skips it.
  if (kind === eventKind.command && leadsOn.includes(value)) return soon;
  if (kind === eventKind.music && a === STOP_MUSIC) return soon;
  const undone =
    kind === LOOP
      ? loopStart(events, index)
      : events
          .slice(0, index)
          .findLast(({ record: other }) => undoes(record, other));
  return undone ? (end) => (undone.time < end ? soon(end) : time) : stays;
}
const STOP_MUSIC = 9;
/** What starts the looping sound that an event ends. */
function loopStart(events: TimedRecord[], index: number) {
  const [, , sound, action] = events[index].record;
  let first: TimedRecord | undefined;
  if (action !== 1) return first;
  for (const event of events.slice(0, index)) {
    const [kind, , value, action] = event.record;
    if (kind !== LOOP || value !== sound) continue;
    // Two starts can share an end, which then stops the first.
    if (action === 0) first ??= event;
    if (action === 1) first = undefined;
  }
  return first;
}

const readStored = (list: CutsceneRecord[], start: number, end: number) =>
  readEvents(list).map((event, order, events): StoredEvent => ({
    ...event,
    order,
    at: timing(events, order, start, end),
  }));

/** What a record says, whenever it happens. */
const content = ([kind, , ...rest]: CutsceneRecord) => [kind, ...rest].join();
/**
 * A cut with another camera has the number of its own one plus 1 at the end. A
 * new one has a number below 0, which tells it from others. The number before
 * that is only for cuts that could be taken for another: which one it is of
 * those that the ROM has to that camera, from 1.
 */
const isNewCut = (record: CutsceneRecord) => isCut(record) && record[5] < 0;
const ownCamera = ([, , camera, , , own]: CutsceneRecord) =>
  own > 0 ? own - 1 : camera;
/** A cut to a camera. It keeps what it was in the ROM. */
function cutTo(
  record: CutsceneRecord,
  camera: number,
  isLive: boolean,
): CutsceneRecord {
  const own = ownCamera(record),
    changed = camera === own ? 0 : own + 1;
  return [
    eventKind.cut,
    record[1],
    camera,
    isLive ? cutMark.sameCamera : 0,
    0,
    isNewCut(record) ? record[5] : changed,
  ];
}
/** The same for a record as for what it was in the ROM. */
const identity = (record: CutsceneRecord) =>
  !isCut(record) || isNewCut(record)
    ? content(record)
    : `cut ${ownCamera(record)}`;

/**
 * Pairs events with those of the ROM in the order of both, with the least that
 * is off. If there are more of one, some of those are left over.
 */
function pairInOrder(
  events: OwnEvent[],
  stored: StoredEvent[],
  offBy: (event: OwnEvent, stored: StoredEvent) => number,
) {
  type Pair = [OwnEvent, StoredEvent];
  type Pairs = { off: number; pairs: Pair[] };
  const isShort = events.length <= stored.length,
    [few, many] = isShort ? [events, stored] : [stored, events],
    pairOf = (i: number, j: number): Pair =>
      isShort ? [events[i], stored[j]] : [events[j], stored[i]];
  /** For the few so far, the best with the first of the many, by number. */
  let best: (Pairs | null)[] = Array.from({ length: many.length + 1 }, () => ({
    off: 0,
    pairs: [],
  }));
  few.forEach((_, i) => {
    const next: typeof best = [null];
    many.forEach((_, j) => {
      const before = best[j],
        without = next[j],
        pair = pairOf(i, j),
        off = (before?.off ?? Infinity) + offBy(...pair);
      next.push(
        before && off < (without?.off ?? Infinity)
          ? { off, pairs: [...before.pairs, pair] }
          : without,
      );
    });
    best = next;
  });
  return best.at(-1)?.pairs ?? [];
}

/** Finds what each event of an edited list was in the ROM. */
function matchEvents(
  list: CutsceneRecord[],
  stored: StoredEvent[],
  storedEnd: number,
  end: number,
  /** Which of the stored ones the project took away. */
  removed: number[] = [],
): OwnEvent[] {
  const others = stored.filter(
      (event) => !isAnimation(event) && !removed.includes(event.order),
    ),
    left = Map.groupBy(others, ({ record }) => identity(record)),
    /** Those that a user moves. The time of the others is known. */
    isFree = ({ time, record }: TimedRecord) =>
      isOrdered(record) ||
      (time !== storedEnd &&
        (isShotRecord(record) || record[0] === SOUND || isOfMouth(record)));
  const events = readEvents(list).map((event): OwnEvent => ({
    ...event,
    position: list.indexOf(event.record),
    order: 0,
  }));
  matchAnimations(events, stored, { end, storedEnd, pair: pairInOrder });
  // Only the end of a new looping sound has a number.
  for (const { start, end: stop } of loopPairs(events)) {
    const number = stop && newNumber(stop.record);
    if (number) start.number = number;
  }
  const rest = events.filter(
      (event) => !isAnimation(event) && event.number === undefined,
    ),
    own = Map.groupBy(rest, ({ record }) => identity(record)),
    originals = Map.groupBy(others, ({ record }) => identity(record));
  function match(event: OwnEvent, fits: (stored: StoredEvent) => boolean) {
    const same = left.get(identity(event.record)) ?? [],
      found = same.find(fits);
    if (!found) return;
    same.splice(same.indexOf(found), 1);
    event.stored = found;
    event.mark = found.mark;
  }
  for (const event of events) {
    const { record } = event;
    if (!isCut(record) || record[4] < 1) continue;
    const named = originals.get(identity(record))?.[record[4] - 1];
    match(event, (one) => one === named);
  }
  for (const event of rest)
    if (!event.stored)
      match(event, (one) => !isFree(one) && one.at(end) === event.time);
  // Cuts to one camera can have moved past each other's old times, so they
  // go by their order, also if some were removed. Single sounds and mouths can
  // pass each other, so most of them have to be where they were.
  for (const [key, same] of own)
    if (isCut(same[0].record)) {
      const free = same.filter((event) => !event.stored);
      for (const [event, one] of pairInOrder(
        free,
        left.get(key) ?? [],
        (event, one) => Math.abs(one.at(end) - event.time),
      ))
        match(event, (each) => each === one);
    } else if (
      same.length !== originals.get(key)?.length ||
      same[0].record[0] === SOUND ||
      isOfMouth(same[0].record)
    )
      for (const event of same)
        if (!event.stored) match(event, (one) => one.at(end) === event.time);
  let order = -1;
  for (const event of events) {
    if (!event.stored && !isAnimation(event) && event.number === undefined)
      match(event, () => true);
    // One that the ROM does not have stays after the one before it.
    order = event.order = event.stored?.order ?? order + 0.5;
  }
  return events;
}

export function open(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
): Opened {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    start = cutsceneStart(lists),
    storedEnd = cutsceneLength(stored),
    end = cutsceneLength(lists),
    originals = stored.events.map((list) => readStored(list, start, storedEnd)),
    events = lists.events.map((list, track) =>
      matchEvents(
        list,
        originals[track] ?? [],
        storedEnd,
        end,
        lists.removed?.[track],
      ),
    );
  numberNew(events, isCut);
  // One that sets how fast it blends has no room for a number.
  numberNew(
    events,
    (record) =>
      isAnimation({ record }) && isStart({ record }) && record[5] <= 0,
  );
  numberParts(events);
  const opened = { lists, start, storedEnd, end, originals, events };
  return { ...opened, ...placesOf(stored, opened) };
}
const storedKeys = ({ keys, bindings }: CutsceneLists, track: number) => {
  const own = keys[track] ?? [];
  return own.length || track < bindings.length ? own : newTrackKeys;
};

/** Where the project has each subtitle, by the event that opens it. */
function placesOf(
  stored: CutsceneLists,
  {
    lists,
    originals,
    events,
    storedEnd,
    end,
  }: Pick<Opened, "lists" | "originals" | "events" | "storedEnd" | "end">,
) {
  const places = new Map<OwnEvent, Place>(),
    /** Tracks with a place that something else changed. */
    isForeign = new Set<number>();
  events.forEach((own, track) => {
    const now = placedSpans(own, originals[track], storedEnd, end);
    if (!now.spans.length) return;
    const keys = storedKeys(stored, track),
      list = lists.keys[track] ?? [];
    const fits = (at: Place[]) =>
      isSame(
        list,
        placeKeys(
          keys,
          now.before,
          now.spans.map((span, i) => ({ ...span, place: at[i] })),
          end,
        ),
      );
    let found = now.spans.map(() => unmoved);
    if (!fits(found)) found = readPlaces(list, keys, now.before, now.spans);
    now.spans.forEach(({ start }, i) => places.set(start, found[i]));
    if (!fits(found)) isForeign.add(track);
  });
  return { places, isForeign };
}
/** The subtitles of a track with when the ROM has each. */
function placedSpans(
  events: OwnEvent[],
  originals: StoredEvent[] | undefined,
  storedEnd: number,
  end: number,
) {
  const before = spansOf(originals ?? [], storedEnd),
    spans = spansOf(inOrder(events), end).map((span) => ({
      ...span,
      original: before.find(({ start }) => start === span.start.stored),
    }));
  return { before, spans };
}
export interface Opened {
  lists: CutsceneLists;
  start: number;
  storedEnd: number;
  end: number;
  originals: StoredEvent[][];
  events: OwnEvent[][];
  places: Map<OwnEvent, Place>;
  isForeign: Set<number>;
}

export const freeNumber = (used: Set<number>) => {
  let number = 1;
  while (used.has(number)) number++;
  return number;
};
/** Other programs can write new ones without a number, or with the same one. */
function numberNew(
  events: OwnEvent[][],
  isOfKind: (record: CutsceneRecord) => boolean,
) {
  const used = new Set<number>(),
    unnumbered: OwnEvent[] = [];
  for (const event of events.flat()) {
    if (event.stored || !isOfKind(event.record)) continue;
    const number = -event.record[5];
    if (number > 0 && !used.has(number)) used.add(number);
    else unnumbered.push(event);
  }
  for (const event of unnumbered) {
    const number = freeNumber(used);
    used.add(number);
    event.record = event.record.with(5, -number) as CutsceneRecord;
  }
}

/** The same for subtitles, pages, recordings and sounds. */
function numberParts(events: OwnEvent[][]) {
  const used = new Map<NewPart, Set<number>>(),
    unnumbered: [NewPart, OwnEvent][] = [];
  const take = (part: NewPart, event: OwnEvent, number: number) => {
    used.set(part, (used.get(part) ?? new Set()).add(number));
    event.number = number;
    event.record = withNumber(event.record, number);
  };
  const loops = events.flatMap(loopPairs),
    startOf = new Map(loops.map(({ start, end }) => [end, start]));
  for (const event of events.flat()) {
    const part = newPartOf(event.record),
      start = startOf.get(event);
    if (event.stored || !part || isClose(event)) continue;
    // One of the ROM can have got another end.
    if (part === "loop" && (!start || start.stored)) continue;
    const number = newNumber(event.record);
    if (number && !used.get(part)?.has(number)) take(part, event, number);
    else unnumbered.push([part, event]);
  }
  for (const [part, event] of unnumbered) {
    const number = freeNumber(used.get(part) ?? new Set());
    if (number <= mostNew(event.record)) take(part, event, number);
  }
  for (const { start, end } of loops)
    if (end && !start.stored) start.number = end.number;
  for (const own of events) {
    let opener: OwnEvent | undefined;
    for (const event of own) {
      if (event.record[0] !== SUBTITLE) continue;
      if (starts(event.record)) opener = event;
      else if (isClose(event) && !event.stored && opener?.number) {
        event.number = opener.number;
        event.record = withNumber(event.record, opener.number);
      }
    }
  }
}
export const isClose = ({ record: [kind, , , action] }: TimedRecord) =>
  kind === SUBTITLE && action === subtitleAction.close;

/**
 * Each looping sound of a track, with what ends it. Events are in the order of
 * the list. Two starts can share an end.
 */
export function loopPairs<T extends TimedRecord>(events: T[]) {
  const pairs: { start: T; end: T | undefined }[] = [];
  for (const event of events) {
    const [kind, , value, action] = event.record;
    if (kind !== LOOP) continue;
    if (action === loopAction.start)
      pairs.push({ start: event, end: undefined });
    if (action !== loopAction.end) continue;
    for (const pair of pairs)
      if (pair.start.record[2] === value) pair.end ??= event;
  }
  return pairs;
}

export const inOrder = (events: OwnEvent[]) =>
  events.toSorted((a, b) => a.time - b.time || a.order - b.order);

/** The cuts of all tracks, or of the ROM's. */
const cutsOf = <T extends TimedRecord>(events: T[][]) =>
  events
    .flatMap((own, track) =>
      own
        .filter(({ record }) => isCut(record))
        .map((event) => ({ track, event })),
    )
    // One of the ROM at the time of a new one can only be an echo of that.
    .sort(
      (a, b) =>
        a.event.time - b.event.time ||
        +("stored" in a.event && !!a.event.stored) -
          +("stored" in b.event && !!b.event.stored),
    );
/**
 * The ROM's cuts to the camera that is live already, such as those at the end.
 * The game ignores them, so they go with the shot that they are in.
 */
function echoesOf({ originals }: Opened) {
  const cuts = cutsOf(originals).map(({ event }) => event);
  return new Set(
    cuts.filter((cut, i) => cuts[i - 1]?.record[2] === cut.record[2]),
  );
}
/** Gives echoes the camera of their shot, and marks cuts that change none. */
function settleCuts(opened: Opened, events: OwnEvent[][]) {
  const echoes = echoesOf(opened);
  let live: number | undefined;
  for (const { event } of cutsOf(events)) {
    const isEcho = !!event.stored && echoes.has(event.stored),
      camera = (isEcho ? live : undefined) ?? event.record[2];
    event.record = cutTo(event.record, camera, !isEcho && camera === live);
    live = camera;
  }
}

/** A new cut where the project took one of the ROM away is that one again. */
function restoreCuts(opened: Opened, events: OwnEvent[][]) {
  for (const { track, event, time, camera } of findRemoved(opened, events))
    for (const own of events) {
      const i = own.findIndex(
        (cut) =>
          isCut(cut.record) &&
          !cut.stored &&
          cut.time === time &&
          cut.record[2] === camera,
      );
      if (i < 0) continue;
      own.splice(i, 1);
      events[track].push({ ...event, time, position: -1, stored: event });
      break;
    }
}
/** Marks the cuts that would be taken for another one of the ROM. */
function nameCuts(
  { originals, storedEnd }: Opened,
  timed: OwnEvent[][],
  written: CutsceneRecord[][],
  end: number,
) {
  let isNamed = false;
  timed.forEach((events, track) => {
    const stored = originals[track] ?? [],
      cuts = events.filter(({ record }) => isCut(record));
    if (!cuts.length) return;
    const read = matchEvents(written[track], stored, storedEnd, end).filter(
        ({ record }) => isCut(record),
      ),
      mistaken = new Set(
        cuts
          .filter((cut, i) => cut.stored !== read[i].stored)
          .map(({ record }) => identity(record)),
      );
    for (const cut of cuts) {
      const key = identity(cut.record);
      if (!cut.stored || !mistaken.has(key)) continue;
      const number =
        stored
          .filter(({ record }) => identity(record) === key)
          .indexOf(cut.stored) + 1;
      cut.record = cut.record.with(4, number) as CutsceneRecord;
      isNamed = true;
    }
  });
  return isNamed;
}

/** The edit that gives the events their new times. Nothing if none changed. */
export function save(
  stored: CutsceneLists,
  opened: Opened,
  changedEvents: OwnEvent[][],
  headers = opened.lists.events,
) {
  const times = {
    ...opened,
    end: cutsceneLength({ ...opened.lists, events: headers }),
  };
  const events = changedEvents.map((own, track) =>
    settleAnimations(own, times, track),
  );
  restoreCuts(opened, events);
  settleCuts(opened, events);
  const { lists, originals, storedEnd } = opened,
    timed = headers.map((_, track) => inOrder(events[track] ?? [])),
    write = () => headers.map((list, track) => writeEvents(list, timed[track])),
    changed = { ...lists, events: write() },
    newEnd = cutsceneLength(changed);
  timed.forEach((own, track) => {
    const stored = originals[track] ?? [];
    nameAnimations(
      own,
      () => {
        const read: OwnEvent[] = readEvents(
          writeEvents(headers[track], own),
        ).map((event) => ({ ...event, position: -1, order: 0 }));
        matchAnimations(read, stored, {
          end: newEnd,
          storedEnd,
          pair: pairInOrder,
        });
        return read
          .filter((event) => isAnimation(event) && isStart(event))
          .map(({ stored }) => stored);
      },
      stored,
    );
  });
  changed.events = write();
  if (nameCuts(opened, timed, changed.events, newEnd)) changed.events = write();
  const keys = lists.keys.map((list, track) => {
    const { before, spans } = placedSpans(
      timed[track] ?? [],
      originals[track],
      storedEnd,
      newEnd,
    );
    // A place that something else changed stays as it is.
    if (!(before.length || spans.length) || opened.isForeign.has(track))
      return list;
    return placeKeys(
      storedKeys(stored, track),
      before,
      spans.map((span) => ({
        ...span,
        place: opened.places.get(span.start) ?? unmoved,
      })),
      newEnd,
    );
  });
  const next = withoutUnused(stored, {
    ...changed,
    keys,
    events: withoutBareLists(stored, changed.events, storedEnd),
    removed: Object.fromEntries(
      originals.flatMap((own, track) => {
        const gone = missingParts(own, timed[track] ?? []);
        return gone.length ? [[track, gone.map(({ order }) => order)]] : [];
      }),
    ),
  });
  return cutsceneEditOf(stored, {
    ...next,
    keys: keysForShots(stored, lists, next),
  });
}
/** What the project took away, of what it can take away and put back. */
export function missingParts(originals: StoredEvent[], events: OwnEvent[]) {
  const there = new Set(events.map(({ stored }) => stored));
  return originals.filter(
    (event) =>
      !there.has(event) &&
      (isSoundOrText(event.record) || isMouth(event.record)),
  );
}
/** A list that the ROM lacks goes away with the last event that it was for. */
function withoutBareLists(
  { events: stored }: CutsceneLists,
  events: CutsceneRecord[][],
  storedEnd: number,
) {
  const kept = events.map((list, track) =>
    !stored[track]?.length &&
    list.length <= HEADERS &&
    // The first one can set the length.
    (track > 0 || [storedEnd, NO_LENGTH].includes(list[LENGTH]?.[2]))
      ? []
      : list,
  );
  const last = kept.findLastIndex((list) => list.length > 0);
  return kept.slice(0, Math.max(last + 1, stored.length));
}
export const isSame = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Ticks between two events of one subtitle or sound that the game needs. With
 * less, a page is not shown, or a sound not heard (15197F20).
 */
export function gapAfter(
  before: Pick<OwnEvent, "record" | "stored">,
  after: Pick<OwnEvent, "record" | "stored">,
  texts: string[],
) {
  const [kind, , value, action, isInstant] = before.record;
  let needed = 1;
  if (kind === LOOP && action === 0) needed = 2 * STEP;
  if (kind === SUBTITLE) {
    const [, , , next, isNextInstant] = after.record,
      isClosed = action === subtitleAction.close;
    // A page that turns at once needs a frame, unless another cuts it short.
    needed =
      isClosed || next === subtitleAction.open || isNextInstant
        ? STEP
        : 2 * STEP;
    if (action === subtitleAction.open)
      needed = STEP + openingTicks(shapeOf(texts[value] ?? ""));
    else if (!isClosed && !isInstant) needed = STEP + PAGE_TURN;
  }
  const { stored: from } = before,
    { stored: to } = after;
  // A few are closer in the ROM.
  return from && to ? Math.min(needed, Math.abs(to.time - from.time)) : needed;
}

/**
 * The subtitles, speech and sounds of a track that cannot pass each other. The
 * game finds the end of a looping sound by its number.
 */
const rowsOf = <T extends TimedRecord>(events: T[]) => [
  ...Map.groupBy(
    events.filter(({ record }) => isSoundOrText(record)),
    (event) => {
      const [kind, , value] = event.record;
      if (kind === SOUND) return event;
      return kind === LOOP ? `${kind}:${value}` : `${kind}`;
    },
  ).values(),
];
/** The same, each from what starts it. One without a start does nothing. */
export const partsOf = <T extends TimedRecord>(events: T[]) =>
  rowsOf(events).flatMap((row) => {
    const firsts = [...row.keys()].filter((i) => starts(row[i].record));
    return firsts.map((first, i) => row.slice(first, firsts[i + 1]));
  });

/** Why something has no room beside others of its kind, or null if it has. */
export function roomProblem(
  events: OwnEvent[],
  part: OwnEvent[],
  texts: string[],
) {
  if (part[0].record[0] === SOUND) return null;
  const row = rowsOf(inOrder([...events, ...part])).find((row) =>
    row.includes(part[0]),
  )!;
  for (const [i, after] of row.entries()) {
    const before = row[i - 1] as OwnEvent | undefined;
    if (!before || part.includes(before) === part.includes(after)) continue;
    const isNear = before.time + gapAfter(before, after, texts) > after.time,
      // What only goes on with something has to follow it in the ROM too.
      isOfAnother =
        !starts(after.record) &&
        !(before.stored && after.stored && before.order < after.order);
    if (!isNear && !isOfAnother) continue;
    const { record, time } = part.includes(before) ? after : before;
    return `${partNames[record[0]]} at ${toSeconds(time)} s is in the way`;
  }
  return null;
}
const partNames: Record<number, string> = {
  [SUBTITLE]: "The subtitle on its track",
  [SPEECH]: "The recording from the same place",
  [LOOP]: "The same looping sound",
};

/** An event of the ROM, back in the project. */
export const again = (stored: StoredEvent, time: number): OwnEvent => ({
  time,
  record: stored.record,
  mark: stored.mark,
  order: stored.order,
  position: -1,
  stored,
});
function findRemovedParts(
  { lists, originals, events, end }: Opened,
  track: number,
): RemovedPart[] {
  const own = events[track] ?? [],
    missing = new Set(missingParts(originals[track], own));
  return partsOf(originals[track]).flatMap((part) => {
    if (!missing.has(part[0])) return [];
    const [{ order, record }] = part,
      back = part
        .filter((event) => missing.has(event))
        .map((event) => again(event, event.at(end)));
    return [
      {
        id: `${track}:${order}`,
        track,
        record,
        time: back[0].time,
        problem: roomProblem(own, back, lists.texts),
      },
    ];
  });
}

/** The subtitles, speech and sounds of a track, each with all its events. */
function findGroups(
  { lists, events, start, end }: Opened,
  track: number,
): EventGroup[] {
  return rowsOf(inOrder(events[track])).flatMap((row) => {
    const original = ({ stored, time }: OwnEvent) => stored?.at(end) ?? time,
      /** The end of a sound that is cut short by the end of the cutscene. */
      isHeld = (event: OwnEvent) =>
        isCutShort(event, end) && event.stored?.at(end) === end,
      /** The end holds none back that the ROM has after it. */
      isPastEnd = (event: OwnEvent) =>
        event.time > end || original(event) > end,
      /** The first and last time for each, if nothing beside it moves. */
      earliest = row.map((event, i) => {
        const before = row[i - 1],
          // A few are before the start in the ROM, and happen at the start.
          first = Math.min(start, original(event));
        return Math.min(
          event.time,
          before
            ? Math.max(
                first,
                before.time + gapAfter(before, event, lists.texts),
              )
            : first,
        );
      }),
      /** Where the ROM starts a looping sound, it can go back to. */
      canPassEnd = (event: OwnEvent, after: OwnEvent) =>
        event.record[0] === LOOP &&
        original(event) >= end &&
        isCutShort(after, end),
      beforeNext = row.map((event, i) => {
        const after = row[i + 1],
          last =
            after && !canPassEnd(event, after)
              ? after.time - gapAfter(event, after, lists.texts)
              : Infinity;
        return Math.max(event.time, last);
      }),
      latest = row.map(({ time }, i) =>
        Math.max(time, Math.min(end, beforeNext[i])),
      );
    const firsts = [...row.keys()].filter(
      (i) => i === 0 || starts(row[i].record),
    );
    const groups = firsts.flatMap((first, index): EventGroup[] => {
      const next = firsts[index + 1] ?? row.length,
        own = [...row.keys()].slice(first, next),
        shown = own.filter((i) => row[i].time <= end),
        moving = own.filter((i) => !isHeld(row[i])),
        { time } = row[first];
      // One without a start does nothing. The ROM has a few.
      if (!shown.length || !starts(row[first].record)) return [];
      const room = moving
        .filter((i) => i + 1 === next || isHeld(row[i + 1]))
        // What is after the end stays before the next one too.
        .map(
          (i) => (isPastEnd(row[i]) ? beforeNext[i] : latest[i]) - row[i].time,
        );
      const last = moving.findLast((i) => !isPastEnd(row[i])) ?? first;
      return [
        {
          events: shown.map((i) => ({
            track,
            id: idOf(track, row[i]),
            position: row[i].position,
            record: row[i].record,
            time: row[i].time,
            original: original(row[i]),
            min: earliest[i],
            max: latest[i],
          })),
          places: moving.map((i) => ({ track, position: row[i].position })),
          isNew: !row[first].stored,
          time,
          original: original(row[first]),
          min: earliest[first],
          max: time + Math.min(end - row[last].time, ...room),
        },
      ];
    });
    groups.forEach((group, i) => {
      group.before = groups[i - 1];
      group.after = groups[i + 1];
    });
    return groups;
  });
}

/** Some events that move by the same time. */
export interface Movement {
  places: EventPlace[];
  /** Ticks, of which the first is not above 0. */
  back: number;
  forth: number;
}

/** What moves when a user moves something, and how far it can go. */
export function movementOf(
  times: CutsceneTimes,
  moving: Moving,
  /** When the ROM has recordings, to take along what belongs to one. */
  spoken: SpokenPart[] | null,
): Movement {
  if (!("events" in moving))
    return {
      places: [moving],
      back: moving.min - moving.time,
      forth: moving.max - moving.time,
    };
  return spoken && moving.events[0].record[0] === SPEECH
    ? withSpeech(times, spoken, moving)
    : movementTogether(times, [moving]);
}

/** How far some subtitles, recordings and sounds can move together. */
function movementTogether(
  { start, length }: Pick<CutsceneTimes, "start" | "length">,
  groups: EventGroup[],
): Movement {
  const moving = new Set(groups);
  return {
    places: groups.flatMap(({ places }) => places),
    back: Math.max(
      ...groups.map(({ time, min, before }) =>
        before && moving.has(before) ? Math.min(0, start - time) : min - time,
      ),
    ),
    forth: Math.min(
      ...groups.map(({ time, max, after, events }) =>
        after && moving.has(after)
          ? Math.max(0, length - events.at(-1)!.time)
          : max - time,
      ),
    ),
  };
}

/** Ticks before a recording in which what belongs to it can start. */
const LEAD_IN = 60;
/**
 * A recording with its subtitles, and what the script stores of the mouth of
 * who speaks. The game links none of them, so this goes by their times in the
 * ROM. The same ones then go back with it.
 */
function withSpeech(
  times: CutsceneTimes,
  spoken: SpokenPart[],
  speech: EventGroup,
): Movement {
  const { start, length } = times,
    { subtitles, mouths } = belongingTo(times, spoken, speech),
    { places, back, forth } = movementTogether(times, [speech, ...subtitles]);
  return {
    places: [
      ...places,
      ...mouths.map(({ track, position }) => ({ track, position })),
    ],
    back: Math.max(
      back,
      ...mouths.map(({ time }) => Math.min(0, start - time)),
    ),
    forth: Math.min(
      forth,
      ...mouths
        .filter(({ time }) => time <= length)
        .map(({ time }) => length - time),
    ),
  };
}

/** The subtitles and the mouth movement that belong to a recording. */
export function belongingTo(
  times: Pick<CutsceneTimes, "groups" | "mouths" | "start" | "originalLength">,
  /** When the ROM has them. */
  spoken: SpokenPart[],
  /** One of the groups in `times`. */
  speech: EventGroup,
) {
  const [{ track, record }] = speech.events,
    { start, originalLength } = times,
    first = spoken.find(
      (part) =>
        part.track === track &&
        part.stream === record[2] &&
        part.begin === Math.max(speech.original, start),
    ),
    end = Math.max(
      speech.original,
      ...spoken
        .filter(
          (part) => part.track === track && part.position === first?.position,
        )
        .map((part) => part.end),
    ),
    plays = times.groups
      .filter(
        ({ isNew, events: [{ record }] }) => !isNew && record[0] === SPEECH,
      )
      .sort((a, b) => a.original - b.original),
    /** Near the start of the next recording, one belongs to that. */
    isNear = (time: number) =>
      time < end &&
      plays.findLast((play) => play.original - LEAD_IN <= time) === speech,
    subtitles = times.groups.filter(
      ({ isNew, original, events: [{ record }] }) =>
        !isNew && record[0] === SUBTITLE && isNear(original),
    ),
    mouths = times.mouths.filter(
      ({ track: other, original, record }) =>
        other === track &&
        original >= start &&
        original < originalLength &&
        (isOfFace(record)
          ? original >= speech.original && original < end
          : isNear(original)),
    );
  return { subtitles, mouths };
}

/**
 * The cuts between two shots. The first of all is none, because the cutscene
 * opens with its camera.
 */
export const movableCuts = ({ cuts, start, length }: CutsceneTimes) =>
  cuts
    .slice(1)
    .filter(
      ({ time, min, max, isEcho }) =>
        time > start && time < length && min <= max && !isEcho,
    );
/** The cut that sets the camera at a time. */
export const cutAt = ({ cuts }: Pick<CutsceneTimes, "cuts">, time: number) =>
  cuts.findLast((cut) => cut.time <= time && !cut.isEcho) ??
  (cuts[0] as CutTime | undefined);
/**
 * The cuts to tell a user about. The others are echoes, and those of the ROM
 * after the end.
 */
export const listedCuts = ({ cuts, length, originalLength }: CutsceneTimes) =>
  cuts.filter(
    (cut) =>
      !cut.isEcho &&
      (cut.time < length ||
        cut.originalCamera === null ||
        // What is at the end of the ROM moves with the end.
        ((cut.time > length || cut.original !== originalLength) &&
          isCutChanged(cut))),
  );
export const isCutChanged = ({
  time,
  original,
  camera,
  originalCamera,
}: CutTime) => time !== original || camera !== originalCamera;

function findCuts(opened: Opened) {
  const { events, start, end } = opened,
    all = cutsOf(events),
    echoes = echoesOf(opened),
    isEcho = ({ stored }: OwnEvent) => !!stored && echoes.has(stored),
    // Echoes stop no cut, because they go with the shot that they are in.
    real = all.map(({ event }) => event).filter((event) => !isEcho(event));
  return all.map(({ track, event }): CutTime => {
    const { time, position, record, stored } = event,
      i = real.indexOf(event);
    return {
      id: idOf(track, event),
      track,
      position,
      time,
      original: stored?.time ?? time,
      camera: record[2],
      originalCamera: stored?.record[2] ?? null,
      isEcho: isEcho(event),
      min: Math.max(real[i - 1]?.time ?? start, start) + 1,
      max: Math.min(real[i + 1]?.time ?? end, end) - 1,
    };
  });
}

/** The ROM's cuts that are gone. */
function findRemoved(opened: Opened, events = opened.events) {
  const { originals, start, end } = opened,
    echoes = echoesOf(opened),
    there = new Set(events.flat().map(({ stored }) => stored));
  return cutsOf(originals).flatMap(({ track, event }, i) => {
    const time = event.at(end);
    return i === 0 || there.has(event) || echoes.has(event) || time <= start
      ? []
      : [{ track, event, time, camera: event.record[2] }];
  });
}

/** Marks the end of an animation, and does nothing else (1502460C). */
const endMark = ([kind, , value]: CutsceneRecord): CutsceneRecord =>
  kind === eventKind.animation
    ? endOfAnimation(value)
    : [kind, 0, value, 1, 0, 0];

export function cutsceneTimes(
  stored: CutsceneLists,
  edit?: CutsceneEdit,
): CutsceneTimes {
  const opened = open(stored, edit),
    { events, start, end, storedEnd } = opened;
  const changed = (wasPlayed: boolean) =>
    events
      .flatMap((own, track) => own.map((event) => ({ ...event, track })))
      .filter(
        ({ time, stored, record }) =>
          stored &&
          stored.time <= storedEnd === wasPlayed &&
          time <= end !== wasPlayed &&
          !(isPaced(record) && record[3] !== 0),
      )
      .sort((a, b) => a.time - b.time)
      .map(({ time, record, track }) => ({ time, record, track }));
  return {
    start,
    length: end,
    originalLength: storedEnd,
    cuts: findCuts(opened),
    removed: findRemoved(opened).map(({ time, camera }) => ({ time, camera })),
    groups: events.flatMap((_, track) => findGroups(opened, track)),
    removedParts: opened.originals.flatMap((_, track) =>
      findRemovedParts(opened, track),
    ),
    lateParts: events.flatMap((own, track) =>
      partsOf(inOrder(own)).flatMap(([first]) =>
        !first.stored && first.time > end
          ? [
              {
                id: idOf(track, first),
                track,
                position: first.position,
                time: first.time,
                record: first.record,
              },
            ]
          : [],
      ),
    ),
    ...findAnimations(opened, idOf),
    mouths: events.flatMap((own, track) =>
      own
        .filter(({ record }) => isOfMouth(record))
        .map(({ position, time, record, stored }) => ({
          track,
          position,
          time,
          original: stored?.at(end) ?? time,
          record,
        })),
    ),
    lost: changed(true),
    gained: changed(false),
  };
}

/**
 * Moves one cut. Everything else keeps its time, apart from how near and far
 * the picture of that shot reaches.
 */
export function moveCut(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  time: number,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { events } = opened,
    cut = findCut(opened, place);
  for (const event of [cut, ...limitsOf(opened, cut)]) event.time = time;
  return save(stored, opened, events);
}
/** How near and far the picture reaches, if that is set along with a cut. */
const limitsOf = ({ events }: Opened, { time, stored }: OwnEvent) =>
  events
    .flat()
    .filter(
      ({ record, ...event }) =>
        isShotRecord(record) &&
        !isCut(record) &&
        !!stored &&
        event.time === time &&
        event.stored?.time === stored.time,
    );

/** Why no cut can be added at a time, or null if one can. */
export function newCutProblem(
  { cuts, start, length }: Omit<CutsceneTimes, "groups" | "mouths">,
  time: number,
) {
  if (!cuts.length) return "This cutscene has only one camera";
  if (time >= length) return "A cut has to be before the end";
  if (time <= start) return "A cut has to be after the start";
  // Before it, a new one would be what the cutscene opens with.
  if (time <= cuts[0].time)
    return "A cut has to be after the first one, which sets the opening camera";
  return cuts.some((cut) => cut.time === time && !cut.isEcho)
    ? "There is a cut at this time already"
    : null;
}
/** The times between which a cut can be added. */
export const newCutRange = ({
  cuts,
  start,
  length,
}: CutsceneTimes): [number, number] => [
  Math.max(start, cuts[0]?.time ?? start) + 1,
  length - 1,
];
/** Cuts to a camera, which then stays until the next cut. */
export function addCut(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  time: number,
  camera: number,
): CutsceneEdit | null {
  const problem = newCutProblem(cutsceneTimes(stored, edit), time);
  if (problem) throw Error(problem);
  const opened = open(stored, edit),
    { events } = opened,
    cuts = cutsOf(events),
    { track } = cuts.findLast(({ event }) => event.time <= time)!,
    number = freeNumber(new Set(cuts.map(({ event }) => -event.record[5])));
  events[track].push({
    time,
    record: [eventKind.cut, 0, camera, 0, 0, -number],
    position: -1,
    order: Infinity,
  });
  return save(stored, opened, events);
}
/** Takes away a cut. The shot before it goes on until the next one. */
export function removeCut(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { events } = opened,
    cut = findCut(opened, place);
  if (cutsOf(events)[0].event === cut || cut.time <= opened.start)
    throw Error("A cutscene cannot do without the cut that it opens with");
  // Those stay, at the time that they have in the ROM.
  for (const limit of limitsOf(opened, cut))
    limit.time = limit.stored!.at(opened.end);
  return save(
    stored,
    opened,
    events.map((own) => own.filter((event) => event !== cut)),
  );
}
/** Films a shot with another camera. */
export function setCutCamera(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  camera: number,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    cut = findCut(opened, place);
  cut.record = cutTo(cut.record, camera, false);
  return save(stored, opened, opened.events);
}
function findCut({ events }: Opened, { track, position }: EventPlace) {
  const cut = events[track]?.find((event) => event.position === position);
  if (!cut || !isCut(cut.record)) throw Error("This cut is no longer there");
  return cut;
}

/** Moves some events by the same time. Everything else keeps its own. */
export function moveEvents(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  places: EventPlace[],
  by: number,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { events, end } = opened,
    loops = events.flatMap(loopsOf),
    // They get their length back, or each move would leave less of them.
    cutShort = loops.filter(([, stop]) => isCutShort(stop, end)),
    moved = new Set<OwnEvent>();
  for (const { track, position } of places) {
    const event = events[track]?.find((event) => event.position === position);
    if (!event || !(isSoundOrText(event.record) || isOfMouth(event.record)))
      throw Error("This event is no longer there");
    event.time += by;
    moved.add(event);
  }
  for (const [start, stop] of cutShort)
    if (moved.has(start) && moved.has(stop) && start.stored)
      stop.time = start.time + stop.stored!.time - start.stored.time;
  // One that started at the end of the cutscene can now be heard in it.
  keepLoopsClosed(
    loops.filter(([start]) => moved.has(start)),
    end,
  );
  return save(stored, opened, events);
}

/** The ends that a cutscene can have. */
export const lengthRange = ({ start }: CutsceneTimes): [number, number] => [
  start + 1,
  LAST_TICK,
];

/**
 * Ends a cutscene sooner or later. What happens at the end moves with it, and
 * so does a fade that finishes there. All else keeps its time and speed.
 */
export function setLength(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  length: number,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { lists, end, storedEnd, originals, events } = opened;
  /** The marks that an earlier change of the length added. */
  const isAdded = ({ stored, record, time }: OwnEvent) =>
    !stored &&
    time === storedEnd &&
    isPaced(record) &&
    content(record) === content(endMark(record));
  const timed = events.map((own, track) => {
    const kept = own.filter((event) => !isAdded(event)),
      hadMark = own.some((event) => isAdded(event) && isAnimation(event));
    for (const event of kept)
      // One that the project has at a time of its own stays there.
      if (event.stored && event.time === event.stored.at(end))
        event.time = event.stored.at(length);
    keepLoopsClosed(loopsOf(kept), length);
    if (lists.bindings[track]?.[0] !== trackKind.actor) return kept;
    if (length === storedEnd) {
      // The last one needs nothing to keep its speed here.
      const pace = romPace(opened, track);
      return kept.filter(
        (event) => !event.of || !keepsRomPace(event, { start: event.of }, pace),
      );
    }
    const isInPlace = ({ stored, time }: OwnEvent) =>
      stored?.at(length) === time;
    // Without a mark, the last one would play slower or faster.
    const keepSpeed = (
      { record, order }: OwnEvent | StoredEvent,
      of?: OwnEvent,
    ) =>
      kept.push({
        time: storedEnd,
        record: endMark(record),
        position: -1,
        order: order + 0.25,
        of,
      });
    const plays = playsOf(kept).filter(
        ({ start }) => start.stored?.time !== storedEnd,
      ),
      play = plays.findLast(({ start }) => start.time < storedEnd);
    // Before the start at a sooner end, there was no time for a mark.
    const hadNoRoom =
      end < storedEnd &&
      own.some(
        ({ stored }) =>
          stored?.time === storedEnd && isAnimation(stored) && isStart(stored),
      );
    // Puts a mark of the project there, which knows how long a run should take.
    const keepTicks = (start: OwnEvent, ticks: number) =>
      kept.push({
        time: start.time + ticks,
        record: ownMark(start.record[2], true, ticks),
        position: -1,
        order: start.order + 0.25,
        of: start,
      });
    const pace = romPace({ originals, storedEnd, end: length }, track),
      last = plays.find(({ start }) => start.stored === pace?.start);
    // One that lost its mark is meant to last until the end.
    if (
      play &&
      !play.ends.length &&
      (end === storedEnd
        ? play === plays.at(-1)
        : hadMark || (hadNoRoom && play === last))
    ) {
      const { start } = play,
        hasOwnMark = storedPlays(originals[track] ?? []).some(
          (one) => one.start === start.stored && one.ends.length > 0,
        );
      if (pace && play === last && end < storedEnd && !isInPlace(start))
        keepTicks(start, pace.ticks);
      // The plain one would be taken for the mark that the ROM has there.
      else if (hasOwnMark) keepTicks(start, storedEnd - start.time);
      else keepSpeed(start, start);
    }
    // With another after it, the ROM's last one has its speed again without.
    if (pace && last && last !== play && !last.ends.length && end === storedEnd)
      keepTicks(last.start, pace.ticks);
    const mouths = (originals[track] ?? []).filter(
        ({ record }) => record[0] === eventKind.mouthShape,
      ),
      lastMouth = mouths.findLast(({ time }) => time < storedEnd),
      next = lastMouth && mouths[mouths.indexOf(lastMouth) + 1];
    if (
      lastMouth?.record[3] === 0 &&
      (!next || (next.time === storedEnd && next.record[3] === 0))
    )
      keepSpeed(lastMouth);
    return kept;
  });
  const lengthOf = (events: CutsceneRecord[][]) =>
    cutsceneLength({ ...lists, events });
  let written = withLength(stored.events[0], lists.events, null);
  if (length !== storedEnd || lengthOf(written) !== length)
    written = withLength(stored.events[0], lists.events, length);
  return save(stored, opened, timed, written);
}

type Loop = [start: OwnEvent, stop: OwnEvent];
/** The looping sounds of a track that something stops. */
function loopsOf(events: OwnEvent[]): Loop[] {
  const open = new Map<number, OwnEvent>(),
    loops: Loop[] = [];
  for (const event of events.toSorted((a, b) => a.order - b.order)) {
    const [kind, , value, action] = event.record;
    if (kind !== LOOP) continue;
    // Two starts can share an end, which then stops the first.
    if (action === 0 && !open.has(value)) open.set(value, event);
    const start = open.get(value);
    if (action !== 1 || !start) continue;
    open.delete(value);
    loops.push([start, event]);
  }
  return loops;
}
/** Whether something of the ROM ends sooner, with the cutscene. */
const isCutShort = ({ stored, time }: OwnEvent, end: number) =>
  time === end && !!stored && stored.time > end;

/**
 * The end of a looping sound follows its start, which can have moved. Without
 * it, the sound would play on.
 */
function keepLoopsClosed(loops: Loop[], length: number) {
  for (const [start, stop] of loops)
    stop.time =
      start.time < length
        ? Math.min(stop.time, length)
        : Math.max(stop.time, stop.stored?.time ?? 0, start.time + 1);
}

/** Sets the length where the game looks for it first (1501CE54). */
function withLength(
  stored: CutsceneRecord[] | undefined,
  [list = [], ...others]: CutsceneRecord[][],
  length: number | null,
): CutsceneRecord[][] {
  // A few have nothing on the first track, and then only need its headers.
  if (!stored?.length && list.length <= HEADERS) {
    if (length !== null) return [headersFor(length), ...others];
    return stored ? [stored, ...others] : others;
  }
  if (!list.length)
    return [length === null ? list : headersFor(length), ...others];
  const change = ([kind, delay, , ...rest]: CutsceneRecord): CutsceneRecord => [
    kind,
    delay,
    length ?? stored?.[LENGTH]?.[2] ?? NO_LENGTH,
    ...rest,
  ];
  return [list.with(LENGTH, change(list[LENGTH])), ...others];
}
