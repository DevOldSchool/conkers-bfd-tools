import type { Point } from "../textures/pixelEdits.ts";
import type { SurfacePoint } from "../../viewer/viewport/surfacePoint.ts";

const corners = 24;
const maxRadius = 400;

/** The outline of a round brush where it lies on a surface, from its center. */
export function brushOnSurface(
  { slope }: Pick<SurfacePoint, "slope">,
  texture: { width: number; height: number },
  size: number,
): Point[] | null {
  // Texels per screen pixel, to the right and down.
  const [across, down] = [slope.across, slope.down].map(([u, v]) => [
    u * texture.width,
    v * texture.height,
  ]);
  // Inverted, that is screen pixels per texel.
  const determinant = across[0] * down[1] - down[0] * across[1];
  if (Math.abs(determinant) < 1e-9) return null;
  const outline = Array.from({ length: corners }, (_, i): Point => {
    const angle = (i / corners) * Math.PI * 2,
      u = (Math.cos(angle) * size) / 2,
      v = (Math.sin(angle) * size) / 2;
    return [
      (u * down[1] - v * down[0]) / determinant,
      (v * across[0] - u * across[1]) / determinant,
    ];
  });
  // Seen edge on, the size means nothing.
  return outline.every((point) => Math.hypot(...point) <= maxRadius)
    ? outline
    : null;
}
