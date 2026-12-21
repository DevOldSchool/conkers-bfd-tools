import { transform } from "../../models/playback.ts";
import type {
  CameraProjection,
  PosedGeometry,
  ProjectedVertex,
  RenderOptions,
  ViewerCamera,
  ViewerCanvas,
} from "../viewerTypes.ts";
import { cameraProjection } from "./cameraProjection.ts";

function wrap(v: number, mode: number) {
  if (mode === 10497) return v - Math.floor(v);
  if (mode === 33648) return Math.abs(v - 2 * Math.round(v / 2));
  return Math.max(0, Math.min(1, v));
}
// Padding affects the fitted camera only. The actual framebuffer occupies the full view.

function intersectNear(a: number[], b: number[], near: number) {
  const t = (near - a[2]) / (b[2] - a[2]);
  return a.map((n, i) => n + (b[i] - n) * t);
}
function clipNear(points: number[][], proj: CameraProjection) {
  const next = [];
  let a = points[points.length - 1];
  for (const b of points) {
    if (a[2] <= proj.near !== b[2] <= proj.near)
      next.push(proj.project(intersectNear(a, b, proj.near)));
    if (b[2] <= proj.near) next.push(proj.project(b));
    a = b;
  }
  return next;
}
function drawSoftwareMesh(
  canvas: ViewerCanvas,
  geo: PosedGeometry,
  cam: ViewerCamera,
  opt: RenderOptions = {},
) {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width,
    h = canvas.height;
  if (!w || !h) return;
  let buf = canvas._buf;
  if (!buf || buf.w !== w || buf.h !== h)
    canvas._buf = buf = {
      w,
      h,
      depth: new Float32Array(w * h),
      ids: new Uint16Array(w * h),
      frame: ctx.createImageData(w, h),
    };
  let { depth, ids, frame } = buf;
  depth.fill(-Infinity);
  ids.fill(0);
  const data = frame.data;
  data.fill(0);
  const proj = opt.proj || cameraProjection(cam, w, h, opt),
    { mat, perspective } = proj;
  const [cx, cy, cz] = cam.center,
    density = w / (canvas.clientWidth || w);
  for (const { p, points, ghost } of geo.groups) {
    const camera = points.map((v) => {
      const t = transform(mat, v[0] - cx, v[1] - cy, v[2] - cz);
      return [...t, v[3], v[4], v[5], v[6], v[7]];
    });
    const pts = camera.map((t) => (t[2] > proj.near ? null : proj.project(t)));
    const tex =
        opt.preview?.part === p.index
          ? opt.preview
          : opt.project?.get(p.image) || (opt.hd && p.hd) || p.original,
      px = tex?.data,
      tw = tex?.w,
      th = tex?.h;
    const ind = p.indices;
    const auto = (opt.back ?? "auto") === "auto";
    for (let k = 0; k < ind.length; k += 3) {
      const v = pts[ind[k]],
        v1 = pts[ind[k + 1]],
        v2 = pts[ind[k + 2]];
      const hide =
        opt.back === "hide" ||
        (auto &&
          (p.cullBack === true ||
            (typeof p.cullBack === "string" && p.cullBack[k / 3] === "B")));
      if (v && v1 && v2) raster(v, v1, v2, hide);
      else if (v || v1 || v2) {
        const poly = clipNear(
          [camera[ind[k]], camera[ind[k + 1]], camera[ind[k + 2]]],
          proj,
        );
        for (let j = 2; j < poly.length; j++)
          raster(poly[0], poly[j - 1], poly[j], hide);
      }
    }
    function raster(
      v: ProjectedVertex,
      v1: ProjectedVertex,
      v2: ProjectedVertex,
      hide: boolean,
    ) {
      const x = v[0],
        y = v[1],
        z = v[2],
        X = v1[0] - x,
        Y = v1[1] - y,
        A = v2[0] - x,
        B = v2[1] - y,
        L = v1[2] - z,
        K = v2[2] - z,
        det = X * B - Y * A;
      if (Math.abs(det) < 0.001 || (hide && det > 0)) return;
      const l = Math.max(0, Math.floor(Math.min(x, v1[0], v2[0]))),
        r = Math.min(w, Math.ceil(Math.max(x, v1[0], v2[0]))),
        t = Math.max(0, Math.floor(Math.min(y, v1[1], v2[1]))),
        b = Math.min(h, Math.ceil(Math.max(y, v1[1], v2[1])));
      if (l >= r || t >= b) return;
      const a = v[9],
        b1 = v1[9],
        b2 = v2[9],
        x1 = b1[0] - a[0],
        y1 = a[1] - b1[1],
        z1 = b1[2] - a[2],
        x2 = b2[0] - a[0],
        y2 = a[1] - b2[1],
        z2 = b2[2] - a[2];
      const nx = y1 * z2 - z1 * y2,
        ny = z1 * x2 - x1 * z2,
        nz = x1 * y2 - y1 * x2,
        length = Math.hypot(nx, ny, nz) || 1;
      const nd = Math.abs((-0.35 * nx - 0.58 * ny + 0.74 * nz) / length);
      const lit = opt.untextured ? 0.52 + 0.51 * nd : 0.76 + 0.28 * nd;
      const ea = Math.abs(det) / Math.hypot(A - X, B - Y),
        eb = Math.abs(det) / Math.hypot(A, B),
        ec = Math.abs(det) / Math.hypot(X, Y);
      const isHover = opt.hover === p.index;
      for (let row = t; row < b; row++)
        for (let col = l; col < r; col++) {
          const dx = col + 0.5 - x,
            dy = row + 0.5 - y,
            s = (dx * B - dy * A) / det,
            u = (dy * X - dx * Y) / det,
            q = 1 - s - u;
          if (q < -0.000001 || s < -0.000001 || u < -0.000001) continue;
          const index = row * w + col,
            zz = z + s * L + u * K;
          const was = data[index * 4 + 3];
          if (
            (ghost && was === 255) ||
            ((ghost || was === 255) && depth[index] > zz + 0.0001)
          )
            continue;
          const inv = perspective ? 1 / (q * v[8] + s * v1[8] + u * v2[8]) : 1;
          const qa = q * v[8] * inv,
            sa = s * v1[8] * inv,
            ua = u * v2[8] * inv;
          let red = 205,
            green = 216,
            blue = 224,
            cut = false;
          if (!opt.untextured && tex && px && tw && th) {
            const tx = wrap(qa * v[3] + sa * v1[3] + ua * v2[3], p.wrap[0]),
              ty = wrap(qa * v[4] + sa * v1[4] + ua * v2[4], p.wrap[1]);
            const ti =
              4 *
              (Math.min(tw - 1, Math.floor(tx * tw)) +
                tw *
                  Math.min(th - 1, Math.floor((tex.flip ? 1 - ty : ty) * th)));
            cut = px[ti + 3] < 128;
            if (cut && (!opt.alpha || opt.alpha === "cutout")) continue;
            // COLOR_0 is retained by the exporter for shaded materials. Uncoloured runs
            // use white. Reuse the same perspective-correct weights as the texture.
            red = (px[ti] * (qa * v[5] + sa * v1[5] + ua * v2[5])) / 255;
            green = (px[ti + 1] * (qa * v[6] + sa * v1[6] + ua * v2[6])) / 255;
            blue = (px[ti + 2] * (qa * v[7] + sa * v1[7] + ua * v2[7])) / 255;
          } else if (!opt.untextured) {
            red = qa * v[5] + sa * v1[5] + ua * v2[5];
            green = qa * v[6] + sa * v1[6] + ua * v2[6];
            blue = qa * v[7] + sa * v1[7] + ua * v2[7];
          }
          depth[index] = zz;
          ids[index] = p.index + 1;
          red *= lit;
          green *= lit;
          blue *= lit;
          if (opt.back === "tint" && det > 0) {
            red = 194;
            green = 129;
            blue = 255;
          }
          if (cut && opt.alpha === "mask") {
            red = 255;
            green = 68;
            blue = 90;
          }
          if (isHover) {
            red = 0.63 * red + 94;
            green = 0.63 * green + 55;
            blue = 0.63 * blue + 24;
          }
          if (opt.wire && Math.min(q * ea, s * eb, u * ec) < density * 0.72) {
            red = opt.untextured ? 18 : 85;
            green = opt.untextured ? 73 : 221;
            blue = opt.untextured ? 100 : 255;
          }
          const i = index * 4;
          data[i] = red;
          data[i + 1] = green;
          data[i + 2] = blue;
          data[i + 3] = ghost ? (isHover ? 144 : 55) : 255;
        }
    }
  }
  ctx.putImageData(frame, 0, 0);
}

export { drawSoftwareMesh, intersectNear };
