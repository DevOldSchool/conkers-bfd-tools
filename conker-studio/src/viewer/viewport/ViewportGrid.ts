import { transform } from "../../models/playback.ts";
import { cameraProjection, clamp } from "../rendering/cameraProjection.ts";
import { intersectNear } from "../rendering/softwareRenderer.ts";
import { viewerCamera, viewerState } from "../state/viewerState.ts";
import type { CameraProjection, ViewerCanvas } from "../viewerTypes.ts";

// Shared by Studio, Gallery and both linked views. Use CSS pixels for interaction.
function cameraLayout(canvas: ViewerCanvas) {
  const width = canvas.clientWidth,
    height = canvas.clientHeight,
    style = getComputedStyle(canvas.parentElement!);
  const field = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  let top = field("--padT"),
    bottom = field("--padB");
  // Reserve space while framing. Dragging can still move a model all the way to any edge.
  if (top + bottom > height * 0.72) {
    const factor = (0.72 * height) / (top + bottom);
    top *= factor;
    bottom *= factor;
  }
  // Use one pixel scale and pan offset for differently sized comparison panes.
  const panWidth =
    viewerState.page === "compare" && viewerState.layout === "side"
      ? Math.min(width, canvas.closest(".compareField")!.clientWidth - width)
      : width;
  const inset = [
    (width - panWidth) / 2 + (panWidth < 560 ? 10 : 24),
    top,
    bottom,
  ];
  return {
    inset,
    panWidth,
    perspective: viewerState.perspective,
    margin: viewerState.page === "gallery" ? 0.86 : 0.9,
  };
}
function layoutProjection(canvas: ViewerCanvas, camera = viewerCamera()) {
  return cameraProjection(
    camera,
    canvas.clientWidth,
    canvas.clientHeight,
    cameraLayout(canvas),
  );
}
const floorMarkup =
  '<svg class="floor" aria-hidden="true" focusable="false" preserveAspectRatio="none"></svg>';
// Transparent XZ reference at Y=0. No plane, depth buffer entry or picking target.
function drawFloor(canvas: ViewerCanvas, projection: CameraProjection) {
  const svg = canvas.parentElement!.querySelector<
    SVGSVGElement & { _last?: string }
  >(".floor");
  if (!svg) return;
  const {
    mat: viewRotation,
    scale,
    origin: [centerX, centerY, centerZ],
    originX,
    originY,
    w: width,
    h: height,
    distance,
  } = projection;
  const key = [
    scale,
    centerX,
    centerY,
    centerZ,
    originX,
    originY,
    width,
    height,
    viewRotation[0],
    viewRotation[2],
    viewRotation[5],
    viewRotation[9],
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
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.opacity = String(viewerState.gridAlpha / 100);
  // Keep a steady screen density, with smaller world units at high magnification.
  const raw = 52 / scale,
    power = 10 ** Math.floor(Math.log10(raw));
  const step =
    power * [1, 2, 5, 10].find((multiple) => multiple * power >= raw)!;
  const centerColumn = Math.round(centerX / step),
    centerRow = Math.round(centerZ / step);
  const half = Math.min(
    80,
    Math.ceil(Math.hypot(width, height) / scale / step) * 2 + 12,
  );
  const eye = projection.perspective
    ? Math.abs(centerY + viewRotation[9] * projection.distance) /
      projection.distance
    : Math.abs(viewRotation[9]);
  const ground = (x: number, z: number) =>
    transform(viewRotation, x * step - centerX, -centerY, z * step - centerZ);
  const plane = ground(centerColumn, centerRow);
  // Fade distant lines where they would merge into a stripe.
  const horizon =
    plane[2] >= projection.near ? originY : projection.project(plane)[1];
  const mid = clamp(horizon, -height * 0.5, height * 1.5);
  const falloff = clamp(0.16 + eye * 1.95, 0.21, 1.48) * height;
  const gradient = `radial-gradient(ellipse ${Math.round(width * 0.83)}px ${Math.max(45, Math.round(falloff))}px at 50% ${Math.round(mid)}px, #000 0%, #000a 49%, transparent 100%)`;
  svg.style.maskImage = gradient;
  svg.style.webkitMaskImage = gradient;
  let parts = "";
  for (const axis of [0, 1]) {
    const origin = axis ? centerRow : centerColumn;
    const projectedLength = axis
      ? Math.hypot(viewRotation[0], viewRotation[4])
      : Math.hypot(viewRotation[2], viewRotation[6]);
    const gap = (step * scale * eye) / Math.max(0.01, projectedLength);
    const minorOpacity = 0.45 * clamp((gap - 1.5) / 6, 0, 1),
      majorOpacity = 0.87 * clamp((5 * gap - 1.5) / 8, 0, 1);
    let minor = "",
      major = "",
      primary = "";
    for (let i = origin - half; i <= origin + half; i++) {
      if (i !== 0 && (i % 5 ? minorOpacity : majorOpacity) < 0.015) continue;
      let start = axis
          ? ground(centerColumn - half, i)
          : ground(i, centerRow - half),
        end = axis
          ? ground(centerColumn + half, i)
          : ground(i, centerRow + half);
      const cutoff = distance * 0.93;
      if (start[2] > cutoff && end[2] > cutoff) continue;
      if (start[2] > cutoff) start = intersectNear(start, end, cutoff);
      if (end[2] > cutoff) end = intersectNear(end, start, cutoff);
      const from = projection.project(start),
        to = projection.project(end);
      const path = `M${from[0].toFixed(2)} ${from[1].toFixed(2)}L${to[0].toFixed(2)} ${to[1].toFixed(2)}`;
      if (i === 0) primary = path;
      else if (i % 5 === 0) major += path;
      else minor += path;
    }
    const line = (
      path: string,
      color: string,
      opacity: number,
      strokeWidth = 1,
    ) =>
      path
        ? `<path d="${path}" stroke="${color}" stroke-width="${strokeWidth}" opacity="${opacity.toFixed(3)}" fill="none"/>`
        : "";
    parts +=
      line(minor, "currentColor", minorOpacity) +
      line(major, "currentColor", majorOpacity) +
      line(primary, axis ? "var(--axisX)" : "var(--axisZ)", 0.98, 1.25);
  }
  svg.innerHTML = parts;
}

export { cameraLayout, drawFloor, floorMarkup, layoutProjection };
