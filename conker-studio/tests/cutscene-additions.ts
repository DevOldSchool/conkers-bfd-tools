// Subtitles, pages, recordings and sounds come and go. Only what was asked for
// changes, the game can play it, and the way back leaves no edit.
import assert from "node:assert/strict";
import { captionsOf, setCaption } from "../src/studio/scenes/captions.ts";
import {
  channel,
  command,
  eventKind,
  trackKind,
} from "../src/studio/scenes/cutscene.ts";
import {
  checkCutsceneEdit,
  editedCutscene,
  setText,
  withCutsceneEdit,
  type CutsceneLists,
} from "../src/studio/scenes/cutsceneEdit.ts";
import {
  bubbleAt,
  readBubbles,
} from "../src/studio/scenes/cutsceneSubtitles.ts";
import {
  cutsceneTimes,
  moveEvents,
  setLength,
} from "../src/studio/scenes/cutsceneTimes.ts";
import {
  addSound,
  addSpeech,
  addSubtitle,
  newSpeechProblem,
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
import { PAGE_END } from "../src/studio/scenes/cutsceneSubtitles.ts";
import { captionPageProblem } from "../src/studio/scenes/subtitleText.ts";
import type { CutsceneEdit, CutsceneRecord } from "../src/studio/types.ts";

const END = 1200,
  {
    cut: CUT,
    subtitle: SUBTITLE,
    speech: SPEECH,
    sound: SOUND,
    loop: LOOP,
    command: COMMAND,
  } = eventKind;
/** The first one has the time of the first event. */
const headers = (time = 0): CutsceneRecord[] => [
  [0, 0, time, 0, 0, 0],
  [-1, 0, END, 0, 0, 0],
  [-2, 0, -9999, 0, 0, 0],
  [-3, 0, 0, 0, 0, 0],
];
const stored: CutsceneLists = {
  paths: [[[0, 0, 0, 0]], [[9, 0, 0, 0]], [[0, 0, 0, 0]], [[0, 0, 0, 0]]],
  bindings: [
    [trackKind.camera, 0, 0, 0],
    [trackKind.actor, 1, 0, 0],
    [trackKind.none, 0, 0, 0],
    [trackKind.none, 0, 0, 0],
  ],
  keys: [
    [[0, channel.progress, 0, 1]],
    [[0, channel.progress, 0, 1]],
    // The bubble moves along while it speaks.
    [
      [100, channel.pitch, 20, 1],
      [300, channel.pitch, 60, 1],
      [0, channel.yaw, 70, 1],
      [0, channel.roll, 40, 1],
    ],
    [],
  ],
  events: [
    [...headers(), [CUT, 0, 0, 0, 0, 0]],
    [
      ...headers(100),
      [SPEECH, 0, 5, 0, 0, 0],
      [0, 0, 500, 0, 0, 0],
      [SOUND, 0, 12, 0, 0, 0],
      [LOOP, 100, 30, 0, 0, 0],
      [LOOP, 0, 30, 1, 0, 0],
    ],
    [
      ...headers(100),
      [SUBTITLE, 100, 0, 0, 0, 0],
      [SUBTITLE, 100, 0, 2, 0, 0],
      [SUBTITLE, 0, 0, 1, 0, 0],
      [0, 0, 700, 0, 0, 0],
      [SUBTITLE, 100, 1, 0, 0, 0],
      [SUBTITLE, 0, 0, 1, 0, 0],
    ],
    [
      ...headers(900),
      [COMMAND, 50, command.caption, 0, 17, 2],
      [COMMAND, 50, command.caption, 2, 17, 0],
      [COMMAND, 0, command.caption, 1, 17, 0],
    ],
  ],
  texts: [`one${PAGE_END}two`, "last", `sing${PAGE_END}along`],
};
const row = { start: 0, length: END };
type Edit = CutsceneEdit | null;
const now = (edit: Edit) => cutsceneTimes(stored, edit ?? undefined),
  listsOf = (edit: Edit) => (edit ? withCutsceneEdit(stored, edit) : stored),
  bubblesOf = (edit: Edit) =>
    readBubbles(
      editedCutscene(row, stored, edit ?? undefined),
      listsOf(edit).texts,
    );
/** What a project would refuse is no edit. */
function checked(edit: Edit) {
  if (edit) checkCutsceneEdit("script:1:1", stored, edit);
  return edit ?? undefined;
}
const find = (edit: Edit | undefined, id: string) => {
  const group = now(edit ?? null).groups.find(
    ({ events: [first] }) => first.id === id,
  );
  assert(group, `Nothing has the ID ${id}`);
  return group.events[0];
};
const newIds = (edit: Edit | undefined) =>
  now(edit ?? null)
    .groups.filter(({ isNew }) => isNew)
    .map(({ events: [{ id }] }) => id);
const shown = (edit: Edit | undefined) =>
  bubblesOf(edit ?? null).map(({ from, closes, pages }) => [
    from,
    closes,
    pages,
  ]);

// What the ROM has is found by its track and its order there.
const [first, second] = ["2:0", "2:3"];
assert.deepEqual(shown(null), [
  [100, 300, ["one", "two"]],
  [700, 800, ["last"]],
]);

// A new subtitle fits between the others on their track, or gets its own.
{
  const between = checked(
    addSubtitle(stored, undefined, { time: 400, text: "new" }),
  );
  assert.deepEqual(newIds(between), ["subtitle:1"]);
  assert.deepEqual(shown(between), [
    [100, 300, ["one", "two"]],
    [400, 520, ["new"]],
    [700, 800, ["last"]],
  ]);
  assert.equal(listsOf(between!).bindings.length, stored.bindings.length);
  // The others stay where they were, also while they move.
  const [before, after] = [null, between!].map((edit) => bubblesOf(edit)[0]);
  for (let time = 105; time < 300; time += 7)
    assert.deepEqual(
      bubbleAt(before, time)!.tip.map(Math.round),
      bubbleAt(after, time)!.tip.map(Math.round),
    );
  const over = checked(
    addSubtitle(stored, between, { time: 150, until: 260, text: "over" }),
  );
  assert.equal(listsOf(over!).bindings.length, stored.bindings.length + 1);
  assert.deepEqual(newIds(over).toSorted(), ["subtitle:1", "subtitle:2"]);
  // The number of one that is gone is free, and so is its track.
  const gone = checked(removePart(stored, over, find(over, "subtitle:2"), []));
  assert.deepEqual(gone, between);
  assert.equal(removePart(stored, gone, find(gone, "subtitle:1"), []), null);
}
// It needs time to be read, and only what the font has.
assert.throws(
  () => addSubtitle(stored, undefined, { time: END - 5, text: "late" }),
  /can start from 0 to/,
);
assert.throws(
  () => addSubtitle(stored, undefined, { time: 400, until: 410, text: "no" }),
  /can close from/,
);
assert.throws(
  () => addSubtitle(stored, undefined, { time: 400, text: "*" }),
  /no letter/,
);
// The game has room for three at once.
{
  let edit: CutsceneEdit | undefined;
  for (const time of [120, 130])
    edit = checked(
      addSubtitle(stored, edit, { time, until: 410 - time, text: "x" }),
    );
  assert.throws(
    () => addSubtitle(stored, edit, { time: 180, until: 270, text: "x" }),
    /shows three at once/,
  );
}

// Pages come and go, and only the words and turns of that subtitle change.
{
  const pages = subtitlePages(stored, undefined, find(null, first));
  assert.deepEqual(pages.originals, ["one", "two"]);
  assert.equal(pages.problem, null);
  const added = checked(
      addPage(stored, undefined, find(null, first), { time: 150, text: "mid" }),
    ),
    own = find(added, first);
  assert.deepEqual(shown(added)[0], [100, 300, ["one", "mid", "two"]]);
  assert.deepEqual(subtitlePages(stored, added, own).originals, [
    "one",
    null,
    "two",
  ]);
  assert.equal(removePage(stored, added, own, 1), null);
  for (const time of [110, 199, 290, 400])
    assert.throws(
      () => addPage(stored, undefined, find(null, first), { time, text: "no" }),
      /A new page can start/,
    );
  // Without the first page, the second one opens it.
  for (const page of [0, 1]) {
    const gone = checked(
        removePage(stored, undefined, find(null, first), page),
      ),
      left = find(gone, first),
      { removed } = subtitlePages(stored, gone, left);
    assert.deepEqual(shown(gone)[0], [100, 300, [["two", "one"][page]]]);
    assert.deepEqual(
      removed.map(({ page, text, problem }) => [page, text, problem]),
      [[page, ["one", "two"][page], null]],
    );
    assert.equal(restorePage(stored, gone, left, page), null);
    assert.throws(
      () => removePage(stored, gone, left, 0),
      /Remove the whole subtitle/,
    );
  }
}

// A subtitle that turns more often than it has pages keeps them.
{
  const uneven = structuredClone(stored);
  uneven.texts[0] = "one";
  const [{ events }] = cutsceneTimes(uneven).groups.filter(
    ({ events: [{ id }] }) => id === first,
  );
  assert.match(
    subtitlePages(uneven, undefined, events[0]).problem!,
    /another number of times/,
  );
  assert.throws(
    () => addPage(uneven, undefined, events[0], { time: 150, text: "no" }),
    /another number of times/,
  );
}

// A bubble goes somewhere else with its movement, and the one beside it stays.
{
  const at = find(null, first),
    { now: before } = subtitlePlace(stored, undefined, at, 200),
    moved = checked(
      placeSubtitle(stored, undefined, at, 200, { across: 80, lean: 10 }),
    ),
    place = subtitlePlace(stored, moved, find(moved, first), 200);
  assert.deepEqual(before, [40, 70, 40]);
  assert.deepEqual(place, {
    now: [80, 70, 10],
    original: before,
    problem: null,
  });
  assert.equal(subtitlePlace(stored, moved, at, 100).now[0], 60);
  assert.deepEqual(
    subtitlePlace(stored, moved, find(moved, second), 750).now,
    subtitlePlace(stored, undefined, find(null, second), 750).now,
  );
  // It keeps the place when it moves to another time, or something is added.
  const later = checked(moveEvents(stored, moved, [find(moved, second)], 20)),
    both = checked(addSubtitle(stored, later, { time: 400, text: "new" }));
  assert.equal(subtitlePlace(stored, both, find(both, first), 200).now[0], 80);
  const onlyPlace = placeSubtitle(stored, moved, find(moved, first), 300, null);
  assert.equal(onlyPlace, null);
  for (const across of [-1, 101, NaN])
    assert.throws(
      () => placeSubtitle(stored, undefined, at, 200, { across }),
      /from 0 to 100/,
    );
  for (const time of [99, 301])
    assert.throws(
      () => placeSubtitle(stored, undefined, at, time, { across: 5 }),
      /is there from/,
    );
  // A new one has no place to go back to.
  const added = checked(
    addSubtitle(stored, undefined, { time: 400, text: "new" }),
  );
  assert.throws(
    () => placeSubtitle(stored, added, find(added, "subtitle:1"), 400, null),
    /has no such subtitle/,
  );
}
// Values that Studio did not write stay as they are.
{
  const foreign: CutsceneEdit = {
      kind: "cutscene",
      keys: { 2: stored.keys[2].with(0, [100, channel.pitch, 1, 1]) },
    },
    { problem } = subtitlePlace(stored, foreign, find(foreign, first), 200);
  assert.match(problem!, /Something other than Studio/);
}

// What the project takes away goes back as it was, also after other changes.
for (const id of [first, second, "1:0", "1:1", "1:2"]) {
  const gone = checked(removePart(stored, undefined, find(null, id), []));
  assert.deepEqual(
    now(gone!).removedParts.map(({ id, problem }) => [id, problem]),
    [[id, null]],
  );
  assert.equal(restorePart(stored, gone, id), null);
  assert.throws(() => restorePart(stored, undefined, id), /there already/);
  const longer = setLength(stored, gone, END + 50)!;
  assert.deepEqual(
    restorePart(stored, longer, id),
    setLength(stored, undefined, END + 50),
  );
}
// It comes back with the words of the ROM.
{
  const other = setText(stored, undefined, 1, "changed") ?? undefined,
    gone = checked(removePart(stored, other, find(other, second), []));
  assert.equal(listsOf(gone!).texts[1], "last");
  assert.equal(restorePart(stored, gone, second), null);
}

// Sounds play once, or until they stop if they would never end.
{
  const once = checked(
    addSound(stored, undefined, { track: 1, time: 50, sound: 7 }, false),
  );
  assert.deepEqual(newIds(once), ["sound:1"]);
  const held = checked(
    addSound(stored, once, { track: 1, time: 50, sound: 8, until: 90 }, true),
  );
  assert.deepEqual(newIds(held).toSorted(), ["loop:1", "sound:1"]);
  assert.equal(
    now(held!).groups.find(({ events: [{ id }] }) => id === "loop:1")!.events[1]
      .time,
    90,
  );
  const left = checked(removePart(stored, held, find(held, "sound:1"), []));
  assert.equal(removePart(stored, left, find(left, "loop:1"), []), null);
  for (const [until, isHeld, message] of [
    [90, false, /ends by itself/],
    [51, true, /can stop from/],
    [END + 1, true, /can stop from/],
  ] as const)
    assert.throws(
      () =>
        addSound(
          stored,
          undefined,
          { track: 1, time: 50, sound: 7, until },
          isHeld,
        ),
      message,
    );
  // One that would end in the middle of the same sound has no room.
  assert.throws(
    () =>
      addSound(
        stored,
        undefined,
        { track: 1, time: 480, sound: 30, until: 550 },
        true,
      ),
    /in the way/,
  );
  // A shorter cutscene keeps it for later, and it can go.
  const late = checked(
      addSound(stored, undefined, { track: 1, time: 1000, sound: 7 }, false),
    ),
    short = setLength(stored, late, 950)!,
    [part] = now(short).lateParts;
  assert.equal(part.id, "sound:1");
  assert.deepEqual(
    removePart(stored, short, part, []),
    setLength(stored, undefined, 950),
  );
}
// The game has one voice, which a fade or stop would end.
{
  const spoken = checked(
    addSpeech(stored, undefined, { track: 1, time: 600, stream: 9 }),
  );
  assert.deepEqual(newIds(spoken), ["speech:1"]);
  assert.equal(removePart(stored, spoken, find(spoken, "speech:1"), []), null);
  assert.match(newSpeechProblem(now(null), 100)!, /starts at this time/);
  const stopped = structuredClone(stored);
  stopped.events[1].splice(5, 0, [0, 0, 300, 0, 0, 0], [SPEECH, 0, 5, 3, 0, 0]);
  assert.match(newSpeechProblem(cutsceneTimes(stopped), 200)!, /stops at 5 s/);
}
// Only what is there can make a sound.
assert.deepEqual(
  soundSources(editedCutscene(row, stored), 10).map(({ index }) => index),
  [0, 1],
);

// A caption has no codes, and as many pages as its events turn.
{
  const [caption] = captionsOf(stored, undefined);
  assert.partialDeepStrictEqual(caption, {
    track: 3,
    time: 900,
    index: 2,
    pages: ["sing", "along"],
    turns: [950],
  });
  const sung = checked(setCaption(stored, undefined, 2, ["sing", ""]));
  assert.deepEqual(captionsOf(stored, sung)[0].pages, ["sing", ""]);
  assert.deepEqual(captionsOf(stored, sung)[0].originals, ["sing", "along"]);
  assert.equal(setCaption(stored, sung, 2, ["sing", "along"]), null);
  for (const [pages, message] of [
    [["one"], /has 2 pages/],
    [["100%", "a"], /% or #/],
    [["{red}a", "a"], /no codes/],
    [["a", "*"], /no letter/],
    [["a", "x".repeat(64)], /63 characters/],
  ] as const)
    assert.throws(() => setCaption(stored, undefined, 2, [...pages]), message);
  assert.throws(() => setCaption(stored, undefined, 0, ["a"]), /No caption/);
  // The one that is typed has a prompt before it.
  assert.match(captionPageProblem("x".repeat(58), 18)!, /57 characters/);
}

// A project file cannot name what the ROM does not have.
for (const removed of [[0, 0], [3, 1], [99], [-1], [0.5]])
  assert.throws(
    () =>
      checkCutsceneEdit("script:1:1", stored, {
        kind: "cutscene",
        events: { 2: stored.events[2] },
        removed: { 2: removed },
      }),
    Error,
    JSON.stringify(removed),
  );
console.log("Cutscene addition checks passed");
