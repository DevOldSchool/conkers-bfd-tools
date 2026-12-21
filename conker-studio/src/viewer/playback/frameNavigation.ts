import { closeViewerDialog } from "../dialogs/ViewerDialog.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { announce, showNotice } from "../ui/ViewerNotice.ts";
import { updatePlaybackTime } from "./PlaybackTimeline.ts";
import { pausePlayback, selectAnimationClip } from "./clipPlayback.ts";
import { clampFrame, markedRange, nextFrame } from "./frameRange.ts";

function seekFrame(frame: number) {
  pausePlayback();
  if (!viewerState.clip) return;
  viewerState.frame = clampFrame(frame, viewerState.clip.frames);
  updatePlaybackTime();
  scheduleViewportRender();
  announce(
    "Frame " + (1 + viewerState.frame) + " of " + viewerState.clip.frames,
  );
}
async function stepFrame(n: number) {
  if (!viewerModel().rec.clips.length) return;
  if (!viewerState.clip && !(await selectAnimationClip(0))) return;
  seekFrame(nextFrame(n));
}
function markLoopBoundary(start: boolean) {
  if (!viewerState.clip) return;
  setPlaybackRange(...markedRange(start, viewerState.clip.frames));
}

function setPlaybackRange(a: number, b: number) {
  pausePlayback();
  viewerState.loop = true;
  reviewState.loop = a === 0 && b === viewerClip().frames - 1 ? null : [a, b];
  if (viewerState.frame < a || viewerState.frame > b) viewerState.frame = a;
  closeViewerDialog();
  renderViewerLayout();
  const notify =
    viewerState.page === "animation" && !viewerState.focus
      ? announce
      : showNotice;
  notify(
    reviewState.loop
      ? "Looping frames " + (a + 1) + "–" + (b + 1)
      : "Looping the full clip.",
  );
}

export { seekFrame, stepFrame, markLoopBoundary, setPlaybackRange };
