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
  const [a, b] = reviewState.loop,
    n = Math.max(1, viewerState.clip.frames - 1);
  return `<span class="loopMark" title="Loop frames ${a + 1}–${b + 1}"><i style="left:${(100 * a) / n}%;right:${100 - (100 * b) / n}%"></i></span>`;
}
function showPlaybackLoopDialog() {
  if (!viewerState.clip) return;
  pausePlayback();
  const n = viewerState.clip.frames,
    [a, b] = reviewState.loop || [0, n - 1];
  openViewerDialog(
    "Loop range",
    `<form id="loopForm">
 <div class="assetRef"><span class="refIcon">${viewerIcon("film", 22)}</span><div><strong>${escapeHtml(clipName(viewerModel(), viewerState.clip.n))}</strong><small>Frame ${viewerState.frame + 1} of ${n} · 30 fps</small></div></div>
 <div class="loopFields">${[a, b].map((v, i) => `<div><label>${i ? "End frame" : "Start frame"}<input id="mark${i}" class="field" type="number" min="1" max="${n}" value="${v + 1}" required></label>${viewerButton("fromFrame:" + i, "", "Use current frame as " + (i ? "end" : "start"), "link", "", "Use current frame")}</div>`).join("")}</div>
 <div class="miniTrack"><span></span></div><p id="rangeText" class="supportingText" aria-live="polite"></p>
 <div class="formActions">${viewerButton("allFrames", "", "Loop full clip", "link", "", "Full clip") + viewerButton("close", "", "Cancel", "soft", "", "Cancel")}<button class="labeled primary" type="submit">Set range</button></div></form>`,
    "loopDialog",
  );
  updateLoopPreview();
}
function updateLoopPreview() {
  const a = +$("#mark0").value,
    b = +$("#mark1").value,
    n = viewerClip().frames;
  const valid = a >= 1 && b >= a && b <= n && [a, b].every(Number.isInteger);
  const bar = $(".miniTrack span");
  bar.hidden = !valid;
  bar.style.left = (100 * (a - 1)) / n + "%";
  bar.style.right = (100 * (n - b)) / n + "%";
  $("#rangeText").textContent = valid
    ? b - a + 1 + " frames · " + ((b - a + 1) / 30).toFixed(2) + " seconds"
    : a > b
      ? "End frame must be at or after the start."
      : "Use whole frames from 1 to " + n + ".";
}
function applyPlaybackLoop() {
  const a = +$("#mark0").value - 1,
    b = +$("#mark1").value - 1;
  if (a > b) {
    $("#mark1").setCustomValidity("Use an end frame at or after the start.");
    $("#mark1").reportValidity();
    return;
  }
  setPlaybackRange(a, b);
}

export {
  showPlaybackLoopDialog,
  updateLoopPreview,
  loopRangeIndicator,
  applyPlaybackLoop,
};
