import { transform } from "../../models/playback.ts";
import type {
  PosedGeometry,
  ProjectedVertex,
  RenderOptions,
  ViewerCamera,
} from "../viewerTypes.ts";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
  radiansPerDegree = Math.PI / 180;

function cameraView(cam: Pick<ViewerCamera, "yaw" | "pitch">) {
  const a = Math.cos(cam.yaw * radiansPerDegree),
    b = Math.sin(cam.yaw * radiansPerDegree),
    c = Math.cos(cam.pitch * radiansPerDegree),
    d = Math.sin(cam.pitch * radiansPerDegree);
  return [a, 0, b, 0, b * d, c, -a * d, 0, -b * c, d, a * c, 0];
}
function fitCamera(
  geo: Pick<PosedGeometry, "groups">,
  angles: Pick<ViewerCamera, "pitch" | "yaw">,
) {
  const a = cameraView(angles),
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { points, p } of geo.groups)
    for (const id of p.indices) {
      const v = points[id],
        r = transform(a, v[0], v[1], v[2]);
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], r[k]);
        hi[k] = Math.max(hi[k], r[k]);
      }
    }
  const [x, y, z] = lo.map((v, i) => (v + hi[i]) / 2);
  const center = [0, 1, 2].map((i) => a[i] * x + a[4 + i] * y + a[8 + i] * z);
  const extent = [
    Math.max(hi[0] - lo[0], 0.001),
    Math.max(hi[1] - lo[1], 0.001),
  ];
  // Use the same orbit pivot and conservative near plane in both projections.
  const delta = hi.map((v, i) => v - lo[i]);
  const radius = Math.max(0.001, Math.hypot(...delta) / 2);
  const distance = 2.7 * radius;
  const perspectiveExtent = [0.001, 0.001];
  for (const { points, p } of geo.groups)
    for (const id of p.indices) {
      const v = points[id],
        r = transform(a, v[0], v[1], v[2]),
        k = 2 / (1 - (r[2] - z) / distance);
      perspectiveExtent[0] = Math.max(
        perspectiveExtent[0],
        Math.abs(r[0] - x) * k,
      );
      perspectiveExtent[1] = Math.max(
        perspectiveExtent[1],
        Math.abs(r[1] - y) * k,
      );
    }
  return Object.assign(angles, {
    center,
    extent,
    radius,
    distance,
    perspectiveExtent,
    x: 0,
    y: 0,
    zoom: 1,
  }) satisfies ViewerCamera;
}

function cameraProjection(
  cam: ViewerCamera,
  w: number,
  h: number,
  opt: RenderOptions = {},
) {
  const perspective = !!opt.perspective;
  const [fx, fy] = perspective ? cam.perspectiveExtent : cam.extent;
  const [side, top, bottom] = opt.inset || [0, 0, 0];
  const scale =
    cam.zoom *
    Math.min(
      Math.max(1, w - 2 * side) / fx,
      Math.max(1, h - top - bottom) / fy,
    ) *
    (opt.margin || 0.86);
  const panWidth = opt.panWidth ?? w;
  const ox = 0.5 * w + panWidth * cam.x,
    oy = h * (0.5 + cam.y) + (top - bottom) * 0.5;
  const distance = perspective ? cam.distance : Infinity;
  const near = distance * 0.985;
  return {
    perspective,
    mat: cameraView(cam),
    origin: cam.center,
    scale,
    ox,
    oy,
    distance,
    near,
    w,
    h,
    panWidth,
    project(v: number[]): ProjectedVertex {
      const inv = perspective ? 1 / (1 - v[2] / distance) : 1,
        s = scale * inv;
      return [
        ox + v[0] * s,
        oy - v[1] * s,
        v[2] * s,
        v[3],
        v[4],
        v[5],
        v[6],
        v[7],
        inv,
        v,
      ];
    },
  };
}

export { cameraProjection, clamp, fitCamera, cameraView };
