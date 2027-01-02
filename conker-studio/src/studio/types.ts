import type { motionInfo } from "../models/animationNames.ts";
import type { StoredBinding, StoredKey } from "./scenes/cutscene.ts";
import type { StoredPoint } from "./scenes/cutscenePath.ts";
export type Vertex = number[];
export type Part = {
  original?: {
    data: Uint8Array | Uint8ClampedArray;
    w: number;
    h: number;
  } | null;
  indices: number[];
  vertices: Vertex[];
  image: string;
  texture: number;
  wrap: number[];
  width?: number;
  height?: number;
};
export type Mesh = {
  parts: Part[];
  id: string;
  joints: [number, number[], number[]][];
  clips: string[];
};
export interface Config {
  version: string;
  target: string;
  dependencies: string[];
  inputs: string[];
}
export interface Review {
  name: string;
  tags: string;
  description: string;
  confirmed: boolean;
  author: string;
}
export interface Caption {
  script?: string;
  descriptive?: boolean;
  stream?: string;
  start: number;
  end: number;
  text: string;
  index?: number;
  page?: number;
}
export interface Pose {
  position: number[];
  rotation: number[];
}
export interface Member extends Pose {
  id: string;
  model: string;
  scale: number[];
}
export interface Draft extends Pose {
  scene: number;
  members: Member[];
}
export interface AudioEdit {
  kind: "audio";
  rate: number;
  frames: number;
  channels: number;
  wav: string | null;
  sha256: string | null;
  trim: number[];
  loop: number[] | null;
  subtitles?: Caption[];
}
export interface TextureEdit {
  png: string;
  sha256: string;
  hash: string;
  /** More RT64 keys that draw the same image. Absent when there are none. */
  otherHashes?: string[];
  orientation: string;
  width: number;
  height: number;
  alpha: boolean;
}
export interface MeshEdit {
  kind: "mesh";
  sha256: string;
  points: number[][];
}
export interface ScriptEdit {
  kind: "script";
  /** The command's stored offset, the operand's index and its new number. */
  values: number[][];
}
/** One event of a cutscene track, without the track and place it is stored at. */
export type CutsceneRecord = [
  kind: number,
  delay: number,
  value: number,
  a: number,
  b: number,
  c: number,
];
/** Whole lists by their number. One after the last stored list adds a list. */
export type ChangedLists<T> = Record<string, T>;
/** Why a camera on a changed path looks where it does. */
export interface CameraAim {
  /** Whether it turned with its path, to go on looking at the same things. */
  followsPath: boolean;
  /** What no longer comes from that, because something else set it. */
  byHand: ("yaw" | "pitch")[];
}
/** The lists of a scene script that the project replaces. */
export interface CutsceneEdit {
  kind: "cutscene";
  events?: ChangedLists<CutsceneRecord[]>;
  keys?: ChangedLists<StoredKey[]>;
  paths?: ChangedLists<StoredPoint[]>;
  bindings?: ChangedLists<StoredBinding>;
  texts?: ChangedLists<string>;
  /**
   * For cameras with a changed path, by their track. The game gets none of it.
   * Projects from before this do not have it.
   */
  aims?: ChangedLists<CameraAim>;
  /**
   * The subtitles, speech, sounds and mouth movement that the project took
   * away, by their track: which events of the original they are. The game gets
   * none of this either.
   */
  removed?: ChangedLists<number[]>;
}
export interface Transform extends Pose {
  scale: number[];
  dimensions: number[];
}
type EditFields =
  | keyof MeshEdit
  | keyof ScriptEdit
  | keyof CutsceneEdit
  | keyof TextureEdit
  | keyof AudioEdit
  | keyof Transform
  | keyof Draft;
type Only<T> = T & Partial<Record<Exclude<EditFields, keyof T>, never>>;
// A persisted override belongs to one family only. The asset ID and validation determine which fields are present.
export type Edit =
  | Only<MeshEdit>
  | Only<ScriptEdit>
  | Only<CutsceneEdit>
  | Only<TextureEdit>
  | Only<AudioEdit>
  | Only<Partial<Transform>>
  | Only<Draft>;
export type Change = {
  target: string;
  value:
    | Partial<Transform>
    | Draft
    | MeshEdit
    | ScriptEdit
    | CutsceneEdit
    | TextureEdit
    | AudioEdit
    | Config
    | Omit<Review, "author">
    | { order: string[]; disabled?: string[] }
    | null;
};
export interface Project {
  id: string;
  format: number;
  name: string;
  revision: number;
  source: string;
  packs: string[];
  disabledPacks: string[];
  reviews: Record<string, Review>;
  edits: Record<string, Edit>;
  authors: Record<string, string>;
  configs: Record<string, Config>;
}
export type HistoryEntry =
  | Transaction
  | { label: string; targets?: never; before?: never; after?: never };
export interface Transaction {
  before: Project;
  after: Project;
  targets: string[];
  label: string;
  author: string;
}
export interface Tab {
  uid: number;
  space: number;
  id: string;
  query: string;
  scroll: number;
  listLimit: number;
  inspector: string;
  layers: Record<string, boolean>;
  /** Limits the trigger layer to one native kind. */
  triggerKind?: number | null;
  zoom: number;
  angle: number;
  tilt: number;
  config: string;
  channel: string;
  layer: string;
  time: number;
  kind?: string;
  category?: string;
  status?: string;
  route?: string | null;
  page?: string;
  part?: number;
  texture?: string;
  edit?: boolean;
  selection?: string[];
  snap?: number;
  locks?: string[];
  model?: ReturnType<typeof import("./desktopViewer.ts").modelViewer> extends {
    snapshot: () => infer S;
  }
    ? S
    : never;
  center?: number[] | null;
  distance?: number | null;
  previewModel?: string | null;
  previewCamera?: Partial<Tab> | null;
  surface?: string;
  meshTemp?: Awaited<
    ReturnType<typeof import("./models/mesh.ts").compareGlb>
  > | null;
  audioTemp?: AudioEdit | null;
  audioLayer?: string | null;
  range?: number[] | null;
  timing?: Caption[] | null;
  loop?: boolean;
  mute?: boolean;
  nativeEvent?: string;
  temp?: TextureEdit | null;
  paused?: boolean;
  grid?: boolean;
  original?: boolean;
  axis?: "local" | "world";
  tool?: "translate" | "rotate" | "scale";
  faces?: string;
  tiles?: boolean;
  compare?: string[] | null;
  bookmark?: Partial<Tab> | null;
  /** Whether the list beside a scene shows its cutscenes. */
  isCutsceneListOpen?: boolean;
  /** Where the timeline of a cutscene is, in ticks. */
  cutsceneTime?: number;
  cutsceneView?: "Camera" | "Outside";
  /** The chosen row of its timeline, and the groups that are closed. */
  timelineRow?: string | null;
  closedGroups?: string[];
  /** Moves speech without its subtitles and the stored mouth movement. */
  isSpeechAlone?: boolean;
  /** The chosen point of the chosen camera's path. */
  cameraPoint?: number | null;
  /** Leaves the direction of a camera alone when its path changes. */
  isAimFixed?: boolean;
  /** What a new direction, roll or field of view of a camera is for. */
  valueScope?: "shot" | "camera" | "moment";
}
export interface Layer {
  error?: string;
  id: string;
  name: string;
  selected: Record<string, string>;
  matches?: Record<string, string[]>;
}
export interface Item {
  linked: number;
  tex: number[];
  name: string;
  nameHint?: string;
  aliases?: string[];
  materials: string[];
  routes: string[];
  total: number;
  tris: number;
  hd: number;
  vertexCounts: number[];
  routeTable?: number;
  clips: string[];
  model: string;
}
export interface Data {
  items: Record<string, Item>;
  png: Record<string, boolean> | string[];
  sourceId: string;
  source?: string;
  problems: string[];
  hashes: Record<string, string[]>;
  selected?: Record<string, string>;
  imageHashes?: Record<string, string[]>;
  packId?: string;
  layers?: Layer[];
  hdFiles?: Record<string, string>;
}
export interface Edge {
  from: string;
  to: string;
  role: string;
  evidence: string;
  event?: string | number;
  part?: number;
  time?: number;
  tick?: number;
  seconds?: number;
  action?: number;
  via?: string;
  offset?: number;
}
export interface RouteEvent {
  id: string;
  time: number;
  index: number;
  op: number;
  arg: number;
  meaning: string;
  flags?: number;
  sound?: number;
  target?: string;
  attachments?: {
    kind: number;
    entry: number;
    updater: number;
    prop: string | null;
  }[];
}
export interface Playback {
  script: string;
  scene: string;
  event: string;
  tick: number;
  evidence: string;
  speaker: null;
  lines: Caption[];
}
export interface TextureInfo {
  id: number;
  name: string;
  fmt: number;
  size: number;
  w: number;
  h: number;
  start: number;
  palette: number | null;
  loads: number[][];
  opaque: boolean;
}
export interface AudioInfo {
  book: number[];
  order: number;
  rate: number;
  frames: number;
  sample: string;
  slot: number;
  instrument: number;
  format: string;
  loop: number[];
  keys: number[];
  gain: number[];
  /** How far a full bend changes the pitch, in cents. */
  bend: number;
  envelope: number[];
  bytes: number;
  offset: number;
  channels: number;
  cues: number[];
  mouth: MouthRecord[];
  /** Set on a sequence, up to 32767. */
  volume?: number;
}
/** What a speech stream does to the mouth of who says it. */
export type MouthRecord = [
  /** The sample it applies at. */
  sample: number,
  /** An expression. 0 is the usual face, and 1 holds the last. */
  expression: number,
  ticks: number,
];
/** How the game draws it, which pictures it takes and its color. */
export type SceneSky = [
  mode: number,
  selection: number,
  red: number,
  green: number,
  blue: number,
];
export type SceneTune = [
  sequence: number,
  volume: number,
  /** A bit for each channel that is off. */
  off: number,
];
// Flattened catalog projection. Consumers select by kind before accessing family-specific metadata.
export interface Asset extends AudioInfo, Transform {
  bank: number;
  activation: number;
  flags: number;
  disabled: boolean;
  heading: number;
  id: string;
  label: string;
  kind: string;
  space: number;
  search: string;
  review?: Review;
  /** What a model without a name looks like. It does not say what it is. */
  nameHint?: string;
  native: number;
  key: string;
  model: string;
  tris: number;
  parts: number;
  clips: number;
  archive: number;
  pair: number;
  logical: number | null;
  table: number | null;
  events: RouteEvent[];
  eventStatus: string;
  name: ReturnType<typeof motionInfo>;
  image: string;
  category: string;
  hashes: string[];
  hd?: string;
  winner?: string;
  candidates: { name: string; id: string; hash: string }[];
  scenery?: boolean;
  w: number;
  h: number;
  details: TextureInfo;
  level: number;
  frame: number;
  family: string;
  character: string;
  /** Where a glyph starts, right of the pen and below the top of its line. */
  bearing: [number, number];
  bottom: boolean;
  scene: number;
  index: number;
  verified: boolean;
  parameter: number;
  action: number;
  initialState: number;
  shape: number;
  type: number;
  mode: number;
  radius: number;
  angles: number[];
  selector: number;
  sprite: number;
  handler: string;
  callbacks: string[];
  transformFlags: number;
  drawEnabled: boolean;
  collisionIncluded: boolean;
  /** Set on a scene's characters. */
  spawn?: SpawnFields;
  /** How far a character is drawn above its position, before scale. */
  modelOffsetY: number;
  /** The animation a character starts with, by its number in scripts. */
  startAnimation?: number;
  /** Where that animation is in its bank 02 archive. */
  startPair?: number;
  /** The file with the first frame of that animation. */
  startPose?: string;
  /** Set on a character with a path of its own. */
  path?: CharacterPath;
  /** Set on a point of a scene's navigation graph. */
  node?: NodeFields;
  spinRate: number;
  rippleRadius: number;
  tileOrbit: { rate: number; s: number; t: number };
  tileScroll: { texture: number; s: number; t: number };
  textureSequence: { frames: number[]; period: number; bounce: boolean };
  members: Member[];
  world: Member[];
  playbacks?: Playback[];
  eventsAudio: {
    tick: number;
    track: number;
    position: number;
    action: number;
    op: number;
    target: number;
  }[];
  texts: string[];
  selectors: number[];
  /** How long a scene script runs and where it starts, in 1/60 s. */
  length: number;
  start: number;
  /** What the scene of a script plays by itself. */
  music?: SceneTune[];
  /** What is behind the scene of a script. */
  sky?: SceneSky;
  /** The camera tracks of a scene script that the game uses. */
  cameras: number;
  scenes: number[];
  /** The game's own name for an event program. */
  title?: string;
  /** For a program. The scene is null for the one that it runs in. */
  scriptRequests: [offset: number, slot: number, scene: number | null][];
  /** The events that have to be complete before an event starts. */
  needs: number[];
  /** The events that completing an event completes as well. */
  completes: number[];
  /** The spawn IDs that a cutscene moves. */
  actors: number[];
  /** The slot of the cutscene that follows by itself. */
  next: number | null;
  entrypoints: number[];
  /** Bytes of memory an event program keeps for its variables. */
  stateBytes: number;
  /** Identifies the stored bytes of an event program or scene script. */
  sum: number;
  count: number;
  file: string;
  tracks: number;
  programs: number;
}
type NativeScene = Pick<Asset, "kind" | "index" | "scene"> &
  Partial<Omit<Asset, "members">> & { members?: number[][] };
/** One record of a scene's spawn list. */
export interface SpawnedActor {
  /** The bank 01 model number, 255 for none or null for a player. */
  character: number | null;
  /** What a script passes to spawn it. 0 when the game picks one. */
  id: number;
}
/** With what a cutscene needs to draw it. */
export interface CastActor extends SpawnedActor {
  /** The model that is drawn, which a player has too. Null for no body. */
  body: number | null;
  /** Across and up. */
  scale: [number, number];
  /** How far the model is above the position, before its scale. */
  modelOffsetY: number;
  /** The game fades this model out when it dies. Others go at once. */
  fadesOnDeath: boolean;
  /** The parts it wears from the start. 0 for none. */
  attachmentSet: number;
}
/** An animation that a character can play in a cutscene. */
export type Motion = [
  pair: number,
  /** In animation frames, of which the game plays 30 a second. */
  duration: number,
  /** Whether it starts again at its last frame when told to stop there. */
  repeats: boolean,
  /** Its file, if the clips of its model lack it. */
  file: string | null,
  /** The sets of parts that it adds and removes, and at which frame. */
  parts: [frame: number, set: number, adds: boolean][],
];
/** A model that a character wears or holds. */
export type AttachedPart = [
  /** 0 is another character, 1 a still model and 2 one that moves. */
  kind: number,
  model: number,
  updater: number,
  joint: number,
  /** The set and joint of another part that holds it. No set is 0. */
  onSet: number,
  onJoint: number,
  /** The animations it lasts for. None means all. */
  during: number[],
];
/** What the game changes in the face of a character model. */
export interface FaceModel {
  /** The joint of a jaw that commands open. */
  jaw?: number;
  /** The picture of each eye without an expression. */
  eyes: [number, number];
  /** Two more pictures that expressions change. */
  pictures: [number, number];
  expressions: Expression[];
  /** By part: which of the four pictures it shows, and each one by number. */
  slots: Record<number, [slot: number, pictures: Record<number, string>]>;
  /** The file of its mouth shapes. */
  shapes?: string;
}
export type Expression = [
  eye1: number,
  eye2: number,
  shape: number,
  ticks: number,
  /** 0 for the usual one of the model. */
  picture1: number,
  picture2: number,
  /** The set of parts it adds, or 0. */
  parts: number,
];
/** The other stored fields of a character's spawn record. */
export interface SpawnFields {
  spawnFlags: number;
  /** 1 keeps the loader from adding the character. */
  inactive: number;
  state: number;
  /** The bank 01 model number, or 255 for none. */
  character: number;
  /** 256 units make one turn. */
  heading: number;
  /** The behavior it starts with, in its character's own table. */
  behavior: number;
  /** The low four bits are health. 0x80 means long falls take none. */
  healthAndFlags: number;
  turnStep: number;
  drawFlags: number;
  zoneSet: number;
  actorFlags: number;
  /** Units of 8. */
  nearRange: number;
  /** Units of 8, or 255 for no limit. */
  sightRange: number;
  /** What a script passes to spawn it. */
  id: number;
  attachmentSet: number;
  updateRadius: number;
  drawDistance: number;
  keepModels: number;
  maxLights: number;
  unknown05: number;
  unknown12: number;
  unknown13: number;
  unknown14: number;
  unknown16: number;
  unknown1E: number;
}
export interface CharacterPath {
  /** Where its points are in the scene's bank 10 entry. */
  offset: number;
  /** X, Y and Z, then a number whose use depends on what reads it. */
  points: number[][];
}
/** The other stored fields of a point in a navigation graph. */
export interface NodeFields {
  band: number;
  id: number;
  radius: number;
  /** Positions in the graph, or 255 for none. */
  neighbors: number[];
  group: number;
  trigger: number;
}
export interface NativeIndex {
  source: string;
  issues: string[];
  textures: TextureInfo[];
  pictures: Asset[];
  audio: AudioInfo[];
  logic: Asset[];
  scenes: NativeScene[];
  /** Spawn lists by scene. A script's actor number is a position in one. */
  actors: CastActor[][];
  tables: Record<number, Record<number, [number, number[][]]>>;
  /** By model and animation, for each character of a cutscene. */
  motions: Record<number, Record<number, Motion>>;
  /** By model. */
  faces: Record<number, FaceModel>;
  /** By set. */
  attachments: Record<number, AttachedPart[]>;
  /** By model: the length of each of its animations. Null if it has none. */
  part_motions: Record<number, (number | null)[]>;
  level_faces: Record<string, number[]>;
  level_decals: Record<string, number[]>;
  pinned: Record<string, number[][]>;
  scene_alpha: Record<string, Record<number, number[]>>;
}
export type Catalog = ReturnType<typeof import("./catalog.ts").createCatalog>;
