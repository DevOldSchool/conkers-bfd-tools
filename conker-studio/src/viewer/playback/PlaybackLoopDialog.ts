import { openViewerDialog } from "../dialogs/ViewerDialog.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { $, escapeHtml, viewerButton } from "../ui/viewerControls.ts";
import { pausePlayback } from "./clipPlayback.ts";
import { setPlaybackRange } from "./frameNavigation.ts";
import { clipName } from "./motionSearch.ts";

function loopRangeIndicator() {
  if (!reviewState.loop || !viewerState.loop || !viewerState.clip) return "";
  const [start, end] = reviewState.loop,
    lastFrame = Math.max(1, viewerState.clip.frames - 1);
  return `<span class="loopMark" title="Loop frames ${start + 1}–${end + 1}"><i style="left:${(100 * start) / lastFrame}%;right:${100 - (100 * end) / lastFrame}%"></i></span>`;
}
function showPlaybackLoopDialog() {
  if (!viewerState.clip) return;
  pausePlayback();
  const frameCount = viewerState.clip.frames,
    [start, end] = reviewState.loop || [0, frameCount - 1];
  openViewerDialog(
    "Loop range",
    `<form id="loopForm">
 <div class="assetRef"><span class="refIcon">${viewerIcon("film", 22)}</span><div><strong>${escapeHtml(clipName(viewerModel(), viewerState.clip.n))}</strong><small>Frame ${viewerState.frame + 1} of ${frameCount} · 30 fps</small></div></div>
 <div class="loopFields">${[start, end].map((frame, i) => `<div><label>${i ? "End frame" : "Start frame"}<input id="mark${i}" class="field" type="number" min="1" max="${frameCount}" value="${frame + 1}" required></label>${viewerButton("fromFrame:" + i, "", "Use current frame as " + (i ? "end" : "start"), "link", "", "Use current frame")}</div>`).join("")}</div>
 <div class="miniTrack"><span></span></div><p id="rangeText" class="supportingText" aria-live="polite"></p>
 <div class="formActions">${viewerButton("allFrames", "", "Loop full clip", "link", "", "Full clip") + viewerButton("close", "", "Cancel", "soft", "", "Cancel")}<button class="labeled primary" type="submit">Set range</button></div></form>`,
    "loopDialog",
  );
  updateLoopPreview();
}
function updateLoopPreview() {
  const start = +$("#mark0").value,
    end = +$("#mark1").value,
    frameCount = viewerClip().frames;
  const valid =
    start >= 1 &&
    end >= start &&
    end <= frameCount &&
    [start, end].every(Number.isInteger);
  const bar = $(".miniTrack span");
  bar.hidden = !valid;
  bar.style.left = (100 * (start - 1)) / frameCount + "%";
  bar.style.right = (100 * (frameCount - end)) / frameCount + "%";
  $("#rangeText").textContent = valid
    ? end -
      start +
      1 +
      " frames · " +
      ((end - start + 1) / 30).toFixed(2) +
      " seconds"
    : start > end
      ? "End frame must be at or after the start."
      : "Use whole frames from 1 to " + frameCount + ".";
}
function applyPlaybackLoop() {
  const start = +$("#mark0").value - 1,
    end = +$("#mark1").value - 1;
  if (start > end) {
    $("#mark1").setCustomValidity("Use an end frame at or after the start.");
    $("#mark1").reportValidity();
    return;
  }
  setPlaybackRange(start, end);
}

export {
  showPlaybackLoopDialog,
  updateLoopPreview,
  loopRangeIndicator,
  applyPlaybackLoop,
};
