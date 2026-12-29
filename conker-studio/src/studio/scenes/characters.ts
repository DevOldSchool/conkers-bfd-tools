import type { Asset, SpawnedActor, SpawnFields, Tab } from "../types.ts";

type Character = Asset & { spawn: SpawnFields };
export const isCharacter = (row: Asset): row is Character => !!row.spawn;

const NO_MODEL = 255;
/** For a character that has no model to name it. */
export const characterLabel = ({ character }: SpawnFields) =>
  character === NO_MODEL ? "No model" : "Character " + character;

// 150825C0 leaves these out when a scene loads. The game adds them later.
export const addedLater = (row: Pick<Asset, "spawn">) =>
  row.spawn?.inactive === 1;

// A selected character always shows while its layer is on.
export const characterShown = (
  row: Pick<Asset, "id" | "spawn">,
  tab: Pick<Tab, "layers">,
  selected: string[],
) =>
  !!tab.layers.character &&
  (selected.includes(row.id) ||
    !addedLater(row) ||
    !!tab.layers.laterCharacters);

// 1502DF38 raises a model by an offset that grows with the actor's height.
// A character without a body has a marker, which stands on the position.
export const drawnPosition = (
  row: Pick<Asset, "model" | "position" | "scale" | "modelOffsetY">,
) => {
  const [x, y, z] = row.position;
  return [x, row.model ? y + row.scale[1] * row.modelOffsetY : y, z];
};

/** Characters with one model can start in different poses. */
export const shapeKey = ({ model, startPose }: Asset) =>
  startPose === undefined ? model : `${model}:${startPose}`;

/** Distances between a player and the position, by the low spawn flags. */
const spawnDistances: Record<number, number> = { 2: 650, 4: 1300, 6: 2750 };
const OUT_OF_VIEW = 8;

/** Stored for an actor slot that is free, so nothing runs or draws it. */
const NO_STATE = 0;

export function presence({ inactive, spawnFlags, state }: SpawnFields) {
  if (state === NO_STATE)
    return "Never appears. Its stored state leaves the place empty.";
  if (inactive === 1)
    return "Not there when the scene loads. Something in the game adds it, usually a script or cutscene, which can happen straight away.";
  const distance = spawnDistances[spawnFlags & 6];
  const hidden = spawnFlags & OUT_OF_VIEW ? " and cannot see the spot" : "";
  if (distance)
    return `Appears when a player is within ${distance} units${hidden}.`;
  return hidden
    ? "Appears when no player can see the spot."
    : "There when the scene loads.";
}

/** The actor a spawn ID stands for. The game takes the first with that ID. */
export const spawnedActor = (actors: SpawnedActor[] = [], id: number) =>
  actors.findIndex((actor) => actor.id === id);

const drawDistances: Record<number, string> = {
  0: "Model default",
  1: "No limit",
};
const NO_LIMIT = 255;
const FALL_PROOF = 0x80;
const range = (value: number) => value * 8 + " units";

/** The stored fields worth comparing, as text. */
export function characterFields(
  { index, spawn, scale, startAnimation }: Character,
  starts = "",
) {
  const rows: [label: string, value: string][] = [
    ["Actor number", String(index)],
    ["Spawn ID", String(spawn.id)],
    [
      "Health",
      (spawn.healthAndFlags & 15) +
        (spawn.healthAndFlags & FALL_PROOF ? " · No fall damage" : ""),
    ],
    [
      "Sight range",
      spawn.sightRange === NO_LIMIT ? "No limit" : range(spawn.sightRange),
    ],
    ["Default reaction distance", range(spawn.nearRange)],
    [
      "Starting behavior",
      spawn.behavior
        ? [spawn.behavior, starts].filter(Boolean).join(" · ")
        : "None",
    ],
    ["Starting animation", String(startAnimation ?? "None")],
    ["Starting state", String(spawn.state)],
    ["Heading", `${spawn.heading} of 256`],
    ["Turn per step", Number(((spawn.turnStep * 360) / 256).toFixed(2)) + "°"],
    ["Scale", [...new Set(scale)].map((n) => Number(n.toFixed(3))).join(" × ")],
    [
      "Draw distance",
      drawDistances[spawn.drawDistance] ?? spawn.drawDistance + " units",
    ],
    [
      "Updates",
      spawn.updateRadius
        ? `Within ${spawn.updateRadius} units of view`
        : "Always",
    ],
    ["Zone set", String(spawn.zoneSet || "None")],
    [
      "Attached part",
      spawn.attachmentSet ? "Set " + spawn.attachmentSet : "None",
    ],
  ];
  return rows;
}

const MENU_SCENE = 29;
const MENU_SLOTS = [16, 17, 18, 19];
/** menu_spawn_character overwrites these records with the menu's own choice. */
export const isMenuSlot = ({ scene, spawn }: Pick<Asset, "scene" | "spawn">) =>
  scene === MENU_SCENE && !!spawn && MENU_SLOTS.includes(spawn.id);
