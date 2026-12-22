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
const clean = (value: unknown, maxLength: number) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";
const clipReviewKey = (model: ModelRoutes, clipIndex: number) =>
  clipIndex >= 0 ? model.id + "/" + model.clips[clipIndex] : model.id;
const reviewSearchText = (key: string) => {
  const label = reviewState.labels.get(key);
  return label ? [label.name, label.tags, label.description].join(" ") : "";
};
function validateReviewNote(note: Record<string, unknown>) {
  if (!note || typeof note !== "object") return null;
  const info = {
    name: clean(note.name, 90),
    tags: clean(note.tags, 170),
    description: clean(note.description, 650),
    confirmed: note.confirmed === true,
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
