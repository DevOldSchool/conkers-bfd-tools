import type {
  ModelRoutes,
  ReviewNote,
  SavedViewerView,
  TexturePreview,
} from "../viewerTypes.ts";

// Local review data is deliberately separate from models, texture files and playback state.
const reviewState = {
  tab: "display",
  drawer: false,
  search: "",
  onlyStars: false,
  loop: null as number[] | null,
  scroll: 0,
  hidden: new Set<number>(),
  marked: new Set<number>(),
  vis: "all",
  findPart: "",
  tex: 0,
  layer: "hd",
  uv: false,
  channel: "color",
  zoom: 1,
  preview: null as TexturePreview | null,
  coverage: "all",
  labels: new Map<string, ReviewNote>(),
  fav: new Set<string>(),
  saved: [] as SavedViewerView[],
  disk: true,
};
const storeKey = "offline-viewer/review-v2";
const reviewId = /^\d\d-\d{4}-\d\d(?:\/[\w.\- ]{1,180})?$/;
const isId = (id: unknown) =>
  typeof id === "string" && /^\d\d-\d{4}-\d\d$/.test(id);
const clean = (v: unknown, n: number) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
const clipReviewKey = (m: ModelRoutes, n: number) =>
  n >= 0 ? m.id + "/" + m.clips[n] : m.id;
const reviewSearchText = (k: string) => {
  const l = reviewState.labels.get(k);
  return l ? [l.name, l.tags, l.description].join(" ") : "";
};
function validateReviewNote(x: Record<string, unknown>) {
  if (!x || typeof x !== "object") return null;
  const info = {
    name: clean(x.name, 90),
    tags: clean(x.tags, 170),
    description: clean(x.description, 650),
    confirmed: x.confirmed === true,
  };
  return info.name || info.tags || info.description ? info : null;
}

export {
  reviewState,
  reviewSearchText,
  clipReviewKey,
  clean,
  storeKey,
  reviewId,
  validateReviewNote,
  isId,
};
