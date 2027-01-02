// Synthetic cutscenes only. No local assets needed.
import assert from "node:assert/strict";
import {
  markEdited,
  rulerStep,
  timelineRows,
} from "../src/studio/cutscenes/timelineRows.ts";
import {
  channel,
  eventKind,
  lookMode,
  readCutscene,
  trackKind,
  type StoredCutscene,
} from "../src/studio/scenes/cutscene.ts";
import { findCutscenes } from "../src/studio/cutscenes/findCutscenes.ts";
import {
  repeats,
  waveEnd,
  waveTime,
  type CutsceneSound,
} from "../src/studio/scenes/cutsceneSounds.ts";
import { spokenSeconds } from "../src/studio/scenes/cutsceneSpeech.ts";
import { readBubbles } from "../src/studio/scenes/cutsceneSubtitles.ts";
import type { AnimationTime } from "../src/studio/scenes/animationTimes.ts";
import type { AnimationCatalog } from "../src/studio/scenes/characterAnimations.ts";
import type { Asset, Catalog, CutsceneEdit } from "../src/studio/types.ts";

type StoredEvent = StoredCutscene[0][number];
const UNKNOWN = 14;
/** The first four records of a track describe it. */
const at = (
  track: number,
  position: number,
  time: number,
  [kind, value, a = 0, b = 0, c = 0]: number[],
): StoredEvent[] => [
  [track, position, eventKind.time, 0, time, 0, 0, 0],
  [track, position + 1, kind, 0, value, a, b, c],
];
const placed: StoredCutscene[2][number] = [
    [0, 0, 0, 1],
    [100, 0, 0, 1],
  ],
  keys = (...times: number[]): StoredCutscene[3][number] =>
    times.map((time) => [time, channel.yaw, 0, 1]);
const stored: StoredCutscene = [
  [
    ...at(0, 4, 0, [eventKind.cut, 0]),
    ...at(0, 6, 60, [eventKind.cut, 1]),
    ...at(2, 4, 0, [eventKind.animation, 7]),
    ...at(2, 6, 40, [eventKind.animation, 8]),
    // Both happen before the cutscene starts.
    ...at(2, 8, 2, [UNKNOWN, 3]),
    ...at(2, 10, 5, [eventKind.sound, 11]),
    ...at(3, 4, 30, [eventKind.sound, 11]),
    ...at(4, 4, 20, [eventKind.subtitle, 0]),
    ...at(4, 6, 50, [eventKind.subtitle, 0, 1, 1]),
    ...at(4, 8, 70, [eventKind.subtitle, 1]),
    ...at(2, 12, 70, [eventKind.speech, 5]),
    ...at(6, 4, 80, [eventKind.sound, 12]),
    ...at(9, 4, 90, [UNKNOWN, 1]),
  ],
  [
    [trackKind.camera, lookMode.track, 6, 0],
    [trackKind.camera, lookMode.angles, 0, 0],
    [trackKind.actor, 14, 0, 0],
    [trackKind.prop, 3, 0, 0],
    [0, 0, 0, 0],
    [trackKind.actor, 14, 0, 0],
    [0, 0, 0, 0],
    // Nothing is stored for it, so the game skips it.
    [trackKind.light, 0, 0, 0],
  ],
  [placed, placed, placed, placed, placed, placed, placed, []],
  [
    keys(0, 30),
    keys(60),
    keys(10, 40),
    keys(0),
    keys(15, 20, 70),
    keys(0),
    keys(0),
    [],
  ],
];
const script = {
  id: "script:1:2",
  kind: "script",
  scene: 1,
  native: 2,
  start: 10,
  length: 120,
  music: [],
  texts: ["one", "two"],
} as unknown as Asset;
const stream = {
  id: "stream:5",
  kind: "stream",
  label: "Stream 5",
  rate: 100,
  frames: 200,
} as Asset;
const catalog = {
  records: new Map([[stream.id, stream]]),
  actors: { 1: [{ id: 14, character: 255, body: null }] },
  motions: {},
  data: { items: {} },
} as unknown as AnimationCatalog;
const animations = [
  { track: 2, position: 1, time: 10, until: 40, animation: 7 },
  { track: 2, position: 2, time: 40, until: 120, animation: 8 },
] as AnimationTime[];
const cutscene = readCutscene({ start: 10, length: 120 }, stored),
  lengthOf = spokenSeconds(catalog.records, {}),
  groups = timelineRows(
    catalog,
    script,
    { cutscene, scores: new Map(), times: { groups: [], animations } },
    readBubbles(cutscene, script.texts),
    {},
  );
const rows = new Map(
  groups.flatMap(({ rows }) => rows.map((row) => [row.id, row])),
);
assert.deepEqual(
  groups.map(({ title, rows }) => [title, rows.map(({ id }) => id)]),
  [
    ["Cameras", ["track:0", "track:1"]],
    ["Subtitles", ["subtitle:4:5", "subtitle:4:9"]],
    ["Speech", ["speech:5"]],
    ["Sound effects", ["sound:11", "sound:12"]],
    ["Characters", ["track:2", "track:5"]],
    ["Objects", ["track:3"]],
    ["Other", ["track:6", "track:9"]],
  ],
);

// What can be changed comes first, also among the rows of one title.
{
  const turned = structuredClone(stored);
  // Only the last character has a body, and with it animations.
  turned[1][2][1] = 15;
  const ordered = timelineRows(
    {
      ...catalog,
      actors: { 1: [{ id: 14, character: 255, body: 3 }] },
      motions: { 3: { 7: [0, 30] } },
    } as unknown as AnimationCatalog,
    script,
    {
      cutscene: readCutscene({ start: 10, length: 120 }, turned),
      scores: new Map(),
      times: { groups: [], animations },
    },
    [],
    {},
  );
  assert.deepEqual(
    ordered
      .find(({ title }) => title === "Characters")!
      .rows.map(({ id }) => id),
    ["track:5", "track:2"],
  );
}

// Every event is on one row, except for the cuts that the shots show.
const shown = [...rows.values()].flatMap(({ entries }) =>
  entries.filter(({ isKey }) => !isKey),
);
assert.equal(
  shown.length,
  cutscene.events.filter(({ kind }) => kind !== eventKind.cut).length,
);

// What happens before the start is marked there, and keeps its time in a list.
const character = rows.get("track:2")!;
assert.deepEqual(
  character.marks.map(({ time, isKey, isMissing }) => [time, isKey, isMissing]),
  [
    [10, false, false],
    [40, false, false],
  ],
);
assert.deepEqual(
  character.entries.map(({ time }) => time),
  [0, 2, 10, 40, 40],
);
assert.match(character.marks[1].text, /^Key: yaw · Animation 8$/);
assert.deepEqual(
  character.bars.map(({ from, to, text }) => [from, to, text]),
  [
    [10, 40, "Animation 7"],
    [40, 120, "Animation 8"],
  ],
);
// The game keeps the last track of a character.
assert.match(character.detail!, /replaced by a later track/);
// One without a model is called by its number, and so is an unknown object.
assert.deepEqual(
  [rows.get("track:5")!.name, rows.get("track:5")!.detail],
  ["Actor 14", "No model"],
);
assert.equal(rows.get("track:3")!.name, "Object 3");
// Both rows are the same actor, so no number tells them apart.
assert.equal(rows.get("track:5")!.name, rows.get("track:2")!.name);
assert.equal(rows.get("track:9")!.marks[0].isMissing, true);

// A camera has a bar for each of its shots, and what it follows has its name.
assert.deepEqual(
  rows.get("track:1")!.bars.map(({ from, to }) => [from, to]),
  [[60, 120]],
);
assert.equal(rows.get("track:6")!.name, "What camera 0 looks at");

// A sound effect is picked out by the characters and objects it comes from.
assert.deepEqual(rows.get("sound:11")!.tracks, [2, 3]);
assert.deepEqual(rows.get("sound:12")!.tracks, []);
assert.equal(rows.get("sound:11")!.detail, "Actor 14 +1");
assert.deepEqual(rows.get("speech:5")!.tracks, [2]);

// Two subtitles of one track share its keys and events by time. The first one
// also has what comes before it.
const [first, second] = ["subtitle:4:5", "subtitle:4:9"].map((id) =>
  rows.get(id)!,
);
assert.deepEqual([first.name, second.name], ["one", "two"]);
assert.deepEqual(
  [first, second].map(({ marks }) => marks.map(({ time }) => time)),
  [[15, 20, 50], [70]],
);
assert.match(first.marks[0].text, /^Key: place up/);

// Only what an edit changes is marked, by its times, its words or its lists.
{
  const none = { animations: [], removedAnimations: [] },
    edited = (
      after: typeof groups,
      edit: Partial<CutsceneEdit>,
      times: Parameters<typeof markEdited>[3] = none,
    ) =>
      markEdited(after, groups, { kind: "cutscene", ...edit }, times).flatMap(
        ({ rows }) => rows.filter(({ isEdited }) => isEdited),
      ),
    ids = (...change: Parameters<typeof edited>) =>
      edited(...change).map(({ id }) => id),
    changed = (id: string, text: string) =>
      groups.map(({ title, rows }) => ({
        title,
        rows: rows.map((row) =>
          row.id === id
            ? { ...row, entries: [{ time: 30, text, isKey: false }] }
            : row,
        ),
      }));
  assert.deepEqual(ids(groups, {}), []);
  // One that is after the end has nothing in the row.
  const gone = {
    id: "2:9",
    track: 2,
    animation: 1,
    time: 9999,
    problem: null,
  };
  assert.deepEqual(ids(groups, {}, { ...none, removedAnimations: [gone] }), [
    "track:2",
  ]);
  assert.deepEqual(ids(changed("subtitle:4:9", "other"), {}), ["subtitle:4:9"]);
  assert.deepEqual(ids(groups, { paths: { 1: [] }, keys: { 1: [], 2: [] } }), [
    "track:1",
    "track:2",
  ]);
  // The label of a subtitle leaves out its shape and colors.
  const shouted = groups.map(({ title, rows }) => ({
    title,
    rows: rows.map((row) =>
      row.id === "subtitle:4:5"
        ? { ...row, subtitle: { ...row.subtitle!, shape: "shout" as const } }
        : row,
    ),
  }));
  assert.deepEqual(ids(shouted, {}), ["subtitle:4:5"]);
  // Music can start speech that is on no list, which is no change.
  const sung = { ...rows.get("speech:5")!, id: "speech:6", entries: [] };
  assert.deepEqual(ids([...groups, { title: "Speech", rows: [sung] }], {}), []);
}

// A model has its name, or its ID and what it looks like.
{
  const named = (model: object, character = 51) =>
    timelineRows(
      {
        records: new Map([["model:01-0051-00", model]]),
        actors: { 1: [{ id: 14, character, body: null }] },
        motions: {},
      } as unknown as AnimationCatalog,
      script,
      { cutscene, scores: new Map(), times: { groups: [], animations: [] } },
      [],
      {},
    )
      .flatMap(({ rows }) => rows)
      .find(({ id }) => id === "track:5")!;
  const unnamed = named({ label: "01-0051-00", nameHint: "Orange fragment" });
  assert.deepEqual(
    [unnamed.name, unnamed.detail, unnamed.look],
    ["Actor 14", "01-0051-00", "Orange fragment"],
  );
  assert.equal(named({ label: "Bat" }, 72).detail, "Character 72");
  const bat = named({ label: "Bat" });
  assert.deepEqual([bat.name, bat.detail], ["Bat", "Actor 14"]);
  const reviewed = named({ label: "01-0051-00", review: { name: "Ember" } });
  assert.deepEqual([reviewed.name, reviewed.detail], ["Ember", "Actor 14"]);
}

// A recording that a project cuts is shorter here too.
assert.equal(lengthOf(5), 2);
assert.equal(
  spokenSeconds(catalog.records, { "stream:5": { trim: [50, 150] } })(5),
  1,
);
assert.equal(lengthOf(6), 0);
// One that takes its place can be longer.
assert.equal(
  spokenSeconds(catalog.records, { "stream:5": { trim: [0, 700] } })(5),
  7,
);

// A sound ends with its wave, unless a part of it repeats.
const effect = {
  number: 1,
  track: 0,
  position: 4,
  from: 10,
  end: 500,
  held: false,
  rate: 0.5,
  glide: 0,
  pan: 0,
  levels: [],
} satisfies CutsceneSound;
assert.equal(waveEnd(effect, 1), 130);
for (const glide of [-4, 4]) {
  const glides = { ...effect, glide };
  assert(
    Math.abs(waveTime(glides, null, waveEnd(glides, 1)) - 1) < 1e-9,
    `Glide ${glide}`,
  );
}
assert.equal(waveEnd({ ...effect, glide: -400 }, 9), Infinity);
const looped = { loop: [20, 80, 1] };
assert.deepEqual(repeats(looped), looped.loop);
assert.equal(repeats({ loop: [20, 80, 0] }), null);
assert.deepEqual(
  repeats(looped, { trim: [10, 90], loop: null, wav: null }),
  looped.loop,
);
assert.equal(repeats(looped, { trim: [30, 90], loop: null, wav: null }), null);
assert.equal(repeats(looped, { trim: [10, 90], loop: null, wav: "a" }), null);
assert.deepEqual(
  repeats(looped, { trim: [0, 9], loop: [1, 5], wav: "a" }),
  [1, 5],
);

// Labels stay apart, whatever the zoom.
assert.equal(rulerStep(7800, 600), 15 * 60);
assert.equal(rulerStep(7800, 60000), 15);
assert.equal(rulerStep(7800, 1), 60 * 60);

// Numbers are matched in full, and the other words go to the shared search.
const cutscenes = [
    [2, 2],
    [2, 12],
    [12, 2],
    [2, 3],
  ].map(([scene, native]) => ({
    ...script,
    id: `script:${scene}:${native}`,
    scene,
    native,
    cameras: 1,
  })) as unknown as Asset[],
  searched: string[] = [];
const found = (words: string) =>
  findCutscenes(
    {
      search: ({ query }: { query: string }) => {
        searched.push(query);
        return { results: cutscenes };
      },
    } as unknown as Pick<Catalog, "search">,
    words,
  ).map(({ id }) => id);
assert.deepEqual(found("Scene 2 cutscene 2"), ["script:2:2"]);
assert.deepEqual(found("2:12"), ["script:2:12"]);
assert.deepEqual(found("script:12:2"), ["script:12:2"]);
assert.deepEqual(found("scene 12 maestro"), ["script:12:2"]);
assert.equal(found("cutscene 2").length, 2);
assert.equal(found("2").length, 4);
assert.deepEqual(searched, ["", "", "", "maestro", "", "2"]);

console.log("Cutscene timeline checks passed");
