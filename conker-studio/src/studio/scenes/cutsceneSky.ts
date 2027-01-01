import type { Asset, Catalog, SceneSky } from "../types.ts";
import {
  command,
  DEGREE,
  eventKind,
  SUNLIGHT,
  type Cutscene,
  type CutsceneCamera,
} from "./cutscene.ts";
import type { Vector } from "./cutscenePath.ts";
import { callersOf, eventsBefore, scriptBefore } from "./earlierEvents.ts";

type Color = [red: number, green: number, blue: number];

/** What the game drew last behind a scene (sky_draw_view, 1510FEA0). */
export type Sky =
  | { kind: "color"; color: Color }
  | { kind: "stars" }
  | { kind: "gradient"; rows: Color[]; top: number; bottom: number }
  | {
      kind: "pictures";
      /** Of its tiles, which are the numbers of flat textures. */
      faces: SkyFace[];
      /** Multiplies the pictures. */
      color: Color;
      /** Degrees that the pictures are turned to the left. */
      turn: number;
    };
export interface SkyFace {
  /** By column and then from the top down. */
  tiles: number[];
  /** The top left corner of its first tile. */
  corner: Vector;
  /** From one column to the next, and from one row to the next. */
  across: Vector;
  down: Vector;
  /** Whether the game leaves out the rows that the level always covers. */
  isLimited: boolean;
  /** Only drawn from high up. */
  isFloor: boolean;
}

/** What earlier events and commands changed about the sky of a scene. */
export interface SkyChanges {
  isNight: boolean;
  isPlain: boolean;
  hasHarbourReturn: boolean;
}
const NOTHING_CHANGED: SkyChanges = {
  isNight: false,
  isPlain: false,
  hasHarbourReturn: false,
};

/** The scenes that the sky treats in their own way. */
const level = {
  bullPaddock: 0,
  windmill: 6,
  dogFish: 7,
  cogs: 11,
  barnOutside: 12,
  tankFactory: 14,
  harbour: 19,
  volcanoInside: 25,
  canyon: 28,
  multiplayerTank: 36,
  training: 41,
  multiplayerBeach: 43,
  multiplayerWar: 45,
  multiplayerBeachWar: 48,
  volcanoRace: 50,
  multiplayerVolcanoRace: 51,
  bankEntrance: 57,
  hauntedHouse: 60,
  multiplayerRaptor: 63,
  horrorIntro: 65,
};
const BLACK: Color = [0, 0, 0];
/** What command 0x84 fills the picture with. */
const DARK: Color = [22, 28, 27];

/** Modes of a scene header (gSkyDrawCallbacks). Mode 3 draws only black. */
const mode = { color: 0, stars: 1, gradient: 2, pictures: 4 };

/** The first texture of each face, by the selection (gSkyFaceBases). */
const faceTextures = [
  [0x17e1, 0x1829, 0x1799, 0x1871, 0x18b9],
  [0x1679, 0x16c1, 0x162b, 0x1709, 0x1751],
  [0x1ccb, 0x1d13, 0x1c83, 0x1d5b, 0x1da3],
  [0x1949, 0x1991, 0x1901, 0x19d9, 0x1a21],
  [0x147b, 0x150b, 0x12cb, 0x159b, 0x15e3],
  [0x1ab1, 0x1af9, 0x1a69, 0x1b41, 0x1b89],
  [0x135b, 0x13a3, 0x1313, 0x13eb, 0x1433],
];
const NIGHT = 6;
/** A face is 6 by 12 tiles of 60 by 30, which makes it 360 on each side. */
export const skyTile = { columns: 6, rows: 12, width: 60, height: 30 };
/** Where each face starts and how it goes on (sSkyFaces, 800A2DA0). */
const placesOfFaces: Pick<SkyFace, "corner" | "across" | "down">[] = [
  { corner: [-180, 180, -180], across: [1, 0, 0], down: [0, -1, 0] },
  { corner: [-180, 180, -180], across: [0, 0, 1], down: [0, -1, 0] },
  { corner: [-180, 180, 180], across: [1, 0, 0], down: [0, -1, 0] },
  { corner: [180, 180, -180], across: [0, 0, 1], down: [0, -1, 0] },
  { corner: [-180, 180, 180], across: [1, 0, 0], down: [0, 0, -1] },
  { corner: [-180, -180, 180], across: [1, 0, 0], down: [0, 0, -1] },
];
const TOP = 4;
const FLOOR = 5;
/** The harbour's face, columns and rows that change, and their textures. */
const harbourReturn = { selection: 1, face: 2, column: 2, row: 4, first: 5747 };

function facesOf(scene: number, selection: number, isReturn: boolean) {
  const textures = faceTextures[selection],
    // Only the barn has a floor. It has the pictures of the first face.
    faces =
      scene === level.volcanoInside
        ? [TOP]
        : scene === level.barnOutside
          ? [0, 1, 2, 3, TOP, FLOOR]
          : [0, 1, 2, 3, TOP];
  return faces.map((face): SkyFace => {
    const first = textures[face % textures.length],
      tiles = Array.from(
        { length: skyTile.columns * skyTile.rows },
        (_, i) => first + i,
      );
    if (
      isReturn &&
      selection === harbourReturn.selection &&
      face === harbourReturn.face
    )
      for (let i = 0; i < 6; i++)
        tiles[
          (harbourReturn.column + Math.floor(i / 3)) * skyTile.rows +
            harbourReturn.row +
            (i % 3)
        ] = harbourReturn.first + i;
    return {
      ...placesOfFaces[face],
      tiles,
      isLimited: face !== TOP,
      isFloor: face === FLOOR,
    };
  });
}

type Stop = [row: number, color: Color];
const meadow: Stop[] = [
  [0, [0, 0, 191]],
  [167, [208, 213, 255]],
  [177, [18, 78, 25]],
  [221, [0, 199, 0]],
];
const beach: Stop[] = [
  [0, BLACK],
  [133, [0, 0, 93]],
  [156, [28, 21, 147]],
  [180, [10, 34, 255]],
];
const tank: Stop[] = [
  [0, BLACK],
  [123, [0, 0, 31]],
  [162, [3, 28, 54]],
  [183, [33, 36, 49]],
];
const lava: Stop[] = [
  [0, [0, 103, 56]],
  [35, [200, 213, 46]],
  [99, [255, 62, 18]],
  [200, BLACK],
];
const gradients = new Map([
  [level.bullPaddock, meadow],
  [level.training, meadow],
  [level.multiplayerWar, meadow],
  [level.multiplayerBeachWar, meadow],
  [level.multiplayerBeach, beach],
  [level.multiplayerTank, tank],
]);
const GRADIENT_ROWS = 256;
/** The 256 colors that sky_init_level (15000AD0) works out. */
function gradientOf(scene: number): Color[] {
  const stops = gradients.get(scene) ?? lava;
  return Array.from({ length: GRADIENT_ROWS }, (_, row) => {
    const next = stops.findIndex(([at]) => at > row);
    if (next < 0) return stops.at(-1)![1];
    const [from, before] = stops[next - 1],
      [to, after] = stops[next];
    return before.map(
      (value, i) =>
        Math.trunc(((after[i] - value) * (row - from)) / (to - from)) + value,
    ) as Color;
  });
}
/** The rows at the top and bottom of the gradient's square, looking level. */
const gradientEnds = (scene: number) =>
  scene === level.volcanoRace ||
  scene === level.multiplayerVolcanoRace ||
  scene === level.multiplayerRaptor
    ? { top: -98, bottom: 294 }
    : { top: -19, bottom: 356 };
/** Rows that the gradient moves for each degree. */
export const GRADIENT_TURN = 81 / 32;

/** These only have pictures in the ROM. Several players get a gradient. */
const isShared = (scene: number) =>
  scene === level.multiplayerTank || scene === level.multiplayerBeach;

function skyOf(
  scene: number,
  [stored, selection, ...color]: SceneSky,
  { isNight, isPlain, hasHarbourReturn }: SkyChanges,
): Sky {
  let drawn = isShared(scene) ? mode.gradient : stored;
  // What level_set_flare_lighting (light.c) does once the sun has set.
  if (isNight) {
    if (scene === level.training) drawn = mode.stars;
    if (
      scene === level.windmill ||
      scene === level.dogFish ||
      scene === level.cogs ||
      scene === level.barnOutside ||
      scene === level.bankEntrance
    )
      selection = NIGHT;
  }
  if (isPlain) drawn = mode.color;
  if (drawn === mode.color) return { kind: "color", color };
  if (drawn === mode.stars) return { kind: "stars" };
  if (drawn === mode.gradient)
    return {
      kind: "gradient",
      rows: gradientOf(scene),
      ...gradientEnds(scene),
    };
  if (drawn === mode.pictures && faceTextures[selection])
    return {
      kind: "pictures",
      faces: facesOf(scene, selection, hasHarbourReturn),
      color,
      turn: scene === level.horrorIntro ? -119 : 0,
    };
  return { kind: "color", color: BLACK };
}

/** How the commands of a cutscene leave the sky at a time. */
function changesAt(
  { events }: Cutscene,
  time: number,
  before: SkyChanges,
): SkyChanges & { isLeftOut: boolean; isDark: boolean } {
  const changes = { ...before, isLeftOut: false, isDark: false };
  for (const event of events) {
    if (event.time > time) break;
    if (event.kind !== eventKind.command) continue;
    const [action, on] = event.arguments;
    if (event.value === command.plainSky) changes.isPlain = true;
    else if (event.value === command.hideSky) changes.isLeftOut = !action;
    else if (event.value === command.darkSky) changes.isDark = !action;
    else if (event.value === command.harbourSky)
      changes.hasHarbourReturn = true;
    else if (event.value === command.effect && action === SUNLIGHT)
      changes.isNight = !on;
  }
  return changes;
}

/** Whether a cutscene leaves out the level, but not who is in it. */
export const isLevelHidden = ({ events }: Cutscene, time: number) =>
  events.findLast(
    (event) =>
      event.time <= time &&
      event.kind === eventKind.command &&
      event.value === command.hideLevel,
  )?.arguments[0] === 0;

/** What a cutscene has behind it at a time. Pass what was changed before. */
export function skyAt(
  { scene, sky }: Pick<Asset, "scene" | "sky">,
  cutscene: Cutscene,
  time: number,
  before: SkyChanges = NOTHING_CHANGED,
): Sky {
  const changes = changesAt(cutscene, time, before);
  if (changes.isLeftOut || !sky) return { kind: "color", color: BLACK };
  if (changes.isDark) return { kind: "color", color: DARK };
  return skyOf(scene, sky, changes);
}

/** The event after which it is night (TASK_ROLL_AND_RAT). */
const SUNSET = 39;
/** What is changed about the sky before a cutscene, as far as is known. */
export async function skyChangesBefore(
  records: Catalog["records"],
  script: Asset,
  read: (script: Asset) => Promise<Cutscene>,
  followed: string[] = [],
): Promise<SkyChanges> {
  const callers = callersOf(records, script);
  if (callers.length)
    return {
      ...NOTHING_CHANGED,
      isNight: eventsBefore(
        records,
        callers.map(({ native }) => native),
      ).includes(SUNSET),
    };
  const before = scriptBefore(records, script);
  if (!before || followed.includes(before.id)) return NOTHING_CHANGED;
  const { isNight, isPlain, hasHarbourReturn } = changesAt(
    await read(before),
    Infinity,
    await skyChangesBefore(records, before, read, [...followed, script.id]),
  );
  return { isNight, isPlain, hasHarbourReturn };
}

/** How much of the picture's 320 lines the game fills (151108C4). */
function drawLimit(
  scene: number,
  slot: number,
  [x, y, z]: number[],
  down: number,
) {
  const rising = (lines: number, start: number) => (y * lines) / 1800 + start,
    all = 320;
  switch (scene) {
    case level.windmill:
      return rising(40, 200);
    case level.barnOutside:
      return rising(90, 150);
    case level.bullPaddock:
      return y < 1600 && down > 26 ? 0 : all;
    case level.dogFish:
      if (z < -1100) return all;
      return down > 20 ? 0 : rising(54, 167);
    case level.horrorIntro:
      return 137;
    case level.hauntedHouse:
      return z < -1650 || (x > 3495 && x < 4578 && z < 2960) ? all : 0;
    case level.cogs:
      return y < 1218 ? 30 : y < 2000 ? 160 : all;
    case level.harbour:
      return slot === 1 || slot === 2 || y >= 1900 ? all : 270;
    case level.canyon:
      return rising(34, 130);
    case level.tankFactory:
      return 165;
    case level.bankEntrance:
      return 84;
    default:
      return all;
  }
}
/** From here on, the barn also has its floor. */
const FLOOR_LIMIT = 300;

/** The rows of each face that a camera gets. None if it gets no sky at all. */
export function skyRows(
  { scene, native }: Pick<Asset, "scene" | "native">,
  { position, direction }: Pick<CutsceneCamera, "position" | "direction">,
) {
  const down = -Math.asin(direction[1]) / DEGREE,
    limit = Math.trunc(drawLimit(scene, native, position, down));
  if (!limit) return null;
  return {
    sides: Math.ceil((Math.max(0, Math.min(limit, 320)) * skyTile.rows) / 320),
    hasFloor: limit >= FLOOR_LIMIT,
    down,
  };
}
