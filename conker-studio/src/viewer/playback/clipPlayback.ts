import { loadAnimationClip } from "../rendering/modelLoader.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import {
  viewerModel,
  viewerRequests,
  viewerState,
} from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce, showNotice } from "../ui/ViewerNotice.ts";
import { $ } from "../ui/viewerControls.ts";
import { makeCamera } from "../viewport/CameraControls.ts";
import { currentGeometry } from "../viewport/visibleGeometry.ts";
import { updatePlaybackTime } from "./PlaybackTimeline.ts";
import { loopBounds } from "./frameRange.ts";
import { clipName } from "./motionSearch.ts";

function pausePlayback() {
  window.studio?.stopCues?.();
  viewerState.playing = false;
  viewerRequests.playback++;
  const element = $(".play");
  if (element) {
    element.innerHTML = viewerIcon("play");
    element.setAttribute("aria-label", "Play");
    element.title = "Play";
  }
  scheduleViewportRender();
}

async function selectAnimationClip(clipIndex: number) {
  const model = viewerModel(),
    token = ++viewerRequests.clip;
  pausePlayback();
  const fromCanvas = document.activeElement?.matches("canvas");
  try {
    const clip = await loadAnimationClip(model, clipIndex);
    if (token !== viewerRequests.clip || model !== viewerState.model)
      return false;
    const sameMotion =
      viewerState.page === "animation" &&
      clip &&
      viewerState.clip &&
      model.rec.clips[clipIndex] === model.rec.clips[viewerState.clip.n];
    viewerState.clip = clip;
    if (!sameMotion) {
      viewerState.frame = 0;
      reviewState.loop = null;
    }
    if (viewerState.page !== "animation")
      viewerState.cam = makeCamera(model, currentGeometry(), viewerState.part);
    viewerState.wholeCam = null;
    renderViewerLayout();
    if (fromCanvas) $("canvas")?.focus({ preventScroll: true });
    announce(clipName(model, clipIndex) + " selected");
    return true;
  } catch {
    showNotice("This clip could not be read. Try another clip.");
    return false;
  }
}
async function playAnimation() {
  window.studio?.claimAudio?.();
  if (viewerState.playing) {
    pausePlayback();
    return;
  }
  if (!viewerModel().rec.clips.length) {
    showNotice("This model has no animation clips.");
    return;
  }
  if (!viewerState.clip && !(await selectAnimationClip(0))) return;
  const [first, last] = loopBounds();
  if (viewerState.frame >= last || viewerState.frame < first)
    viewerState.frame = first;
  updatePlaybackTime();
  scheduleViewportRender();
  viewerState.playing = true;
  window.studio?.advanceCues?.(
    viewerState.frame,
    viewerState.frame,
    viewerState.speed,
  );
  const element = $(".play");
  if (element) {
    element.innerHTML = viewerIcon("pause");
    element.setAttribute("aria-label", "Pause");
    element.title = "Pause";
  }
  const token = ++viewerRequests.playback;
  let previous = performance.now(),
    pendingFrames = 0;
  const advance = (now: number) => {
    if (!viewerState.playing || viewerRequests.playback !== token) return;
    pendingFrames += Math.min(180, now - previous) * 0.03 * viewerState.speed;
    previous = now;
    const steps = Math.floor(pendingFrames);
    pendingFrames -= steps;
    if (steps > 0) {
      const from = viewerState.frame;
      viewerState.frame += steps;
      const [start, end] = loopBounds();
      if (viewerState.frame > end) {
        if (viewerState.loop)
          viewerState.frame =
            start + ((viewerState.frame - start) % (end - start + 1));
        else {
          viewerState.frame = end;
          pausePlayback();
        }
      }
      if (viewerState.playing)
        window.studio?.advanceCues?.(
          viewerState.frame < from ? start : from + 0.00001,
          viewerState.frame,
          viewerState.speed,
        );
      updatePlaybackTime();
      scheduleViewportRender();
    }
    if (viewerState.playing) requestAnimationFrame(advance);
  };
  requestAnimationFrame(advance);
}

export { pausePlayback, selectAnimationClip, playAnimation };
