import * as THREE from "three";
import { animationClip } from "../../models/animationNames.ts";
import { headTurns } from "../../models/headTurn.ts";
import {
  jointMatrices,
  mixPoses,
  poseAt,
  skinMatrices,
  transform,
} from "../../models/playback.ts";
import type { AnimationClip, ViewerModel } from "../../viewer/viewerTypes.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { modelViewer } from "../desktopViewer.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import type { Cutscene } from "./cutscene.ts";
import {
  actorAt,
  readCast,
  type ActorState,
  type Cast,
  type CastMember,
} from "./cutsceneActors.ts";
import { radians } from "./sceneGeometry.ts";

export interface Body {
  model: ViewerModel;
  /** One mesh for each part, numbered in its user data. */
  template: THREE.Group;
}
interface Figure {
  member: CastMember;
  object: THREE.Group;
  model: ViewerModel;
  clips: Map<number, AnimationClip | null>;
  /** Where each joint is, for whatever it holds. */
  joints: number[][];
  /** The pose that is drawn, so that it is not worked out twice. */
  posed: string;
}

type SolidMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const meshes = (object: THREE.Object3D) => object.children as SolidMesh[];

/** The clip of an animation number, from the model or from its own file. */
async function loadMotion(
  { catalog }: StudioController,
  model: ViewerModel,
  { body }: CastMember["actor"],
  animation: number,
) {
  const [pair, , , file] = catalog.motions[body!]?.[animation] ?? [];
  if (pair === undefined) return null;
  const routes = catalog.data.items[model.id]?.routes ?? [],
    { key } = animationClip(routes, pair, animation),
    source = file ?? (key === undefined ? null : routes.indexOf(key));
  return source === null ? null : modelViewer().motion(model, source);
}

function setPose(figure: Figure, { motion, old, head }: ActorState) {
  const wanted = JSON.stringify([motion, old, head]);
  if (figure.posed === wanted) return;
  figure.posed = wanted;
  const { model, member, clips, object } = figure,
    sample = ({ animation, frame }: ActorState["motion"]) =>
      poseAt(model, clips.get(animation) ?? null, frame);
  const pose = old
    ? mixPoses(sample(motion), sample(old), old.weight)
    : sample(motion);
  figure.joints = jointMatrices(
    model,
    pose,
    head ? headTurns(member.actor.body!, head) : [],
  );
  const skin = skinMatrices(model, figure.joints);
  for (const mesh of meshes(object)) {
    const { position } = mesh.geometry.attributes;
    for (const [i, [x, y, z, , , , , , joint]] of model.parts[
      mesh.userData.part
    ].vertices.entries()) {
      const [atX, atY, atZ] = skin[joint]
        ? transform(skin[joint], x, y, z)
        : [x, y, z];
      position.setXYZ(i, atX, atY, atZ);
    }
    position.needsUpdate = true;
    // A click and a selection box measure the shape again.
    mesh.geometry.boundingBox = null;
    mesh.geometry.boundingSphere = null;
  }
}

/** Every figure shares its model's materials until it has to fade. */
function setOpacity(object: THREE.Group, opacity: number) {
  for (const mesh of meshes(object)) {
    const solid: THREE.MeshBasicMaterial = (mesh.userData.solid ??=
      mesh.material);
    if (opacity === 1) {
      mesh.material = solid;
      continue;
    }
    const faded: THREE.MeshBasicMaterial = (mesh.userData.faded ??=
      solid.clone());
    faded.map = solid.map;
    faded.transparent = true;
    faded.opacity = opacity;
    faded.alphaTest = solid.alphaTest * opacity;
    mesh.material = faded;
  }
}

function dispose({ object }: Figure) {
  object.removeFromParent();
  for (const mesh of meshes(object)) {
    mesh.geometry.dispose();
    mesh.userData.faded?.dispose();
  }
}

/** The characters of a cutscene, each with a body of its own to move. */
export function createCutsceneStage(
  studio: StudioController,
  root: THREE.Group,
  body: (model: string) => Promise<Body | null>,
) {
  let cast: Cast = new Map(),
    figures = new Map<number, Figure>(),
    owner: Cutscene | null = null;

  async function join(member: CastMember): Promise<Figure | null> {
    if (member.actor.body === null) return null;
    const found = await body(characterModel(member.actor.body));
    if (!found) return null;
    const { model, template } = found,
      object = template.clone();
    object.matrixAutoUpdate = false;
    object.visible = false;
    for (const mesh of meshes(object)) {
      mesh.geometry = mesh.geometry.clone();
      mesh.frustumCulled = false;
    }
    const animations = new Set(member.takes.map((take) => take.animation)),
      clips = new Map(
        await Promise.all(
          [...animations].map(
            async (animation) =>
              [
                animation,
                await loadMotion(studio, model, member.actor, animation),
              ] as const,
          ),
        ),
      );
    return { member, object, model, clips, joints: [], posed: "" };
  }

  /** Where a figure stands, after the one that holds it. */
  function place(id: number, time: number, placed: Map<number, boolean>) {
    if (placed.has(id)) return placed.get(id)!;
    // Two that hold each other would never end.
    placed.set(id, false);
    const figure = figures.get(id),
      state = actorAt(cast, id, time);
    if (!figure || !state) return false;
    setPose(figure, state);
    setOpacity(figure.object, state.opacity);
    const { matrix } = figure.object,
      size = new THREE.Vector3(...state.scale);
    if (state.carrier) {
      const carrier = figures.get(state.carrier.id);
      if (!carrier || !place(state.carrier.id, time, placed)) return false;
      const held = carrier.joints[state.carrier.joint];
      if (!held) return false;
      const [a, b, c, d, e, f, g, h, i, j, k, l] = held;
      matrix
        .set(a, b, c, d, e, f, g, h, i, j, k, l, 0, 0, 0, 1)
        .premultiply(carrier.object.matrix);
      const axes = [0, 1, 2].map((axis) =>
        new THREE.Vector3().setFromMatrixColumn(matrix, axis).normalize(),
      );
      matrix
        .makeBasis(axes[0], axes[1], axes[2])
        .setPosition(
          new THREE.Vector3(d, h, l).applyMatrix4(carrier.object.matrix),
        )
        .scale(size);
    } else {
      const [x, y, z] = state.rotation.map(radians);
      matrix.compose(
        new THREE.Vector3(...state.position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YZX")),
        size,
      );
    }
    figure.object.matrixWorldNeedsUpdate = true;
    placed.set(id, state.opacity > 0);
    return state.opacity > 0;
  }

  return {
    /** Finds the bodies and animations. False if another cutscene followed. */
    async open(cutscene: Cutscene, scene: number) {
      this.close();
      owner = cutscene;
      const { actors, motions } = studio.catalog,
        next = readCast(cutscene, actors[scene], motions),
        joined = await Promise.all(
          [...next].map(
            async ([id, member]) => [id, await join(member)] as const,
          ),
        );
      if (owner !== cutscene) {
        for (const [, figure] of joined) if (figure) dispose(figure);
        return false;
      }
      cast = next;
      for (const [id, figure] of joined) {
        if (!figure) continue;
        figures.set(id, figure);
        root.add(figure.object);
      }
      return true;
    },
    close() {
      owner = null;
      cast = new Map();
      figures.forEach(dispose);
      figures = new Map();
    },
    objects: () =>
      [...figures].map(([id, { object }]): [number, THREE.Object3D] => [
        id,
        object,
      ]),
    pose(time: number, shown: boolean) {
      const placed = new Map<number, boolean>();
      for (const [id, { object }] of figures)
        object.visible = place(id, time, placed) && shown;
    },
  };
}
