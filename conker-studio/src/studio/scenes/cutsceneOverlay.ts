import * as THREE from "three";
import {
  cameraAt,
  isPlaced,
  trackKind,
  type Cutscene,
  type CutsceneCamera,
} from "./cutscene.ts";
import type { Bubble } from "./cutsceneSubtitles.ts";
import { disposeSceneResources, radians } from "./sceneGeometry.ts";
import { cameraOutline, cameraPath, type CameraUse } from "./scenePaths.ts";

/** The shape of the picture on a television. */
const PICTURE = 4 / 3;
/** How large a camera is drawn, by its distance from the view. */
const OUTLINE_SIZE = 0.06;
const MIN_OUTLINE = 25;

export interface CutsceneFrame {
  /** Of its scene script. */
  id: string;
  /** What tells one set of edits to its speech from another. */
  edits: string;
  cutscene: Cutscene;
  time: number;
  /** The track of the live camera. */
  live: number;
  /** Whether the view is the camera's own. */
  through: boolean;
  subtitles: Bubble[];
  /** The tracks and the subtitle that are picked out. */
  chosen: number[];
  chosenSubtitle: Bubble | null;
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

/** How many pixels a click can miss a path by. */
const PICK_MARGIN = 5;

/** The cameras of a cutscene and their paths, seen from outside. */
export function createCutsceneOverlay() {
  const group = new THREE.Group(),
    paths = new THREE.Group(),
    outlines = new THREE.Group();
  group.add(paths, outlines);
  group.visible = false;
  let drawn = "",
    owner: Cutscene | null = null;
  return {
    group,
    draw(frame: CutsceneFrame | null, view: THREE.Vector3) {
      const shot = frame && cameraAt(frame.cutscene, frame.live, frame.time);
      group.visible = !!shot && !frame!.through;
      if (!group.visible || !frame) return;
      const { cutscene, live, chosen, time } = frame,
        isCamera = (track: number) =>
          cutscene.tracks[track]?.kind === trackKind.camera,
        picked = chosen.filter(isCamera),
        look = [live, ...picked].join();
      if (owner !== cutscene || drawn !== look) {
        owner = cutscene;
        drawn = look;
        for (const old of [paths, outlines]) {
          disposeSceneResources(old);
          old.clear();
        }
        const useOf = (track: number): CameraUse =>
          picked.includes(track) ? "chosen" : track === live ? "live" : "other";
        for (const { kind, points, path, index } of cutscene.tracks)
          if (kind === trackKind.camera && points.length > 1) {
            const line = cameraPath(path.line, useOf(index));
            line.userData.track = index;
            paths.add(line);
          }
        for (const track of new Set([live, ...picked])) {
          const outline = cameraOutline(useOf(track));
          outline.userData.track = track;
          outlines.add(outline);
        }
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
    /** The track of the camera at a click. */
    pick(ray: THREE.Raycaster): number | undefined {
      if (!group.visible) return undefined;
      ray.params.Line2 = { threshold: PICK_MARGIN };
      return ray.intersectObjects([...outlines.children, ...paths.children])[0]
        ?.object.userData.track;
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
