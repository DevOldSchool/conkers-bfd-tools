import { sharedLibraries } from "../animation/sharedMotionIndex.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerState } from "../state/viewerState.ts";
import { isValidSavedView } from "./SavedViewsDialog.ts";
import {
  isId,
  reviewId,
  reviewState,
  storeKey,
  validateReviewNote,
} from "./reviewState.ts";

function loadLocalReviews() {
  try {
    const raw = localStorage.getItem(storeKey);
    if (raw == null) return;
    const d = JSON.parse(raw);
    if (!d || d.version !== 2) return;
    if (Array.isArray(d.labels))
      for (const item of d.labels) {
        if (
          !Array.isArray(item) ||
          typeof item[0] !== "string" ||
          !reviewId.test(item[0])
        )
          continue;
        const info = validateReviewNote(item[1]);
        if (info) reviewState.labels.set(item[0], info);
      }
    if (Array.isArray(d.fav))
      reviewState.fav = new Set(
        d.fav.filter((v: unknown) => typeof v === "string" && reviewId.test(v)),
      );
    if (Array.isArray(d.stars))
      viewerState.stars = new Set(d.stars.filter(isId));
    if (Array.isArray(d.views))
      reviewState.saved = d.views.filter(isValidSavedView).slice(0, 200);
  } catch {
    reviewState.disk = false;
  }
}
function saveLocalReviews() {
  const shared = sharedLibraries.get(modelCatalog);
  if (shared) shared.rows = null;
  try {
    localStorage.setItem(
      storeKey,
      JSON.stringify({
        version: 2,
        labels: [...reviewState.labels],
        stars: [...viewerState.stars],
        fav: [...reviewState.fav],
        views: reviewState.saved,
      }),
    );
    reviewState.disk = true;
  } catch {
    reviewState.disk = false;
  }
}
const reviewStorageHint = () =>
  reviewState.disk
    ? "Saved in this app. Source files stay unchanged."
    : "Storage is unavailable. Changes last until you close this tab.";

export { loadLocalReviews, saveLocalReviews, reviewStorageHint };
