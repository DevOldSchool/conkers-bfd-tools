import type { Asset } from "../types.ts";

const NO_MODEL = 255;
/** 1505693C multiplies the number stored with the first point by this. */
const AREA_UNIT = 8;

/**
 * A walking character never heads for its first stored point. 1505693C uses it
 * as the middle of the area the character reacts in, and scripts count the
 * points after it from 0. The records without a model hold plain lines, which
 * the game uses for water currents and river sounds.
 */
export function characterPath({ path, spawn }: Pick<Asset, "path" | "spawn">) {
  if (!path || !spawn) return null;
  if (spawn.character === NO_MODEL)
    return { flow: true, area: null, points: path.points };
  const [[x, y, z, size], ...points] = path.points;
  return {
    flow: false,
    /** A radius of 0 stands for no limit. */
    area: { center: [x, y, z], radius: size * AREA_UNIT },
    points,
  };
}
