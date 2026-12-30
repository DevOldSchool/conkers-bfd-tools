// Names for the calls event programs make into the game. A reference holds a
// class in its high four bits and an index below them. Each action and query
// was read in its handler. "decoded" means the handler shows the effect.
// "inferred" means the name also relies on how the game uses the state it
// touches. Leave anything less certain out, so it keeps its number.
export type Evidence = "decoded" | "inferred";

/** How a stored argument is shown. Position 0 is the first value after the action. */
export type ArgumentForm =
  "number" | "fixed" | "reference" | "keep" | "scene" | "hex" | NamedForm;
/** A plain number that stands for one of a list of things. */
export type NamedForm =
  | "behavior"
  // Looks for a behavior without running it, so any number is safe.
  | "behaviorKey"
  | "nearBehavior"
  | "attachment"
  | "character"
  | keyof typeof numberNames;

export interface GameCall {
  name: string;
  evidence: Evidence;
  forms?: ArgumentForm[];
  /** The handler ignores which record the reference selects. */
  global?: boolean;
  /** The reference holds the ID an actor spawns with, not its position. */
  byId?: boolean;
  /** How to show a number this answer is compared with. */
  answer?: ArgumentForm;
  /** The class of the reference this query returns. */
  refersTo?: number;
}
type Calls = Record<number, GameCall>;

const weapons = { 9: "Uzis", 59: "shotgun" };
/**
 * What the player can do with the B button. 15065A5C handles each one. The
 * names come from the clips it plays and the props it adds.
 */
const playerActions: Record<number, string> = {
  0: "none",
  3: "pee",
  4: "press B",
  7: "brick attack",
  11: "blowtorch",
  15: "gold chain",
  21: "flamethrower",
  22: "rocket launcher",
  34: "chainsaw",
  35: "revolver",
  36: "sniper rifle",
  40: "press B, stays on",
  55: "shotgun",
  56: "Tommy gun",
  57: "rifle",
  ...weapons,
};
/** Lists of numbers with fixed names, by the form that uses them. */
export const numberNames = {
  switch: { 0: "off", 1: "on" },
  drunk: { 0: "sober", 1: "drunk", 2: "hung over" },
  weapon: weapons,
  playerAction: playerActions,
  // 150642AC handles these.
  instantAction: { 0: "none", 3: "put on gas mask", 4: "remove gas mask" },
} satisfies Record<string, Record<number, string>>;

const decoded = (name: string, ...forms: ArgumentForm[]): GameCall => ({
  name,
  evidence: "decoded",
  forms,
});
const inferred = (name: string, ...forms: ArgumentForm[]): GameCall => ({
  name,
  evidence: "inferred",
  forms,
});
const everywhere = (call: GameCall): GameCall => ({ ...call, global: true });
const answers = (answer: ArgumentForm, call: GameCall): GameCall => ({
  ...call,
  answer,
});
const refersTo = (referenceClass: number, call: GameCall): GameCall => ({
  ...call,
  answer: "reference",
  refersTo: referenceClass,
});

export const ACTOR = 2;
export const SCENE_OBJECT = 3;
export const ZONE = 4;
export const EVENT = 5;
export const CUTSCENE = 1;
export const MUSIC = 10;
const ENTRANCE = 13;
const EFFECT = 14;
/** No other class handles an action above 27 or a query above 45. */
export const actorOnly = (native: number, operation: number) =>
  native === 6 ? operation > 27 : native === 5 && operation > 45;

export const referenceClasses: Record<number, string> = {
  1: "cutscene",
  2: "actor",
  3: "sceneObject",
  4: "zone",
  5: "event",
  6: "voice",
  7: "sound",
  8: "swarm",
  9: "camera",
  10: "music",
  11: "timer",
  13: "entrance",
  14: "effect",
  15: "helpers",
};

/** The scene that keeps the cutscenes for all of them. */
const SHARED_CUTSCENES = 37;
/**
 * The scene of the cutscene that an action plays, by the values after the
 * action. Undefined is the scene that is loaded and null is not known. Matches
 * script_requests in the reader.
 */
export function cutsceneScene(
  action: number | null,
  values: (number | null)[],
): number | null | undefined {
  // playWithFlags has its flags first and two more values.
  const extra = action === 3 ? values.length - 2 : values.length,
    last = values.at(-1) ?? null;
  if (action === 4 || action === 5) return SHARED_CUTSCENES;
  if (action !== 1 && action !== 2 && action !== 3) return undefined;
  if (extra === 0 || extra === 4) return undefined;
  if (extra !== 1) return null;
  // Without flags, the value can also be the actor that it is for.
  return action !== 3 && last !== null && last >>> 12 === ACTOR
    ? undefined
    : last;
}

// Where the game has no known use for a field, the name gives its offset in the
// record, such as setFlags101 for the actor byte at 0x101.
const actions: Record<number, Calls> = {
  1: {
    1: decoded("play", "reference", "number", "number", "fixed"),
    2: inferred("queue", "reference", "number", "number", "fixed"),
    3: decoded("playWithFlags", "hex"),
    4: decoded("playGeneric", "number", "number", "number", "fixed"),
    5: inferred("queueGeneric", "number", "number", "number", "fixed"),
    6: everywhere(inferred("preventSkip")),
  },
  2: {
    1: decoded("setTaskAttributes", "switch", "hex"),
    2: inferred("allowPickUp"),
    3: inferred("preventPickUp"),
    4: inferred("halt"),
    6: inferred("ignorePlayer"),
    7: inferred("dropCarried"),
    8: decoded("setPosition", "keep", "keep", "keep"),
    9: decoded("moveToPoint"),
    10: inferred("noticePlayer"),
    11: inferred("setCarrier"),
    12: decoded("setSpeed", "fixed"),
    13: decoded("setSpeed", "fixed"),
    14: decoded("setVerticalSpeed", "fixed"),
    15: decoded("setGravity", "fixed"),
    16: inferred("setAngle", "fixed"),
    17: decoded("setFacing", "fixed"),
    18: inferred("setTargetFacing", "fixed"),
    19: decoded("setImmune"),
    20: decoded("runBehavior", "behavior"),
    21: inferred("setPitch", "fixed"),
    22: inferred("setTimeScale", "fixed"),
    23: decoded("setAttachedEffect", "switch"),
    24: inferred("setAcceleration"),
    25: inferred("setTargetActor", "reference"),
    26: inferred("setExtraWidth"),
    27: inferred("hideJoints", "switch", "hex"),
    28: inferred("scaleTo", "fixed", "fixed", "fixed"),
    29: inferred("disableMovement", "switch"),
    30: inferred("keepUpdating", "switch"),
    31: decoded("setEntrance", "reference"),
    32: decoded("setHealth"),
    33: decoded("setPlayerRecord"),
    34: decoded("setDecimals", "fixed", "fixed", "fixed"),
    35: decoded("setValues", "keep", "keep", "keep"),
    36: inferred("setDrunk", "drunk"),
    37: inferred("setDrunkTime"),
    38: inferred("setSecondPadAction", "playerAction"),
    39: inferred("setPadAction", "playerAction"),
    41: inferred("setScriptValue"),
    42: inferred("hit", "hex"),
    43: inferred("hit", "hex"),
    44: inferred("hitAt"),
    45: inferred("setPathPoint"),
    46: everywhere(decoded("setControllerButtons", "number", "hex")),
    48: decoded("setStunned"),
    49: inferred("setHitRules"),
    50: inferred("setLastHitBy"),
    51: everywhere(inferred("setTimeScalePreset", "number", "fixed")),
    52: decoded("placeBehindCamera"),
    53: inferred("runBehaviorOnce", "behavior"),
    54: inferred("setBreathesUnderwater", "switch", "hex"),
    55: inferred("stayInZone"),
    56: decoded("setBehavior", "behavior"),
    57: inferred("setPathStep"),
    58: decoded("setScale", "fixed"),
    59: decoded("setWalkAttributes", "hex"),
    60: decoded("setInjured", "switch"),
    61: inferred("changeHiddenParts", "number", "hex"),
    63: decoded("disableJump"),
    64: decoded("setNoShoveFlags", "switch", "hex"),
    65: inferred("setFallStart"),
    66: inferred("setAnimationRate", "hex"),
    67: decoded("movePathPoint"),
    68: decoded("movePathPointTo"),
    69: decoded("setInstantContext", "instantAction"),
    70: inferred("setNearBehavior", "nearBehavior"),
    71: decoded("setPlayerValue1B"),
    72: inferred("startAttackMove"),
    73: decoded("selectModel"),
    74: decoded("setDefaultExpression"),
    75: decoded("addAttachment", "attachment"),
    76: decoded("removeAttachment", "attachment"),
    77: decoded("setAttachmentValue"),
    78: inferred("attachTo"),
    79: decoded("setId"),
    80: inferred("setHiddenViews", "hex", "hex"),
    81: inferred("setChased"),
    82: decoded("doNothing"),
    83: decoded("disableRun"),
    84: inferred("fadeTo"),
    85: inferred("pressB"),
    86: inferred("setParentSlot"),
    87: inferred("setBehaviorTimer"),
    88: decoded("setValue140"),
    89: inferred("setVisibleWith"),
    90: inferred("returnToEntrance"),
    91: inferred("setTargetPoint"),
    92: inferred("setCurrentPoint"),
    93: inferred("setAvoidedPoint"),
    95: decoded("limitSpeed"),
    96: inferred("goToPoint"),
    97: decoded("pressButtons", "hex"),
    98: inferred("addCash"),
    99: inferred("setCash"),
    100: decoded("setLives"),
    101: decoded("addLives"),
    102: inferred("attachHud"),
    103: inferred("placeHud"),
    104: inferred("setDrawDistance"),
    105: everywhere(inferred("addIdleFlags", "hex")),
    106: inferred("skipVisibilityCheck"),
    107: decoded("setFlags101", "switch", "hex"),
    108: decoded("giveWeapon", "weapon"),
    109: decoded("takeWeapon", "weapon"),
    110: decoded("setBlink"),
    111: decoded("setTexture"),
    112: decoded("setPlayerFlags128", "hex"),
    113: decoded("placeRandomlyAround"),
    114: inferred("setTargetSlot"),
    115: decoded("setInteractionState"),
    116: inferred("setJumpStage"),
    117: decoded("setFlags2F8", "switch", "hex"),
    118: inferred("setAmmo"),
    119: everywhere(inferred("setLookPoint")),
    120: decoded("applyEffect", "number", "reference"),
    121: inferred("setMatrixPhysics", "switch"),
    122: inferred("pickUp"),
    123: inferred("setPickupReach"),
    124: inferred("setArrivalDistance"),
    125: inferred("setRadarTeam"),
    126: inferred("setAlternateAction", "playerAction"),
    127: decoded("setSpawnFlags", "hex"),
    128: inferred("respawnAs", "character"),
    129: inferred("setTouchedSlot"),
    130: inferred("respawn"),
    131: decoded("setValue238"),
    132: decoded("setTransport", "hex"),
    133: inferred("loseLife"),
    134: inferred("setSightRange"),
    135: inferred("die"),
    136: inferred("dieWithIris"),
    137: inferred("setSightDelay"),
    138: inferred("setTint", "number", "number", "number", "hex"),
    139: decoded("fadeScreen"),
    140: inferred("setActionStage"),
    141: inferred("removeLinkedActors"),
    142: inferred("setGroundHeight"),
  },
  3: {
    0: inferred("enable"),
    1: inferred("disable"),
    2: decoded("setPosition", "keep", "keep", "keep"),
    3: decoded("setDecimals", "fixed", "fixed", "fixed"),
    4: decoded("setValues", "keep", "keep", "keep"),
    5: decoded("setSettings", "hex"),
    6: decoded("setState"),
    7: decoded("setFlag"),
    8: decoded("setSettingsAndValue"),
    9: inferred("emitParticles"),
    10: decoded("setMotion"),
    11: inferred("recolorPart"),
    12: decoded("moveToPoint"),
    13: decoded("changeFlags", "hex", "hex"),
    14: inferred("setVelocity", "keep", "keep", "keep"),
    15: inferred("setSpin", "keep", "keep", "keep"),
    16: decoded("setRotation", "keep", "keep", "keep"),
    17: inferred("setFadeRange"),
    18: inferred("setOpacity"),
  },
  4: {
    0: decoded("enable"),
    1: decoded("disable"),
    2: decoded("setValueAndMode"),
    3: decoded("setPosition"),
    4: decoded("setFields", "hex"),
    // 999 fires the beam at once.
    5: inferred("setBeam"),
  },
  5: {
    1: decoded("complete"),
    2: inferred("clearCompleted"),
    3: decoded("stop"),
    4: decoded("runStartAgain"),
    5: decoded("clearState"),
    6: decoded("start"),
    7: everywhere(decoded("changeScene", "scene", "reference")),
    8: everywhere(inferred("sendPlayerTo", "scene", "reference")),
    9: everywhere(decoded("setActionKnown", "switch")),
    10: everywhere(inferred("finishLevel")),
    11: inferred("completeAndFinishLevel"),
    13: everywhere(inferred("skipFadeIn")),
    14: everywhere(decoded("addCheatFlags", "hex")),
    15: everywhere(inferred("closeSpawnPoint")),
    16: everywhere(inferred("openSpawnPoint")),
    17: everywhere(inferred("clearFade")),
    18: everywhere(inferred("fadeScreen")),
    19: everywhere(decoded("setContinuePoint", "scene", "reference")),
    20: everywhere(decoded("startCredits")),
    21: everywhere(decoded("showGameOver")),
    22: everywhere(decoded("drawNumber")),
    23: everywhere(inferred("preventSaving")),
  },
  6: {
    0: decoded("play"),
    1: everywhere(inferred("setVoiceVolume")),
    2: everywhere(inferred("stopVoice")),
  },
  7: {
    0: everywhere(inferred("stopActorSound", "reference")),
    1: everywhere(inferred("stopActorSecondSound", "reference")),
    2: decoded("playAtActor", "reference"),
  },
  8: {
    0: decoded("follow", "reference"),
    1: decoded("goTo"),
  },
  9: {
    2: inferred("setPosition"),
    3: inferred("lookAt"),
    4: inferred("overrideMode"),
    5: inferred("restoreMode"),
    6: decoded("setAvailableModes", "number", "hex"),
    7: inferred("setDistancePresets", "hex"),
    8: inferred("setDistance"),
    9: inferred("setAnglePreset"),
    10: inferred("holdView", "reference"),
    11: inferred("releaseView"),
    12: inferred("moveToView", "number", "reference"),
    14: inferred("place"),
    15: inferred("setSideOffset"),
    16: inferred("setHeightOffset"),
    17: inferred("shake"),
    18: inferred("follow", "reference"),
    19: inferred("includeActor", "reference"),
    20: inferred("zoom", "fixed", "fixed"),
    21: decoded("changeView", "reference"),
    22: inferred("snap"),
    23: decoded("setCenterBias", "fixed"),
    25: inferred("setYaw", "fixed"),
    26: inferred("reset"),
    27: everywhere(inferred("ignoreReleases")),
  },
  10: {
    0: decoded("playInPlaceOf", "reference"),
    1: decoded("stop"),
    2: decoded("fade"),
    3: decoded("setChannelVolume", "number", "hex"),
    4: inferred("jumpToMarker", "number", "number", "reference"),
    5: decoded("setVolume"),
    6: inferred("setPaused"),
  },
  11: {
    0: decoded("start"),
    1: decoded("pause"),
    2: decoded("setCount"),
  },
  15: {
    1: everywhere(decoded("drawSeconds")),
    2: everywhere(inferred("setTimer")),
    3: everywhere(decoded("showTimer")),
    4: everywhere(inferred("setUpBots")),
    5: everywhere(inferred("rankNextEnemy")),
    6: everywhere(inferred("updateBots")),
    7: everywhere(inferred("assignTargets")),
    8: everywhere(decoded("doNothing")),
    9: everywhere(inferred("aimBot", "number", "reference")),
    10: everywhere(inferred("resetItems")),
    11: everywhere(inferred("updateItems")),
    12: everywhere(inferred("dropItem")),
    13: everywhere(inferred("chooseTarget")),
    14: everywhere(inferred("fireAtTarget")),
    15: everywhere(inferred("takeOverBot")),
    16: everywhere(inferred("addDangerArea")),
    17: everywhere(inferred("setUpRace")),
    18: everywhere(inferred("updateRacer")),
    19: everywhere(inferred("setRacerGroup")),
    20: everywhere(inferred("setRacerSide")),
    21: everywhere(inferred("setRacerActor")),
    22: everywhere(inferred("finishRacer")),
    23: everywhere(inferred("clearTeamKills")),
    24: everywhere(decoded("removeActorWithId")),
    25: everywhere(inferred("smooth", "number", "fixed", "fixed", "fixed")),
    26: everywhere(
      inferred("smoothAngle", "number", "fixed", "fixed", "fixed"),
    ),
  },
};

const queries: Record<number, Calls> = {
  1: {
    1: inferred("canPlay"),
    2: inferred("isRequested"),
    3: decoded("isPlaying"),
    6: decoded("isPlaying"),
    4: everywhere(decoded("noCutscenePlaying")),
    5: everywhere(inferred("cutsceneWasSkipped")),
  },
  2: {
    145: answers("behaviorKey", decoded("behavior")),
    146: inferred("behaviorTimer"),
    147: decoded("health"),
    148: inferred("isBeingCarried"),
    149: inferred("isCarrying", "reference"),
    150: decoded("isInWater"),
    151: decoded("positionXZ"),
    152: decoded("y"),
    153: decoded("isWithin", "reference"),
    154: decoded("distanceTo", "reference"),
    155: decoded("distanceToPoint"),
    156: inferred("angleTo", "reference"),
    157: answers("fixed", inferred("angleToPoint")),
    159: inferred("timeScale"),
    160: inferred("movementMode"),
    161: answers("behaviorKey", inferred("nearBehavior")),
    162: inferred("hasSlammed"),
    163: answers("hex", decoded("taskAttribute40")),
    164: inferred("facingAngle"),
    165: decoded("playerRecord"),
    166: decoded("isHighAboveGround"),
    167: refersTo(ENTRANCE, inferred("entrance")),
    168: decoded("isStunned"),
    170: answers("playerAction", inferred("currentAction")),
    172: refersTo(
      4,
      decoded("zoneContaining", "reference", "reference", "reference"),
    ),
    173: inferred("scriptValue"),
    174: decoded("speed"),
    175: answers("drunk", inferred("drunk")),
    176: decoded("isMissing"),
    177: inferred("isGone"),
    178: decoded("value"),
    179: answers("fixed", inferred("facing")),
    180: inferred("lastHitBy"),
    181: inferred("stateOfLastHitter"),
    182: answers("hex", inferred("takeLastAttacker")),
    183: { ...decoded("slotOfId"), byId: true },
    184: inferred("lookYaw"),
    185: decoded("pathPointXZ"),
    186: decoded("pathPointY"),
    187: inferred("attachedToSlot"),
    188: inferred("carriedIndex"),
    189: decoded("distanceTo", "reference"),
    190: decoded("verticalSpeed"),
    191: answers("fixed", inferred("heightAboveGround")),
    192: decoded("playerValue1B"),
    193: answers("hex", decoded("transport")),
    194: decoded("id"),
    195: answers("hex", decoded("movementControl")),
    196: answers("hex", decoded("taskAttributes")),
    197: inferred("runDisabled"),
    198: inferred("cash"),
    199: inferred("hasArrived"),
    200: inferred("distanceToGoal"),
    201: inferred("floor"),
    202: inferred("nearestPoint"),
    203: inferred("visibleDistanceTo", "reference"),
    205: decoded("turnTo", "reference"),
    206: inferred("pitchTo", "reference"),
    207: inferred("nearestPointOf"),
    208: inferred("distanceToPathPoint"),
    209: inferred("takeRespawned"),
    210: inferred("takePlaced"),
    211: inferred("weaponKind"),
    212: answers("playerAction", inferred("currentActionOrNone")),
    213: everywhere(inferred("isFreeForAll")),
    214: everywhere(inferred("isMatchOver")),
    215: inferred("isFallingFar"),
    216: inferred("waterState"),
    217: inferred("isSlamming"),
    218: inferred("groundHeight"),
    219: inferred("pathPoint"),
    220: answers("hex", inferred("snipedBy")),
    221: decoded("doorWalkTimer"),
    222: decoded("slot"),
    223: inferred("ammo"),
    224: answers("fixed", inferred("heightScale")),
    225: decoded("isImmune"),
    226: inferred("hasMatrixPhysics"),
    227: everywhere(inferred("deathKind")),
    228: everywhere(inferred("isRespawning")),
    229: inferred("touchedSlot"),
    230: inferred("takeTouchedByModel", "character"),
    231: inferred("pathPointNearest", "reference"),
    232: decoded("animation"),
    233: decoded("playerValue51"),
    234: decoded("attachmentValue"),
    235: decoded("positionWithin"),
    236: inferred("climbZone"),
    237: everywhere(answers("hex", decoded("controllerButtons"))),
    238: decoded("positionAhead"),
    239: inferred("state"),
    240: inferred("matchPlace"),
    241: inferred("isHidden"),
    242: refersTo(ACTOR, inferred("carriedActor")),
    243: inferred("isSlamming"),
  },
  3: {
    19: inferred("isTouched"),
    20: inferred("isTouchedBy", "reference"),
    21: inferred("isTouchedByState"),
    22: decoded("hasFlag4"),
    23: refersTo(ACTOR, inferred("touchedBy")),
    24: answers("hex", decoded("flags")),
    25: inferred("isAtTarget"),
    26: answers("hex", decoded("settings")),
    27: decoded("state"),
    28: inferred("isEnabled"),
    29: decoded("x"),
    30: decoded("y"),
    31: decoded("z"),
    33: decoded("value"),
    34: decoded("decimal"),
    35: decoded("flag"),
  },
  4: {
    6: decoded("contains", "reference"),
    7: decoded("isDisabled"),
    8: inferred("isOccupied"),
    9: inferred("isOccupiedInCutscene"),
    10: decoded("positionXZ"),
    11: refersTo(ACTOR, inferred("actorInState")),
    12: inferred("idInState"),
    14: decoded("y"),
    15: decoded("containsPlayer"),
    16: decoded("containsPlayerNow"),
    17: decoded("value"),
    18: decoded("strength"),
  },
  5: {
    26: decoded("isComplete"),
    27: answers("scene", decoded("scene")),
    28: everywhere(answers("scene", decoded("currentScene"))),
    29: everywhere(answers("hex", inferred("activePlayers"))),
    30: everywhere(inferred("teamOf")),
    31: everywhere(answers("scene", decoded("previousScene"))),
    32: everywhere(answers("scene", decoded("continueScene"))),
    33: everywhere(decoded("continueEntrance")),
    34: everywhere(decoded("randomWeighted")),
    35: everywhere(inferred("humanPlayers")),
    36: everywhere(inferred("playersPerTeam")),
    37: everywhere(answers("hex", decoded("matchFlag10"))),
    38: everywhere(inferred("playerCount")),
    39: everywhere(answers("hex", decoded("buttonsPressed"))),
    40: everywhere(answers("hex", decoded("buttonsHeld"))),
    41: everywhere(inferred("isDemo")),
    42: everywhere(decoded("cheatFlags", "hex")),
    43: decoded("isRunning"),
    44: everywhere(inferred("isScreenFaded")),
    45: everywhere(inferred("isNewGame")),
  },
  6: { 3: everywhere(inferred("isVoicePlaying")) },
  8: { 0: decoded("distanceTo", "reference") },
  9: {
    29: inferred("isMoving"),
    30: answers("fixed", inferred("yaw")),
    31: answers("fixed", inferred("relativeYaw")),
    32: decoded("distanceToView", "reference"),
    33: decoded("sideOf", "reference"),
  },
  10: {
    7: inferred("isCurrent"),
    8: answers("hex", inferred("markersPassed")),
  },
  11: { 3: decoded("count") },
  15: {
    0: everywhere(decoded("angleOf")),
    1: everywhere(decoded("distance")),
    2: everywhere(inferred("nextPlayer")),
    3: everywhere(inferred("nextBot")),
    4: everywhere(answers("hex", inferred("updateSight"))),
    5: everywhere(inferred("botSkill")),
    6: everywhere(inferred("bestTarget")),
    7: everywhere(inferred("weaponRange")),
    8: everywhere(decoded("alwaysZero")),
    9: everywhere(inferred("racerSide")),
    10: everywhere(inferred("racerProgress")),
    11: everywhere(inferred("racerSpeed")),
    12: everywhere(inferred("racerLap")),
    13: everywhere(inferred("racerRanksAway")),
    14: everywhere(inferred("isRaceCameraAtEnd")),
    15: everywhere(answers("hex", decoded("matchFlag40"))),
    16: everywhere(inferred("matchOption")),
    17: everywhere(inferred("teamKills")),
    18: everywhere(decoded("actorPositionXZ")),
    19: everywhere(decoded("actorY")),
    20: everywhere(answers("fixed", inferred("smoothed"))),
    21: everywhere(answers("fixed", inferred("smoothed"))),
  },
};

/** What an effect does with an action depends on which effect it is. */
const light: Calls = { 2: decoded("turnOn"), 3: decoded("turnOff") };
const effectActions: Record<number, Calls> = {
  11: light,
  12: light,
  13: light,
  14: light,
  17: { 2: decoded("removeLights"), 3: decoded("removeLights") },
  29: { 5: inferred("flashLight") },
  30: { 2: inferred("trigger") },
  31: { 2: inferred("trigger"), 5: inferred("setSignal") },
  40: { 2: decoded("useLightGroup5"), 3: decoded("useLightGroup4") },
  45: { 6: inferred("turnOn"), 7: inferred("turnOff") },
  50: { 2: inferred("turnOn"), 3: inferred("turnOff") },
};

/** The same for what a program asks an effect. */
const effectQueries: Record<number, Calls> = {
  25: { 4: inferred("isLifeCollected") },
};

const creations: Calls = {
  2: decoded("spawnActor"),
  7: decoded("playSound"),
  8: decoded("createSwarm", "number", "reference"),
  11: decoded("createTimer"),
  14: inferred("startEffect"),
  15: inferred("startSmoothing"),
};
const removals: Calls = {
  2: decoded("removeActor"),
  7: decoded("stopSound"),
  8: decoded("removeSwarm"),
  14: inferred("stopEffect"),
};

/** Native slots that take plain values. Slots 1, 2 and 13 return at once in the US release. */
export const plainNatives: Calls = {
  1: inferred("debugValue"),
  2: inferred("debugText"),
  7: decoded("random"),
  8: decoded("elapsedTicks"),
  9: decoded("countUp"),
  10: decoded("countDown"),
  11: decoded("multiplyFixed", "fixed", "fixed"),
  12: decoded("divideFixed", "fixed", "fixed"),
  13: inferred("debugMessage"),
};

const handlers: Record<number, string[]> = {
  3: [
    "",
    "",
    "15097910",
    "",
    "",
    "",
    "",
    "1509EFF0",
    "1509DD50",
    "",
    "",
    "150A0264",
    "",
    "",
    "1509D180",
    "1509DF20",
  ],
  4: [
    "",
    "",
    "150979CC",
    "",
    "",
    "",
    "",
    "1509F248",
    "1509DDC4",
    "",
    "",
    "",
    "",
    "",
    "1509D780",
    "1509DFB4",
  ],
  5: [
    "",
    "1509C7C8",
    "15099C14",
    "1509ED74",
    "150A04D8",
    "1509FE0C",
    "1509E6F0",
    "1509F33C",
    "1509DEC4",
    "1509759C",
    "1509E8A0",
    "150A0374",
    "1509F800",
    "",
    "1509DBBC",
    "1509E3DC",
  ],
  6: [
    "",
    "1509C440",
    "15097A8C",
    "1509E900",
    "150A03B0",
    "1509F850",
    "1509E640",
    "1509F284",
    "1509DDFC",
    "15096D78",
    "1509E730",
    "150A02D0",
    "1509F818",
    "",
    "1509D8FC",
    "1509DFC4",
  ],
};
const plainHandlers: Record<number, string> = {
  0: "1509DD10",
  1: "1509DD20",
  2: "1509DD30",
  7: "150AE194",
  8: "150AE1B0",
  9: "150AE1F4",
  10: "150AE234",
  11: "150AE1C0",
  12: "150AE1DC",
  13: "1509DD40",
};

export const nativeHandler = (native: number, referenceClass?: number) =>
  plainHandlers[native] ||
  (referenceClass == null ? "" : handlers[native]?.[referenceClass]) ||
  undefined;

export function gameCall(
  native: number,
  referenceClass: number,
  operation?: number,
  /** The number of the record, when the program names one. */
  index?: number,
): GameCall | undefined {
  switch (native) {
    case 3:
      return creations[referenceClass];
    case 4:
      return removals[referenceClass];
    case 5:
      return referenceClass === EFFECT
        ? effectQueries[index!]?.[operation!]
        : queries[referenceClass]?.[operation!];
    case 6:
      return referenceClass === EFFECT
        ? effectActions[index!]?.[operation!]
        : actions[referenceClass]?.[operation!];
  }
}
