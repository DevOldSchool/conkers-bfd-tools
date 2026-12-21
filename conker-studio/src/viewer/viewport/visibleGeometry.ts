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
  m: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
  part: number,
  tools: Pick<typeof reviewState, "marked" | "hidden" | "vis">,
  page: string,
) {
  let g = computeMeshPose(m, clip, frame, part);
  // Hold the handle's local axes while following the posed blade.
  if (
    m.id === scytheCharacterId &&
    part >= 0 &&
    [1693, 1701, 1483].includes(m.parts[part].texture) &&
    clip
  ) {
    const a = bones(m, clip, frame)[31];
    if (a) {
      const b = [];
      for (let i = 0; i < 3; i++) {
        const norm = Math.hypot(a[i], a[4 + i], a[8 + i]) || 1;
        b.push(a[i] / norm, a[4 + i] / norm, a[8 + i] / norm, 0);
      }
      for (const { points } of g.groups)
        for (const v of points) {
          const r = transform(b, v[0] - a[3], v[1] - a[7], v[2] - a[11]);
          v[0] = r[0];
          v[1] = r[1];
          v[2] = r[2];
        }
      g.center = [0, 0, 0];
    }
  }
  return filteredGeometry(g, tools, part, page);
}

function filteredGeometry(
  g: PosedGeometry,
  tools: Pick<typeof reviewState, "marked" | "hidden" | "vis">,
  part: number,
  page: string,
) {
  if (page === "gallery" || part >= 0) return g;
  const { vis, marked, hidden } = tools;
  const isolate = vis === "isolate" && marked.size;
  const visible = g.groups.filter(
    ({ p }) => !hidden.has(p.index) && (!isolate || marked.has(p.index)),
  );
  if (visible.length) g.groups = visible;
  if (vis === "ghost" && marked.size)
    for (const item of g.groups) item.ghost = !marked.has(item.p.index);
  return g;
}

export { currentGeometry, geometryOf, isWeapon };
