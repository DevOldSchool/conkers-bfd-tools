import { bones, transform } from "../../models/playback.ts";
import { computeMeshPose } from "../rendering/meshPose.ts";
import { reviewState } from "../reviews/reviewState.ts";
import {
  scytheCharacterId,
  scythePropId,
  viewerModel,
  viewerState,
} from "../state/viewerState.ts";
import type {
  AnimationClip,
  PosedGeometry,
  ViewerModel,
} from "../viewerTypes.ts";

function isWeapon() {
  return (
    viewerState.part >= 0 &&
    (viewerState.id === scytheCharacterId || viewerState.id === scythePropId) &&
    [1693, 1701, 1483].includes(viewerModel().parts[viewerState.part].texture)
  );
}
function currentGeometry() {
  return geometryOf(
    viewerModel(),
    viewerState.clip,
    viewerState.frame,
    viewerState.part,
    reviewState,
    viewerState.page,
  );
}
function geometryOf(
  model: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
  part: number,
  tools: Pick<typeof reviewState, "marked" | "hidden" | "vis">,
  page: string,
) {
  let pose = computeMeshPose(model, clip, frame, part);
  // Hold the handle's local axes while following the posed blade.
  if (
    model.id === scytheCharacterId &&
    part >= 0 &&
    [1693, 1701, 1483].includes(model.parts[part].texture) &&
    clip
  ) {
    const eyeMatrix = bones(model, clip, frame)[31];
    if (eyeMatrix) {
      const inverse = [];
      for (let i = 0; i < 3; i++) {
        const norm =
          Math.hypot(eyeMatrix[i], eyeMatrix[4 + i], eyeMatrix[8 + i]) || 1;
        inverse.push(
          eyeMatrix[i] / norm,
          eyeMatrix[4 + i] / norm,
          eyeMatrix[8 + i] / norm,
          0,
        );
      }
      for (const { points } of pose.groups)
        for (const point of points) {
          const local = transform(
            inverse,
            point[0] - eyeMatrix[3],
            point[1] - eyeMatrix[7],
            point[2] - eyeMatrix[11],
          );
          point[0] = local[0];
          point[1] = local[1];
          point[2] = local[2];
        }
      pose.center = [0, 0, 0];
    }
  }
  return filteredGeometry(pose, tools, part, page);
}

function filteredGeometry(
  pose: PosedGeometry,
  tools: Pick<typeof reviewState, "marked" | "hidden" | "vis">,
  part: number,
  page: string,
) {
  if (page === "gallery" || part >= 0) return pose;
  const { vis: visibility, marked, hidden } = tools;
  const isolate = visibility === "isolate" && marked.size;
  const visible = pose.groups.filter(
    ({ part }) =>
      !hidden.has(part.index) && (!isolate || marked.has(part.index)),
  );
  if (visible.length) pose.groups = visible;
  if (visibility === "ghost" && marked.size)
    for (const item of pose.groups) item.ghost = !marked.has(item.part.index);
  return pose;
}

export { currentGeometry, geometryOf, isWeapon };
