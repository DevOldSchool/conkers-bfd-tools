import type {
  AnimationTrack,
  SkeletonJoint,
  AnimationClip,
  ViewerModel,
} from "../viewer/viewerTypes.ts";
// Shared by the desktop viewer, Node exports and animation regression checks.
type Read = (key: string) => Uint8Array | Promise<Uint8Array | ArrayBuffer>;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
/** Tracks as the reader stores them. Checks them against the model's joints. */
function parseTracks(model: ViewerModel, bytes: Uint8Array | ArrayBuffer) {
  const tracks: AnimationTrack[] = JSON.parse(new TextDecoder().decode(bytes));
  for (const [joint, path, times, values] of tracks)
    if (
      !model.joints[joint] ||
      !Array.isArray(times) ||
      !times.length ||
      !times.every(Number.isFinite) ||
      !Array.isArray(values) ||
      values.length !== times.length ||
      !values.every(
        (keyframe) =>
          Array.isArray(keyframe) &&
          keyframe.length === (path === "rotation" ? 4 : 3) &&
          keyframe.every(Number.isFinite),
      ) ||
      !["rotation", "translation", "scale"].includes(path)
    )
      throw Error("Invalid clip");
  return tracks;
}
const lastKey = (tracks: AnimationTrack[]) =>
  Math.max(0, ...tracks.map(([, , times]) => times.at(-1)!));
const frameCount = (tracks: AnimationTrack[]) =>
  1 + Math.round(lastKey(tracks) * 30);
/** A file that the reader has already fitted to the model's rig. */
export async function loadFitted(
  model: ViewerModel,
  key: string,
  read: Read,
): Promise<AnimationClip> {
  const tracks = parseTracks(model, await read(key));
  return { tracks, frames: frameCount(tracks), n: -1 };
}
export async function loadClip(
  model: ViewerModel,
  clipIndex: number,
  read: Read,
) {
  if (clipIndex < 0) return null;
  if (!model.animations.has(clipIndex))
    model.animations.set(
      clipIndex,
      (async () => {
        const tracks = parseTracks(
          model,
          await read(model.rec.clips[clipIndex]),
        );
        for (const [joint, path, , values] of tracks) {
          // Shared archive tracks are absolute in the source rig. Translation
          // deltas are multiples of 1/32. Recover them before applying the
          // target bind to avoid carrying source float32 rounding into GLB.
          if (model.shared && path === "translation") {
            const source = model.shared.bind[joint],
              target = model.joints[joint][1];
            for (const point of values)
              for (let axis = 0; axis < 3; axis++)
                point[axis] = Math.fround(
                  target[axis] +
                    Math.round((point[axis] - source[axis]) * 32) / 32,
                );
          }
        }
        return { tracks, frames: frameCount(tracks), n: clipIndex };
      })(),
    );
  if (model.animations.size > 64)
    model.animations.delete(model.animations.keys().next().value!);
  return model.animations.get(clipIndex)!;
}
// Affine joint matrices, row-major.
function compose(parent: number[], local: number[]) {
  const result = [];
  for (let i = 0; i < 12; i += 4)
    for (let j = 0; j < 4; j++)
      result[i + j] =
        parent[i] * local[j] +
        parent[i + 1] * local[j + 4] +
        parent[i + 2] * local[j + 8] +
        (j === 3 ? parent[i + 3] : 0);
  return result;
}
export const transform = (matrix: number[], ...[x, y, z]: number[]) => [
  x * matrix[0] + y * matrix[1] + z * matrix[2] + matrix[3],
  x * matrix[4] + y * matrix[5] + z * matrix[6] + matrix[7],
  x * matrix[8] + y * matrix[9] + z * matrix[10] + matrix[11],
];
export function bindChannels([, translation]: SkeletonJoint) {
  return {
    translation,
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  };
}
type Channels = ReturnType<typeof bindChannels>;
/** Where each joint is, from its parent. */
export type Pose = Channels[];
function interpolate(
  path: AnimationTrack[1],
  before: number[],
  after: number[],
  weight: number,
) {
  let afterWeight = weight,
    beforeWeight = 1 - weight;
  if (path === "rotation") {
    const dot = before.reduce(
        (sum, value, component) => sum + value * after[component],
        0,
      ),
      angle = Math.acos(Math.min(1, Math.abs(dot)));
    if (angle > 0.001) {
      beforeWeight = Math.sin(beforeWeight * angle) / Math.sin(angle);
      afterWeight = Math.sin(afterWeight * angle) / Math.sin(angle);
    }
    if (dot < 0) afterWeight = -afterWeight;
  }
  return before.map(
    (value, component) => value * beforeWeight + after[component] * afterWeight,
  );
}
// The viewport and local transform curves sample the same retargeted tracks.
export function sampleTrack(
  [, path, times, values]: AnimationTrack,
  time: number,
) {
  let next = 0;
  while (next < times.length - 1 && times[next] < time) next++;
  const before = values[Math.max(0, next - 1)],
    after = values[next];
  const weight = next
    ? clamp(
        (time - times[next - 1]) / (times[next] - times[next - 1] || 1),
        0,
        1,
      )
    : 0;
  return interpolate(path, before, after, weight);
}
/** The place of every joint, from its parent, at a frame of a clip. */
function sampleClip(model: ViewerModel, clip: AnimationClip, frame: number) {
  const channels = model.joints.map(bindChannels);
  for (const track of clip.tracks)
    channels[track[0]][track[1]] = sampleTrack(track, frame / 30);
  return channels;
}
/** The game adds weighted quaternions and does not even out the turn. */
function mixRotations(from: number[], to: number[], weight: number) {
  const dot = from.reduce((sum, value, i) => sum + value * to[i], 0),
    mixed = from.map(
      (value, i) => value * (1 - weight) + to[i] * (dot < 0 ? -weight : weight),
    ),
    length = Math.hypot(...mixed);
  return mixed.map((value) => value / length);
}
/** Every joint on the way from one pose to another (150A81D0). */
export const mixPoses = (from: Channels[], to: Channels[], weight: number) =>
  from.map((joint, i): Channels => ({
    translation: interpolate(
      "translation",
      joint.translation,
      to[i].translation,
      weight,
    ),
    rotation: mixRotations(joint.rotation, to[i].rotation, weight),
    scale: interpolate("scale", joint.scale, to[i].scale, weight),
  }));
/** A loop leads from its last frame back to its first. */
export function poseAt(
  model: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
) {
  if (!clip) return model.joints.map(bindChannels);
  const last = clip.frames - 1;
  if (frame <= last || !last) return sampleClip(model, clip, frame);
  return mixPoses(
    sampleClip(model, clip, last),
    sampleClip(model, clip, 0),
    frame - last,
  );
}
/** A joint that turns away from another, whatever its clip says. */
export interface JointTurn {
  joint: number;
  against: number;
  /** A 3 by 3 matrix, row-major. */
  rotation: number[];
}
export function jointMatrices(
  model: ViewerModel,
  channels: Channels[],
  turns: JointTurn[] = [],
) {
  const world: number[][] = [];
  for (const [joint, channel] of channels.entries()) {
    const {
      translation,
      rotation: [x, y, z, w],
      scale: [scaleX, scaleY, scaleZ],
    } = channel;
    const [parent] = model.joints[joint];
    const local = [
      (1 - 2 * y * y - 2 * z * z) * scaleX,
      2 * (x * y - z * w) * scaleY,
      2 * (x * z + y * w) * scaleZ,
      translation[0],
      2 * (x * y + z * w) * scaleX,
      (1 - 2 * x * x - 2 * z * z) * scaleY,
      2 * (y * z - x * w) * scaleZ,
      translation[1],
      2 * (x * z - y * w) * scaleX,
      2 * (y * z + x * w) * scaleY,
      (1 - 2 * x * x - 2 * y * y) * scaleZ,
      translation[2],
    ];
    world[joint] = parent >= 0 ? compose(world[parent], local) : local;
    const turn = turns.find((turn) => turn.joint === joint);
    if (!turn) continue;
    const [a, b, c, d, e, f, g, h, i] = turn.rotation,
      turned = compose(world[turn.against], [
        a,
        b,
        c,
        0,
        d,
        e,
        f,
        0,
        g,
        h,
        i,
        0,
      ]);
    for (const axis of [3, 7, 11]) turned[axis] = world[joint][axis];
    world[joint] = turned;
  }
  return world;
}
/** Moves vertices from where they are stored to where their joint is. */
export const skinMatrices = (model: ViewerModel, world: number[][]) =>
  world.map((matrix, joint) => {
    const [, , pivot] = model.joints[joint],
      skinMatrix = matrix.slice(),
      off = transform(skinMatrix, ...pivot.map((value) => -value));
    skinMatrix[3] = off[0];
    skinMatrix[7] = off[1];
    skinMatrix[11] = off[2];
    return skinMatrix;
  });
export const bones = (
  model: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
) =>
  clip
    ? skinMatrices(model, jointMatrices(model, sampleClip(model, clip, frame)))
    : [];
