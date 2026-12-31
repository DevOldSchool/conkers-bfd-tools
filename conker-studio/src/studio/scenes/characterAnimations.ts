import { animationClip, motionInfo } from "../../models/animationNames.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import type { Asset, Catalog } from "../types.ts";
import {
  scaleTicks,
  type AnimationRun,
  type AnimationTime,
  type LengthOf,
} from "./animationTimes.ts";
import { toSeconds } from "./cutscene.ts";

export type AnimationCatalog = Pick<
  Catalog,
  "actors" | "data" | "motions" | "records"
>;

/** What a character can do in the cutscenes of its scene. */
export interface CharacterAnimations {
  /** The number of each animation that it has. */
  numbers: number[];
  lengthOf: LengthOf;
  /** Whether it starts again when it should hold its last pose. */
  repeats: (animation: number) => boolean;
  /** Nothing for the many that have no name yet. */
  name: (animation: number) => string | undefined;
  /** Its record in Models, if it has one. */
  clip: (animation: number) => string | undefined;
}

/** For one that the catalog does not know, half a second at normal speed. */
const UNKNOWN_LENGTH = 30;

/** By what a model has, because Conker has 857 and finding a clip is slow. */
const known = new WeakMap<object, CharacterAnimations>();

/** Null if the scene has no such character, or one without a body. */
export function characterAnimations(
  { actors, data, motions, records }: AnimationCatalog,
  { scene }: Pick<Asset, "scene">,
  subject: number | undefined,
): CharacterAnimations | null {
  const body = actors[scene]?.find(({ id }) => id === subject)?.body,
    own = motions[body ?? -1];
  if (body == null || !own) return null;
  const before = known.get(own);
  if (before) return before;
  const model = characterModel(body),
    routes = data.items[model]?.routes ?? [],
    keys = new Map<number, string | undefined>();
  const keyOf = (animation: number) => {
    const [pair] = own[animation] ?? [];
    if (pair !== undefined && !keys.has(animation))
      keys.set(animation, animationClip(routes, pair, animation).key);
    return keys.get(animation);
  };
  const found: CharacterAnimations = {
    numbers: Object.keys(own).map(Number),
    // The clock of the game runs at 60 a second, and its animations at 30.
    lengthOf: (animation) =>
      Math.max(1, 2 * (own[animation]?.[1] ?? UNKNOWN_LENGTH)),
    repeats: (animation) => !!own[animation]?.[2],
    name(animation) {
      const key = keyOf(animation);
      return key && motionInfo(model, key)?.name;
    },
    clip(animation) {
      const id = `route:${model}:${keyOf(animation)}`;
      return records.has(id) ? id : undefined;
    },
  };
  known.set(own, found);
  return found;
}

export const animationLabel = (
  animation: number,
  own: Pick<CharacterAnimations, "name"> | null,
) => {
  const name = own?.name(animation);
  return name ? `${animation} · ${name}` : String(animation);
};

/** How many times as fast as normal it is, with two decimals. */
export const speedOf = (length: number, ticks: number) =>
  Math.round((100 * length) / Math.max(1, ticks)) / 100;

/** How an animation runs, in a few words. */
export function runText({ how, ticks }: AnimationRun, length: number) {
  if (how === "still") return "Holds its first pose";
  if (how === "fit") return `Once in ${toSeconds(ticks)} s`;
  const speed = `${speedOf(length, ticks)}×`;
  return how === "repeat"
    ? `Repeats at ${speed}`
    : `Once at ${speed}, then holds`;
}

/**
 * Whether how it runs is really another way than in the ROM. Another animation
 * at the same speed is not.
 */
export const isRunChanged = (
  { run, originalRun, animation, originalAnimation }: AnimationTime,
  lengthOf: LengthOf,
) =>
  originalRun !== null &&
  (run.how !== originalRun.how ||
    (run.how !== "still" &&
      run.ticks !==
        scaleTicks(
          originalRun.ticks,
          lengthOf(originalAnimation ?? animation),
          lengthOf(animation),
        )));
