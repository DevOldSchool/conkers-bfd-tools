import { transform } from "../../models/playback.ts";
import { cameraProjection, clamp } from "../rendering/cameraProjection.ts";
import { intersectNear } from "../rendering/softwareRenderer.ts";
import { viewerCamera, viewerState } from "../state/viewerState.ts";
import type { CameraProjection, ViewerCanvas } from "../viewerTypes.ts";

// Shared by Studio, Gallery and both linked views. Use CSS pixels for interaction.
function cameraLayout(c: ViewerCanvas) {
  const w = c.clientWidth,
    h = c.clientHeight,
    style = getComputedStyle(c.parentElement!);
  const field = (k: string) => parseFloat(style.getPropertyValue(k)) || 0;
  let top = field("--padT"),
    bottom = field("--padB");
  // Reserve space while framing. Dragging can still move a model all the way to any edge.
  if (top + bottom > h * 0.72) {
    const factor = (0.72 * h) / (top + bottom);
    top *= factor;
    bottom *= factor;
  }
  // Use one pixel scale and pan offset for differently sized comparison panes.
  const panWidth =
    viewerState.page === "compare" && viewerState.layout === "side"
      ? Math.min(w, c.closest(".compareField")!.clientWidth - w)
      : w;
  const inset = [(w - panWidth) / 2 + (panWidth < 560 ? 10 : 24), top, bottom];
  return {
    inset,
    panWidth,
    perspective: viewerState.perspective,
    margin: viewerState.page === "gallery" ? 0.86 : 0.9,
  };
}
function layoutProjection(c: ViewerCanvas, cam = viewerCamera()) {
  return cameraProjection(cam, c.clientWidth, c.clientHeight, cameraLayout(c));
}
const floorMarkup =
  '<svg class="floor" aria-hidden="true" focusable="false" preserveAspectRatio="none"></svg>';
// Transparent XZ reference at Y=0. No plane, depth buffer entry or picking target.
function drawFloor(c: ViewerCanvas, p: CameraProjection) {
  const svg = c.parentElement!.querySelector<
    SVGSVGElement & { _last?: string }
  >(".floor");
  if (!svg) return;
  const {
    mat,
    scale,
    origin: [cx, cy, cz],
    ox,
    oy,
    w,
    h,
    distance,
  } = p;
  const key = [
    scale,
    cx,
    cy,
    cz,
    ox,
    oy,
    w,
    h,
    mat[0],
    mat[2],
    mat[5],
    mat[9],
    distance,
    viewerState.grid,
    viewerState.gridAlpha,
  ].join("|");
  if (key === svg._last) return;
  svg._last = key;
  if (!viewerState.grid || !viewerState.gridAlpha) {
    svg.replaceChildren();
    return;
  }
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.style.opacity = String(viewerState.gridAlpha / 100);
  // Keep a steady screen density, with smaller world units at high magnification.
  const raw = 52 / scale,
    pow = 10 ** Math.floor(Math.log10(raw));
  const step = pow * [1, 2, 5, 10].find((n) => n * pow >= raw)!;
  const tx = Math.round(cx / step),
    tz = Math.round(cz / step);
  const half = Math.min(
    80,
    Math.ceil(Math.hypot(w, h) / scale / step) * 2 + 12,
  );
  const eye = p.perspective
    ? Math.abs(cy + mat[9] * p.distance) / p.distance
    : Math.abs(mat[9]);
  const ground = (x: number, z: number) =>
    transform(mat, x * step - cx, -cy, z * step - cz);
  const plane = ground(tx, tz);
  // Fade distant lines where they would merge into a stripe.
  const horizon = plane[2] >= p.near ? oy : p.project(plane)[1];
  const mid = clamp(horizon, -h * 0.5, h * 1.5);
  const falloff = clamp(0.16 + eye * 1.95, 0.21, 1.48) * h;
  const grad = `radial-gradient(ellipse ${Math.round(w * 0.83)}px ${Math.max(45, Math.round(falloff))}px at 50% ${Math.round(mid)}px, #000 0%, #000a 49%, transparent 100%)`;
  svg.style.maskImage = grad;
  svg.style.webkitMaskImage = grad;
  let parts = "";
  for (const axis of [0, 1]) {
    const origin = axis ? tz : tx;
    const projectedLength = axis
      ? Math.hypot(mat[0], mat[4])
      : Math.hypot(mat[2], mat[6]);
    const gap = (step * scale * eye) / Math.max(0.01, projectedLength);
    const minorOpacity = 0.45 * clamp((gap - 1.5) / 6, 0, 1),
      majorOpacity = 0.87 * clamp((5 * gap - 1.5) / 8, 0, 1);
    let minor = "",
      major = "",
      primary = "";
    for (let i = origin - half; i <= origin + half; i++) {
      if (i !== 0 && (i % 5 ? minorOpacity : majorOpacity) < 0.015) continue;
      let a = axis ? ground(tx - half, i) : ground(i, tz - half),
        b = axis ? ground(tx + half, i) : ground(i, tz + half);
      const cutoff = distance * 0.93;
      if (a[2] > cutoff && b[2] > cutoff) continue;
      if (a[2] > cutoff) a = intersectNear(a, b, cutoff);
      if (b[2] > cutoff) b = intersectNear(b, a, cutoff);
      const from = p.project(a),
        to = p.project(b);
      const path = `M${from[0].toFixed(2)} ${from[1].toFixed(2)}L${to[0].toFixed(2)} ${to[1].toFixed(2)}`;
      if (i === 0) primary = path;
      else if (i % 5 === 0) major += path;
      else minor += path;
    }
    const line = (d: string, color: string, opacity: number, sw = 1) =>
      d
        ? `<path d="${d}" stroke="${color}" stroke-width="${sw}" opacity="${opacity.toFixed(3)}" fill="none"/>`
        : "";
    parts +=
      line(minor, "currentColor", minorOpacity) +
      line(major, "currentColor", majorOpacity) +
      line(primary, axis ? "var(--axisX)" : "var(--axisZ)", 0.98, 1.25);
  }
  svg.innerHTML = parts;
}

export { cameraLayout, drawFloor, floorMarkup, layoutProjection };
