import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { Asset } from "../types.ts";
import { neighborNodes, type NodeUse } from "./navigation.ts";

const SELECTED = 0xffa057;
const PATH = 0xff7bac;
const AREA = 0x6ab9ff;
const CAMERA = 0xc997ff;
const LIVE = 0xffffff;
/** What is chosen, what has the picture, and the rest. */
export type CameraUse = "chosen" | "live" | "other";
const cameraColors: Record<CameraUse, number> = {
  chosen: SELECTED,
  live: LIVE,
  other: CAMERA,
};
/** Points that do different jobs can share one scene. */
const USES: Record<NodeUse, number> = {
  bots: 0x5fd4a4,
  sight: 0xf0616d,
  track: 0x5fd4a4,
  farTrack: 0x5fd4a4,
  cameraTarget: 0xc997ff,
  finishCamera: 0xc997ff,
  introCamera: 0xc997ff,
  menuCamera: 0xc997ff,
  rail: 0xc997ff,
  unknown: 0xa7b4c2,
};

// These lines lie on the ground, so they are drawn through what covers them.
function overlay<T extends THREE.Object3D>(object: T, order: number) {
  object.renderOrder = order;
  return object;
}

/** Lines that stay as wide on screen when the camera moves away. */
function line(ends: number[], color: number, active = false) {
  const geometry = new LineSegmentsGeometry().setPositions(ends);
  return overlay(
    new LineSegments2(
      geometry,
      new LineMaterial({
        color,
        linewidth: active ? 3 : 2,
        depthTest: false,
        transparent: true,
        opacity: active ? 1 : 0.7,
      }),
    ),
    active ? 5 : 4,
  );
}
/** The ends of each stretch between one point and the next. */
const stretches = (points: number[][]) =>
  points
    .slice(1)
    .flatMap((point, i) => [...points[i].slice(0, 3), ...point.slice(0, 3)]);

export const pathLine = (points: number[][], active: boolean) =>
  line(stretches(points), active ? SELECTED : PATH, active);

export const cameraPath = (points: number[][], use: CameraUse) =>
  line(stretches(points), cameraColors[use], use !== "other");
/** Changes where a line goes, and keeps what draws it. */
export const redrawPath = (path: LineSegments2, points: number[][]) =>
  path.geometry.setPositions(stretches(points));

/** A camera that looks down -Z, with its picture at a distance of 1. */
export function cameraOutline(use: CameraUse) {
  const corners = [
    [-1, -1, -1],
    [1, -1, -1],
    [1, 1, -1],
    [-1, 1, -1],
  ];
  const picture = stretches([...corners, corners[0]]),
    sides = corners.flatMap((corner) => [0, 0, 0, ...corner]),
    top = stretches([corners[3], [0, 1.5, -1], corners[2]]);
  return line([...picture, ...sides, ...top], cameraColors[use], true);
}

/** The game ignores height here, so a flat circle shows the whole area. */
export function areaCircle([x, y, z]: number[], radius: number) {
  const points = new THREE.EllipseCurve(0, 0, radius, radius)
    .getPoints(64)
    .map((point) => [x + point.x, y, z + point.y]);
  return line(stretches(points), AREA);
}

/** A number at a point that keeps its size on screen. */
export function pointNumber(
  number: number,
  [x, y, z]: number[],
  isChosen = false,
) {
  const size = 64,
    canvas = document.createElement("canvas"),
    context = canvas.getContext("2d")!;
  canvas.width = canvas.height = size;
  context.fillStyle = isChosen ? "#ffa057" : "#222831";
  context.strokeStyle = "#ffa057";
  context.lineWidth = 5;
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.fillStyle = isChosen ? "#222831" : "#ffffff";
  context.font = `600 ${number > 9 ? 28 : 34}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(number), size / 2, size / 2 + 2);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas),
      depthTest: false,
      sizeAttenuation: false,
    }),
  );
  sprite.position.set(x, y, z);
  sprite.scale.setScalar(0.035);
  return overlay(sprite, 6);
}

type UseOf = (row: Asset) => NodeUse;

/** The links between nodes, with those of the selected ones on top. */
export function graphLines(nodes: Asset[], selected: string[], useOf: UseOf) {
  const byId = new Map(nodes.map((row) => [row.id, row]));
  const lines = new Map<
    string,
    { row: Asset; active: boolean; ends: number[] }
  >();
  for (const row of nodes)
    for (const { id } of neighborNodes(row)) {
      const other = byId.get(id);
      // Neighbors name each other, so half of the links draw them all.
      if (!other || other.index < row.index) continue;
      const active = selected.includes(row.id) || selected.includes(id),
        key = active ? "active" : useOf(row);
      const line = lines.get(key) ?? { row, active, ends: [] };
      line.ends.push(...row.position, ...other.position);
      lines.set(key, line);
    }
  return [...lines.values()].map(({ row, active, ends }) =>
    line(ends, active ? SELECTED : USES[useOf(row)], active),
  );
}

/** Large enough to click beside characters, which are about 100 units tall. */
const NODE_SIZE = 14;
/** From further away than this, a point keeps its size on screen. */
const FULL_SIZE_DISTANCE = 2200;
export const nodeScale = (distance: number) =>
  Math.max(1, distance / FULL_SIZE_DISTANCE);
export const nodeColor = (use: NodeUse, active: boolean) =>
  active ? SELECTED : USES[use];
export const nodeMarker = (use: NodeUse) =>
  overlay(
    new THREE.Mesh(
      new THREE.OctahedronGeometry(NODE_SIZE),
      new THREE.MeshBasicMaterial({
        color: USES[use],
        depthTest: false,
        transparent: true,
      }),
    ),
    4,
  );
