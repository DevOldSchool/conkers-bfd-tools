import type { Asset, CutsceneEdit, CutsceneRecord } from "../types.ts";
import {
  eventKind,
  isGone,
  isPlaced,
  toSeconds,
  trackKind,
  type Cutscene,
} from "./cutscene.ts";
import {
  cutsceneLength,
  cutsceneStart,
  editedCutscene,
  headersFor,
  MAX_LISTS,
  NO_LENGTH,
  withCutsceneEdit,
  type CutsceneLists,
} from "./cutsceneEdit.ts";
import { HELD } from "./cutsceneSounds.ts";
import type { SpokenPart } from "./cutsceneSpeech.ts";
import {
  openingTicks,
  PAGE_END,
  readBubbles,
  shapeOf,
  STEP,
  subtitleAction,
} from "./cutsceneSubtitles.ts";
import {
  again,
  belongingTo,
  cutsceneTimes,
  freeNumber,
  idOf,
  inOrder,
  isMouth,
  loopPairs,
  missingParts,
  open,
  partsOf,
  roomProblem,
  save,
  type EventPlace,
  type Opened,
  type OwnEvent,
  type StoredEvent,
} from "./cutsceneTimes.ts";
import {
  isSpareTrack,
  loopAction,
  newPartOf,
  newTrack,
  usedTexts,
  withNumber,
} from "./newParts.ts";
import type { Place } from "./subtitlePlaces.ts";
import { textProblem } from "./subtitleText.ts";

const {
  subtitle: SUBTITLE,
  speech: SPEECH,
  sound: SOUND,
  loop: LOOP,
} = eventKind;
/** How long a new subtitle or looping sound lasts. */
const USUAL_TICKS = 120;
/** With less time, the game drops a looping sound before it is heard. */
const SHORTEST_LOOP = 2 * STEP;
/** Above the middle of the picture, with its box straight above its tip. */
const usualPlace: Place = [50, 65, 50];

/** An event that the ROM does not have. */
export const newEvent = (time: number, record: CutsceneRecord): OwnEvent => ({
  time,
  record,
  position: -1,
  order: Infinity,
});
/** Gives the events of a new part a number that no other of its kind has. */
export function numbered({ events }: Opened, part: OwnEvent[]) {
  const marked = part.findLast(({ record }) => newPartOf(record))!,
    kind = newPartOf(marked.record),
    used = events
      .flat()
      .filter(({ record }) => newPartOf(record) === kind)
      .map(({ number }) => number ?? 0),
    number = freeNumber(new Set(used));
  for (const event of part) {
    event.number = number;
    event.record = withNumber(event.record, number);
  }
  return part;
}

/** Makes room for events on a track. A few have no list, or an empty one. */
function roomOn(opened: Opened, track: number) {
  const { lists, events } = opened,
    count = Math.max(track + 1, events.length),
    padded = Array.from({ length: count }, (_, i) => lists.events[i] ?? []);
  opened.events = Array.from({ length: count }, (_, i) => events[i] ?? []);
  opened.originals = Array.from(
    { length: count },
    (_, i) => opened.originals[i] ?? [],
  );
  return padded[track].length
    ? padded
    : padded.with(track, headersFor(NO_LENGTH));
}

/** What a subtitle looks like in the game, by its ID. */
export function shownSubtitles(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
) {
  const { events, lists } = open(stored, edit),
    row = { length: cutsceneLength(stored), start: cutsceneStart(stored) };
  return new Map(
    readBubbles(editedCutscene(row, stored, edit), lists.texts).map(
      ({ track: { index }, position, from, until, closes, turns }) => [
        idOf(
          index,
          events[index].find((event) => event.position === position)!,
        ),
        { from, until, closes, turns },
      ],
    ),
  );
}

export interface NewSubtitle {
  time: number;
  /** When it starts to close. */
  until?: number;
  /** As the game stores it, with one page. */
  text: string;
}
/** The first and last time that a new subtitle can open. */
export const newSubtitleRange = (
  { start, length }: { start: number; length: number },
  text: string,
): [number, number] => [start, length - openingTicks(shapeOf(text)) - STEP];

/**
 * Adds a subtitle. It goes on a track that has others if there is room, as in
 * the ROM, and else on one of its own.
 */
export function addSubtitle(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { time, until, text }: NewSubtitle,
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { lists, start, end } = opened,
    shortest = openingTicks(shapeOf(text)) + STEP,
    [first, last] = newSubtitleRange({ start, length: end }, text),
    usual = Math.min(time + USUAL_TICKS, end),
    problem = textProblem(text);
  if (problem) throw Error(`The text ${problem}`);
  if (text.includes(PAGE_END))
    throw Error("A new subtitle has one page. Add the others to it");
  if (time < first || time > last)
    throw Error(
      last < first
        ? "This cutscene is too short for a subtitle"
        : `A subtitle can start from ${toSeconds(first)} to ${toSeconds(last)} seconds, so that the game can show it`,
    );
  if (until !== undefined && (until < time + shortest || until > end))
    throw Error(
      `This subtitle can close from ${toSeconds(time + shortest)} to ${toSeconds(end)} seconds`,
    );
  const before = shownSubtitles(stored, edit),
    // Without a time of its own, it can close before another gets in its way.
    ends = new Set([
      until ?? usual,
      ...(until === undefined
        ? opened.events
            .flat()
            .filter(({ record: [kind] }) => kind === SUBTITLE)
            .map(({ time }) => time - STEP)
            .filter((closes) => closes >= time + shortest && closes < usual)
            .sort((a, b) => b - a)
        : []),
    ]),
    { bindings } = lists,
    own = bindings.flatMap((_, track) =>
      opened.events[track]?.some(({ record: [kind] }) => kind === SUBTITLE) ||
      (track >= stored.bindings.length && isSpareTrack(lists, track))
        ? track
        : [],
    ),
    // A few have events or values without a track, which a new one would get.
    canAdd =
      bindings.length < MAX_LISTS &&
      ![lists.events, lists.keys].some((all) =>
        all.slice(bindings.length).some((list) => list.length > 0),
      );
  for (const closes of ends)
    for (const track of canAdd ? [...own, bindings.length] : own) {
      const opened = open(stored, edit);
      if (opened.isForeign.has(track)) continue;
      const next = withSubtitle(stored, opened, track, { time, closes, text });
      if (
        next &&
        isShown(
          before,
          shownSubtitles(stored, next),
          time,
          closes < end ? closes : null,
        )
      )
        return next;
    }
  if (!canAdd && !own.length)
    throw Error("This cutscene has no room for a track with subtitles");
  throw Error(
    "There is no room for a subtitle then. The game shows three at once, and loses track of one if another closes before it",
  );
}
function withSubtitle(
  stored: CutsceneLists,
  opened: Opened,
  track: number,
  { time, closes, text }: { time: number; closes: number; text: string },
) {
  const { lists } = opened,
    used = usedTexts(lists.events);
  // One that no subtitle uses any more can have another before its end.
  let index = stored.texts.length;
  while (used.has(index)) index++;
  const part = numbered(opened, [
    newEvent(time, [SUBTITLE, 0, index, subtitleAction.open, 0, 0]),
    newEvent(closes, [SUBTITLE, 0, 0, subtitleAction.close, 0, 0]),
  ]);
  const texts = Object.assign([...lists.texts], { [index]: text }),
    isNew = track === lists.bindings.length;
  if (roomProblem(opened.events[track] ?? [], part, texts)) return null;
  const headers = roomOn(opened, track);
  opened.lists = {
    ...lists,
    texts,
    ...(isNew && {
      paths: [...lists.paths, newTrack.path],
      bindings: [...lists.bindings, newTrack.binding],
    }),
    keys: Array.from(
      { length: Math.max(track + 1, lists.keys.length) },
      (_, i) => lists.keys[i] ?? [],
    ),
    events: headers,
  };
  opened.events[track].push(...part);
  opened.places.set(part[0], usualPlace);
  const edit = save(stored, opened, opened.events, headers);
  // The values of a new track could set the length of a script without one.
  return edit && cutsceneLength(withCutsceneEdit(stored, edit)) === opened.end
    ? edit
    : null;
}
/** Whether only a new subtitle is there as well, for as long as it should be. */
function isShown(
  before: ReturnType<typeof shownSubtitles>,
  after: ReturnType<typeof shownSubtitles>,
  time: number,
  /** Nothing if it stays until the end. */
  closes: number | null,
) {
  const added = [...after].filter(([id]) => !before.has(id));
  return (
    added.length === 1 &&
    added[0][1].from <= time + STEP &&
    added[0][1].closes === closes &&
    [...before].every(
      ([id, one]) => JSON.stringify(after.get(id)) === JSON.stringify(one),
    )
  );
}

/** The tracks that a new sound can come from: who and what is there then. */
export const soundSources = (cutscene: Cutscene, time: number) =>
  cutscene.tracks.filter(
    (track) =>
      isPlaced(track) &&
      (
        [trackKind.camera, trackKind.actor, trackKind.prop] as number[]
      ).includes(track.kind) &&
      !isGone(cutscene, { track: track.index, time }),
  );
/** Whether a sound plays until something stops it, and so needs an end. */
export const isHeld = (record: Pick<Asset, "envelope"> | undefined) =>
  record?.envelope?.[1] === HELD;

export interface NewSound {
  /** Where it comes from. */
  track: number;
  time: number;
  /** The number that the game knows it by. */
  sound: number;
  /** When it stops, for one that plays until then. */
  until?: number;
}
/** Plays a sound effect once, or from one time to another if it is held. */
export function addSound(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, time, sound, until }: NewSound,
  isHeld: boolean,
): CutsceneEdit | null {
  const { start, end } = open(stored, edit),
    last = end - (isHeld ? SHORTEST_LOOP : 1),
    stops = until ?? Math.min(time + USUAL_TICKS, end);
  requireWithin(time, start, last);
  if (isHeld && (stops < time + SHORTEST_LOOP || stops > end))
    throw Error(
      `This sound can stop from ${toSeconds(time + SHORTEST_LOOP)} to ${toSeconds(end)} seconds`,
    );
  if (!isHeld && until !== undefined)
    throw Error(`Sound ${sound} ends by itself`);
  return addPart(
    stored,
    edit,
    track,
    isHeld
      ? [
          newEvent(time, [LOOP, 0, sound, loopAction.start, 0, 0]),
          newEvent(stops, [LOOP, 0, sound, loopAction.end, 0, 0]),
        ]
      : [newEvent(time, [SOUND, 0, sound, 0, 0, 0])],
  );
}

/** Why no recording can start at a time, or null if one can. */
export function newSpeechProblem(
  { groups }: Pick<ReturnType<typeof cutsceneTimes>, "groups">,
  time: number,
) {
  for (const { events } of groups) {
    const [{ record, time: from }] = events,
      until = events.at(-1)!.time;
    if (record[0] !== SPEECH) continue;
    if (from === time) return "Another recording starts at this time";
    // The game has one voice, and would do that to the new one.
    if (from < time && time <= until)
      return `The recording from ${toSeconds(from)} s fades, pauses or stops at ${toSeconds(until)} s, which would happen to a new one`;
  }
  return null;
}
/** Plays a recording. The game has one voice, so it ends the one before it. */
export function addSpeech(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, time, stream }: { track: number; time: number; stream: number },
): CutsceneEdit | null {
  const times = cutsceneTimes(stored, edit),
    problem = newSpeechProblem(times, time);
  requireWithin(time, times.start, times.length - 1);
  if (problem) throw Error(problem);
  return addPart(stored, edit, track, [
    newEvent(time, [SPEECH, 0, stream, 0, 0, 0]),
  ]);
}
function requireWithin(time: number, first: number, last: number) {
  if (time < first || time > last)
    throw Error(
      `It can start from ${toSeconds(first)} to ${toSeconds(last)} seconds`,
    );
}
function addPart(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  track: number,
  part: OwnEvent[],
) {
  const opened = open(stored, edit),
    { lists } = opened;
  if (!lists.bindings[track]) throw Error(`There is no track ${track}`);
  const problem = roomProblem(opened.events[track] ?? [], part, lists.texts);
  if (problem) throw Error(problem);
  const headers = roomOn(opened, track);
  opened.events[track].push(...numbered(opened, part));
  return save(stored, opened, opened.events, headers);
}

/**
 * Takes away a subtitle, recording or sound, with the mouth movement that the
 * script stores for a recording.
 */
export function removePart(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, position }: EventPlace,
  /** When the ROM has recordings. */
  spoken: SpokenPart[],
): CutsceneEdit | null {
  const opened = open(stored, edit),
    { lists } = opened,
    own = inOrder(opened.events[track] ?? []),
    part = partsOf(own).find(([first]) => first.position === position);
  if (!part) throw Error("This event is no longer there");
  const [first] = part,
    gone = new Set(part),
    [kind, , value] = first.record;
  // Another sound can go on until the same end.
  for (const { start, end } of loopPairs(own))
    if (end && !gone.has(start)) gone.delete(end);
  if (kind === SPEECH)
    for (const event of mouthOf(stored, edit, opened, first, track, spoken))
      gone.add(event);
  // It goes back with the words of the ROM.
  if (kind === SUBTITLE && value < stored.texts.length)
    opened.lists = {
      ...lists,
      texts: lists.texts.with(value, stored.texts[value]),
    };
  opened.events[track] = opened.events[track].filter(
    (event) => !gone.has(event),
  );
  const next = save(stored, opened, opened.events);
  if (kind === SUBTITLE) keepOthers(stored, edit, next);
  return next;
}
/** Another place can go to a subtitle whose pages or end the game then misses. */
function keepOthers(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  next: CutsceneEdit | null,
) {
  const after = shownSubtitles(stored, next ?? undefined);
  for (const [id, { closes, turns }] of shownSubtitles(stored, edit)) {
    const now = after.get(id);
    if (!now) continue;
    if (
      (closes !== null && now.closes === null) ||
      now.turns.length < turns.length
    )
      throw Error(
        "The game would lose track of another subtitle then. Change those that show at the same time first",
      );
  }
}
/**
 * The mouth movement that goes with a recording. Without it, no mouth can stay
 * open and no shape before it can last until the next one.
 */
function mouthOf(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { events }: Opened,
  { position }: OwnEvent,
  track: number,
  spoken: SpokenPart[],
) {
  const times = cutsceneTimes(stored, edit),
    speech = times.groups.find(
      ({ events: [first] }) =>
        first.track === track && first.position === position,
    );
  if (!speech || speech.isNew) return [];
  const places = new Set(
      belongingTo(times, spoken, speech).mouths.map(({ position }) => position),
    ),
    mouths = inOrder(events[track]).filter(({ record }) => isMouth(record));
  // The jaw and the shape of a mouth do not go by each other.
  return [
    ...Map.groupBy(mouths, ({ record: [kind] }) => kind).values(),
  ].flatMap((all) => {
    const own = all.filter(({ position }) => places.has(position)),
      first = all.indexOf(own[0]),
      isClosed = (event: OwnEvent | undefined) =>
        !event || event.record[3] !== 0;
    return own.length &&
      all[first + own.length - 1] === own.at(-1) &&
      isClosed(all[first - 1]) &&
      isClosed(own.at(-1))
      ? own
      : [];
  });
}

/** Puts back a subtitle, recording or sound of the ROM as it was there. */
export function restorePart(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  id: string,
): CutsceneEdit | null {
  const removed = cutsceneTimes(stored, edit).removedParts.find(
    (one) => one.id === id,
  );
  if (!removed) throw Error("It is there already");
  if (removed.problem) throw Error(removed.problem);
  const opened = open(stored, edit),
    { track, record } = removed,
    originals = opened.originals[track],
    missing = missingParts(originals, opened.events[track]),
    parts = partsOf(originals),
    part = parts.find(([{ order }]) => `${track}:${order}` === id)!,
    back = missing.filter((event) => part.includes(event));
  if (record[0] === SPEECH) {
    const [{ time }] = part,
      next = parts.find(
        ([first]) => first.record[0] === SPEECH && first.time > time,
      ),
      isOwnMouth = ({ record, time: at }: StoredEvent) =>
        isMouth(record) && at >= time && at < (next?.[0].time ?? Infinity);
    back.push(...missing.filter(isOwnMouth));
    // What stayed of it can have moved with the recording before.
    for (const event of opened.events[track])
      if (event.stored && isOwnMouth(event.stored))
        event.time = event.stored.at(opened.end);
  }
  opened.events[track].push(
    ...back.map((event) => again(event, event.at(opened.end))),
  );
  const next = save(stored, opened, opened.events);
  if (record[0] === SUBTITLE) keepOthers(stored, edit, next);
  return next;
}
