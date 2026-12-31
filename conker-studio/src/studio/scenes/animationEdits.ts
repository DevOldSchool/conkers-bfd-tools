import type { CutsceneEdit, CutsceneRecord } from "../types.ts";
import {
  holdsAtEnd,
  isAnimation,
  isNewStart,
  keepsRomPace,
  ownMark,
  playsOf,
  romPace,
  storedPlays,
  wantedTicks,
  type Play,
} from "./animationMarks.ts";
import {
  isStill,
  newAnimationProblem,
  runOf,
  scaleTicks,
  withoutPace,
  type AnimationRun,
  type LengthOf,
} from "./animationTimes.ts";
import { eventKind } from "./cutscene.ts";
import { headersFor, NO_LENGTH, type CutsceneLists } from "./cutsceneEdit.ts";
import {
  cutsceneTimes,
  freeNumber,
  open,
  save,
  type EventPlace,
  type Opened,
  type OwnEvent,
  type StoredEvent,
} from "./cutsceneTimes.ts";

/** Opens an edit to change one animation of it. */
function openPlay(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  { track, position }: EventPlace,
) {
  const opened = open(stored, edit),
    play = playsOf(opened.events[track] ?? []).find(
      ({ start }) => start.position === position,
    );
  if (!play) throw Error("This animation is no longer there");
  return { opened, play, own: storedOf(opened, track, play) };
}
const storedOf = (
  { originals }: Opened,
  track: number,
  { start }: Pick<Play, "start">,
) =>
  storedPlays(originals[track] ?? []).find((one) => one.start === start.stored);
/** An event of the ROM, back in the project. */
const again = (stored: StoredEvent, end: number, of?: OwnEvent): OwnEvent => ({
  time: stored.at(end),
  record: stored.record,
  mark: stored.mark,
  position: -1,
  order: stored.order,
  stored,
  of,
});
/** The events of a track with other marks for one animation. */
function withMarks(
  { events }: Opened,
  track: number,
  { ends }: Play,
  marks: OwnEvent[],
) {
  return events.with(track, [
    ...events[track].filter((event) => !ends.includes(event)),
    ...marks,
  ]);
}
const markAfter = (
  start: OwnEvent,
  { how, ticks }: AnimationRun,
): OwnEvent => ({
  time: start.time + ticks,
  record: ownMark(start.record[2], how === "once", ticks),
  position: -1,
  order: start.order + 0.25,
  of: start,
});

/**
 * Makes a change after which the last animation of the ROM can have the time
 * until the end again. It keeps its speed then, unless it had none before.
 */
function keepPace(opened: Opened, track: number, change: () => void) {
  const before = withoutPace(opened, track);
  change();
  const pace = romPace(opened, track),
    after = withoutPace(opened, track);
  if (pace && after && !before)
    opened.events[track].push(
      markAfter(after.start, { how: "once", ticks: pace.ticks }),
    );
}

/** Lets a character play another animation, which runs as fast as before. */
export function setAnimation(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  animation: number,
  lengthOf: LengthOf,
): CutsceneEdit | null {
  const { opened, play, own } = openPlay(stored, edit, place),
    { start, ends } = play,
    before = start.record[2],
    [mark] = ends,
    ticks = mark && wantedTicks(play, mark);
  start.record = start.record.with(2, animation) as CutsceneRecord;
  if (before === animation) return save(stored, opened, opened.events);
  // The last one still lasts until where the ROM ends.
  if (
    ticks === undefined ||
    !mark ||
    keepsRomPace(mark, play, romPace(opened, place.track))
  ) {
    for (const mark of ends)
      if (!mark.stored)
        mark.record = mark.record.with(2, animation) as CutsceneRecord;
    return save(stored, opened, opened.events);
  }
  const { how } = runOf(play, 0),
    rom = own?.ends.length ? runOf(own, 0) : undefined,
    original = own?.start.record[2] ?? before,
    isSameKind = holdsAtEnd(mark) === (rom?.how === "once"),
    scaled = (run: number, of: number, to: number) =>
      scaleTicks(run, lengthOf(of), lengthOf(to)),
    // Counted from the ROM, so that several choices do not add up errors.
    isAsFast =
      !!rom && isSameKind && ticks === scaled(rom.ticks, original, before);
  // It can also have been given its run back before.
  const isBack =
    animation === original && isSameKind && (isAsFast || ticks === rom?.ticks);
  return save(
    stored,
    opened,
    withMarks(
      opened,
      place.track,
      play,
      own && isBack
        ? own.ends.map((end) => again(end, opened.end, start))
        : [
            markAfter(start, {
              how: how === "still" ? "repeat" : how,
              ticks: isAsFast
                ? scaled(rom.ticks, original, animation)
                : scaled(ticks, before, animation),
            }),
          ],
    ),
  );
}

/** Changes how an animation runs. Null puts back what the ROM has. */
export function setRun(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  run: AnimationRun | null,
): CutsceneEdit | null {
  const { opened, play, own } = openPlay(stored, edit, place),
    { start } = play,
    { end } = opened,
    kind = (still: boolean) => {
      const value = own?.start.record[4] ?? 0;
      return still === (value !== 0) ? value : +still;
    };
  if (!run && !own) throw Error("The original has no such animation");
  const before = own && runOf(own, own.start.time),
    isOriginal =
      !run ||
      (before?.how === run.how &&
        (run.how === "fit" ||
          run.how === "still" ||
          before.ticks === run.ticks));
  start.record = start.record.with(
    4,
    kind(run ? run.how === "still" : isStill(own!.start)),
  ) as CutsceneRecord;
  const pace = romPace(opened, place.track);
  let marks: OwnEvent[] = [];
  if (isOriginal) marks = own!.ends.map((one) => again(one, end, start));
  else if (run!.how === "repeat" || run!.how === "once")
    marks = [markAfter(start, run!)];
  // At another length, the last one of the ROM has a mark to keep its speed.
  if (!run && pace && own?.start === pace.start)
    marks = [markAfter(start, { how: "once", ticks: pace.ticks })];
  return save(stored, opened, withMarks(opened, place.track, play, marks));
}

/**
 * Starts an animation sooner or later. Its run stays as long, unless it fits
 * into the time until the next one. Then that and the one before change speed.
 */
export function moveAnimation(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
  time: number,
): CutsceneEdit | null {
  const { opened, play } = openPlay(stored, edit, place);
  keepPace(opened, place.track, () => {
    play.start.time = time;
  });
  return save(stored, opened, opened.events);
}

/** Starts an animation that runs again and again until the next one. */
export function addAnimation(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  {
    track,
    time,
    animation,
  }: { track: number; time: number; animation: number },
  lengthOf: LengthOf,
): CutsceneEdit | null {
  const problem = newAnimationProblem(cutsceneTimes(stored, edit), track, time);
  if (problem) throw Error(problem);
  const opened = open(stored, edit),
    // A few characters have no list of events, or an empty one.
    lists = Array.from(
      { length: Math.max(track + 1, opened.events.length) },
      (_, i) => opened.lists.events[i] ?? [],
    ),
    headers = lists[track].length
      ? lists
      : lists.with(track, headersFor(NO_LENGTH)),
    events = lists.map((_, i) => opened.events[i] ?? []),
    used = events
      .flat()
      .filter((event) => isAnimation(event) && isNewStart(event))
      .map(({ record }) => -record[5]),
    start: OwnEvent = {
      time,
      record: [
        eventKind.animation,
        0,
        animation,
        0,
        0,
        -freeNumber(new Set(used)),
      ],
      position: -1,
      order: Infinity,
    };
  opened.events = events;
  keepPace(opened, track, () => {
    events[track].push(
      start,
      markAfter(start, {
        how: "repeat",
        ticks: Math.max(1, lengthOf(animation)),
      }),
    );
  });
  return save(stored, opened, events, headers);
}

/** Takes away an animation. The one before it goes on until the next one. */
export function removeAnimation(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  place: EventPlace,
): CutsceneEdit | null {
  const { opened, play } = openPlay(stored, edit, place),
    { track } = place,
    gone = new Set([play.start, ...play.ends]);
  keepPace(opened, track, () => {
    opened.events[track] = opened.events[track].filter(
      (event) => !gone.has(event),
    );
  });
  return save(stored, opened, opened.events);
}

/** Puts back an animation of the ROM that the project took away. */
export function restoreAnimation(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  id: string,
): CutsceneEdit | null {
  const removed = cutsceneTimes(stored, edit).removedAnimations.find(
    (one) => one.id === id,
  );
  if (!removed) throw Error("This animation is there already");
  if (removed.problem) throw Error(removed.problem);
  const opened = open(stored, edit),
    { track } = removed,
    { start, ends } = storedPlays(opened.originals[track]).find(
      ({ start }) => `${track}:${start.order}` === id,
    )!;
  const back = again(start, opened.end);
  keepPace(opened, track, () => {
    opened.events[track].push(
      back,
      ...ends.map((one) => again(one, opened.end, back)),
    );
  });
  return save(stored, opened, opened.events);
}
