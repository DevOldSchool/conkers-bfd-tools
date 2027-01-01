import { motionInfo } from "../../models/animationNames.ts";
import type { Asset, Catalog, SpawnFields } from "../types.ts";
import { scriptScenes } from "./scriptScenes.ts";

/** Offset, operation, arguments and the behaviors that reach it. */
type BehaviorRow = [number, number, number[], number[]];

/** What each behavior of a character does, by the number a script gives. */
export type Behaviors = Map<number, Map<number, string>>;

// 1503D5F0 gives these characters the table of the first one in their list.
const sharedTables = [
  [
    0, 1, 2, 3, 4, 59, 117, 130, 136, 144, 150, 152, 156, 157, 159, 160, 176,
    177, 178, 180,
  ],
  [21, 24, 30],
  [58, 61],
  [90, 95, 116, 141],
  [5, 173, 174, 175],
];
export const behaviorTable = (character: number) =>
  sharedTables.find((list) => list.includes(character))?.[0] ?? character;

export const characterModel = (character: number) =>
  `01-${String(character).padStart(4, "0")}-00`;

/** These were watched in the game or read closely. The rest are described. */
const reviewed: Record<string, string> = {
  "139:1": "awake",
  "139:2": "asleep",
};
/** Commands that show what a behavior is for, in gActorScriptCommands. */
const purposes: Record<number, string> = {
  7: "chase",
  9: "run away",
  13: "charge",
  16: "jump along a path",
  17: "circle a point",
  19: "circle a target",
  32: "keep beside a target",
  35: "intercept",
  72: "attack",
  79: "fade out",
  81: "go to an actor",
  84: "disappear",
  87: "zigzag along a path",
  94: "patrol",
  102: "follow a path",
  107: "go to the player",
  111: "patrol",
  117: "hop about",
  121: "scatter",
  126: "go to a target",
  128: "jump at a target",
  160: "look for an actor",
  181: "move at the player's speed",
  196: "run with the player",
  201: "fly at a target",
  203: "chase",
  204: "chase",
  209: "attach to an actor",
};
/** 1507BB28 gives an actor without these its default behavior. */
export const DEFAULT_BEHAVIORS = [1, 250];
/** What the default does. So does any number for an actor without a table. */
const STAND_STILL = "Stand still";
/** `fn behavior` in logic.rs leaves these out. */
const UNDECODED_TABLES = [21, 40, 119];
/** Stored for a character that starts without a behavior. */
const NO_START = 0;
/** The handlers of these in D_80086014 do not run a new actor's behavior. */
const STATES_WITHOUT_BEHAVIOR = [0, 5, 10, 16, 19, 25, 32, 38];
const PLACE_ON_PATH = 153,
  START_ATTACK = 72,
  FADE = 98;
/** At no speed these only turn the actor. */
const PURSUITS = [7, 13, 107, 203, 204];
const MOVES = [1, 78, 92, 96, 145];
const NO_ANIMATION = 127,
  KEEP_SPEED = 255;
const MAX_PURPOSES = 2;

/** Says what a behavior does from its commands. Its own come before shared ones. */
function describe(
  rows: BehaviorRow[],
  key: number,
  clip: (animation: number) => string | undefined,
) {
  const own = rows
    .filter((row) => row[3].includes(key))
    .sort((a, b) => a[3].length - b[3].length || a[0] - b[0]);
  const found = new Set<string>(),
    moves = new Set<string>();
  for (const [, operation, args] of own) {
    if (PURSUITS.includes(operation) && !args[2]) found.add("face a target");
    // An attack that starts with 0 ends the one before it.
    else if (purposes[operation] && !(operation === START_ATTACK && !args[0]))
      found.add(purposes[operation]);
    if (operation === FADE) moves.add("fade");
    if (!MOVES.includes(operation)) continue;
    const speed = args[2],
      animation = args[3] & 127;
    const name = animation === NO_ANIMATION ? undefined : clip(animation);
    if (name) found.add(name);
    else
      moves.add(
        (speed && speed !== KEEP_SPEED ? "move" : "stay") +
          (animation === NO_ANIMATION ? "" : ", animation " + animation),
      );
  }
  const all = found.size ? [...found] : [...moves].slice(0, 1);
  return all.slice(0, MAX_PURPOSES).join(", then ");
}

type Read = (key: string) => Promise<Uint8Array>;
const readRows = async (record: Asset, read: Read): Promise<BehaviorRow[]> =>
  JSON.parse(new TextDecoder().decode(await read(record.file)));

/** Reads the behaviors of every character in a script's scenes. */
export function loadBehaviors(
  { records, actors }: Pick<Catalog, "records" | "actors">,
  script: Asset,
  read: Read,
) {
  const characters = scriptScenes(script).flatMap((scene) =>
    (actors[scene] ?? []).map(({ character }) => character ?? 0),
  );
  return characterBehaviors(records, new Set(characters), read);
}

async function characterBehaviors(
  records: Catalog["records"],
  characters: Set<number>,
  read: Read,
): Promise<Behaviors> {
  const models = new Map([...characters].map((id) => [characterModel(id), id]));
  const clips = new Map<string, string>();
  for (const row of records.values()) {
    const character = row.kind === "route" ? models.get(row.model) : undefined;
    if (character === undefined || row.table === null) continue;
    const motion = motionInfo(row.model, row.key);
    if (motion?.detail === "Specific")
      clips.set(
        character + ":" + row.logical,
        motion.name[0].toLowerCase() + motion.name.slice(1),
      );
  }
  const files = new Map<string, Promise<BehaviorRow[]>>();
  const load = (record: Asset) => {
    if (!files.has(record.file)) files.set(record.file, readRows(record, read));
    return files.get(record.file)!;
  };
  const behaviors: Behaviors = new Map();
  await Promise.all(
    [...characters].map(async (character) => {
      const record = records.get("behavior:" + behaviorTable(character));
      if (!record) return;
      const rows = await load(record);
      const keys = new Set(rows.flatMap((row) => row[3]));
      behaviors.set(
        character,
        new Map(
          [...keys]
            .sort((a, b) => a - b)
            .map((key) => [
              key,
              reviewed[character + ":" + key] ||
                describe(rows, key, (animation) =>
                  clips.get(character + ":" + animation),
                ),
            ]),
        ),
      );
    }),
  );
  return behaviors;
}

/** What a character does first, as far as its spawn record says. */
export async function startingBehavior(
  records: Catalog["records"],
  { character, behavior, state }: SpawnFields,
  read: Read,
) {
  if (behavior === NO_START) return { text: "None" };
  if (STATES_WITHOUT_BEHAVIOR.includes(state))
    return { text: "Not used in this state" };
  const table = behaviorTable(character),
    record = records.get("behavior:" + table);
  if (!record)
    return {
      text: UNDECODED_TABLES.includes(table) ? "Not decoded" : STAND_STILL,
    };
  const rows = await readRows(record, read);
  const own = rows.filter((row) => row[3].includes(behavior));
  if (!own.length)
    return {
      text: DEFAULT_BEHAVIORS.includes(behavior) ? STAND_STILL : "Not found",
    };
  const names = await characterBehaviors(records, new Set([character]), read);
  return {
    text: names.get(character)?.get(behavior) || "Not described",
    /** It can start away from its stored position. */
    startsOnPath: own.some((row) => row[1] === PLACE_ON_PATH),
  };
}
