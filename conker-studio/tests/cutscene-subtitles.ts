// Subtitles, speech and sounds move without anything else, stay within what the
// game can show, and leave no edit behind when they are taken back.
import assert from "node:assert/strict";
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
import { spokenParts } from "../src/studio/scenes/cutsceneSpeech.ts";
import {
  bubbleAt,
  readBubbles,
  timeToRead,
} from "../src/studio/scenes/cutsceneSubtitles.ts";
import {
  cutsceneTimes,
  moveEvents,
  movementOf,
  readEvents,
  setLength,
  type EventGroup,
} from "../src/studio/scenes/cutsceneTimes.ts";
import {
  captionProblem,
  pageProblem,
  readText,
  textProblem,
  writeText,
} from "../src/studio/scenes/subtitleText.ts";
import type { CutsceneEdit, CutsceneRecord } from "../src/studio/types.ts";

const END = 1000,
  {
    subtitle: SUBTITLE,
    speech: SPEECH,
    sound: SOUND,
    loop: LOOP,
    mouthShape: MOUTH,
  } = eventKind;
const headers = (start: number): CutsceneRecord[] => [
  [0, 0, start, 0, 0, 0],
  [-1, 0, END, 0, 0, 0],
  [-2, 0, -9999, 0, 0, 0],
  [-3, 0, 0, 0, 0, 0],
];
const actor: CutsceneRecord[] = [
  ...headers(100),
  [SOUND, 100, 50, 0, 0, 0],
  [SPEECH, 40, 7, 0, 0, 0],
  [MOUTH, 160, 3, 0, 0, 0],
  [LOOP, 200, 60, 0, 0, 0],
  [LOOP, 100, 60, 1, 0, 0],
  [SOUND, 0, 50, 0, 0, 0],
];
// Two pages from 190 to 400, and then another one.
const words: CutsceneRecord[] = [
  ...headers(190),
  [SUBTITLE, 110, 0, 0, 0, 0],
  [SUBTITLE, 100, 0, 2, 0, 0],
  [SUBTITLE, 200, 0, 1, 0, 0],
  [SUBTITLE, 100, 1, 0, 0, 0],
  [SUBTITLE, 0, 1, 1, 0, 0],
];
const stored: CutsceneLists = {
  paths: [[[0, 0, 0, 0]], [[0, 0, 0, 0]]],
  bindings: [
    [trackKind.actor, 1, 0, 0],
    [0, 0, 0, 0],
  ],
  // The second subtitle is somewhere else.
  keys: [
    [],
    [
      [190, channel.pitch, 20, 0],
      [500, channel.pitch, 80, 0],
    ],
  ],
  events: [actor, words],
  texts: ["one\xbdtwo", "three"],
};
const row = { start: 0, length: END };
const timesOf = (edit?: CutsceneEdit | null) =>
  cutsceneTimes(stored, edit ?? undefined);
const ofKind = (kind: number, edit?: CutsceneEdit | null) =>
  timesOf(edit).groups.filter(({ events }) => events[0].record[0] === kind);
const at = ({ events }: EventGroup) => events.map(({ time }) => time);
const move = (group: EventGroup, by: number, edit?: CutsceneEdit | null) =>
  moveEvents(stored, edit ?? undefined, group.places, by);
const check = (edit: CutsceneEdit) =>
  checkCutsceneEdit("script:1:1", stored, edit);

const [first, second] = ofKind(SUBTITLE);
assert.deepEqual(
  [at(first), at(second)],
  [
    [190, 300, 400],
    [600, 700],
  ],
);
// Up to the next one, with a frame for the game to see that this one closed.
assert.deepEqual([first.min, first.max], [0, 190 + 598 - 400]);
// A page cannot turn before the text is there, or close before it has turned.
assert.deepEqual(
  first.events.map(({ min, max }) => [min, max]),
  [
    [0, 274],
    [216, 358],
    [342, 598],
  ],
);

// A whole subtitle, and then only its last event.
const later = move(first, 60)!;
check(later);
assert.deepEqual(at(ofKind(SUBTITLE, later)[0]), [250, 360, 460]);
assert.deepEqual(at(ofKind(SUBTITLE, later)[1]), [600, 700]);
assert.deepEqual(Object.keys(later.events!), ["1"]);
const longer = moveEvents(
  stored,
  later,
  [ofKind(SUBTITLE, later)[0].events[2]],
  50,
)!;
assert.deepEqual(at(ofKind(SUBTITLE, longer)[0]), [250, 360, 510]);
assert.deepEqual(
  ofKind(SUBTITLE, longer)[0].events.map(({ original }) => original),
  [190, 300, 400],
);
const back = moveEvents(
  stored,
  longer,
  [ofKind(SUBTITLE, longer)[0].events[2]],
  -50,
);
assert.deepEqual(back, later);
assert.equal(move(ofKind(SUBTITLE, later)[0], -60, later), null);

// It keeps its place on the picture where the next one already has its own.
const places = (edit?: CutsceneEdit | null) =>
  readBubbles(editedCutscene(row, stored, edit ?? undefined), stored.texts).map(
    ({ track, from }) =>
      track.values
        .get(channel.pitch)!
        .findLast(([time]) => time <= from)
        ?.at(2),
  );
assert.deepEqual(places(), [20, 80]);
const early = move(second, -190)!;
check(early);
assert.deepEqual(places(early), [20, 80]);
assert.equal(move(ofKind(SUBTITLE, early)[1], 190, early), null);
// A place that a project already changed stays.
const own: CutsceneEdit = {
  kind: "cutscene",
  keys: { 1: [[0, channel.pitch, 50, 0]] },
};
assert.deepEqual(move(second, -190, own)!.keys, own.keys);

// Speech takes its subtitle and the stored mouth along, or goes alone.
const cutscene = editedCutscene(row, stored, undefined),
  spoken = spokenParts(cutscene, () => 5),
  times = timesOf(),
  speech = times.groups.find(({ events }) => events[0].record[0] === SPEECH)!,
  together = movementOf(times, speech, spoken);
assert.deepEqual(
  [speech.time, together.back, together.forth],
  [200, -190, 198],
);
const moved = moveEvents(stored, undefined, together.places, 30)!;
check(moved);
assert.deepEqual(at(ofKind(SUBTITLE, moved)[0]), [220, 330, 430]);
assert.deepEqual(at(ofKind(SUBTITLE, moved)[1]), [600, 700]);
const mouthAt = (edit: CutsceneEdit) =>
  readEvents(withCutsceneEdit(stored, edit).events[0]).find(
    ({ record }) => record[0] === MOUTH,
  )!.time;
assert.equal(mouthAt(moved), 270);
const alone = movementOf(times, speech, null);
assert.deepEqual(alone.places, speech.places);
assert.equal(mouthAt(move(speech, 30)!), 240);

// Single sounds can pass each other, and each still knows its own time.
const [, last] = ofKind(SOUND);
const swapped = move(last, -650)!;
assert.deepEqual(
  ofKind(SOUND, swapped).map(({ time, original }) => [time, original]),
  [
    [50, 700],
    [100, 100],
  ],
);

// A looping sound that moved still ends when the cutscene gets shorter.
const [loop] = ofKind(LOOP),
  shorter = setLength(stored, move(loop, 100)!, 620)!;
check(shorter);
assert.deepEqual(at(ofKind(LOOP, shorter)[0]), [500, 620]);
// One that starts where the cutscene ends can be moved into it and back.
const beforeLoop = setLength(stored, undefined, loop.time)!,
  heard = move(ofKind(LOOP, beforeLoop)[0], -1, beforeLoop)!;
check(heard);
assert.deepEqual(at(ofKind(LOOP, heard)[0]), [loop.time - 1, loop.time]);
assert.deepEqual(move(ofKind(LOOP, heard)[0], 1, heard), beforeLoop);
assert.equal(ofKind(LOOP, heard)[0].max, loop.time);
// In two moves, as much of it is left as in one.
assert.deepEqual(
  move(ofKind(LOOP, heard)[0], -299, heard),
  move(ofKind(LOOP, beforeLoop)[0], -300, beforeLoop),
);
const endless: CutsceneEdit = {
  kind: "cutscene",
  events: { 0: actor.filter(([kind, , , a]) => kind !== LOOP || a === 0) },
};
assert.throws(() => check(endless), /never stops looping sound 60/);

// The two starts of this one share an end, which still comes back.
const shared: CutsceneLists = {
  ...stored,
  events: [
    [
      ...headers(100),
      [LOOP, 200, 60, 0, 0, 0],
      [LOOP, 100, 60, 0, 0, 0],
      [LOOP, 0, 60, 1, 0, 0],
    ],
    words,
  ],
};
const cut = setLength(shared, undefined, 250)!;
checkCutsceneEdit("script:1:1", shared, cut);
assert.equal(setLength(shared, cut, END), null);

// The second page turns at once here, although it also changes the color.
const instant = (b: number, c: number): CutsceneLists => ({
  ...stored,
  events: [
    actor,
    words.map((record, i) =>
      i === 5 ? [SUBTITLE, 100, 0, 2, b, c] : record,
    ) as CutsceneRecord[],
  ],
});
const closesFrom = (b: number, c: number) =>
  cutsceneTimes(instant(b, c)).groups.find(
    ({ events }) => events[0].record[0] === SUBTITLE,
  )!.events[2].min;
assert.deepEqual([closesFrom(0, 2), closesFrom(1, 0)], [342, 304]);

// What moves with a recording is the same wherever they are by then.
const wordsAlone = moveEvents(stored, undefined, first.places, 180)!,
  company = (edit?: CutsceneEdit) => {
    const now = timesOf(edit);
    return movementOf(
      now,
      now.groups.find(({ events }) => events[0].record[0] === SPEECH)!,
      spoken,
    ).places.length;
  };
assert.equal(company(wordsAlone), company());

// What is after the end does not pass the next subtitle there.
const close: CutsceneLists = {
    ...stored,
    events: [
      actor,
      words.map((record, i) =>
        i === 6 ? [SUBTITLE, 20, 0, 1, 0, 0] : record,
      ) as CutsceneRecord[],
    ],
  },
  hidden = setLength(close, undefined, 390)!,
  visible = cutsceneTimes(close, hidden).groups.find(
    ({ events }) => events[0].record[0] === SUBTITLE,
  )!;
// Its last event is at 400, and the next one opens at 420.
assert.deepEqual([at(visible), visible.max], [[190, 300], 190 + 18]);

// One that the ROM closes after the end can go back once it is before it.
const cutOff: CutsceneLists = {
    ...stored,
    events: [actor, words.toSpliced(-1, 0, [0, 0, 1100, 0, 0, 0])],
  },
  lastOf = (edit?: CutsceneEdit) =>
    cutsceneTimes(cutOff, edit)
      .groups.filter(({ events }) => events[0].record[0] === SUBTITLE)
      .at(-1)!,
  sooner = moveEvents(cutOff, undefined, lastOf().places, -150)!;
assert.deepEqual([at(lastOf()), at(lastOf(sooner))], [[600], [450, 950]]);
assert(lastOf(sooner).max >= 600);

// The last place of a bubble stays within what a time can hold.
check(setLength(stored, undefined, 32767)!);

// Texts: names for the codes, and back to the same bytes.
for (const text of ["\xbea\xa2b\xa1\xbd\xb2 \x07", "\xbfno", "a|b~", ""])
  assert.equal(writeText(readText(text)), text);
assert.deepEqual(readText("\xbea\xa2b\xbdc"), {
  shape: "thought",
  pages: ["a{red}b", "c"],
});
assert.equal(writeText({ shape: "speech", pages: ["{RED}a"] }), "\xa2a");
assert.equal(pageProblem("it's {yellow}fine{plain} !\nok é", 0), null);
assert.match(pageProblem("a*", 0)!, /no letter “\*”/);
assert.match(pageProblem("{pink}a", 0)!, /There is no \{pink\}/);
assert.match(pageProblem("a } b", 0)!, /only for codes/);
assert.match(pageProblem("a".repeat(80), 0)!, /79 characters/);
assert.match(pageProblem("", 1)!, /Only the first page/);
assert.match(textProblem("")!, /missing or empty/);
assert.match(textProblem("a\xbd\xbdb")!, /empty page/);
assert.match(captionProblem("50%", 17)!, /% or #/);
assert.equal(captionProblem("later. . .", 21), null);

const changed = setText(stored, later, 1, "new")!;
check(changed);
assert.equal(withCutsceneEdit(stored, changed).texts[1], "new");
assert.deepEqual(setText(stored, changed, 1, "three"), later);
assert.throws(() => check(setText(stored, undefined, 1, "a*")!), /Text 1/);
// The game loses the pages of a text once it was shown.
const repeated: CutsceneEdit = {
  kind: "cutscene",
  events: {
    1: words.map((record, i) =>
      i === 7 ? [SUBTITLE, 100, 0, 0, 0, 0] : record,
    ) as CutsceneRecord[],
  },
};
assert.throws(() => check(repeated), /shown twice/);
assert.equal(command.caption, 0x65);

// Choosing a subtitle or a page goes to where it can be read, or stays there.
{
  const [bubble] = readBubbles(editedCutscene(row, stored), stored.texts),
    pageAt = (time: number) => {
      const state = bubbleAt(bubble, time);
      return state?.text === 1 ? state.page : null;
    },
    [first, second] = [0, 1].map((page) => timeToRead(bubble, 0, page));
  assert.deepEqual([pageAt(first), pageAt(second)], [0, 1]);
  assert(first > 190 && second > 290 && second < 400);
  assert.equal(pageAt(first - 1), null);
  assert.equal(timeToRead(bubble, 0), first);
  assert.equal(timeToRead(bubble, second), second);
  assert.equal(timeToRead(bubble, second, 0), first);
  // A page that nothing turns to never shows.
  assert.equal(timeToRead(bubble, 7, 2), 7);
}

console.log("Subtitles, speech and sounds move within what the game can show");
