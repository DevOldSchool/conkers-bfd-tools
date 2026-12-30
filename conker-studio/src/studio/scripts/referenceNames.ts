import type { Asset, Catalog } from "../types.ts";
import { sceneName } from "../catalog.ts";
import { characterModel } from "./behaviorNames.ts";
import { triggerKindLabel } from "../scenes/triggerKinds.ts";
import {
  ACTOR,
  CUTSCENE,
  EVENT,
  MUSIC,
  SCENE_OBJECT,
  ZONE,
} from "./gameCalls.ts";
import { scriptScenes } from "./scriptScenes.ts";

export interface ReferenceName {
  text: string;
  /** The record it names. Missing when scenes hold different ones. */
  asset?: string;
  /** The scenes that use this name. */
  scenes: number[];
}
/** `shared` is a record to name when scenes hold different ones. */
type FoundName = Omit<ReferenceName, "scenes"> & { shared?: string };
/**
 * What a script's number stands for. `spawning` is set for a number that asks
 * for a new record, because actors are spawned by ID but used by position.
 * `scene` is set for a cutscene of another scene. Null means it is not known.
 */
export type ReferenceNames = (
  kind: number,
  index: number,
  spawning?: boolean,
  scene?: number | null,
) => ReferenceName[];

/** Stored for an actor that has no model. */
export const NO_MODEL = 255;
const MAX_SPEECH = 32;
/** Stands for a cutscene that has no text. */
const WORDLESS = "no words";

export function recordTitle(records: Catalog["records"], id: string) {
  const record = records.get(id);
  return record && (record.review?.name || record.label);
}
/** The first words spoken in a cutscene, without the game's control symbols. */
function firstWords(texts: string[] = []) {
  const words = texts
    .join(" ")
    .replace(/[^\x20-\x7e]+/g, " ")
    .replace(/\s+(?=[.,!?])/g, "")
    .trim()
    .split(/\s+/);
  let text = words[0];
  for (const word of words.slice(1)) {
    if (text.length + word.length >= MAX_SPEECH) return `"${text}…"`;
    text += " " + word;
  }
  return text && `"${text}"`;
}
/** Nothing if it has no text, because the game has no names for them. */
export const cutsceneName = (script: Pick<Asset, "review" | "texts">) =>
  script.review?.name || firstWords(script.texts);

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
  const title = (id: string) => recordTitle(records, id);
  const objects = sceneObjects(catalog, scenes);

  function actor(
    scene: number,
    index: number,
    spawning?: boolean,
  ): FoundName | undefined {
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
    const placed = ["character", scene, position].join(":"),
      asset = records.has(placed) ? placed : undefined;
    if (character === NO_MODEL) return { text: "no model", asset };
    const model = "model:" + characterModel(character);
    const text = title(model);
    return text
      ? { text, asset: asset ?? model, shared: model }
      : { text: "character " + character, asset };
  }
  function find(
    scene: number,
    kind: number,
    index: number,
    spawning?: boolean,
  ): FoundName | undefined {
    if (kind === ACTOR) return actor(scene, index, spawning);
    if (kind === CUTSCENE) {
      const script = records.get(["script", scene, index].join(":"));
      return (
        script && {
          text: cutsceneName(script) || WORDLESS,
          asset: script.id,
        }
      );
    }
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

  return (kind, index, spawning, other) => {
    if (kind === EVENT) {
      const event = records.get("program:" + index);
      return event?.title
        ? [{ text: event.title, asset: event.id, scenes: [] }]
        : [];
    }
    if (kind === MUSIC) {
      const id = "sequence:" + index;
      // Its label is its number, then a listening name.
      const text = title(id)?.replace(/^Sequence \d+ · /, "");
      return text && text !== "Unknown"
        ? [{ text, asset: id, scenes: [] }]
        : [];
    }
    const names = new Map<string, ReferenceName & FoundName>();
    const searched = other === undefined ? scenes : [other ?? []].flat();
    for (const scene of searched) {
      const found = find(scene, kind, index, spawning);
      if (!found) continue;
      // These are different cutscenes, although nothing tells them apart.
      if (found.text === WORDLESS && searched.length > 1)
        found.text += " in " + sceneName(scene);
      const same = names.get(found.text);
      if (!same) names.set(found.text, { ...found, scenes: [scene] });
      else {
        same.scenes.push(scene);
        if (same.shared !== found.shared) same.shared = undefined;
        if (same.asset !== found.asset) same.asset = same.shared;
      }
    }
    return [...names.values()].map(({ text, asset, scenes }) => ({
      text,
      asset,
      scenes,
    }));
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
  scene?: number | null,
) {
  const { records, actors } = catalog;
  const scenes =
      scene === undefined ? scriptScenes(script) : [scene ?? []].flat(),
    names = referenceNames(catalog, script);
  const numbers = new Set<number>();
  if (kind === EVENT)
    for (const row of records.values())
      if (row.kind === "program") numbers.add(row.native);
  if (kind === MUSIC)
    for (const row of records.values())
      if (row.kind === "sequence") numbers.add(row.native);
  for (const scene of scenes) {
    if (kind === CUTSCENE)
      for (const row of records.values())
        if (row.kind === "script" && row.scene === scene)
          numbers.add(row.native);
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
      const text = names(kind, value, spawning, scene)
        .map((name) => name.text)
        .join(" or ");
      return text ? [{ value, text }] : [];
    });
}
