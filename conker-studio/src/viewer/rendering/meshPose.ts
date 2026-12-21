import { bones, transform } from "../../models/playback.ts";
import {
  isBlade,
  scytheCharacterId,
  scythePropId,
} from "../state/viewerState.ts";
import type {
  AnimationClip,
  MeshGroup,
  MeshPart,
  ViewerModel,
} from "../viewerTypes.ts";

function partDrawOrder(m: ViewerModel, p: MeshPart) {
  if (isBlade(m.id, p)) return 5000;
  if (
    (m.id === scytheCharacterId || m.id === scythePropId) &&
    p.texture === 1701
  )
    return 4000;
  if (
    (m.id === scytheCharacterId || m.id === scythePropId) &&
    p.texture === 1483
  )
    return 3999;
  return p.n;
}
function computeMeshPose(
  m: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
  part = -1,
) {
  const skel = bones(m, clip, frame),
    groups: MeshGroup[] = [],
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts) {
    if (part >= 0 && p.index !== part) continue;
    const points = p.vertices.map((v) => {
      const a = skel[v[8]],
        coord = a ? transform(a, v[0], v[1], v[2]) : v;
      return [coord[0], coord[1], coord[2], v[3], v[4], v[5], v[6], v[7]];
    });
    groups.push({ p, points });
    for (const idx of p.indices) {
      const v = points[idx];
      for (let j = 0; j < 3; j++) {
        lo[j] = Math.min(lo[j], v[j]);
        hi[j] = Math.max(hi[j], v[j]);
      }
    }
  }
  return {
    groups,
    skel,
    lo,
    hi,
    center: lo.map((x, i) => (x + hi[i]) / 2),
    span: lo.map((x, i) => hi[i] - x),
  };
}

export { computeMeshPose, partDrawOrder };
