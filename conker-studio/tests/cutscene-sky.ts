import assert from "node:assert/strict";
import type { Asset, Catalog, SceneSky } from "../src/studio/types.ts";
import {
  eventKind,
  readCutscene,
  type StoredCutscene,
} from "../src/studio/scenes/cutscene.ts";
import {
  isLevelHidden,
  skyAt,
  skyChangesBefore,
  skyRows,
  type Sky,
} from "../src/studio/scenes/cutsceneSky.ts";
import {
  eventLabel,
  eventsNotShown,
} from "../src/studio/scenes/cutsceneEvents.ts";

const script = (scene: number, native = 1, more: Partial<Asset> = {}) =>
    ({
      id: `script:${scene}:${native}`,
      kind: "script",
      scene,
      native,
      length: 1000,
      start: 0,
      next: null,
      ...more,
    }) as unknown as Asset,
  /** With commands as [time, command, first argument, second argument]. */
  cutscene = (commands: number[][] = [], row = script(4)) =>
    readCutscene(row, [
      commands.flatMap(([time, value, first = 0, second = 0], i) => [
        [0, 4 + i * 2, eventKind.time, 0, time, 0, 0, 0],
        [0, 5 + i * 2, eventKind.command, 0, value, first, second, 0],
      ]),
      [[0, 0, 0, 0]],
      [[]],
      [[]],
    ] as StoredCutscene),
  at = (scene: number, sky: SceneSky, commands: number[][] = [], time = 0) =>
    skyAt({ scene, sky }, cutscene(commands), time),
  firstTiles = (sky: Sky) =>
    sky.kind === "pictures" ? sky.faces.map(({ tiles }) => tiles[0]) : sky.kind,
  pictures: SceneSky = [4, 0, 200, 217, 230],
  black: Sky = { kind: "color", color: [0, 0, 0] };

// The scene says how its sky is drawn.
const war = at(4, pictures);
assert(war.kind === "pictures");
assert.deepEqual(war.color, [200, 217, 230]);
assert.deepEqual(firstTiles(war), [0x17e1, 0x1829, 0x1799, 0x1871, 0x18b9]);
assert.equal(war.faces[0].tiles.length, 72);
assert.equal(war.faces[0].tiles[71], 0x17e1 + 71);
assert.deepEqual(at(3, [0, 0, 2, 90, 237]), {
  kind: "color",
  color: [2, 90, 237],
});
assert.deepEqual(at(64, [1, 0, 255, 255, 255]), { kind: "stars" });
assert.deepEqual(at(1, [3, 0, 255, 255, 255]), black);
assert.deepEqual(skyAt({ scene: 4 }, cutscene(), 0), black, "Not known");
assert.deepEqual(firstTiles(at(25, [4, 4, 255, 255, 255])), [0x15e3]);
assert.equal(
  (firstTiles(at(12, [4, 4, 255, 255, 255])) as number[])[5],
  0x147b,
  "The floor of the barn has the pictures of the first side",
);
assert.equal(at(43, [4, 2, 255, 255, 255]).kind, "gradient");

const meadow = at(0, [2, 0, 255, 255, 255]);
assert(meadow.kind === "gradient");
assert.equal(meadow.rows.length, 256);
assert.deepEqual(
  [0, 100, 167, 177, 221, 255].map((row) => meadow.rows[row]),
  [
    [0, 0, 191],
    [124, 127, 229],
    [208, 213, 255],
    [18, 78, 25],
    [0, 199, 0],
    [0, 199, 0],
  ],
);

// Commands change it. The first argument of most is 0 for on.
const hidden = [
  [120, 0x7c, 0],
  [500, 0x7c, 1],
];
assert.deepEqual(
  [119, 120, 499, 500].map((time) => at(4, pictures, hidden, time).kind),
  ["pictures", "color", "color", "pictures"],
);
assert.deepEqual(at(4, pictures, [[10, 0x62]], 900), {
  kind: "color",
  color: [200, 217, 230],
});
assert.deepEqual(at(4, pictures, [[10, 0x84, 0]], 10), {
  kind: "color",
  color: [22, 28, 27],
});
const harbour = at(19, [4, 1, 88, 106, 98], [[0, 0x7f]]);
assert(harbour.kind === "pictures");
assert.deepEqual(
  [27, 28, 30, 31, 40, 42, 43].map((i) => harbour.faces[2].tiles[i] - 0x162b),
  [27, 72, 74, 31, 75, 77, 43],
);
const evening = [
  [0, 0x6c, 4, 0],
  [600, 0x6c, 4, 1],
];
assert.deepEqual(
  [0, 600].map(
    (time) =>
      (firstTiles(at(6, [4, 4, 255, 255, 255], evening, time)) as number[])[0],
  ),
  [0x135b, 0x147b],
);
assert.equal(at(41, [2, 0, 255, 255, 255], evening).kind, "stars");
assert.equal(at(4, pictures, [[0, 0x6c, 3, 0]]).kind, "pictures");

const withoutLevel = cutscene([
  [5, 0x6d, 0],
  [50, 0x6d, 1],
]);
assert.deepEqual(
  [4, 5, 49, 50].map((time) => isLevelHidden(withoutLevel, time)),
  [false, true, true, false],
);
assert.deepEqual(
  [...withoutLevel.events, ...cutscene([...hidden, ...evening]).events].map(
    (event) => eventLabel(event),
  ),
  ["Hide level", "Show level", "Night", "Hide sky", "Show sky", "Day"],
);
assert.deepEqual(eventsNotShown(withoutLevel), []);
assert.equal(
  eventsNotShown(cutscene(evening)).length,
  2,
  "Its light stays as it is",
);

// The game leaves out rows that the level covers, by the place of the camera.
const level: [number, number, number] = [0, 0, -1],
  rowsAt = (scene: number, position: [number, number, number], slot = 1) =>
    skyRows(script(scene, slot), { position, direction: level });
assert.equal(rowsAt(4, [0, 0, 0])!.sides, 12);
assert.equal(rowsAt(6, [0, 0, 0])!.sides, 8);
assert.equal(rowsAt(14, [0, 0, 0])!.sides, 7);
assert.deepEqual(
  [
    [1, 0],
    [3, 0],
    [3, 1900],
  ].map(([slot, y]) => rowsAt(19, [0, y, 0], slot)!.sides),
  [12, 11, 12],
);
assert.equal(rowsAt(60, [0, 0, 0]), null);
assert.equal(rowsAt(60, [0, 0, -1651])!.sides, 12);
const lookingDown: [number, number, number] = [0, -Math.SQRT1_2, -Math.SQRT1_2];
assert.equal(
  skyRows(script(0), { position: [0, 0, 0], direction: lookingDown }),
  null,
);
assert.deepEqual(
  [0, 2999, 3000].map((y) => rowsAt(12, [0, y, 0])!.hasFloor),
  [false, false, true],
);

// It is night after event 39, and a cutscene hands its sky to the next one.
const program = (native: number, needs: number[], slot: number) =>
    ({
      id: "program:" + native,
      kind: "program",
      native,
      scenes: [6],
      needs,
      completes: [],
      scriptRequests: [[0, slot, null]],
    }) as unknown as Asset,
  records = new Map(
    [
      program(39, [], 0),
      program(100, [39], 1),
      program(101, [], 2),
      script(6, 1, { next: 3 }),
      script(6, 2),
      script(6, 3, { next: 4 }),
      script(6, 4),
      script(6, 5, { next: 6 }),
      script(6, 6, { next: 5 }),
    ].map((row) => [row.id, row]),
  ) as unknown as Catalog["records"],
  before = (native: number) =>
    skyChangesBefore(records, records.get(`script:6:${native}`)!, async (row) =>
      cutscene(row.native === 3 ? [[10, 0x62]] : [], row),
    );
const unchanged = { isNight: false, isPlain: false, hasHarbourReturn: false };
assert.deepEqual(await before(1), { ...unchanged, isNight: true });
assert.deepEqual(await before(2), unchanged);
assert.deepEqual(await before(3), { ...unchanged, isNight: true });
assert.deepEqual(await before(4), {
  ...unchanged,
  isNight: true,
  isPlain: true,
});
assert.deepEqual(await before(5), unchanged, "They follow each other");
