import { bindChannels, sampleTrack, transform } from "../../models/playback.ts";
import { modelPartName } from "../catalog/modelLabels.ts";
import { padNumber } from "../ui/viewerControls.ts";
import type {
  AnimationClip,
  AnimationTrack,
  CameraProjection,
  SkeletonRow,
  ViewerModel,
} from "../viewerTypes.ts";

// Joint numbers match the exported Joint_NNN nodes. A material may span
// several joints, so only associate a part with the vertices it indexes.
function rigRows(model: ViewerModel, clip: AnimationClip | null) {
  const rows: SkeletonRow[] = model.joints.map(([parent], joint) => ({
    joint,
    depth: 0,
    parent,
    parts: [],
    children: [],
    paths: new Set(),
  }));
  for (const [i, path] of clip?.tracks || []) rows[i].paths.add(path);
  for (const part of model.parts) {
    const joints = new Set(
      part.indices.map((index) => part.vertices[index][8]),
    );
    for (const i of joints) rows[i]?.parts.push(part.index);
  }
  const roots: SkeletonRow[] = [],
    order: SkeletonRow[] = [];
  for (const row of rows) (rows[row.parent]?.children || roots).push(row);
  function visit(row: SkeletonRow, depth: number) {
    row.depth = depth;
    order.push(row);
    for (const child of row.children) visit(child, depth + 1);
  }
  for (const root of roots) visit(root, 0);
  return order;
}

function jointMatches(row: SkeletonRow, query: string, model: ViewerModel) {
  const text = query.trim().toLowerCase().replaceAll("_", " ");
  if (!text) return true;
  if (/^(?:(?:joint|bone)\s*|#)?\d+$/.test(text))
    return row.joint === Number(text.match(/\d+$/)![0]);
  if (/^part\s*\d+$/.test(text))
    return row.parts.includes(Number(text.match(/\d+$/)![0]) - 1);
  return [
    "joint " + padNumber(row.joint, 3),
    row.parent < 0 ? "root" : "parent " + row.parent,
    ...row.paths,
    ...row.parts.map((i) => modelPartName(model, model.parts[i])),
  ].some((field) => field.toLowerCase().includes(text));
}

// bones() returns skin matrices (world times inverse bind), not joint
// matrices. Put the bind pivot back before applying the viewport camera.
function projectRig(
  model: ViewerModel,
  skinMatrices: number[][],
  projection: Pick<CameraProjection, "mat" | "origin" | "near"> & {
    project: (point: number[]) => Array<number | number[]>;
  },
) {
  return model.joints.map(([, , pivot], i) => {
    const position = skinMatrices[i]
      ? transform(skinMatrices[i], ...pivot)
      : pivot;
    const viewPoint = transform(
      projection.mat,
      ...position.map(
        (coordinate, axis) => coordinate - projection.origin[axis],
      ),
    );
    return viewPoint[2] > projection.near
      ? null
      : (projection.project(viewPoint).slice(0, 2) as number[]);
  });
}

function localCurve(
  model: ViewerModel,
  clip: AnimationClip,
  jointIndex: number,
  path: AnimationTrack[1],
) {
  const track = clip.tracks.find(
    ([joint, channel]) => joint === jointIndex && channel === path,
  );
  const bind = bindChannels(model.joints[jointIndex])[path];
  const values = Array.from({ length: clip.frames }, (_, frame) =>
    track ? sampleTrack(track, frame / 30) : bind,
  );
  return { values, keyed: !!track };
}

// Fit all visible components to one scale. Avoid flattening small changes
// when a different component is far from zero and the user hides it.
function curveScale(values: number[][], axes: number[]) {
  let min = Infinity,
    max = -Infinity;
  for (const value of values)
    for (const axis of axes) {
      min = Math.min(min, value[axis]);
      max = Math.max(max, value[axis]);
    }
  const mid = (min + max) / 2;
  const radius =
    max === min ? Math.max(0.01, Math.abs(mid) / 10) : (max - min) * 0.55;
  return {
    ticks: [mid + radius, mid, mid - radius],
    y: (value: number) => 50 - (50 * (value - mid)) / radius,
  };
}

export { curveScale, projectRig, rigRows, jointMatches, localCurve };
