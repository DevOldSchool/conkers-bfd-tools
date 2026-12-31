import assert from "node:assert/strict";
import {
  command,
  eventKind,
  readCutscene,
  type StoredCutscene,
} from "../src/studio/scenes/cutscene.ts";
import { fadeAt } from "../src/studio/scenes/cutsceneFades.ts";
import {
  eventLabel,
  eventsNotShown,
} from "../src/studio/scenes/cutsceneEvents.ts";

const TO = 0,
  FROM = 1,
  BLACK = 0,
  WHITE = 1;
type Mark = [
  time: number,
  action: number,
  color?: number,
  way?: number,
  track?: number,
];
const start = (time: number, color: number, way: number, track = 0): Mark => [
    time,
    0,
    color,
    way,
    track,
  ],
  end = (time: number, track = 0): Mark => [time, 1, 0, 0, track];
const cutscene = (marks: Mark[], row = { length: 1000, start: 0 }) =>
    readCutscene(row, [
      marks.flatMap(([time, action, color = 0, way = 0, track = 0], i) => [
        [track, 4 + i * 2, eventKind.time, 0, time, 0, 0, 0],
        [
          ...[track, 5 + i * 2, eventKind.command, 0, command.fade],
          ...[action, color, way],
        ],
      ]),
      [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
      [[], []],
      [[], []],
    ] as StoredCutscene),
  /** The name of the color and its share of 255 at some times. */
  shares = (opened: ReturnType<typeof cutscene>, ...times: number[]) =>
    times.map((time) => {
      const fade = fadeAt(opened, time);
      return fade ? `${fade.name} ${Math.round(fade.opacity * 255)}` : "";
    });

assert.deepEqual(shares(cutscene([]), 0, 500), ["", ""]);

// One to a color stays there. It takes until the next event of its track.
assert.deepEqual(
  shares(
    cutscene([start(100, BLACK, TO), end(130)]),
    ...[99, 100, 101, 115, 130, 1000],
  ),
  ["", "", "black 8", "black 127", "black 255", "black 255"],
);
// Without a next event, it takes until the end.
assert.deepEqual(shares(cutscene([start(900, WHITE, TO)]), 950, 1000), [
  "white 127",
  "white 255",
]);
// An end after the end of the cutscene still counts.
assert.deepEqual(shares(cutscene([start(900, WHITE, TO), end(1100)]), 1000), [
  "white 127",
]);

// A first fade from a color has the cutscene open in that color.
assert.deepEqual(
  shares(
    cutscene([start(200, WHITE, FROM), end(300)]),
    ...[0, 200, 250, 299, 300],
  ),
  ["white 255", "white 255", "white 128", "white 3", ""],
);
// The first is the earliest of all tracks, not of the first track.
assert.deepEqual(
  shares(
    cutscene([
      ...[start(500, BLACK, FROM), end(510)],
      ...[start(100, BLACK, TO, 1), end(110, 1)],
    ]),
    ...[0, 110, 400, 505, 510],
  ),
  ["", "black 255", "black 255", "black 128", ""],
);

// One the same way as the last does nothing once that is over (24:2).
const twice = cutscene([
  ...[start(0, BLACK, FROM), end(10)],
  ...[start(900, WHITE, FROM, 1), end(903, 1)],
]);
assert.deepEqual(shares(twice, 0, 5, 10, 900, 901), [
  ...["black 255", "black 128", "", "", ""],
]);
// While the last still runs, it takes over (56:4).
assert.deepEqual(
  shares(
    cutscene([start(100, BLACK, TO), end(200), start(150, WHITE, TO, 1)]),
    ...[149, 150, 575],
  ),
  ["black 124", "", "white 127"],
);

// Starting later runs all from before on the first tick, in their order.
const later = { length: 1000, start: 500 };
assert.deepEqual(
  shares(
    cutscene([start(100, BLACK, TO), end(140)], later),
    ...[500, 520, 540],
  ),
  ["", "black 127", "black 255"],
);

const marked = cutscene([
  start(0, WHITE, FROM),
  start(100, BLACK, TO),
  end(200),
]);
assert.deepEqual(
  marked.events.map((event) => eventLabel(event)),
  ["Fade from white", "Fade to black", "End of fade"],
);
assert.deepEqual(eventsNotShown(marked), []);
console.log("Cutscene fades OK");
