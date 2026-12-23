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

function wrapCoordinate(coordinate: number, mode: number) {
  if (mode === 10497) return coordinate - Math.floor(coordinate);
  if (mode === 33648)
    return Math.abs(coordinate - 2 * Math.round(coordinate / 2));
  return Math.max(0, Math.min(1, coordinate));
}
// Padding affects the fitted camera only. The actual framebuffer occupies the full view.

function intersectNear(start: number[], end: number[], near: number) {
  const fraction = (near - start[2]) / (end[2] - start[2]);
  return start.map((value, i) => value + (end[i] - value) * fraction);
}
function clipNear(points: number[][], projection: CameraProjection) {
  const next = [];
  let previous = points[points.length - 1];
  for (const current of points) {
    if (previous[2] <= projection.near !== current[2] <= projection.near)
      next.push(
        projection.project(intersectNear(previous, current, projection.near)),
      );
    if (current[2] <= projection.near) next.push(projection.project(current));
    previous = current;
  }
  return next;
}
function drawSoftwareMesh(
  canvas: ViewerCanvas,
  geometry: PosedGeometry,
  viewCamera: ViewerCamera,
  options: RenderOptions = {},
) {
  const ctx = canvas.getContext("2d")!;
  const width = canvas.width,
    height = canvas.height;
  if (!width || !height) return;
  let buffer = canvas._buf;
  if (!buffer || buffer.w !== width || buffer.h !== height)
    canvas._buf = buffer = {
      w: width,
      h: height,
      depth: new Float32Array(width * height),
      ids: new Uint16Array(width * height),
      frame: ctx.createImageData(width, height),
    };
  let { depth, ids, frame } = buffer;
  depth.fill(-Infinity);
  ids.fill(0);
  const data = frame.data;
  data.fill(0);
  const projection =
      options.proj || cameraProjection(viewCamera, width, height, options),
    { mat: viewRotation, perspective } = projection;
  const [centerX, centerY, centerZ] = viewCamera.center,
    density = width / (canvas.clientWidth || width);
  for (const { part, points, ghost } of geometry.groups) {
    const camera = points.map((point) => {
      const transformed = transform(
        viewRotation,
        point[0] - centerX,
        point[1] - centerY,
        point[2] - centerZ,
      );
      return [...transformed, point[3], point[4], point[5], point[6], point[7]];
    });
    const projected = camera.map((point) =>
      point[2] > projection.near ? null : projection.project(point),
    );
    const texture =
        options.preview?.part === part.index
          ? options.preview
          : options.project?.get(part.image) ||
            (options.hd && part.hd) ||
            part.original,
      texels = texture?.data,
      textureWidth = texture?.w,
      textureHeight = texture?.h;
    const indices = part.indices;
    const auto = (options.back ?? "auto") === "auto";
    for (let corner = 0; corner < indices.length; corner += 3) {
      const first = projected[indices[corner]],
        second = projected[indices[corner + 1]],
        third = projected[indices[corner + 2]];
      const hide =
        options.back === "hide" ||
        (auto &&
          (part.cullBack === true ||
            (typeof part.cullBack === "string" &&
              part.cullBack[corner / 3] === "B")));
      if (first && second && third) raster(first, second, third, hide);
      else if (first || second || third) {
        const polygon = clipNear(
          [
            camera[indices[corner]],
            camera[indices[corner + 1]],
            camera[indices[corner + 2]],
          ],
          projection,
        );
        for (let j = 2; j < polygon.length; j++)
          raster(polygon[0], polygon[j - 1], polygon[j], hide);
      }
    }
    function raster(
      first: ProjectedVertex,
      second: ProjectedVertex,
      third: ProjectedVertex,
      hide: boolean,
    ) {
      const originX = first[0],
        originY = first[1],
        originZ = first[2],
        secondX = second[0] - originX,
        secondY = second[1] - originY,
        thirdX = third[0] - originX,
        thirdY = third[1] - originY,
        secondZ = second[2] - originZ,
        thirdZ = third[2] - originZ,
        determinant = secondX * thirdY - secondY * thirdX;
      if (Math.abs(determinant) < 0.001 || (hide && determinant > 0)) return;
      const left = Math.max(
          0,
          Math.floor(Math.min(originX, second[0], third[0])),
        ),
        right = Math.min(
          width,
          Math.ceil(Math.max(originX, second[0], third[0])),
        ),
        top = Math.max(0, Math.floor(Math.min(originY, second[1], third[1]))),
        bottom = Math.min(
          height,
          Math.ceil(Math.max(originY, second[1], third[1])),
        );
      if (left >= right || top >= bottom) return;
      const firstPoint = first[9],
        secondPoint = second[9],
        thirdPoint = third[9],
        edge1X = secondPoint[0] - firstPoint[0],
        edge1Y = firstPoint[1] - secondPoint[1],
        edge1Z = secondPoint[2] - firstPoint[2],
        edge2X = thirdPoint[0] - firstPoint[0],
        edge2Y = firstPoint[1] - thirdPoint[1],
        edge2Z = thirdPoint[2] - firstPoint[2];
      const normalX = edge1Y * edge2Z - edge1Z * edge2Y,
        normalY = edge1Z * edge2X - edge1X * edge2Z,
        normalZ = edge1X * edge2Y - edge1Y * edge2X,
        length = Math.hypot(normalX, normalY, normalZ) || 1;
      const diffuse = Math.abs(
        (-0.35 * normalX - 0.58 * normalY + 0.74 * normalZ) / length,
      );
      const brightness = options.untextured
        ? 0.52 + 0.51 * diffuse
        : 0.76 + 0.28 * diffuse;
      const firstAltitude =
          Math.abs(determinant) /
          Math.hypot(thirdX - secondX, thirdY - secondY),
        secondAltitude = Math.abs(determinant) / Math.hypot(thirdX, thirdY),
        thirdAltitude = Math.abs(determinant) / Math.hypot(secondX, secondY);
      const isHover = options.hover === part.index;
      for (let row = top; row < bottom; row++)
        for (let column = left; column < right; column++) {
          const offsetX = column + 0.5 - originX,
            offsetY = row + 0.5 - originY,
            secondWeight = (offsetX * thirdY - offsetY * thirdX) / determinant,
            thirdWeight = (offsetY * secondX - offsetX * secondY) / determinant,
            firstWeight = 1 - secondWeight - thirdWeight;
          if (
            firstWeight < -0.000001 ||
            secondWeight < -0.000001 ||
            thirdWeight < -0.000001
          )
            continue;
          const index = row * width + column,
            depthAtPixel =
              originZ + secondWeight * secondZ + thirdWeight * thirdZ;
          const previousAlpha = data[index * 4 + 3];
          if (
            (ghost && previousAlpha === 255) ||
            ((ghost || previousAlpha === 255) &&
              depth[index] > depthAtPixel + 0.0001)
          )
            continue;
          const perspectiveScale = perspective
            ? 1 /
              (firstWeight * first[8] +
                secondWeight * second[8] +
                thirdWeight * third[8])
            : 1;
          const firstCorrected = firstWeight * first[8] * perspectiveScale,
            secondCorrected = secondWeight * second[8] * perspectiveScale,
            thirdCorrected = thirdWeight * third[8] * perspectiveScale;
          let red = 205,
            green = 216,
            blue = 224,
            isCutout = false;
          if (
            !options.untextured &&
            texture &&
            texels &&
            textureWidth &&
            textureHeight
          ) {
            const textureU = wrapCoordinate(
                firstCorrected * first[3] +
                  secondCorrected * second[3] +
                  thirdCorrected * third[3],
                part.wrap[0],
              ),
              textureV = wrapCoordinate(
                firstCorrected * first[4] +
                  secondCorrected * second[4] +
                  thirdCorrected * third[4],
                part.wrap[1],
              );
            const texel =
              4 *
              (Math.min(textureWidth - 1, Math.floor(textureU * textureWidth)) +
                textureWidth *
                  Math.min(
                    textureHeight - 1,
                    Math.floor(
                      (texture.flip ? 1 - textureV : textureV) * textureHeight,
                    ),
                  ));
            isCutout = texels[texel + 3] < 128;
            if (isCutout && (!options.alpha || options.alpha === "cutout"))
              continue;
            // COLOR_0 is retained by the exporter for shaded materials. Uncoloured runs
            // use white. Reuse the same perspective-correct weights as the texture.
            red =
              (texels[texel] *
                (firstCorrected * first[5] +
                  secondCorrected * second[5] +
                  thirdCorrected * third[5])) /
              255;
            green =
              (texels[texel + 1] *
                (firstCorrected * first[6] +
                  secondCorrected * second[6] +
                  thirdCorrected * third[6])) /
              255;
            blue =
              (texels[texel + 2] *
                (firstCorrected * first[7] +
                  secondCorrected * second[7] +
                  thirdCorrected * third[7])) /
              255;
          } else if (!options.untextured) {
            red =
              firstCorrected * first[5] +
              secondCorrected * second[5] +
              thirdCorrected * third[5];
            green =
              firstCorrected * first[6] +
              secondCorrected * second[6] +
              thirdCorrected * third[6];
            blue =
              firstCorrected * first[7] +
              secondCorrected * second[7] +
              thirdCorrected * third[7];
          }
          depth[index] = depthAtPixel;
          ids[index] = part.index + 1;
          red *= brightness;
          green *= brightness;
          blue *= brightness;
          if (options.back === "tint" && determinant > 0) {
            red = 194;
            green = 129;
            blue = 255;
          }
          if (isCutout && options.alpha === "mask") {
            red = 255;
            green = 68;
            blue = 90;
          }
          if (isHover) {
            red = 0.63 * red + 94;
            green = 0.63 * green + 55;
            blue = 0.63 * blue + 24;
          }
          if (
            options.wire &&
            Math.min(
              firstWeight * firstAltitude,
              secondWeight * secondAltitude,
              thirdWeight * thirdAltitude,
            ) <
              density * 0.72
          ) {
            red = options.untextured ? 18 : 85;
            green = options.untextured ? 73 : 221;
            blue = options.untextured ? 100 : 255;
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

export { drawSoftwareMesh, intersectNear, wrapCoordinate };
