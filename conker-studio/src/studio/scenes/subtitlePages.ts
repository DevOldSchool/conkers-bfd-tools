import type { CutsceneEdit } from "../types.ts";
import { eventKind, toSeconds, valueAt } from "./cutscene.ts";
import type { CutsceneLists } from "./cutsceneEdit.ts";
import {
  bubbleCodes,
  PAGE_END,
  pagesOf,
  shapeOf,
} from "./cutsceneSubtitles.ts";
import {
  again,
  gapAfter,
  idOf,
  inOrder,
  isClose,
  open,
  partsOf,
  save,
  type EventPlace,
  type Opened,
  type OwnEvent,
  type StoredEvent,
  type TimedRecord,
} from "./cutsceneTimes.ts";
import { newEvent, numbered, shownSubtitles } from "./partEdits.ts";
import {
  placeChannels,
  roundPlace,
  unmoved,
  type Place,
} from "./subtitlePlaces.ts";
import { MOST_PAGES } from "./subtitleText.ts";

/** A page of the ROM that the project took away. */
export interface RemovedPage {
  /** Which page of the ROM it is. */
  page: number;
  /** As stored. */
  text: string;
  /** Why it cannot go back now, or null if it can. */
  problem: string | null;
}
export interface SubtitlePages {
  /** The text of the ROM for each page. Null for a new page. */
  originals: (string | null)[];
  removed: RemovedPage[];
  /** When a new page can start. Empty if there is no room for one. */
  room: [min: number, max: number][];
  /** Why its pages have to stay, or null if they can come and go. */
  problem: string | null;
}

/** A page turns a while after it came. The game drops a new request else. */
const TURN = 2;

interface Found {
  opened: Opened;
  track: number;
  /** All that happens to it, in order. The first one opens it. */
  events: OwnEvent[];
  turns: OwnEvent[];
  index: number;
  pages: string[];
  /** Of the ROM, unless it is new. */
  storedTurns: StoredEvent[];
  storedPages: string[];
  problem: string | null;
  /** Which page of the ROM the first one is. */
  first: number;
}
/** What turns its pages before something closes it. */
function turnsOf<T extends TimedRecord>([, ...others]: T[]) {
  const closes = others.findIndex(isClose);
  return closes < 0 ? others : others.slice(0, closes);
}

function findSubtitle(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, position }: EventPlace,
): Found {
  const opened = open(stored, edit),
    { lists, originals } = opened,
    events = partsOf(inOrder(opened.events[track] ?? [])).find(
      ([first]) => first.position === position,
    );
  if (events?.[0].record[0] !== eventKind.subtitle)
    throw Error("This subtitle is no longer there");
  const [opener] = events,
    [, , index] = opener.record,
    turns = turnsOf(events),
    pages = pagesOf(lists.texts[index] ?? ""),
    own = opener.stored
      ? partsOf(originals[track]).find(([first]) => first === opener.stored)!
      : [],
    storedTurns = own.length ? turnsOf(own) : [],
    storedPages = own.length ? pagesOf(stored.texts[index] ?? "") : [],
    isUneven =
      turns.length !== pages.length - 1 ||
      events.length - turns.length > 2 ||
      (own.length > 0 && storedTurns.length !== storedPages.length - 1);
  return {
    opened,
    track,
    events,
    turns,
    index,
    pages,
    storedTurns,
    storedPages,
    problem: isUneven
      ? "The game turns this subtitle another number of times than it has pages, so they have to stay as they are"
      : null,
    first: firstPage(pages, turns, storedTurns, storedPages),
  };
}
/**
 * Without the first page, the next one opens the subtitle. Its words tell that
 * it was not the first one in the ROM.
 */
function firstPage(
  [text]: string[],
  turns: OwnEvent[],
  storedTurns: StoredEvent[],
  storedPages: string[],
) {
  if (text === storedPages[0]) return 0;
  const there = new Set(turns.map(({ stored }) => stored)),
    kept = storedTurns.findIndex((turn) => there.has(turn)),
    last = kept < 0 ? storedTurns.length : kept;
  return Math.max(0, storedPages.slice(0, last + 1).indexOf(text));
}
const isThere = ({ turns }: Found, turn: StoredEvent) =>
  turns.some(({ stored }) => stored === turn);

const fadingTurn = (time: number) =>
  newEvent(time, [eventKind.subtitle, 0, 0, TURN, 0, 0]);
/** When a page can turn between some events of a subtitle. */
function roomBetween(
  { opened: { lists, end }, events }: Found,
  turn: OwnEvent,
  /** The first and last event that it can come after. */
  from = 0,
  to = events.length - 1,
) {
  const closes = events.findIndex(isClose);
  return events
    .slice(from, Math.min(to + 1, closes < 0 ? events.length : closes))
    .flatMap((event, i): [number, number][] => {
      const next = events[from + i + 1],
        min = event.time + gapAfter(event, turn, lists.texts),
        max = next
          ? Math.min(end, next.time) - gapAfter(turn, next, lists.texts)
          : end - 1;
      return min <= max ? [[min, max]] : [];
    });
}

/** What can be done with the pages of a subtitle. */
export function subtitlePages(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
): SubtitlePages {
  const found = findSubtitle(stored, edit, place),
    { pages, turns, storedTurns, storedPages, first, problem } = found;
  if (problem)
    return {
      originals: pages.map((_, i) => storedPages[i] ?? null),
      removed: [],
      room: [],
      problem,
    };
  const origins = [
    storedPages.length ? first : -1,
    ...turns.map(({ stored }) => storedTurns.indexOf(stored!) + 1 || -1),
  ];
  return {
    originals: origins.map((page) => storedPages[page] ?? null),
    removed: storedPages.flatMap((text, page) =>
      origins.includes(page)
        ? []
        : [{ page, text, problem: wayBack(found, page).problem }],
    ),
    room: pages.length < MOST_PAGES ? roomBetween(found, fadingTurn(0)) : [],
    problem,
  };
}

/** Puts its pages and the events that turn them in place of those it has. */
function withPages(
  stored: CutsceneLists,
  { opened, track, events, index }: Found,
  pages: string[],
  turns: { added?: OwnEvent; gone?: OwnEvent },
) {
  const { lists } = opened,
    shape = shapeOf(lists.texts[index]),
    code = shape === "speech" ? "" : bubbleCodes[shape];
  opened.lists = {
    ...lists,
    texts: lists.texts.with(index, code + pages.join(PAGE_END)),
  };
  opened.events[track] = opened.events[track].filter(
    (event) => event !== turns.gone,
  );
  if (turns.added) {
    // At the time of something else, it still belongs to this subtitle.
    const before = events.findLast(({ time }) => time < turns.added!.time)!;
    if (!turns.added.stored) turns.added.order = before.order + 0.25;
    opened.events[track].push(turns.added);
  }
  return save(stored, opened, opened.events);
}

/** Adds a page to a subtitle. The one before it turns to it at a time. */
export function addPage(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  { time, text }: { time: number; text: string },
): CutsceneEdit | null {
  const found = findSubtitle(stored, edit, place),
    { problem, pages, turns, opened } = found;
  if (problem) throw Error(problem);
  if (pages.length >= MOST_PAGES)
    throw Error(`A subtitle can have ${MOST_PAGES} pages`);
  const [turn] = numbered(opened, [fadingTurn(time)]),
    room = roomBetween(found, turn);
  if (!room.some(([min, max]) => time >= min && time <= max))
    throw Error(
      room.length
        ? `A new page can start ${room.map(([min, max]) => `from ${toSeconds(min)} to ${toSeconds(max)}`).join(" or ")} seconds, so that the game can turn to each page`
        : "There is no time for another page. Close the subtitle later first",
    );
  const page = turns.filter((other) => other.time < time).length + 1,
    id = idOf(place.track, found.events[0]),
    before = shownSubtitles(stored, edit),
    next = withPages(stored, found, pages.toSpliced(page, 0, text), {
      added: turn,
    }),
    after = shownSubtitles(stored, next ?? undefined);
  // A page that the game does not turn to keeps the subtitle open as well.
  const isTurned = [...before].every(([other, one]) => {
    const now = after.get(other);
    return other === id
      ? now?.turns.length === one.turns.length + 1
      : JSON.stringify(now) === JSON.stringify(one);
  });
  if (!isTurned)
    throw Error(
      "There is no room for another page. The game loses track of this subtitle when another closes before it",
    );
  return next;
}

/** Takes away a page. The one before it stays, or the next one comes sooner. */
export function removePage(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  page: number,
): CutsceneEdit | null {
  const found = findSubtitle(stored, edit, place),
    { problem, pages, turns } = found;
  if (problem) throw Error(problem);
  if (pages.length < 2)
    throw Error("This is its only page. Remove the whole subtitle instead");
  if (!(page in pages)) throw Error(`It has no page ${page + 1}`);
  return withPages(stored, found, pages.toSpliced(page, 1), {
    gone: turns[Math.max(0, page - 1)],
  });
}

/** Where a page of the ROM goes back to, and when it turns. */
function wayBack(found: Found, page: number) {
  const { events, turns, storedTurns, first } = found,
    isBeforeFirst = page < first,
    turn = storedTurns[isBeforeFirst ? first - 1 : page - 1],
    // It goes along if the subtitle has moved.
    [opener] = events,
    time = turn.time + opener.time - opener.stored!.time,
    event = again(turn, time),
    isBefore = ({ stored }: OwnEvent) => !!stored && stored.order < turn.order,
    isAfter = ({ stored }: OwnEvent) => !!stored && stored.order > turn.order,
    next = events.findIndex(isAfter),
    room = roomBetween(
      found,
      event,
      isBeforeFirst ? 0 : events.findLastIndex(isBefore),
      isBeforeFirst ? 0 : next < 0 ? undefined : next - 1,
    ),
    times = room.map(([min, max]) => Math.max(min, Math.min(time, max))),
    nearest = times.sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];
  event.time = nearest ?? time;
  return {
    event,
    index: isBeforeFirst
      ? 0
      : turns.filter((other) => other.time < event.time).length + 1,
    problem:
      nearest === undefined
        ? "There is no time for it between the pages beside it"
        : null,
  };
}
/** Puts back a page of the ROM, as near to its time there as there is room. */
export function restorePage(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  page: number,
): CutsceneEdit | null {
  const found = findSubtitle(stored, edit, place),
    { first, turns, storedTurns, storedPages, pages } = found,
    isGone =
      page in storedPages &&
      page !== first &&
      !(page > 0 && isThere(found, storedTurns[page - 1]));
  if (found.problem || turns.length !== pages.length - 1)
    throw Error(found.problem ?? "");
  if (!isGone) throw Error("This page is there already");
  const { event, index, problem } = wayBack(found, page);
  if (problem) throw Error(problem);
  return withPages(
    stored,
    found,
    pages.toSpliced(index, 0, storedPages[page]),
    { added: event },
  );
}

/** Where a bubble is at a time, in percent, and how far it has moved. */
export function subtitlePlace(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  time: number,
) {
  const { opened, track, events } = findSubtitle(stored, edit, place),
    [{ stored: original }] = events,
    shift = opened.places.get(events[0]) ?? unmoved,
    values = Map.groupBy(opened.lists.keys[track] ?? [], (key) => key[1]),
    now = placeChannels.map((id) =>
      roundPlace(valueAt({ values }, id, time) ?? 0),
    ) as Place;
  return {
    now,
    original: original
      ? (now.map((value, i) => roundPlace(value - shift[i])) as Place)
      : null,
    problem: opened.isForeign.has(track)
      ? "Something other than Studio placed this subtitle, so it has to stay there"
      : null,
  };
}
/** How far a bubble and its lean can go, in percent. */
export const placeRange = { min: 0, max: 100 };
/**
 * Moves the whole subtitle so that it is at a place at a time. It keeps any
 * movement of its own. Null puts it back to where the ROM has it.
 */
export function placeSubtitle(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  time: number,
  to: Partial<{ across: number; up: number; lean: number }> | null,
): CutsceneEdit | null {
  const { now, original, problem } = subtitlePlace(stored, edit, place, time),
    { opened, events } = findSubtitle(stored, edit, place);
  if (problem) throw Error(problem);
  if (!to && !original) throw Error("The original has no such subtitle");
  const wanted = to ? [to.across, to.up, to.lean] : [];
  if (
    wanted.some(
      (value) =>
        value !== undefined &&
        !(value >= placeRange.min && value <= placeRange.max),
    )
  )
    throw Error(`A place can be from ${placeRange.min} to ${placeRange.max}`);
  if (to) {
    const [opener] = events,
      shown = shownSubtitles(stored, edit).get(idOf(place.track, opener)),
      last = shown ? (shown.closes ?? shown.until) : events.at(-1)!.time;
    if (time < opener.time || time > last)
      throw Error(
        `This subtitle is there from ${toSeconds(opener.time)} to ${toSeconds(last)} seconds`,
      );
  }
  const shift = opened.places.get(events[0]) ?? unmoved;
  opened.places.set(
    events[0],
    to
      ? (shift.map((value, i) =>
          roundPlace(value + (wanted[i] ?? now[i]) - now[i]),
        ) as Place)
      : unmoved,
  );
  return save(stored, opened, opened.events);
}
