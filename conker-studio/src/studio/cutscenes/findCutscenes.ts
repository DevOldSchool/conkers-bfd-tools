import { isCutscene, scriptSpace } from "../catalog.ts";
import type { Asset, Catalog } from "../types.ts";

/**
 * Every cutscene that has the words. The shared search finds a number inside
 * another, so "scene 2", "cutscene 3" and "2:3" are matched here in full.
 */
export function findCutscenes(
  catalog: Pick<Catalog, "search">,
  words: string,
): Asset[] {
  const numbers: { scene?: number; native?: number } = {};
  const query = words
    .replace(/(?<!\S)(?:script:)?(\d+):(\d+)(?!\S)/i, (_, scene, native) => {
      Object.assign(numbers, { scene: +scene, native: +native });
      return "";
    })
    .replace(/\b(scene|cutscene|script)\s+(\d+)\b/gi, (_, kind, value) => {
      numbers[kind.toLowerCase() === "scene" ? "scene" : "native"] = +value;
      return "";
    })
    .trim();
  return catalog
    .search({ space: scriptSpace, kind: "script", query, limit: 100000 })
    .results.filter(
      (row) =>
        isCutscene(row) &&
        (numbers.scene === undefined || row.scene === numbers.scene) &&
        (numbers.native === undefined || row.native === numbers.native),
    );
}
