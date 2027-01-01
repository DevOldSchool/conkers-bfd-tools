// Random edits of the subtitles, pages, captions and sounds of every stored
// cutscene. Each one must be an edit that the game can play and change nothing
// else. Then all of it is taken back by hand, which must leave no edit.
//
// TEST_ROM=/path/to/game.z64 node tests/stored-cutscenes.ts [seed] [part/parts]
import assert from "node:assert/strict";
import { Library } from "../mcp/library.ts";
import { isCutscene } from "../src/studio/catalog.ts";
import { captionsOf, setCaption } from "../src/studio/scenes/captions.ts";
import { eventKind } from "../src/studio/scenes/cutscene.ts";
import {
  checkCutsceneEdit,
  cutsceneLength,
  editedCutscene,
  setText,
  withCutsceneEdit,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import { soundRecord } from "../src/studio/scenes/cutsceneSounds.ts";
import {
  spokenParts,
  spokenSeconds,
} from "../src/studio/scenes/cutsceneSpeech.ts";
import {
  bubbleAt,
  readBubbles,
  subtitleAction,
  type Bubble,
} from "../src/studio/scenes/cutsceneSubtitles.ts";
import {
  cutsceneTimes,
  idOf,
  moveEvents,
  movementOf,
  open,
  setLength,
  type CutsceneTimes,
  type EventGroup,
} from "../src/studio/scenes/cutsceneTimes.ts";
import {
  addSound,
  addSpeech,
  addSubtitle,
  isHeld,
  removePart,
  restorePart,
  soundSources,
} from "../src/studio/scenes/partEdits.ts";
import {
  addPage,
  placeSubtitle,
  removePage,
  restorePage,
  subtitlePages,
  subtitlePlace,
} from "../src/studio/scenes/subtitlePages.ts";
import type { Asset, CutsceneEdit } from "../src/studio/types.ts";

const library = new Library({ rom: process.env.TEST_ROM }),
  catalog = await library.open(undefined, () => {}),
  [, , seed = "1", share = "0/1"] = process.argv,
  [part, parts] = share.split("/").map(Number);
/** How many edits each cutscene gets. */
const EDITS = 8;
const sounds = [...catalog.records.keys()].flatMap((id) =>
    id.startsWith("bank:0:") ? +id.slice("bank:0:".length) + 1 : [],
  ),
  streams = [...catalog.records.values()].flatMap(({ id, frames }) =>
    id.startsWith("stream:") && frames ? +id.slice("stream:".length) : [],
  ),
  lengthOf = spokenSeconds(catalog.records, {});

/** What Studio refuses, because the game could not play it. */
const refusals =
  /seconds|in the way|no room|no time|starts at this time|which would happen|only page|too short|another number|is there from|lose track/;
type Edit = CutsceneEdit | undefined;

const counts = { cutscenes: 0, edits: 0, refused: 0 };

async function checkCutscene(script: Asset, number: number) {
  const stored = await catalog.cutscene(script.id);
  if (cutsceneLength(stored) <= 0) return;
  counts.cutscenes++;
  // Each cutscene has its own numbers, so that it can be repeated alone.
  let state = (+seed * 7919 + number * 104729) % 0x7ffffffe;
  const random = (below: number) => {
      state = ((state + 1) * 48271) % 0x7fffffff;
      return state % below;
    },
    pick = <T>(list: T[]) => list[random(list.length)],
    steps: string[] = [];
  let edit: Edit;
  for (let step = 0; step < EDITS; step++) {
    try {
      const change = randomChange(script, stored, edit, random, pick);
      if (!change) continue;
      const [name, next] = change;
      steps.push(name);
      if (next) checkCutsceneEdit(script.id, stored, next);
      if (!/^(move|length)/.test(name))
        compare(script, stored, edit, next, name);
      edit = next;
      counts.edits++;
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      const { message } = error as Error;
      assert.match(message, refusals, `${script.id}: ${steps.join(", ")}`);
      counts.refused++;
    }
  }
  assert.equal(
    takeBack(stored, edit),
    undefined,
    `${script.id} did not get back: ${steps.join(", ")}`,
  );
}

/** One that has words to change. */
const isSubtitle = ({ events: [{ record }] }: EventGroup) =>
  record[0] === eventKind.subtitle && record[3] === subtitleAction.open;
const spokenIn = (script: Asset, stored: CutsceneLists) =>
  spokenParts(editedCutscene(script, stored), lengthOf);

function randomChange(
  script: Asset,
  stored: CutsceneLists,
  edit: Edit,
  random: (below: number) => number,
  pick: <T>(list: T[]) => T,
): [name: string, next: Edit] | null {
  const times = cutsceneTimes(stored, edit),
    { start, length, groups, removedParts } = times,
    time = start + random(Math.max(1, length - start)),
    group = groups.length ? pick(groups) : null,
    subtitles = groups.filter(isSubtitle),
    subtitle = subtitles.length ? pick(subtitles).events[0] : null,
    cutscene = editedCutscene(script, stored, edit),
    sources = soundSources(cutscene, time),
    made = (name: string, next: CutsceneEdit | null): [string, Edit] => [
      `${name} at ${time}`,
      next ?? undefined,
    ];
  const count = (next: CutsceneEdit | null) =>
    cutsceneTimes(stored, next ?? undefined).groups.length;
  switch (random(12)) {
    case 0:
    case 1: {
      const text = pick(["\xbeHm", "Oi", "\xbfNO"]),
        next = addSubtitle(stored, edit, { time, text });
      assert.equal(count(next), groups.length + 1);
      return made("new subtitle", next);
    }
    case 2: {
      if (!sources.length) return null;
      const sound = pick(sounds),
        { index: track } = pick(sources),
        held = isHeld(catalog.records.get(soundRecord(sound)));
      return made(
        "new sound",
        addSound(stored, edit, { track, time, sound }, held),
      );
    }
    case 3: {
      if (!sources.length) return null;
      const { index: track } = pick(sources),
        speech = { track, time, stream: pick(streams) };
      return made("new speech", addSpeech(stored, edit, speech));
    }
    case 4:
    case 5: {
      if (!group) return null;
      const spoken = spokenIn(script, stored),
        next = removePart(stored, edit, group.events[0], spoken);
      assert.equal(count(next), groups.length - 1);
      return made(`remove ${group.events[0].id}`, next);
    }
    case 6: {
      const removed = removedParts.filter(({ problem }) => !problem);
      if (!removed.length) return null;
      const { id } = pick(removed);
      return made(`restore ${id}`, restorePart(stored, edit, id));
    }
    case 7: {
      if (!subtitle) return null;
      const { room } = subtitlePages(stored, edit, subtitle);
      if (!room.length) return null;
      const [min, max] = pick(room),
        page = { time: min + random(max - min + 1), text: "More" };
      return made("new page", addPage(stored, edit, subtitle, page));
    }
    case 8: {
      if (!subtitle) return null;
      const pages = subtitlePages(stored, edit, subtitle),
        gone = pages.removed.filter(({ problem }) => !problem);
      if (gone.length)
        return made(
          "restore page",
          restorePage(stored, edit, subtitle, pick(gone).page),
        );
      if (pages.problem || pages.originals.length < 2) return null;
      const page = random(pages.originals.length);
      return made("remove page", removePage(stored, edit, subtitle, page));
    }
    case 9: {
      if (!subtitle) return null;
      const { time: from } = subtitle,
        to = { across: random(1001) / 10, up: random(101), lean: random(101) },
        next = placeSubtitle(stored, edit, subtitle, from, to),
        { now } = subtitlePlace(stored, next ?? undefined, subtitle, from);
      for (const [i, wanted] of [to.across, to.up, to.lean].entries())
        assert(Math.abs(now[i] - wanted) < 0.06, `${script.id}: place ${now}`);
      return made("place", next);
    }
    case 10: {
      const [caption] = captionsOf(stored, edit);
      if (caption && random(2)) {
        const { index, pages } = caption,
          words = pages.with(random(pages.length), "la la");
        return made("caption", setCaption(stored, edit, index, words));
      }
      if (!group) return null;
      const spoken = random(2) ? spokenIn(script, stored) : null,
        { places, back, forth } = movementOf(times, group, spoken);
      if (back > forth) return null;
      const by = back + random(forth - back + 1);
      return made("move", moveEvents(stored, edit, places, by));
    }
    default: {
      const shortest = Math.max(start + 1, length - 400),
        next = shortest + random(length + 400 - shortest);
      return made("length", setLength(stored, edit, next));
    }
  }
}

/** How far a bubble may be off after the values around it changed. */
const NEAR = 0.11;
/** Nothing but the chosen subtitle looks different. */
function compare(
  script: Asset,
  stored: CutsceneLists,
  before: Edit,
  after: Edit,
  name: string,
) {
  const shown = (edit: Edit) => {
    const { events, isForeign } = open(stored, edit),
      { texts } = edit ? withCutsceneEdit(stored, edit) : stored;
    assert.equal(isForeign.size, 0, `${script.id}: foreign after ${name}`);
    return new Map(
      readBubbles(editedCutscene(script, stored, edit), texts).map((bubble) => {
        const { index } = bubble.track,
          opener = events[index].find(
            ({ position }) => position === bubble.position,
          )!;
        return [idOf(index, opener), bubble];
      }),
    );
  };
  const old = shown(before),
    now = shown(after),
    changed = [...old].filter(([id, bubble]) => {
      const other = now.get(id);
      return other && !isAlike(bubble, other, name);
    });
  const most = /page|place/.test(name) ? 1 : 0;
  assert(
    changed.length <= most,
    `${script.id}: ${name} changed ${changed.map(([id]) => id).join(", ")}`,
  );
}
function isAlike(a: Bubble, b: Bubble, name: string) {
  const what = ({ from, until, closes, turns, pages }: Bubble) =>
    JSON.stringify([
      from,
      pages,
      turns,
      // Without the one that cut it short, a subtitle closes as it should.
      ...(/remove|restore/.test(name) ? [] : [until, closes]),
    ]);
  if (what(a) !== what(b)) return false;
  // One that the game lost track of stays past its own time.
  if (a.closes === null || b.closes === null) return true;
  // A few close later than told, and the next one can have its place by then.
  const last = Math.min(a.until, (a.closes ?? a.until) - 20);
  for (let time = a.from + 2; time < last; time += 9) {
    const [one, other] = [bubbleAt(a, time), bubbleAt(b, time)];
    if (!one || !other) continue;
    const off = [
      one.tip[0] - other.tip[0],
      one.tip[1] - other.tip[1],
      one.angle - other.angle,
    ];
    if (off.some((by) => Math.abs(by) > NEAR)) return false;
  }
  return true;
}

/** One step towards the original, as a user would take it, or nothing. */
function stepBack(
  stored: CutsceneLists,
  edit: CutsceneEdit,
  times: CutsceneTimes,
): (() => CutsceneEdit | null) | undefined {
  const { groups, lateParts, removedParts, mouths, originalLength } = times,
    added = [
      ...groups
        .filter(({ isNew }) => isNew)
        .map(({ events: [first] }) => first),
      ...lateParts,
    ];
  // One can have to go before another.
  for (const part of added)
    try {
      const next = removePart(stored, edit, part, []);
      return () => next;
    } catch (error) {
      assert.match((error as Error).message, /lose track/);
    }
  const caption = captionsOf(stored, edit).find(
    ({ pages, originals }) => pages.join() !== originals.join(),
  );
  if (caption)
    return () => setCaption(stored, edit, caption.index, caption.originals);
  const { texts } = withCutsceneEdit(stored, edit);
  for (const { events, isNew } of groups.filter(isSubtitle)) {
    if (isNew) continue;
    const [first] = events,
      { originals, removed, problem } = subtitlePages(stored, edit, first),
      extra = originals.indexOf(null),
      { now, original } = subtitlePlace(stored, edit, first, first.time),
      gone = removed.find(({ problem }) => !problem),
      index = first.record[2];
    // The only page stays until one of the original is back.
    if (!problem && extra >= 0 && originals.length > 1)
      return () => removePage(stored, edit, first, extra);
    if (original!.some((value, i) => value !== now[i]))
      return () => placeSubtitle(stored, edit, first, first.time, null);
    if (gone) return () => restorePage(stored, edit, first, gone.page);
    if (!removed.length && texts[index] !== stored.texts[index])
      return () => setText(stored, edit, index, stored.texts[index]);
  }
  const canGoBack = (one: {
    time: number;
    original: number;
    min: number;
    max: number;
  }) =>
    one.time !== one.original &&
    one.original >= one.min &&
    one.original <= one.max;
  for (const group of groups) {
    const event = group.events.find(canGoBack);
    if (canGoBack(group))
      return () =>
        moveEvents(stored, edit, group.places, group.original - group.time);
    if (event)
      return () =>
        moveEvents(stored, edit, [event], event.original - event.time);
  }
  const removed = removedParts.find(({ problem }) => !problem);
  if (removed) return () => restorePart(stored, edit, removed.id);
  // Those that moved with a recording that has gone since.
  const mouth = mouths.find(({ time, original }) => time !== original);
  if (mouth)
    return () => moveEvents(stored, edit, [mouth], mouth.original - mouth.time);
  if (times.length !== originalLength)
    return () => setLength(stored, edit, originalLength);
}
const MOST_STEPS = 400;
function takeBack(stored: CutsceneLists, edit: Edit): Edit {
  // With more time, everything has room to go back first.
  let now = edit && (setLength(stored, edit, 30000) ?? undefined);
  for (let i = 0; i < MOST_STEPS && now; i++) {
    const back = stepBack(stored, now, cutsceneTimes(stored, now));
    if (!back) break;
    now = back() ?? undefined;
  }
  return now;
}

try {
  for (const [i, script] of catalog.list.filter(isCutscene).entries())
    if (i % parts === part) await checkCutscene(script, i);
} finally {
  library.close();
}
console.log("Stored cutscene checks passed", counts);
