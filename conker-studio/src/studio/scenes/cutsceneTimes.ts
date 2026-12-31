import type { CutsceneEdit, CutsceneRecord } from "../types.ts";
import { command, eventKind, isOfShot, trackKind } from "./cutscene.ts";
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
interface StoredEvent extends TimedRecord {
  order: number;
  /** When it happens if the cutscene ends at another time. */
  at: (end: number) => number;
}
interface OwnEvent extends TimedRecord {
  position: number;
  order: number;
  /** What it was in the ROM. */
  stored?: StoredEvent;
}
/** Where a cut is in the edited script. */
export interface CutPlace {
  track: number;
  position: number;
}
export interface CutTime extends CutPlace {
  time: number;
  /** Its time in the ROM. */
  original: number;
  /** The track it cuts to. */
  camera: number;
  /** The times it can move to without passing another cut. */
  min: number;
  max: number;
}
export interface CutsceneTimes {
  start: number;
  length: number;
  originalLength: number;
  /** In order. The game ignores one to the camera that is already live. */
  cuts: CutTime[];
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
  const undone = events
    .slice(0, index)
    .findLast(({ record: other }) => undoes(record, other));
  return undone ? (end) => (undone.time < end ? soon(end) : time) : stays;
}
const STOP_MUSIC = 9;

const readStored = (list: CutsceneRecord[], start: number, end: number) =>
  readEvents(list).map((event, order, events): StoredEvent => ({
    ...event,
    order,
    at: timing(events, order, start, end),
  }));

/** What a record says, whenever it happens. */
const content = ([kind, , ...rest]: CutsceneRecord) => [kind, ...rest].join();

/** Finds what each event of an edited list was in the ROM. */
function matchEvents(
  list: CutsceneRecord[],
  stored: StoredEvent[],
  storedEnd: number,
  end: number,
): OwnEvent[] {
  const left = Map.groupBy(stored, ({ record }) => content(record)),
    /** Those that a user moves. The time of the others is known. */
    isFree = ({ time, record }: TimedRecord) =>
      time !== storedEnd && isShotRecord(record);
  const events = readEvents(list).map((event): OwnEvent => ({
    ...event,
    position: list.indexOf(event.record),
    order: 0,
  }));
  function match(event: OwnEvent, fits: (stored: StoredEvent) => boolean) {
    const same = left.get(content(event.record)) ?? [],
      found = same.find(fits);
    if (!found) return;
    same.splice(same.indexOf(found), 1);
    event.stored = found;
    event.mark = found.mark;
  }
  for (const event of events)
    match(event, (one) => !isFree(one) && one.at(end) === event.time);
  // Cuts to one camera can have moved past each other's old times, so they
  // go by their order. That fails if one of them was added or removed.
  const own = Map.groupBy(events, ({ record }) => content(record)),
    originals = Map.groupBy(stored, ({ record }) => content(record));
  for (const [key, same] of own)
    if (same.length !== originals.get(key)?.length)
      for (const event of same)
        if (!event.stored) match(event, (one) => one.time === event.time);
  let order = -1;
  for (const event of events) {
    if (!event.stored) match(event, () => true);
    // One that the ROM does not have stays after the one before it.
    order = event.order = event.stored?.order ?? order + 0.5;
  }
  return events;
}

function open(stored: CutsceneLists, edit: CutsceneEdit | undefined) {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    start = cutsceneStart(lists),
    storedEnd = cutsceneLength(stored),
    end = cutsceneLength(lists),
    originals = stored.events.map((list) => readStored(list, start, storedEnd)),
    events = lists.events.map((list, track) =>
      matchEvents(list, originals[track] ?? [], storedEnd, end),
    );
  return { lists, start, storedEnd, end, originals, events };
}
type Opened = ReturnType<typeof open>;

/** The edit that gives the events their new times. Nothing if none changed. */
function save(
  stored: CutsceneLists,
  lists: CutsceneLists,
  events: OwnEvent[][],
) {
  const written = lists.events.map((list, track) =>
    writeEvents(
      list,
      (events[track] ?? []).toSorted(
        (a, b) => a.time - b.time || a.order - b.order,
      ),
    ),
  );
  return cutsceneEditOf(stored, { ...lists, events: written });
}

function findCuts({ events, start, end }: Opened) {
  const all = events
    .flatMap((own, track) =>
      own
        .filter(({ record }) => isCut(record))
        .map((event) => ({ track, event })),
    )
    .sort((a, b) => a.event.time - b.event.time);
  return all.map(({ track, event }, i): CutTime => {
    const { time, position, record, stored } = event;
    return {
      track,
      position,
      time,
      original: stored?.time ?? time,
      camera: record[2],
      min: Math.max(all[i - 1]?.event.time ?? start, start) + 1,
      max: Math.min(all[i + 1]?.event.time ?? end, end) - 1,
    };
  });
}

/** Marks the end of an animation, and does nothing else (1502460C). */
const endMark = ([kind, , value]: CutsceneRecord): CutsceneRecord =>
  kind === eventKind.animation
    ? [kind, 0, value, 1, 1, 0]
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
  { track, position }: CutPlace,
  time: number,
): CutsceneEdit | null {
  const { lists, events } = open(stored, edit),
    cut = events[track]?.find((event) => event.position === position);
  if (!cut || !isCut(cut.record)) throw Error("This cut is no longer there");
  const before = cut.time;
  for (const event of events.flat())
    if (
      event === cut ||
      (isShotRecord(event.record) &&
        event.time === before &&
        event.stored?.time === cut.stored?.time)
    )
      event.time = time;
  return save(stored, lists, events);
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
  const { lists, end, storedEnd, originals, events } = open(stored, edit);
  const timed = events.map((own, track) => {
    const kept = own.filter(
      ({ stored, record, time }) =>
        // The marks that an earlier change of the length added.
        stored ||
        time !== storedEnd ||
        !isPaced(record) ||
        content(record) !== content(endMark(record)),
    );
    for (const event of kept)
      // One that the project has at a time of its own stays there.
      if (event.stored && event.time === event.stored.at(end))
        event.time = event.stored.at(length);
    if (length === storedEnd || lists.bindings[track]?.[0] !== trackKind.actor)
      return kept;
    // Without a mark, the last one would play slower or faster.
    for (const kind of [eventKind.animation, eventKind.mouthShape]) {
      const own = (originals[track] ?? []).filter(
          ({ record }) => record[0] === kind,
        ),
        last = own.findLast(({ time }) => time < storedEnd),
        next = last && own[own.indexOf(last) + 1];
      if (
        last?.record[3] === 0 &&
        (!next || (next.time === storedEnd && next.record[3] === 0))
      )
        kept.push({
          time: storedEnd,
          record: endMark(last.record),
          position: -1,
          order: last.order + 0.25,
        });
    }
    return kept;
  });
  const lengthOf = (events: CutsceneRecord[][]) =>
    cutsceneLength({ ...lists, events });
  let written = withLength(stored.events[0], lists.events, null);
  if (length !== storedEnd || lengthOf(written) !== length)
    written = withLength(stored.events[0], lists.events, length);
  return save(stored, { ...lists, events: written }, timed);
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
