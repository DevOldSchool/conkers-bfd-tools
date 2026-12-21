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
function rigRows(m: ViewerModel, clip: AnimationClip | null) {
  const rows: SkeletonRow[] = m.joints.map(([parent], i) => ({
    i,
    depth: 0,
    parent,
    parts: [],
    children: [],
    paths: new Set(),
  }));
  for (const [i, path] of clip?.tracks || []) rows[i].paths.add(path);
  for (const p of m.parts) {
    const joints = new Set(p.indices.map((n) => p.vertices[n][8]));
    for (const i of joints) rows[i]?.parts.push(p.index);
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

function jointMatches(row: SkeletonRow, query: string, m: ViewerModel) {
  const text = query.trim().toLowerCase().replaceAll("_", " ");
  if (!text) return true;
  if (/^(?:(?:joint|bone)\s*|#)?\d+$/.test(text))
    return row.i === Number(text.match(/\d+$/)![0]);
  if (/^part\s*\d+$/.test(text))
    return row.parts.includes(Number(text.match(/\d+$/)![0]) - 1);
  return [
    "joint " + padNumber(row.i, 3),
    row.parent < 0 ? "root" : "parent " + row.parent,
    ...row.paths,
    ...row.parts.map((i) => modelPartName(m, m.parts[i])),
  ].some((s) => s.toLowerCase().includes(text));
}

// bones() returns skin matrices (world times inverse bind), not joint
// matrices. Put the bind pivot back before applying the viewport camera.
function projectRig(
  m: ViewerModel,
  skel: number[][],
  projection: Pick<CameraProjection, "mat" | "origin" | "near"> & {
    project: (point: number[]) => Array<number | number[]>;
  },
) {
  return m.joints.map(([, , pivot], i) => {
    const p = skel[i] ? transform(skel[i], ...pivot) : pivot;
    const v = transform(
      projection.mat,
      ...p.map((x, k) => x - projection.origin[k]),
    );
    return v[2] > projection.near
      ? null
      : (projection.project(v).slice(0, 2) as number[]);
  });
}

function localCurve(
  m: ViewerModel,
  clip: AnimationClip,
  i: number,
  path: AnimationTrack[1],
) {
  const track = clip.tracks.find(
    ([joint, channel]) => joint === i && channel === path,
  );
  const bind = bindChannels(m.joints[i])[path];
  const values = Array.from({ length: clip.frames }, (_, f) =>
    track ? sampleTrack(track, f / 30) : bind,
  );
  return { values, keyed: !!track };
}

// Fit all visible components to one scale. Avoid flattening small changes
// when a different component is far from zero and the user hides it.
function curveScale(values: number[][], axes: number[]) {
  let lo = Infinity,
    hi = -Infinity;
  for (const v of values)
    for (const i of axes) {
      lo = Math.min(lo, v[i]);
      hi = Math.max(hi, v[i]);
    }
  const mid = (lo + hi) / 2;
  const radius =
    hi === lo ? Math.max(0.01, Math.abs(mid) / 10) : (hi - lo) * 0.55;
  return {
    ticks: [mid + radius, mid, mid - radius],
    y: (v: number) => 50 - (50 * (v - mid)) / radius,
  };
}

export { curveScale, projectRig, rigRows, jointMatches, localCurve };
