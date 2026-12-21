import type { Asset } from "../types.ts";
import { Euler, Matrix4, MathUtils } from "three";

// This is the display convention, not a claim about the game hit test.
// The native rotations and shape bits travel alongside the preview bounds.
export function triggerOrientation(r: Pick<Asset, "angles">) {
  const [x, y] = r.angles || [0, 0];
  return new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), 0, "YXZ");
}
export const triggerSize = (r: Pick<Asset, "dimensions">) =>
  r.dimensions.map((n) => Math.max(1, Math.abs(n)));
export function volumeBounds(
  row: Pick<Asset, "kind" | "position" | "radius" | "dimensions" | "angles">,
) {
  const { kind, position } = row;
  if (!position || !["sphere", "trigger"].includes(kind)) return;
  let half: number[];
  if (kind === "sphere") half = position.map(() => Math.abs(row.radius));
  else {
    const m = new Matrix4().makeRotationFromEuler(
      triggerOrientation(row),
    ).elements;
    const size = triggerSize(row);
    half = position.map((_, i) =>
      size.reduce(
        (sum, length, j) => sum + (Math.abs(m[4 * j + i]) * length) / 2,
        0,
      ),
    );
  }
  return {
    min: position.map((n, i) => n - half[i]),
    max: position.map((n, i) => n + half[i]),
    basis:
      kind === "trigger"
        ? "Approximate box · XYZ size · YXZ degrees"
        : "Centre and radius",
  };
}
