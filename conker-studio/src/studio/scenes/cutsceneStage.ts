import * as THREE from "three";
import { animationClip } from "../../models/animationNames.ts";
import { headTurns } from "../../models/headTurn.ts";
import { openJaw, slideJaw } from "../../models/jaw.ts";
import {
  jointMatrices,
  mixPoses,
  poseAt,
  skinMatrices,
  transform,
} from "../../models/playback.ts";
import type { AnimationClip, ViewerModel } from "../../viewer/viewerTypes.ts";
import type { FaceModel } from "../types.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { modelViewer, readViewerBytes } from "../desktopViewer.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import type { Cutscene } from "./cutscene.ts";
import {
  actorAt,
  readCast,
  type ActorState,
  type Cast,
  type CastMember,
} from "./cutsceneActors.ts";
import {
  faceAt,
  readFace,
  speakerCues,
  type Face,
  type FaceState,
} from "./cutsceneFaces.ts";
import {
  hiddenJoints,
  partAt,
  partClips,
  partModel,
  readParts,
  wornAt,
  type PartState,
  type WornPart,
} from "./cutsceneParts.ts";
import { mouthCues, type MouthCue } from "./cutsceneSpeech.ts";
import { radians } from "./sceneGeometry.ts";

export type SolidMesh = THREE.Mesh<
  THREE.BufferGeometry,
  THREE.MeshBasicMaterial
>;
export interface Body {
  model: ViewerModel;
  /** One mesh for each part, numbered in its user data. */
  template: THREE.Group;
  /** The material of a part with another picture. Null if it has none. */
  material: (
    mesh: SolidMesh,
    image: string,
  ) => Promise<THREE.MeshBasicMaterial | null>;
}
/** The mouth shapes of a model, as the reader stores them. */
interface MouthShapes {
  /** By part: a vertex of its mesh and its place in each shape. */
  parts: Record<number, [vertex: number, place: number][]>;
  shapes: number[][][];
}
interface FaceMaterials {
  slot: number;
  /** For a number without a picture that this part can show. */
  usual: THREE.MeshBasicMaterial;
  pictures: Map<number, THREE.MeshBasicMaterial>;
}
/** A model on a joint of a figure, or on a joint of another of its parts. */
interface FigurePart {
  /** Each time it is worn. */
  worn: WornPart[];
  object: THREE.Group;
  model: ViewerModel;
  clips: Map<number, AnimationClip | null>;
  joints: number[][];
  posed: string;
}
interface Figure {
  member: CastMember;
  face: Face | null;
  shapes: MouthShapes | null;
  jaw: number | undefined;
  /** By part, for the parts that show one of the pictures of its face. */
  materials: Map<number, FaceMaterials>;
  object: THREE.Group;
  model: ViewerModel;
  clips: Map<number, AnimationClip | null>;
  parts: FigurePart[];
  /** Where each joint is, for whatever it holds. */
  joints: number[][];
  /** The pose that is drawn, so that it is not worked out twice. */
  posed: string;
}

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

/** How far each vertex of a part is from where its joint holds it at rest. */
function mouthOffsets(
  { parts, shapes }: MouthShapes,
  part: number,
  { from, to, amount }: FaceState["mouth"],
) {
  const [rest] = shapes,
    before = shapes[from] ?? rest,
    after = shapes[to] ?? rest;
  return new Map(
    (parts[part] ?? []).map(([vertex, place]) => [
      vertex,
      // The game stores whole numbers.
      before[place].map(
        (value, axis) =>
          Math.trunc(value + (after[place][axis] - value) * amount) -
          rest[place][axis],
      ),
    ]),
  );
}

function setPose(
  figure: Figure,
  { motion, old, head }: ActorState,
  face: FaceState | null,
  hidden: number[],
) {
  const wanted = JSON.stringify([
    motion,
    old,
    head,
    face?.mouth,
    face?.jaw,
    hidden,
  ]);
  if (figure.posed === wanted) return;
  figure.posed = wanted;
  const { model, member, clips, object, shapes } = figure,
    body = member.actor.body!,
    jaw = face?.jaw ?? 0,
    sample = ({ animation, frame }: ActorState["motion"]) =>
      poseAt(model, clips.get(animation) ?? null, frame);
  const pose = old
    ? mixPoses(sample(motion), sample(old), old.weight)
    : sample(motion);
  figure.joints = jointMatrices(
    model,
    openJaw(body, pose, figure.jaw, jaw),
    head ? headTurns(body, head) : [],
  );
  slideJaw(body, figure.joints, jaw);
  moveVertices(
    object,
    model,
    // Parts are still on a joint that does not show.
    figure.joints.map((joint, i) =>
      hidden.includes(i) ? shrink(joint) : joint,
    ),
    (part) => (shapes && face ? mouthOffsets(shapes, part, face.mouth) : null),
  );
}

/** Draws all that is on a joint as one point, as actor_hide_joints does. */
const shrink = (joint: number[]) =>
  joint.map((value, i) => (i % 4 === 3 ? value : 0));

function moveVertices(
  object: THREE.Group,
  model: ViewerModel,
  joints: number[][],
  offsetsOf?: (part: number) => Map<number, number[]> | null,
) {
  const skin = skinMatrices(model, joints);
  for (const mesh of meshes(object)) {
    const { position } = mesh.geometry.attributes,
      offsets = offsetsOf?.(mesh.userData.part);
    const { vertices, indices } = model.parts[mesh.userData.part],
      // A mesh that blends has a vertex for each corner of a face.
      order = mesh.geometry.index ? vertices.keys() : indices;
    let at = 0;
    for (const i of order) {
      const [x, y, z, , , , , , joint] = vertices[i],
        [byX, byY, byZ] = offsets?.get(i) ?? [0, 0, 0],
        moved = [x + byX, y + byY, z + byZ],
        [atX, atY, atZ] = skin[joint]
          ? transform(skin[joint], ...moved)
          : moved;
      position.setXYZ(at++, atX, atY, atZ);
    }
    position.needsUpdate = true;
    // A click and a selection box measure the shape again.
    mesh.geometry.boundingBox = null;
    mesh.geometry.boundingSphere = null;
  }
}

function setPartPose(part: FigurePart, { motion, old }: PartState) {
  const wanted = JSON.stringify([motion, old]);
  if (!motion || part.posed === wanted) return;
  part.posed = wanted;
  const { model, clips, object } = part,
    sample = ({ animation, frame }: NonNullable<PartState["motion"]>) =>
      poseAt(model, clips.get(animation) ?? null, frame),
    pose = old
      ? mixPoses(sample(motion), sample(old), old.weight)
      : sample(motion);
  part.joints = jointMatrices(model, pose);
  moveVertices(object, model, part.joints);
}

const jointMatrix = (joint: number[]) => {
  const [a, b, c, d, e, f, g, h, i, j, k, l] = joint;
  return new THREE.Matrix4().set(
    a,
    b,
    c,
    d,
    e,
    f,
    g,
    h,
    i,
    j,
    k,
    l,
    0,
    0,
    0,
    1,
  );
};

/** Shows the pictures of the eyes. */
function setPictures({ object, materials }: Figure, { pictures }: FaceState) {
  for (const mesh of meshes(object)) {
    const part = materials.get(mesh.userData.part);
    if (part)
      mesh.userData.solid =
        part.pictures.get(pictures[part.slot]) ?? part.usual;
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

function dispose({ object, parts }: Figure) {
  for (const group of [object, ...parts.map((part) => part.object)]) {
    group.removeFromParent();
    for (const mesh of meshes(group)) {
      mesh.geometry.dispose();
      mesh.userData.faded?.dispose();
    }
  }
}

/** A copy of a body with vertices of its own to move. */
function cloneBody({ template }: Body) {
  const object = template.clone();
  object.matrixAutoUpdate = false;
  object.visible = false;
  for (const mesh of meshes(object)) {
    mesh.geometry = mesh.geometry.clone();
    mesh.frustumCulled = false;
  }
  return object;
}

/** The characters of a cutscene, each with a body of its own to move. */
export function createCutsceneStage(
  studio: StudioController,
  root: THREE.Group,
  body: (model: string) => Promise<Body | null>,
) {
  let cast: Cast = new Map(),
    figures = new Map<number, Figure>(),
    /** Each opening has its own, as one cutscene can open twice. */
    opening: symbol | null = null;
  const shapeFiles = new Map<string, Promise<MouthShapes | null>>();

  /** Prepares every picture that a face shows, so that none comes late. */
  async function loadPictures(
    { looks }: Face,
    { slots }: FaceModel,
    { template, material }: Body,
  ) {
    const materials: Figure["materials"] = new Map();
    await Promise.all(
      meshes(template).map(async (mesh) => {
        const [slot, images] = slots[mesh.userData.part] ?? [];
        if (slot === undefined) return;
        const pictures = new Map<number, THREE.MeshBasicMaterial>(),
          numbers = new Set(looks.map((look) => look.pictures[slot]));
        await Promise.all(
          [...numbers].map(async (number) => {
            const image = images![number],
              found = image && (await material(mesh, image));
            if (found) pictures.set(number, found);
          }),
        );
        materials.set(mesh.userData.part, {
          slot,
          usual: mesh.material,
          pictures,
        });
      }),
    );
    return materials;
  }
  /** Without its shapes a figure still acts, and the next one tries again. */
  function loadShapes(file: string) {
    if (!shapeFiles.has(file))
      shapeFiles.set(
        file,
        readViewerBytes(file)
          .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
          .catch((error) => {
            console.warn("Mouth shapes unavailable", file, error);
            shapeFiles.delete(file);
            return null;
          }),
      );
    return shapeFiles.get(file)!;
  }

  /** The parts of a figure. One without a model is left out. */
  async function loadParts(
    member: CastMember,
    face: Face | null,
    cutscene: Cutscene,
  ) {
    const bySource = Map.groupBy(
        readParts(member, face, studio.catalog, cutscene),
        ({ set, model }) => set + ":" + model,
      ),
      parts = await Promise.all(
        [...bySource.values()].map(async (worn): Promise<FigurePart | null> => {
          const { model: number } = worn[0],
            lengths = studio.catalog.partMotions[number] ?? [],
            found = await body(partModel(number));
          if (!found) return null;
          const { model } = found,
            clips = new Map(
              await Promise.all(
                partClips(member, worn[0]).map(
                  async (clip) =>
                    [
                      clip,
                      lengths[clip] == null
                        ? null
                        : await modelViewer().motion(
                            model,
                            `part-${number}-${clip}.json`,
                          ),
                    ] as const,
                ),
              ),
            );
          const object = cloneBody(found);
          return { worn, object, model, clips, joints: [], posed: "" };
        }),
      );
    return parts.filter((part) => part !== null);
  }

  async function join(
    member: CastMember,
    cutscene: Cutscene,
    cues: MouthCue[] | undefined,
  ): Promise<Figure | null> {
    if (member.actor.body === null) return null;
    const found = await body(characterModel(member.actor.body));
    if (!found) return null;
    const faceModel = studio.catalog.faces[member.actor.body],
      face = faceModel && readFace(member, faceModel, cutscene, cues);
    const { model } = found,
      object = cloneBody(found);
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
    return {
      member,
      face: face ?? null,
      jaw: faceModel?.jaw,
      shapes: faceModel?.shapes ? await loadShapes(faceModel.shapes) : null,
      materials: face ? await loadPictures(face, faceModel, found) : new Map(),
      object,
      model,
      clips,
      parts: await loadParts(member, face ?? null, cutscene),
      joints: [],
      posed: "",
    };
  }

  const jointOf = ({ joints, object }: Figure, joint: number) =>
    joints[joint] && jointMatrix(joints[joint]).premultiply(object.matrix);
  /** Where a part holds another one. Without it the other cannot be. */
  function jointOfPart(
    figure: Figure,
    states: Map<FigurePart, PartState>,
    { set, joint }: NonNullable<PartState["on"]>,
  ) {
    const [holder, state] =
        [...states].find(([part]) => part.worn[0].set === set) ?? [],
      place = state && jointOf(figure, state.joint);
    return (
      holder?.joints[joint] &&
      place?.multiply(jointMatrix(holder.joints[joint]))
    );
  }
  /** Puts the parts of a figure on it, once it is in its own place. */
  function placeParts(figure: Figure, time: number, shown: boolean) {
    const state = actorAt(cast, figure.member.actor.id, time),
      states = new Map<FigurePart, PartState>();
    for (const part of figure.parts) {
      const worn = wornAt(part.worn, time);
      part.object.visible = false;
      if (!worn || !state || !shown) continue;
      const lengths = studio.catalog.partMotions[worn.model],
        partState = partAt(figure.member, worn, lengths, state, time);
      setPartPose(part, partState);
      states.set(part, partState);
    }
    for (const [part, { joint, on }] of states) {
      const place = on
        ? jointOfPart(figure, states, on)
        : jointOf(figure, joint);
      if (!place) continue;
      part.object.matrix.copy(place);
      part.object.matrixWorldNeedsUpdate = true;
      part.object.visible = true;
      setOpacity(part.object, state!.opacity);
    }
  }

  /** Where a figure stands, after the one that holds it. */
  function place(id: number, time: number, placed: Map<number, boolean>) {
    if (placed.has(id)) return placed.get(id)!;
    // Two that hold each other would never end.
    placed.set(id, false);
    const figure = figures.get(id),
      state = actorAt(cast, id, time);
    if (!figure || !state) return false;
    const face = figure.face && faceAt(figure.face, time),
      worn = figure.parts.flatMap((part) => wornAt(part.worn, time) ?? []);
    setPose(figure, state, face, hiddenJoints(worn));
    if (face) setPictures(figure, face);
    setOpacity(figure.object, state.opacity);
    const { matrix } = figure.object,
      size = new THREE.Vector3(...state.scale);
    if (state.carrier) {
      const carrier = figures.get(state.carrier.id);
      if (!carrier || !place(state.carrier.id, time, placed)) return false;
      const held = carrier.joints[state.carrier.joint];
      if (!held) return false;
      matrix.copy(jointMatrix(held)).premultiply(carrier.object.matrix);
      const at = new THREE.Vector3().setFromMatrixPosition(matrix);
      const axes = [0, 1, 2].map((axis) =>
        new THREE.Vector3().setFromMatrixColumn(matrix, axis).normalize(),
      );
      matrix.makeBasis(axes[0], axes[1], axes[2]).setPosition(at).scale(size);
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
    /** Finds the bodies and animations. False if another opening followed. */
    async open(id: string, cutscene: Cutscene, scene: number) {
      this.close();
      const own = Symbol();
      opening = own;
      const { actors, motions, records } = studio.catalog,
        next = readCast(cutscene, actors[scene], motions),
        cues = speakerCues(
          id,
          cutscene,
          mouthCues(cutscene, records, studio.edited),
        ),
        joined = await Promise.all(
          [...next].map(
            async ([id, member]) =>
              [id, await join(member, cutscene, cues.get(id))] as const,
          ),
        );
      if (opening !== own) {
        for (const [, figure] of joined) if (figure) dispose(figure);
        return false;
      }
      cast = next;
      for (const [id, figure] of joined) {
        if (!figure) continue;
        figures.set(id, figure);
        root.add(figure.object, ...figure.parts.map((part) => part.object));
      }
      return true;
    },
    close() {
      opening = null;
      cast = new Map();
      figures.forEach(dispose);
      figures = new Map();
    },
    /** The body of each actor and what it wears. */
    objects: () =>
      [...figures].map(([id, { object, parts }]) => ({
        id,
        object,
        parts: parts.map((part) => part.object),
      })),
    pose(time: number, shown: boolean) {
      const placed = new Map<number, boolean>();
      for (const [id, figure] of figures) {
        const { object } = figure;
        object.visible = place(id, time, placed) && shown;
        placeParts(figure, time, object.visible);
      }
    },
  };
}
