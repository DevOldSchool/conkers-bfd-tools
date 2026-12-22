import type { Asset, Tab } from "../types.ts";
import {
  BoxGeometry,
  CylinderGeometry,
  Euler,
  MathUtils,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";

// US 150A1DA0 tests a character's position against these shapes. Dimensions
// are half extents on X and Z. Height runs up from the stored position.
const shapes = [
  { name: "Cylinder", dimensions: ["Radius", "Height", "Depth (unused)"] },
  {
    name: "Sphere",
    dimensions: ["Radius", "Height (unused)", "Depth (unused)"],
  },
  { name: "Box", dimensions: ["Half width", "Height", "Half depth"] },
  {
    name: "Crossing plane",
    dimensions: ["Half width", "Height", "Depth (unused)"],
  },
];
export const triggerShape = (row: Pick<Asset, "shape">) => shapes[row.shape];

// Only kinds whose handler has been read. 150A11C4 dispatches on entry, and
// 150A09D0 and 150A278C poll kinds 2, 4, 7 and 8.
const kindNames: Record<number, string> = {
  0: "Camera",
  1: "Character state",
  2: "Sound",
  4: "Creatures",
  7: "Events",
  8: "Exits",
};
export const triggerKindName = (kind: number) =>
  kindNames[kind] ? `${kindNames[kind]} (kind ${kind})` : `Kind ${kind}`;

// A selected trigger always shows while its layer is on.
export const triggerShown = (
  row: Pick<Asset, "id" | "type" | "disabled">,
  tab: Pick<Tab, "layers" | "triggerKind">,
  selected: string[],
) =>
  !!tab.layers.trigger &&
  (selected.includes(row.id) ||
    ((!row.disabled || !!tab.layers.disabledTriggers) &&
      (tab.triggerKind == null || tab.triggerKind === row.type)));

export function triggerOrientation(row: Pick<Asset, "shape" | "angles">) {
  // The sphere test ignores the stored angles.
  const [x, y] = row.shape === 1 ? [0, 0] : row.angles;
  return new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), 0, "YXZ");
}
export function triggerScale(row: Pick<Asset, "shape" | "dimensions">) {
  const [x, y, z] = row.dimensions;
  return [
    [x, y, x],
    [x, x, x],
    [x, y, z],
    [x, y, 1],
  ][row.shape];
}
// Turn a dragged marker scale back into stored dimensions. A radius follows
// whichever handle moved, and unused dimensions keep their stored values.
export function triggerDimensions(
  row: Pick<Asset, "shape" | "dimensions">,
  scale: number[],
) {
  const [, y, z] = row.dimensions;
  const before = triggerScale(row);
  const radius = (axes: number[]) =>
    scale[axes.find((axis) => scale[axis] !== before[axis]) ?? 0];
  return [
    [radius([0, 2]), scale[1], z],
    [radius([0, 1, 2]), y, z],
    scale,
    [scale[0], scale[1], z],
  ][row.shape];
}
// The game approximates distance with integer weights (150AD960 and 150AD9A0),
// which flattens round shapes slightly. Move each vertex onto that surface.
function matchGameDistance(
  geometry: CylinderGeometry | SphereGeometry,
  distance: (x: number, y: number, z: number) => number,
  scaleY: boolean,
) {
  const vertices = geometry.attributes.position;
  for (let index = 0; index < vertices.count; index++) {
    const x = vertices.getX(index),
      y = vertices.getY(index),
      z = vertices.getZ(index);
    const length = distance(x, y, z) || 1;
    vertices.setXYZ(index, x / length, scaleY ? y / length : y, z / length);
  }
  return geometry;
}
// Unit geometry for a marker positioned at the record and scaled by triggerScale.
export function triggerGeometry(shape: number) {
  switch (shape) {
    case 0:
      return matchGameDistance(
        new CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0),
        (x, _, z) => {
          const [near, far] = [Math.abs(x), Math.abs(z)].sort((a, b) => a - b);
          return far + near / 2;
        },
        false,
      );
    case 1:
      return matchGameDistance(
        new SphereGeometry(1, 16, 10),
        (...point) => {
          const [low, middle, high] = point.map(Math.abs).sort((a, b) => a - b);
          return high + (middle * 11) / 32 + low / 4;
        },
        true,
      );
    case 2:
      return new BoxGeometry(2, 1, 2).translate(0, 0.5, 0);
    default:
      return new PlaneGeometry(2, 1).translate(0, 0.5, 0);
  }
}
export function volumeBounds(
  row: Pick<
    Asset,
    "kind" | "position" | "radius" | "shape" | "dimensions" | "angles"
  >,
) {
  const { kind, position } = row;
  if (!position) return;
  if (kind === "sphere") {
    const radius = Math.abs(row.radius);
    return {
      min: position.map((coordinate) => coordinate - radius),
      max: position.map((coordinate) => coordinate + radius),
      basis: "Centre and radius",
    };
  }
  if (kind !== "trigger") return;
  const matrix = new Matrix4().compose(
    new Vector3().fromArray(position),
    new Quaternion().setFromEuler(triggerOrientation(row)),
    new Vector3().fromArray(triggerScale(row)),
  );
  const geometry = triggerGeometry(row.shape).applyMatrix4(matrix);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  return {
    min: bounds.min.toArray(),
    max: bounds.max.toArray(),
    basis: `${triggerShape(row).name} · Game hit test · YXZ degrees`,
  };
}
