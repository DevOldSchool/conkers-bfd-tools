// What a cutscene pours, and where it is at each time. The values are those of
// the running game for script 60:10.
import assert from "node:assert/strict";
import {
  columnAction,
  command,
  eventKind,
  type Cutscene,
} from "../src/studio/scenes/cutscene.ts";
import {
  eventLabel,
  eventsNotShown,
} from "../src/studio/scenes/cutsceneEvents.ts";
import { columnAt, liquidColumns } from "../src/studio/scenes/liquidColumns.ts";
import type { Asset } from "../src/studio/types.ts";

const zone = {
  id: "trigger:60:82",
  kind: "trigger",
  type: 12,
  mode: 10,
  action: 0,
  parameter: 2,
  position: [15, 340, -677],
  dimensions: [61, 224, 5160],
} as unknown as Asset;
const effect = (time: number, action: number, id = 0) => ({
  track: 0,
  time,
  kind: eventKind.command,
  value: command.effect,
  arguments: [action, id, 0] as [number, number, number],
});
const cutscene = (...events: ReturnType<typeof effect>[]) =>
  ({
    start: 0,
    length: 630,
    tracks: [{ kind: 0 }],
    events,
  }) as unknown as Cutscene;
const { start, stop } = columnAction;

const poured = cutscene(effect(4, start), effect(586, stop)),
  [column, ...others] = liquidColumns(poured, [zone]);
assert.deepEqual(others, []);
assert.deepEqual(column, {
  top: [15, 564, -677],
  floor: 340,
  radius: 61,
  image: "flat-1029-0.png",
  from: 4,
  until: 586,
});

// It falls from the top, lands on the floor, and runs out once it stops.
for (const [time, count, position, half] of [
  [10, 1, [15, 560.101, -677], 53.375],
  [20, 2, [15, 536.778, -677], 53.375],
  [60, 7, [15, 379.738, -677], 53.375],
  [120, 9, [20.301, 340, -670.487], 57.131],
  [590, 8, [22.601, 340, -683.304], 57.113],
  [610, 5, [22.32, 340, -684.511], 56.093],
] as const) {
  const points = columnAt(column, time);
  assert.equal(points.length, count, `Points at ${time}`);
  points[0].position.forEach((value, axis) =>
    assert(
      Math.abs(value - position[axis]) < 0.001,
      `Axis ${axis} at ${time} is ${value}`,
    ),
  );
  assert(Math.abs(points[0].half - half) < 0.001, `Width at ${time}`);
}
assert.deepEqual(columnAt(column, 8), []);
assert.deepEqual(columnAt(column, 800), []);

// Both ends fade, and the picture moves down with each point.
{
  const points = columnAt(column, 120),
    opacity = points.map((point) => point.opacity);
  assert.equal(opacity[0], 0);
  assert(Math.abs(opacity[1] * 255 - 171) < 1.5);
  assert.equal(opacity[2], 1);
  assert.equal(opacity.at(-1), 0);
  const later = columnAt(column, 122);
  assert(later.some(({ texel }) => texel === points[4].texel));
}
// The same time looks the same, however it is reached.
assert.deepEqual(columnAt(column, 300), columnAt(column, 300));

// A second start changes nothing, and it can pour again after a stop.
assert.deepEqual(
  liquidColumns(
    cutscene(
      effect(4, start),
      effect(50, start),
      effect(100, stop),
      effect(200, start),
    ),
    [zone],
  ).map(({ from, until }) => [from, until]),
  [
    [4, 100],
    [200, 631],
  ],
);
// Only the zone with its number pours, and only a zone of that kind.
assert.deepEqual(liquidColumns(cutscene(effect(4, start, 1)), [zone]), []);
assert.deepEqual(liquidColumns(poured, [{ ...zone, mode: 9 } as Asset]), []);
// A stop alone pours nothing.
assert.deepEqual(liquidColumns(cutscene(effect(4, stop)), [zone]), []);

assert.deepEqual(eventsNotShown(poured), []);
assert.equal(eventsNotShown(cutscene(effect(4, 15))).length, 1);
assert.equal(eventLabel(effect(4, start), []), "Liquid starts to pour");
assert.equal(eventLabel(effect(4, stop), []), "Liquid stops");
console.log("Liquid column checks passed");
