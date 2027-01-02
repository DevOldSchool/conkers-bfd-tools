import type { Asset } from "../types.ts";
import { columnAction, command, eventKind, type Cutscene } from "./cutscene.ts";
import type { Vector } from "./cutscenePath.ts";
import { STEP } from "./cutsceneSubtitles.ts";

/** Liquid that pours down, such as the prune juice from a barrel. */
export interface LiquidColumn {
  /** Where it starts to fall. */
  top: Vector;
  floor: number;
  radius: number;
  image: string;
  from: number;
  /** When no more comes. What is there still falls. */
  until: number;
}
/** A place on the ribbon that the game draws, with the oldest first. */
export interface ColumnPoint {
  position: Vector;
  /** Half of its width. */
  half: number;
  /** In texels down the picture. */
  texel: number;
  /** 0 to 1. */
  opacity: number;
}

/** The pictures that a zone chooses from. No cutscene pours the first. */
const images: Record<number, string> = {
  1: "flat-3638-0.png",
  2: "flat-1029-0.png",
};
/** What the game keeps such a place as: a zone that starts an effect. */
const isPouring = ({ kind, type, mode }: Asset) =>
  kind === "trigger" && type === 12 && mode === 10;

/** What a cutscene pours, by the zones of its scene (151CD3CC). */
export function liquidColumns(
  { events, start, length }: Cutscene,
  rows: Asset[],
): LiquidColumn[] {
  return rows.filter(isPouring).flatMap((zone) => {
    const image = images[zone.parameter as number],
      columns: LiquidColumn[] = [];
    if (!image) return [];
    for (const { kind, value, time, arguments: numbers } of events) {
      const [action, id] = numbers,
        last = columns.at(-1),
        isOn = last?.until === Infinity;
      if (
        kind !== eventKind.command ||
        value !== command.effect ||
        id !== zone.action
      )
        continue;
      if (action === columnAction.stop && isOn) last.until = time;
      if (action !== columnAction.start || isOn) continue;
      const [x, y, z] = zone.position,
        [radius, height] = zone.dimensions as Vector;
      columns.push({
        top: [x, y + height, z],
        floor: y,
        radius,
        image,
        // Nothing falls yet in the first picture of a cutscene.
        from: Math.max(time, start + 1),
        until: Infinity,
      });
    }
    for (const column of columns)
      column.until = Math.min(column.until, length + 1);
    return columns;
  });
}

/** Everything below is for a step of two ticks. */
const GRAVITY = -0.255;
const FIRST_SPEED = -3.772;
/** How much of a point comes in each step. */
const RATE = 0.273013;
/** It sways along two axes, and its width changes. */
const sway = { x: 0.03, z: 0.04, width: 0.055 };
/**
 * Texels that the picture moves. The game takes 1.6 to 3.1 at random, so this
 * is its average.
 */
const FLOW = (10220 + 9434 / 2) / 100 / 64;
/** The parts of its height in which it fades, at the floor and at the top. */
const fades = { floor: 0.197, top: 0.1 };
const MOST_POINTS = 34;

interface Drop {
  position: Vector;
  speed: number;
  half: number;
  texel: number;
}

/**
 * The ribbon at a time (151CD674, 151CD7BC and 151CDB94). It is worked out
 * from its start, so that the same time always looks the same.
 */
export function columnAt(
  { top, floor, radius, from, until }: LiquidColumn,
  time: number,
): ColumnPoint[] {
  const steps = Math.floor((time - from) / STEP) + 1,
    stops = Math.ceil((until - from) / STEP),
    amplitude = radius / 8,
    place = { x: top[0], z: top[2], half: radius * 0.875 };
  let drops: Drop[] = [],
    due = 0;
  for (let step = 1; step <= steps; step++) {
    for (const drop of drops) {
      drop.position[1] += drop.speed + GRAVITY / 2;
      drop.speed += GRAVITY;
    }
    // The last one that reached the floor stays there, as the lower end.
    const landed = drops.findLastIndex(({ position: [, y] }) => y < floor);
    if (landed >= 0) {
      drops = drops.slice(landed);
      drops[0].position[1] = floor;
    }
    if (step > stops) {
      if (drops.length < 2) return [];
      continue;
    }
    due += RATE;
    if (due <= 1) continue;
    drops.push({
      position: [place.x, top[1] + FIRST_SPEED + GRAVITY / 2, place.z],
      speed: FIRST_SPEED + GRAVITY,
      half: place.half,
      texel: FLOW * step,
    });
    if (drops.length > MOST_POINTS) drops.shift();
    const wave = (spin: number) => Math.sin(spin * step);
    place.x += (top[0] + wave(sway.x) * amplitude - place.x) / due;
    place.z += (top[2] + wave(sway.z) * amplitude - place.z) / due;
    place.half +=
      (radius * 0.875 + (wave(sway.width) * radius) / 16 - place.half) / due;
    due--;
  }
  const low = drops[0]?.position[1],
    height = (drops.at(-1)?.position[1] ?? 0) - low;
  return drops.map(({ position, half, texel }) => {
    const part = (position[1] - low) / height;
    return {
      position,
      half,
      texel,
      opacity: Math.max(
        0,
        Math.min(1, part / fades.floor, (1 - part) / fades.top) || 0,
      ),
    };
  });
}
