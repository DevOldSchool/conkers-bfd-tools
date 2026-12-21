import type {
  AnimationTrack,
  SkeletonJoint,
  AnimationClip,
  ViewerModel,
} from "../viewer/viewerTypes.ts";
// Shared by the desktop viewer, Node exports and animation regression checks.
type Read = (key: string) => Uint8Array | Promise<Uint8Array | ArrayBuffer>;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export async function loadClip(m: ViewerModel, n: number, read: Read) {
  if (n < 0) return null;
  if (!m.animations.has(n))
    m.animations.set(
      n,
      (async () => {
        const tracks: AnimationTrack[] = JSON.parse(
          new TextDecoder().decode(await read(m.rec.clips[n])),
        );
        let end = 0;
        for (const [idx, path, times, values] of tracks) {
          if (
            !m.joints[idx] ||
            !Array.isArray(times) ||
            !times.length ||
            !times.every(Number.isFinite) ||
            !Array.isArray(values) ||
            values.length !== times.length ||
            !values.every(
              (v) =>
                Array.isArray(v) &&
                v.length === (path === "rotation" ? 4 : 3) &&
                v.every(Number.isFinite),
            ) ||
            !["rotation", "translation", "scale"].includes(path)
          )
            throw Error("Invalid clip");
          // Shared archive tracks are absolute in the source rig. Translation
          // deltas are multiples of 1/32. Recover them before applying the
          // target bind to avoid carrying source float32 rounding into GLB.
          if (m.shared && path === "translation") {
            const source = m.shared.bind[idx],
              target = m.joints[idx][1];
            for (const point of values)
              for (let k = 0; k < 3; k++)
                point[k] = Math.fround(
                  target[k] + Math.round((point[k] - source[k]) * 32) / 32,
                );
          }
          end = Math.max(end, times.at(-1)!);
        }
        return { tracks, frames: 1 + Math.round(end * 30), n };
      })(),
    );
  if (m.animations.size > 64)
    m.animations.delete(m.animations.keys().next().value!);
  return m.animations.get(n)!;
}
// Affine joint matrices, row-major.
function compose(a: number[], b: number[]) {
  const c = [];
  for (let i = 0; i < 12; i += 4)
    for (let j = 0; j < 4; j++)
      c[i + j] =
        a[i] * b[j] +
        a[i + 1] * b[j + 4] +
        a[i + 2] * b[j + 8] +
        (j === 3 ? a[i + 3] : 0);
  return c;
}
export const transform = (a: number[], ...[x, y, z]: number[]) => [
  x * a[0] + y * a[1] + z * a[2] + a[3],
  x * a[4] + y * a[5] + z * a[6] + a[7],
  x * a[8] + y * a[9] + z * a[10] + a[11],
];
export function bindChannels([, translation]: SkeletonJoint) {
  return {
    translation,
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  };
}
// The viewport and local transform curves sample the same retargeted tracks.
export function sampleTrack(
  [, path, times, values]: AnimationTrack,
  time: number,
) {
  let j = 0;
  while (j < times.length - 1 && times[j] < time) j++;
  const a = values[Math.max(0, j - 1)],
    b = values[j];
  let r = j
      ? clamp((time - times[j - 1]) / (times[j] - times[j - 1] || 1), 0, 1)
      : 0,
    l = 1 - r;
  if (path === "rotation") {
    const dot = a.reduce((v, n, k) => v + n * b[k], 0),
      angle = Math.acos(Math.min(1, Math.abs(dot)));
    if (angle > 0.001) {
      l = Math.sin(l * angle) / Math.sin(angle);
      r = Math.sin(r * angle) / Math.sin(angle);
    }
    if (dot < 0) r = -r;
  }
  return a.map((n, k) => n * l + b[k] * r);
}
export function bones(
  m: ViewerModel,
  clip: AnimationClip | null,
  frame: number,
) {
  if (!clip) return [];
  const channels = m.joints.map(bindChannels);
  const time = frame / 30;
  for (const track of clip.tracks)
    channels[track[0]][track[1]] = sampleTrack(track, time);
  const world: number[][] = [];
  return channels.map(
    (
      { translation: t, rotation: [x, y, z, w], scale: [u, v, s] },
      i: number,
    ) => {
      const [parent, , pivot] = m.joints[i];
      const local = [
        (1 - 2 * y * y - 2 * z * z) * u,
        2 * (x * y - z * w) * v,
        2 * (x * z + y * w) * s,
        t[0],
        2 * (x * y + z * w) * u,
        (1 - 2 * x * x - 2 * z * z) * v,
        2 * (y * z - x * w) * s,
        t[1],
        2 * (x * z - y * w) * u,
        2 * (y * z + x * w) * v,
        (1 - 2 * x * x - 2 * y * y) * s,
        t[2],
      ];
      world[i] = parent >= 0 ? compose(world[parent], local) : local;
      const mat = world[i].slice(),
        off = transform(mat, ...pivot.map((x) => -x));
      mat[3] = off[0];
      mat[7] = off[1];
      mat[11] = off[2];
      return mat;
    },
  );
}
