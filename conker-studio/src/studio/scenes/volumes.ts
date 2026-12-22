import type { Asset } from "../types.ts";
import { Euler, Matrix4, MathUtils } from "three";

// This is the display convention, not a claim about the game hit test.
// The native rotations and shape bits travel alongside the preview bounds.
export function triggerOrientation(row: Pick<Asset, "angles">) {
  const [x, y] = row.angles || [0, 0];
  return new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), 0, "YXZ");
}
export const triggerSize = (row: Pick<Asset, "dimensions">) =>
  row.dimensions.map((size) => Math.max(1, Math.abs(size)));
export function volumeBounds(
  row: Pick<Asset, "kind" | "position" | "radius" | "dimensions" | "angles">,
) {
  const { kind, position } = row;
  if (!position || !["sphere", "trigger"].includes(kind)) return;
  let half: number[];
  if (kind === "sphere") half = position.map(() => Math.abs(row.radius));
  else {
    const matrix = new Matrix4().makeRotationFromEuler(
      triggerOrientation(row),
    ).elements;
    const size = triggerSize(row);
    half = position.map((_, i) =>
      size.reduce(
        (sum, length, j) => sum + (Math.abs(matrix[4 * j + i]) * length) / 2,
        0,
      ),
    );
  }
  return {
    min: position.map((coordinate, axis) => coordinate - half[axis]),
    max: position.map((coordinate, axis) => coordinate + half[axis]),
    basis:
      kind === "trigger"
        ? "Approximate box · XYZ size · YXZ degrees"
        : "Centre and radius",
  };
}
