import type { Asset, Catalog } from "../types.ts";
import { sceneName } from "../catalog.ts";
import { triggerKindLabel } from "../scenes/triggerKinds.ts";
import { ACTOR, EVENT, SCENE_OBJECT, ZONE } from "./gameCalls.ts";
import { scriptScenes } from "./scriptScenes.ts";

export interface ReferenceName {
  text: string;
  /** The record it names. Missing when scenes hold different ones. */
  asset?: string;
  /** The scenes that use this name. */
  scenes: number[];
}
/**
 * What a script's number stands for. `spawning` is set for a number that asks
 * for a new record, because actors are spawned by ID but used by position.
 */
export type ReferenceNames = (
  kind: number,
  index: number,
  spawning?: boolean,
) => ReferenceName[];

const NO_MODEL = 255;

/** The game takes the first object with an ID and never looks for 0. */
function sceneObjects({ records }: Pick<Catalog, "records">, scenes: number[]) {
  const objects = new Map<string, Asset>();
  for (const kind of ["scenery", "placement"])
    for (const scene of scenes)
      for (let index = 0; ; index++) {
        const row = records.get([kind, scene, index].join(":"));
        if (!row) break;
        const key = scene + ":" + row.selector;
        if (row.selector && !objects.has(key)) objects.set(key, row);
      }
  return objects;
}

/**
 * Names the records a script refers to. The numbers are positions and IDs in
 * the scene that is loaded, so a script shared by scenes can have several names
 * for one number.
 */
export function referenceNames(
  catalog: Pick<Catalog, "records" | "actors">,
  script: Asset,
): ReferenceNames {
  const scenes = scriptScenes(script);
  const { records, actors } = catalog;
  const title = (id: string) => {
    const record = records.get(id);
    return record && (record.review?.name || record.label);
  };
  const objects = sceneObjects(catalog, scenes);

  function actor(scene: number, index: number, spawning?: boolean) {
    const list = actors[scene] ?? [];
    // 15097910 keeps the low byte of the ID.
    const id = index & 0xff;
    const position = spawning
      ? list.findIndex((item) => item.id === id)
      : index;
    const found = list[position];
    if (!found || (spawning && !id)) return undefined;
    const { character } = found;
    if (character === null)
      return { text: position ? "player " + (position + 1) : "player" };
    if (character === NO_MODEL) return { text: "no model" };
    const model = `model:01-${String(character).padStart(4, "0")}-00`;
    const text = title(model);
    return text ? { text, asset: model } : { text: "character " + character };
  }
  function find(
    scene: number,
    kind: number,
    index: number,
    spawning?: boolean,
  ): Omit<ReferenceName, "scenes"> | undefined {
    if (kind === ACTOR) return actor(scene, index, spawning);
    if (kind === ZONE) {
      const zone = records.get(["trigger", scene, index].join(":"));
      return (
        zone && {
          text: triggerKindLabel(zone.type).toLowerCase(),
          asset: zone.id,
        }
      );
    }
    if (kind === SCENE_OBJECT) {
      const row = objects.get(scene + ":" + index);
      return (
        row && { text: title("model:" + row.model) ?? row.model, asset: row.id }
      );
    }
    return undefined;
  }

  return (kind, index, spawning) => {
    if (kind === EVENT) {
      const event = records.get("program:" + index);
      return event?.title
        ? [{ text: event.title, asset: event.id, scenes: [] }]
        : [];
    }
    const names = new Map<string, ReferenceName>();
    for (const scene of scenes) {
      const found = find(scene, kind, index, spawning);
      if (!found) continue;
      const same = names.get(found.text);
      if (!same) names.set(found.text, { ...found, scenes: [scene] });
      else {
        same.scenes.push(scene);
        if (same.asset !== found.asset) same.asset = undefined;
      }
    }
    return [...names.values()];
  };
}

export const nameScenes = ({ scenes }: ReferenceName) =>
  scenes.map(sceneName).join(", ");

/** Every number of a kind that has a name in the script's scenes. */
export function referenceChoices(
  catalog: Pick<Catalog, "records" | "actors">,
  script: Asset,
  kind: number,
  spawning?: boolean,
) {
  const { records, actors } = catalog;
  const scenes = scriptScenes(script),
    names = referenceNames(catalog, script);
  const numbers = new Set<number>();
  if (kind === EVENT)
    for (const row of records.values())
      if (row.kind === "program") numbers.add(row.native);
  for (const scene of scenes) {
    if (kind === ACTOR)
      (actors[scene] ?? []).forEach(({ id }, position) =>
        numbers.add(spawning ? id : position),
      );
    if (kind === ZONE)
      for (let i = 0; records.has(["trigger", scene, i].join(":")); i++)
        numbers.add(i);
  }
  if (kind === SCENE_OBJECT)
    for (const row of sceneObjects(catalog, scenes).values())
      numbers.add(row.selector);
  return [...numbers]
    .sort((a, b) => a - b)
    .flatMap((value) => {
      const text = names(kind, value, spawning)
        .map((name) => name.text)
        .join(" or ");
      return text ? [{ value, text }] : [];
    });
}
