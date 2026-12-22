import { transformCurves, updateCurves } from "../animation/TransformCurves.ts";
import { clamp } from "../rendering/cameraProjection.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  escapeHtml,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import { isFilmstripOpen } from "./MotionFilmstrip.ts";
import { loopRangeIndicator } from "./PlaybackLoopDialog.ts";
import { displayMotion } from "./motionSearch.ts";

function timelineTicks(count: number, width = 480) {
  const slots = clamp(Math.floor(width / 42), 2, 14);
  const step =
    [
      1, 2, 5, 10, 15, 20, 25, 30, 50, 75, 100, 150, 200, 250, 500, 1000, 2000,
      5000,
    ].find((interval) => count / interval <= slots) || Math.ceil(count / slots);
  const labels = [1];
  for (let tick = step; tick < count; tick += step)
    if (tick - 1 > step * 0.55 && count - tick >= step * 0.7) labels.push(tick);
  if (count > 1) labels.push(count);
  return labels
    .map(
      (tick) =>
        `<span style="--at:${((tick - 1) / Math.max(1, count - 1)) * 100}%">${tick}</span>`,
    )
    .join("");
}
function playbackTimeline() {
  const model = viewerModel(),
    clip = viewerState.clip,
    i = clip?.n ?? -1;
  if (!model.rec.clips.length)
    return `<footer class="still">${viewerIcon("cube")} <strong>Static model</strong><span>No animation clips</span></footer>`;
  const count = clip?.frames ?? 1;
  const ticks = timelineTicks(count);
  return `<footer class="timeline" aria-label="Animation">
 <div class="transport">
 <div class="clipTools"><button class="clip" data-do="clips" aria-expanded="${!!isFilmstripOpen()}" title="Browse ${model.rec.clips.length} animations" aria-label="Browse animations, ${escapeHtml(displayMotion(model, i))}">${viewerIcon("film", 17)}<span>${escapeHtml(displayMotion(model, i))}</span>${viewerIcon(isFilmstripOpen() ? "up" : "down", 15)}</button>
 ${clip ? viewerButton("details:clip", "pen", "Edit animation details", "editClip") : ""}</div>
 <div class="playback">
 ${viewerButton("step:-1", "prev", "Previous frame") + viewerButton("play", viewerState.playing ? "pause" : "play", viewerState.playing ? "Pause" : "Play", "play") + viewerButton("step:1", "next", "Next frame")}
 </div>
 <div class="speed">${clip ? viewerButton("range", "mark", reviewState.loop ? "Loop frames " + (reviewState.loop[0] + 1) + " to " + (reviewState.loop[1] + 1) : "Set loop range", "rangeBtn", pressedAttribute(reviewState.loop && viewerState.loop)) : ""}${viewerButton("loop", "loop", "Loop playback", "", pressedAttribute(viewerState.loop))}
 <button data-do="speed" aria-label="Playback speed, ${viewerState.speed} times">${viewerState.speed}× ${viewerIcon("down", 14)}</button></div>
 </div>
 ${viewerState.page === "animation" ? transformCurves() : ""}
 <div class="trackRow">
 ${
   clip
     ? `<div class="ruler">${loopRangeIndicator()}<div class="ticks">${ticks}</div><input id="scrub" aria-label="Animation frame" type="range" min="1" max="${count}" value="${viewerState.frame + 1}"></div>
 <div class="frameBox"><input id="frame" type="number" aria-label="Frame number" value="${viewerState.frame + 1}" min="1" max="${count}"><span>/ ${count}</span></div>`
     : `<div class="bindNote">Bind pose<span>Choose a clip or press Play to start.</span></div>`
 }
 </div>
 </footer>`;
}

function updateRuler() {
  const element = $(".ticks");
  if (viewerState.clip && element)
    element.innerHTML = timelineTicks(
      viewerState.clip.frames,
      element.clientWidth,
    );
}

function updatePlaybackTime() {
  if (!viewerState.clip || !$("#scrub")) return;
  const displayFrame = viewerState.frame + 1;
  $("#scrub").value = String(displayFrame);
  $("#scrub").style.setProperty(
    "--percent",
    (viewerState.frame / Math.max(1, viewerState.clip.frames - 1)) * 100 + "%",
  );
  $("#scrub").setAttribute(
    "aria-valuetext",
    "Frame " + displayFrame + " of " + viewerState.clip.frames,
  );
  if (document.activeElement !== $("#frame"))
    $("#frame").value = String(displayFrame);
  if (viewerState.page === "animation") updateCurves();
}

export { playbackTimeline, updatePlaybackTime, updateRuler };
