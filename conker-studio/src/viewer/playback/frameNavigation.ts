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
async function stepFrame(step: number) {
  if (!viewerModel().rec.clips.length) return;
  if (!viewerState.clip && !(await selectAnimationClip(0))) return;
  seekFrame(nextFrame(step));
}
function markLoopBoundary(start: boolean) {
  if (!viewerState.clip) return;
  setPlaybackRange(...markedRange(start, viewerState.clip.frames));
}

function setPlaybackRange(start: number, end: number) {
  pausePlayback();
  viewerState.loop = true;
  reviewState.loop =
    start === 0 && end === viewerClip().frames - 1 ? null : [start, end];
  if (viewerState.frame < start || viewerState.frame > end)
    viewerState.frame = start;
  closeViewerDialog();
  renderViewerLayout();
  const notify =
    viewerState.page === "animation" && !viewerState.focus
      ? announce
      : showNotice;
  notify(
    reviewState.loop
      ? "Looping frames " + (start + 1) + "–" + (end + 1)
      : "Looping the full clip.",
  );
}

export { seekFrame, stepFrame, markLoopBoundary, setPlaybackRange };
