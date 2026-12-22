import type { ReviewNote } from "../viewerTypes.ts";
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

// Keep the in-memory state when another window has not saved anything yet.
function loadLocalReviews() {
  try {
    const raw = localStorage.getItem(storeKey);
    if (raw == null) return;
    const saved = JSON.parse(raw);
    if (!saved || saved.version !== 2) return;
    if (Array.isArray(saved.labels)) {
      const labels = new Map<string, ReviewNote>();
      for (const item of saved.labels) {
        if (
          !Array.isArray(item) ||
          typeof item[0] !== "string" ||
          !reviewId.test(item[0])
        )
          continue;
        const info = validateReviewNote(item[1]);
        if (info) labels.set(item[0], info);
      }

      reviewState.labels = labels;
    }

    if (Array.isArray(saved.fav))
      reviewState.fav = new Set(
        saved.fav.filter(
          (value: unknown) => typeof value === "string" && reviewId.test(value),
        ),
      );
    if (Array.isArray(saved.stars))
      viewerState.stars = new Set(saved.stars.filter(isId));
    if (Array.isArray(saved.views))
      reviewState.saved = saved.views.filter(isValidSavedView).slice(0, 200);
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
// Every window keeps its own copy of the reviews but shares one storage entry.
// Failed writes stay in memory only, so re-reading then would lose them.
function refreshLocalReviews() {
  if (reviewState.disk) {
    loadLocalReviews();
  }
}
// Apply one change to the latest stored reviews. Saving this window's copy
// directly would erase whatever another window has saved since it was read.
function updateLocalReviews(change: () => void) {
  refreshLocalReviews();
  change();
  saveLocalReviews();
}
const reviewStorageHint = () =>
  reviewState.disk
    ? "Saved in this app. Source files stay unchanged."
    : "Storage is unavailable. Changes last until you close this tab.";

export {
  loadLocalReviews,
  refreshLocalReviews,
  updateLocalReviews,
  reviewStorageHint,
};
