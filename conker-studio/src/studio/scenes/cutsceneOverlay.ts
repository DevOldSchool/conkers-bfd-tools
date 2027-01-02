import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import {
  cameraAt,
  isPlaced,
  trackKind,
  type Cutscene,
  type CutsceneCamera,
} from "./cutscene.ts";
import type { Caption } from "./captions.ts";
import type { Bubble } from "./cutsceneSubtitles.ts";
import { disposeSceneResources, radians } from "./sceneGeometry.ts";
import type { CameraPoint } from "./cutsceneCameras.ts";
import type { Vector } from "./cutscenePath.ts";
import {
  cameraOutline,
  cameraPath,
  pointNumber,
  redrawPath,
  type CameraUse,
} from "./scenePaths.ts";

/** The shape of the picture on a television. */
const PICTURE = 4 / 3;
/** How large a camera is drawn, by its distance from the view. */
const OUTLINE_SIZE = 0.06;
const MIN_OUTLINE = 25;

/** Moves a point of a camera's path. */
export interface PointDrag {
  grab: () => void;
  /** Where it is during a drag. Nothing puts it back. */
  show: (to: Vector | null) => void;
  drop: (to: Vector) => void;
}

export interface CutsceneFrame {
  /** Of its scene script. */
  id: string;
  /** What tells one stage from another. */
  edits: string;
  cutscene: Cutscene;
  time: number;
  /** The track of the live camera. */
  live: number;
  /** Whether the view is the camera's own. */
  through: boolean;
  subtitles: Bubble[];
  captions: Caption[];
  /** The tracks and the subtitle that are picked out. */
  chosen: number[];
  chosenSubtitle: Bubble | null;
  /** The camera whose points have numbers. */
  chosenCamera: number | null;
  chosenPoint: number | null;
  /** Nothing if points cannot move now. */
  dragPoint: PointDrag | null;
}

function turn(
  object: THREE.Object3D,
  { position, direction, roll }: CutsceneCamera,
) {
  object.position.set(...position);
  const target = new THREE.Vector3(...position).add(
    new THREE.Vector3(...direction),
  );
  object.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().lookAt(object.position, target, object.up),
  );
  object.rotateZ(radians(roll));
}

/** Half the width and height of the picture at a distance of 1. */
const halfSize = ({ fieldOfView: { x, y } }: CutsceneCamera) => [
  Math.tan(radians(x) / 2),
  Math.tan(radians(y) / 2),
];

/** The camera the game would draw with. It sets both angles of the view. */
export function lookThrough(
  lens: THREE.PerspectiveCamera,
  shot: CutsceneCamera,
) {
  const [x, y] = halfSize(shot).map((half) => half * lens.near);
  turn(lens, shot);
  lens.projectionMatrix.makePerspective(-x, x, y, -y, lens.near, lens.far);
  lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
}

/** The largest picture that fits, in the middle of the viewport. */
export function pictureArea(width: number, height: number) {
  const wide = Math.min(width, height * PICTURE),
    high = wide / PICTURE;
  return [(width - wide) / 2, (height - high) / 2, wide, high] as const;
}

/** Pixels between a smaller picture and the edges of the viewport. */
const INSET_MARGIN = 14;
/** A smaller picture in the corner. Nothing if there is no room. */
export function insetArea(width: number, height: number) {
  const wide = Math.min(320, width * 0.3, height * 0.6);
  if (wide < 120) return null;
  return [
    width - wide - INSET_MARGIN,
    INSET_MARGIN,
    wide,
    wide / PICTURE,
  ] as const;
}

/** What is at a click: a track, or a point of its path. */
export type TrackPick = Pick<CameraPoint, "track"> & Partial<CameraPoint>;
/** How many pixels a click can miss a path by. */
const PICK_MARGIN = 5;

/** The cameras of a cutscene and their paths, seen from outside. */
export function createCutsceneOverlay() {
  const group = new THREE.Group(),
    paths = new THREE.Group(),
    outlines = new THREE.Group(),
    numbers = new THREE.Group();
  group.add(paths, outlines, numbers);
  group.visible = false;
  let drawn = "";
  return {
    group,
    draw(frame: CutsceneFrame | null, view: THREE.Vector3) {
      group.visible = !!frame && !frame.through;
      if (!group.visible || !frame) return;
      const { cutscene, live, chosen, chosenCamera, chosenPoint, time } = frame,
        { tracks } = cutscene,
        isCamera = (track: number) =>
          cutscene.tracks[track]?.kind === trackKind.camera,
        picked = chosen.filter(isCamera),
        look = JSON.stringify([
          frame.id,
          live,
          picked,
          chosenCamera,
          chosenPoint,
          tracks.map(({ kind, points }) => [kind, points.length]),
        ]);
      if (drawn !== look) {
        drawn = look;
        for (const old of [paths, outlines, numbers]) {
          disposeSceneResources(old);
          old.clear();
        }
        const useOf = (track: number): CameraUse =>
          picked.includes(track) ? "chosen" : track === live ? "live" : "other";
        for (const { kind, points, path, index } of tracks)
          if (kind === trackKind.camera && points.length > 1) {
            const line = cameraPath(path.line, useOf(index));
            line.userData = { track: index, path };
            paths.add(line);
          }
        for (const track of new Set([live, ...picked])) {
          const outline = cameraOutline(useOf(track));
          outline.userData.track = track;
          outlines.add(outline);
        }
        tracks[chosenCamera ?? -1]?.points.forEach((point, i) => {
          const number = pointNumber(i + 1, point, i === chosenPoint);
          number.userData = { track: chosenCamera, point: i };
          numbers.add(number);
        });
      }
      // A camera that is moved changes on each frame.
      for (const line of paths.children) {
        const { path } = tracks[line.userData.track];
        if (line.userData.path === path || !(line instanceof LineSegments2))
          continue;
        line.userData.path = path;
        redrawPath(line, path.line);
      }
      for (const number of numbers.children) {
        const { track, point } = number.userData,
          [x, y, z] = tracks[track].points[point];
        number.position.set(x, y, z);
      }
      for (const outline of outlines.children) {
        const camera = cameraAt(cutscene, outline.userData.track, time);
        outline.visible = !!camera;
        if (!camera) continue;
        turn(outline, camera);
        const [x, y] = halfSize(camera),
          depth = Math.max(
            MIN_OUTLINE,
            view.distanceTo(outline.position) * OUTLINE_SIZE,
          );
        outline.scale.set(x * depth, y * depth, depth);
      }
    },
    /** The camera at a click, and the point of its path. */
    pick(ray: THREE.Raycaster): TrackPick | undefined {
      if (!group.visible) return undefined;
      ray.params.Line2 = { threshold: PICK_MARGIN };
      // Numbers are drawn over the rest.
      const [hit] = [
        ...ray.intersectObjects(numbers.children),
        ...ray.intersectObjects([...outlines.children, ...paths.children]),
      ];
      const found = hit?.object.userData;
      return found && { track: found.track, point: found.point };
    },
    /** The space some tracks move in, or else all cameras and characters. */
    bounds({ tracks }: Cutscene, chosen: number[] = []) {
      const bounds = new THREE.Box3();
      for (const track of tracks)
        if (
          (chosen.length
            ? chosen.includes(track.index)
            : track.kind === trackKind.camera ||
              track.kind === trackKind.actor) &&
          isPlaced(track)
        )
          for (const point of track.path.line)
            bounds.expandByPoint(new THREE.Vector3(...point));
      return bounds;
    },
  };
}
