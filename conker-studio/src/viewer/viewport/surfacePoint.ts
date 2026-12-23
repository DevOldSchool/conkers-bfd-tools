import { transform } from "../../models/playback.ts";
import type {
  CameraProjection,
  PosedGeometry,
  ProjectedVertex,
  RenderOptions,
} from "../viewerTypes.ts";
import { wrapCoordinate } from "../rendering/softwareRenderer.ts";

export interface SurfacePoint {
  part: number;
  image: string;
  /** The first index of its triangle, unique within the part. */
  triangle: number;
  /** Position in the texture, from 0 to 1. */
  u: number;
  v: number;
  /** Whether the texture repeats across each edge. */
  isTiled: boolean;
  /** How far the texture position moves for one pixel right and down. */
  slope: { across: [number, number]; down: [number, number] };
}
/** Whether a texel is clear and shows what is behind it. */
type IsClear = (image: string, part: number, u: number, v: number) => boolean;

const repeats = 10497;

/**
 * Finds the visible surface under a framebuffer position. It follows the same
 * culling, depth and cutout rules as the renderers.
 */
export function createSurfaceFinder(
  geometry: PosedGeometry,
  projection: CameraProjection,
  options: Pick<RenderOptions, "back" | "alpha">,
) {
  const [centerX, centerY, centerZ] = projection.origin;
  // Projected once, then reused for every point of a stroke.
  let groups:
    | {
        part: PosedGeometry["groups"][number]["part"];
        points: (ProjectedVertex | null)[];
      }[]
    | null = null;
  const project = () =>
    geometry.groups
      .filter((group) => !group.ghost)
      .map(({ part, points }) => ({
        part,
        points: points.map((point) => {
          const camera = [
            ...transform(
              projection.mat,
              point[0] - centerX,
              point[1] - centerY,
              point[2] - centerZ,
            ),
            ...point.slice(3, 8),
          ];
          return camera[2] > projection.near
            ? null
            : projection.project(camera);
        }),
      }));
  const isCutout = !options.alpha || options.alpha === "cutout";

  return (x: number, y: number, isClear: IsClear): SurfacePoint | null => {
    groups ??= project();
    let found: SurfacePoint | null = null,
      nearest = -Infinity;
    for (const { part, points } of groups)
      for (let corner = 0; corner < part.indices.length; corner += 3) {
        const first = points[part.indices[corner]],
          second = points[part.indices[corner + 1]],
          third = points[part.indices[corner + 2]];
        if (!first || !second || !third) continue;
        const secondX = second[0] - first[0],
          secondY = second[1] - first[1],
          thirdX = third[0] - first[0],
          thirdY = third[1] - first[1],
          determinant = secondX * thirdY - secondY * thirdX;
        const isBackHidden =
          options.back === "hide" ||
          ((options.back ?? "auto") === "auto" &&
            (part.cullBack === true ||
              (typeof part.cullBack === "string" &&
                part.cullBack[corner / 3] === "B")));
        if (Math.abs(determinant) < 0.001 || (isBackHidden && determinant > 0))
          continue;
        const offsetX = x - first[0],
          offsetY = y - first[1],
          secondWeight = (offsetX * thirdY - offsetY * thirdX) / determinant,
          thirdWeight = (offsetY * secondX - offsetX * secondY) / determinant,
          firstWeight = 1 - secondWeight - thirdWeight;
        if (Math.min(firstWeight, secondWeight, thirdWeight) < -0.000001)
          continue;
        const depth =
          first[2] +
          secondWeight * (second[2] - first[2]) +
          thirdWeight * (third[2] - first[2]);
        if (nearest > depth + 0.0001) continue;
        /** The texture position on this triangle's plane, before wrapping. */
        const textureAt = (stepX: number, stepY: number) => {
          const movedSecond =
              secondWeight + (stepX * thirdY - stepY * thirdX) / determinant,
            movedThird =
              thirdWeight + (stepY * secondX - stepX * secondY) / determinant;
          // Texture coordinates need the same perspective correction as drawing.
          const weights = [
            (1 - movedSecond - movedThird) * first[8],
            movedSecond * second[8],
            movedThird * third[8],
          ];
          const total = weights[0] + weights[1] + weights[2];
          return ([3, 4] as const).map(
            (channel) =>
              (weights[0] * first[channel] +
                weights[1] * second[channel] +
                weights[2] * third[channel]) /
              total,
          );
        };
        const position = textureAt(0, 0);
        const [u, v] = position.map((value, axis) =>
          wrapCoordinate(value, part.wrap[axis]),
        );
        if (isCutout && isClear(part.image, part.index, u, v)) continue;
        nearest = depth;
        const step = 0.01;
        const slopeTo = (stepX: number, stepY: number): [number, number] => {
          const moved = textureAt(stepX, stepY);
          return [
            (moved[0] - position[0]) / step,
            (moved[1] - position[1]) / step,
          ];
        };
        found = {
          part: part.index,
          image: part.image,
          triangle: corner,
          u,
          v,
          isTiled: part.wrap[0] === repeats && part.wrap[1] === repeats,
          slope: { across: slopeTo(step, 0), down: slopeTo(0, step) },
        };
      }
    return found;
  };
}

/** The texel that a texture position falls on. */
export const texelAt = (
  { width, height }: { width: number; height: number },
  u: number,
  v: number,
) =>
  [
    Math.min(width - 1, Math.floor(u * width)),
    Math.min(height - 1, Math.floor(v * height)),
  ] as const;
