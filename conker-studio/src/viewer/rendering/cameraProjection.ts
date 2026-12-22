import { transform } from "../../models/playback.ts";
import type {
  PosedGeometry,
  ProjectedVertex,
  RenderOptions,
  ViewerCamera,
} from "../viewerTypes.ts";

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value)),
  radiansPerDegree = Math.PI / 180;

function cameraView(camera: Pick<ViewerCamera, "yaw" | "pitch">) {
  const yawCosine = Math.cos(camera.yaw * radiansPerDegree),
    yawSine = Math.sin(camera.yaw * radiansPerDegree),
    pitchCosine = Math.cos(camera.pitch * radiansPerDegree),
    pitchSine = Math.sin(camera.pitch * radiansPerDegree);
  return [
    yawCosine,
    0,
    yawSine,
    0,
    yawSine * pitchSine,
    pitchCosine,
    -yawCosine * pitchSine,
    0,
    -yawSine * pitchCosine,
    pitchSine,
    yawCosine * pitchCosine,
    0,
  ];
}
function fitCamera(
  geometry: Pick<PosedGeometry, "groups">,
  angles: Pick<ViewerCamera, "pitch" | "yaw">,
) {
  const view = cameraView(angles),
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const { points, part } of geometry.groups)
    for (const id of part.indices) {
      const point = points[id],
        rotated = transform(view, point[0], point[1], point[2]);
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], rotated[axis]);
        max[axis] = Math.max(max[axis], rotated[axis]);
      }
    }
  const [x, y, z] = min.map((value, axis) => (value + max[axis]) / 2);
  const center = [0, 1, 2].map(
    (i) => view[i] * x + view[4 + i] * y + view[8 + i] * z,
  );
  const extent = [
    Math.max(max[0] - min[0], 0.001),
    Math.max(max[1] - min[1], 0.001),
  ];
  // Use the same orbit pivot and conservative near plane in both projections.
  const delta = max.map((value, axis) => value - min[axis]);
  const radius = Math.max(0.001, Math.hypot(...delta) / 2);
  const distance = 2.7 * radius;
  const perspectiveExtent = [0.001, 0.001];
  for (const { points, part } of geometry.groups)
    for (const id of part.indices) {
      const point = points[id],
        rotated = transform(view, point[0], point[1], point[2]),
        magnification = 2 / (1 - (rotated[2] - z) / distance);
      perspectiveExtent[0] = Math.max(
        perspectiveExtent[0],
        Math.abs(rotated[0] - x) * magnification,
      );
      perspectiveExtent[1] = Math.max(
        perspectiveExtent[1],
        Math.abs(rotated[1] - y) * magnification,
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
  camera: ViewerCamera,
  width: number,
  height: number,
  options: RenderOptions = {},
) {
  const perspective = !!options.perspective;
  const [extentX, extentY] = perspective
    ? camera.perspectiveExtent
    : camera.extent;
  const [side, top, bottom] = options.inset || [0, 0, 0];
  const scale =
    camera.zoom *
    Math.min(
      Math.max(1, width - 2 * side) / extentX,
      Math.max(1, height - top - bottom) / extentY,
    ) *
    (options.margin || 0.86);
  const panWidth = options.panWidth ?? width;
  const originX = 0.5 * width + panWidth * camera.x,
    originY = height * (0.5 + camera.y) + (top - bottom) * 0.5;
  const distance = perspective ? camera.distance : Infinity;
  const near = distance * 0.985;
  return {
    perspective,
    mat: cameraView(camera),
    origin: camera.center,
    scale,
    originX,
    originY,
    distance,
    near,
    w: width,
    h: height,
    panWidth,
    project(point: number[]): ProjectedVertex {
      const depthScale = perspective ? 1 / (1 - point[2] / distance) : 1,
        pointScale = scale * depthScale;
      return [
        originX + point[0] * pointScale,
        originY - point[1] * pointScale,
        point[2] * pointScale,
        point[3],
        point[4],
        point[5],
        point[6],
        point[7],
        depthScale,
        point,
      ];
    },
  };
}

export { cameraProjection, clamp, fitCamera, cameraView };
