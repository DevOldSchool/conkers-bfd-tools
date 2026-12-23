export type AnimationTrack = [
  number,
  "rotation" | "translation" | "scale",
  number[],
  number[][],
];
export type SkeletonJoint = [number, number[], number[]];
export interface AnimationClip {
  n: number;
  frames: number;
  tracks: AnimationTrack[];
}
export interface ViewerImage {
  w: number;
  h: number;
  data: Uint8ClampedArray<ArrayBuffer>;
  src?: string;
  flip?: boolean;
}
export interface ViewerTexture extends ViewerImage {
  src: string;
}
export interface TexturePreview extends ViewerImage {
  id: string;
  name: string;
  demo: boolean;
  part: number;
}
export interface MeshPart {
  image: string;
  index: number;
  n: number;
  texture: number;
  vertices: number[][];
  indices: number[];
  wrap: number[];
  cullBack?: boolean | string;
  original?: ViewerImage | null;
  hd?: ViewerImage | null;
}
export type ModelCatalogItem = import("../studio/types").Item & {
  galleryId?: string;
  visualId?: string;
  formerName?: string;
};
export interface ModelRoutes {
  id: string;
  clips: string[];
}
export interface ViewerModel extends ModelRoutes {
  rec: ModelCatalogItem;
  parts: MeshPart[];
  order: MeshPart[];
  joints: SkeletonJoint[];
  animations: Map<number, Promise<AnimationClip>>;
  layerVersion?: number;
  hdReady?: Promise<void> | null;
  originalReady: Promise<void>;
  missing: number;
  hdCount: number;
  imageCount: number;
  tris: number;
  shared?: { bind: number[][] };
}
export interface MeshGroup {
  part: MeshPart;
  points: number[][];
  ghost?: boolean;
}
export type PosedGeometry = ReturnType<
  typeof import("./rendering/meshPose.ts").computeMeshPose
>;
export interface ViewerCamera {
  yaw: number;
  pitch: number;
  center: number[];
  extent: number[];
  perspectiveExtent: number[];
  radius: number;
  distance: number;
  x: number;
  y: number;
  zoom: number;
}
export type ViewerCatalog = import("../studio/types").Data & {
  items: Record<string, ModelCatalogItem>;
  png: Record<string, boolean>;
  hdFiles?: Record<string, string>;
  modelCulling?: Record<string, string>;
  selected: Record<string, string>;
  imageHashes: Record<string, string[]>;
  source: string;
  benchmark: boolean;
  fresh: boolean;
  started: number;
  index: Record<string, string[]>;
};
export interface RenderOptions {
  margin?: number;
  inset?: number[];
  panWidth?: number;
  perspective?: boolean;
  proj?: CameraProjection;
  preview?: TexturePreview;
  project?: Map<string, ViewerImage>;
  hd?: boolean;
  alpha?: string;
  back?: string;
  untextured?: boolean;
  hover?: number;
  wire?: boolean;
}
export type CameraProjection = ReturnType<
  typeof import("./rendering/cameraProjection.ts").cameraProjection
>;
export interface SkeletonRow {
  joint: number;
  depth: number;
  parent: number;
  parts: number[];
  children: SkeletonRow[];
  paths: Set<AnimationTrack[1]>;
}
export type MotionRoute = NonNullable<
  ReturnType<typeof import("./animation/sharedMotionIndex.ts").parseClipSource>
> & {
  model: ModelRoutes;
  clipIndex: number;
  key: string;
};
export interface MotionCharacter {
  id: string;
  routes: MotionRoute[];
  preview: boolean;
  table: number | null;
}
export interface SharedMotion {
  file: string;
  characters: MotionCharacter[];
  playable: number;
  archive?: string;
  pair?: string;
}
export type SharedMotionRows = {
  group: SharedMotion;
  aliases: { route: MotionRoute; table: number | null; text: string }[];
}[];
export type ReviewNote = NonNullable<
  ReturnType<typeof import("./reviews/reviewState.ts").validateReviewNote>
>;
export type SavedViewerView = Pick<
  typeof import("./state/viewerState.ts").viewerState,
  | "id"
  | "part"
  | "page"
  | "frame"
  | "grid"
  | "gridAlpha"
  | "perspective"
  | "bg"
  | "hd"
  | "untextured"
  | "wire"
  | "alpha"
  | "back"
  | "sides"
  | "layout"
  | "wipe"
  | "loop"
  | "speed"
> & {
  name: string;
  cam: ViewerCamera;
  clip: string | null;
  inspection?: ReturnType<
    typeof import("./animation/animationInspection.ts").inspectionSnapshot
  >;
  hidden: number[];
  marked: number[];
  vis: string;
  range: number[] | null;
  tab: string;
  tex: number;
  layer: string;
  uv: boolean;
  channel: string;
};
export interface ViewerCanvas extends HTMLCanvasElement {
  pick?: (x: number, y: number) => number;
  /**
   * The textured surface at a position in CSS pixels. `isClear` can override
   * whether a texel is see-through.
   */
  surfaceAt?: (
    x: number,
    y: number,
    isClear: (image: string, u: number, v: number) => boolean | undefined,
  ) => import("./viewport/surfacePoint.ts").SurfacePoint | null;
  _buf?: {
    w: number;
    h: number;
    depth: Float32Array;
    ids: Uint16Array;
    frame: ImageData;
  };
}
export interface NativeViewer {
  webgl2: boolean;
  read: (key: string) => Promise<ArrayBuffer>;
  save: (data: string) => Promise<unknown>;
  report: (data: unknown) => Promise<number>;
  catalog: (change: boolean) => Promise<ViewerCatalog | null>;
  glb: typeof import("../models/export").glb;
  pngZip: typeof import("../models/export").pngZip;
  saveExport: (name: string, data: Uint8Array) => Promise<boolean>;
  draw: (
    canvas: HTMLCanvasElement,
    pose: PosedGeometry,
    options: RenderOptions & { proj: CameraProjection },
  ) => ViewerCanvas;
  timerAvailable: () => boolean | undefined;
}
declare global {
  interface Window {
    nativeViewer: NativeViewer;
    modelDesk: ReturnType<typeof import("./modelDesk.ts").createModelDesk>;
    suiteReady?: Promise<void>;
  }
}
export type ProjectedVertex = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number[],
];
export interface PanelAxis {
  element: HTMLElement;
  target: HTMLElement;
  host: HTMLElement;
  axis: string;
  dir: number;
  key: string;
  value: number;
  min: number;
  max: number;
  extra?: HTMLElement;
  openMin?: number;
}
export interface PanelDrag {
  key: string;
  other: number;
  grip: HTMLElement;
  item: PanelAxis;
  old: Record<string, number>;
  start: number;
  startSize: number;
  next: number;
  pointer: number;
  moved: boolean;
}
export interface CameraDrag {
  id: number;
  canvas: ViewerCanvas;
  captor: Element;
  axis?: string | null;
  axes?: Element | null;
  kind: string;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  old: ViewerCamera;
  moved: boolean;
  button?: number;
  selectable?: boolean;
}
export interface MotionThumbnail extends HTMLElement {
  _paint?: ((frame: number) => void) | null;
  _frame: number;
  _clip: AnimationClip | null;
  _visible: boolean;
  _pending: boolean;
}
