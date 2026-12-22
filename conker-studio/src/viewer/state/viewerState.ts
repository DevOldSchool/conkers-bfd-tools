import type {
  AnimationClip,
  MeshPart,
  ViewerCamera,
  ViewerModel,
} from "../viewerTypes.ts";

const scytheCharacterId = "01-0112-00",
  scythePropId = "09-0113-00";
const isBlade = (id: string, part: MeshPart) =>
  (id === scytheCharacterId || id === scythePropId) && part.texture === 1693;

const views = [
  ["gallery", "Gallery", "gallery"],
  ["studio", "Studio", "cube"],
  ["animation", "Animation", "film"],
  ["compare", "Compare", "compare"],
];
const launchOptions = new URLSearchParams(globalThis.location?.hash.slice(1));

const viewerState = {
  page: views.some(([view]) => launchOptions.get("view") === view)
    ? launchOptions.get("view")!
    : "studio",
  theme: launchOptions.get("theme") === "light" ? "light" : "dark",
  id: scytheCharacterId,
  model: null as ViewerModel | null,
  clip: null as AnimationClip | null,
  frame: 0,
  part: -1,
  cam: null as ViewerCamera | null,
  wholeCam: null as
    (ViewerCamera & { frame: number; clip: AnimationClip | null }) | null,
  hd: true,
  untextured: false,
  wire: false,
  alpha: "cutout",
  back: "auto",
  tool: "orbit",
  grid: true,
  gridAlpha: 25,
  perspective: !["ortho", "orthographic"].includes(
    launchOptions.get("viewmode") ?? "",
  ),
  bg: "studio",
  focus: false,
  hover: -1,
  sides: ["original", "hd"],
  layout: "side",
  wipe: 50,
  loop: true,
  speed: 1,
  playing: false,
  query: "",
  filter: "all",
  bank: "all",
  stars: new Set<string>(),
  scroll: 0,
  gScroll: 0,
};

// Asynchronous imports leave the viewer empty until the first model is ready.
function viewerModel() {
  if (!viewerState.model) throw Error("Select a model first");
  return viewerState.model;
}
function viewerCamera() {
  if (!viewerState.cam) throw Error("The camera is not ready");
  return viewerState.cam;
}
function viewerClip() {
  if (!viewerState.clip) throw Error("Select an animation first");
  return viewerState.clip;
}

const viewerRequests = { model: 0, clip: 0, thumbnail: 0, playback: 0 };
const galleryReturn = {
  selection: null as Pick<
    typeof viewerState,
    "id" | "part" | "cam" | "wholeCam"
  > | null,
};
export {
  viewerState,
  launchOptions,
  viewerModel,
  viewerClip,
  viewerRequests,
  scytheCharacterId,
  scythePropId,
  viewerCamera,
  galleryReturn,
  isBlade,
  views,
};
