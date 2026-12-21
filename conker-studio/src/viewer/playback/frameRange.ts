import { clamp } from "../rendering/cameraProjection.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerState } from "../state/viewerState.ts";

export function loopBounds() {
  return viewerState.loop && reviewState.loop
    ? reviewState.loop
    : [0, (viewerState.clip?.frames || 1) - 1];
}

export function clampFrame(frame: number, frames: number) {
  return Math.round(clamp(frame, 0, frames - 1));
}
export function nextFrame(delta: number) {
  const [first, last] = loopBounds();
  const next = viewerState.frame + delta;
  // Scrubbing can put the playhead on either side of the loop.
  if (viewerState.loop && (next < first || next > last))
    return delta < 0 ? last : first;
  return next;
}
export function markedRange(start: boolean, frames: number): [number, number] {
  const [first, last] = reviewState.loop || [0, frames - 1];
  const frame = viewerState.frame;
  return start
    ? [frame, Math.max(frame, last)]
    : [Math.min(frame, first), frame];
}
