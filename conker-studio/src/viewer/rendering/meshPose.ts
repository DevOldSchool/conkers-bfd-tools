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

function partDrawOrder(model: ViewerModel, part: MeshPart) {
  if (isBlade(model.id, part)) return 5000;
  if (
    (model.id === scytheCharacterId || model.id === scythePropId) &&
    part.texture === 1701
  )
    return 4000;
  if (
    (model.id === scytheCharacterId || model.id === scythePropId) &&
    part.texture === 1483
  )
    return 3999;
  return part.n;
}
function computeMeshPose(
  model: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
  part = -1,
) {
  const skinMatrices = bones(model, clip, frame),
    groups: MeshGroup[] = [],
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const meshPart of model.parts) {
    if (part >= 0 && meshPart.index !== part) continue;
    const points = meshPart.vertices.map((vertex) => {
      const matrix = skinMatrices[vertex[8]],
        position = matrix
          ? transform(matrix, vertex[0], vertex[1], vertex[2])
          : vertex;
      return [
        position[0],
        position[1],
        position[2],
        vertex[3],
        vertex[4],
        vertex[5],
        vertex[6],
        vertex[7],
      ];
    });
    groups.push({ part: meshPart, points });
    for (const vertexIndex of meshPart.indices) {
      const point = points[vertexIndex];
      for (let j = 0; j < 3; j++) {
        min[j] = Math.min(min[j], point[j]);
        max[j] = Math.max(max[j], point[j]);
      }
    }
  }
  return {
    groups,
    skinMatrices,
    min,
    max,
    center: min.map((x, i) => (x + max[i]) / 2),
    span: min.map((x, i) => max[i] - x),
  };
}

export { computeMeshPose, partDrawOrder };
