import type { Pose } from "./playback.ts";

/** A model whose jaw turns about Z of its parent. The rest use their own X. */
const SIDEWAYS = 124;
/** A model whose mouth slides down, as these two joints, in place of a turn. */
const SLIDING = { model: 112, joints: [10, 11], unitsPerDegree: 0.1389 };

/** Opens a jaw further than its clip does (150A81D0). */
export function openJaw(
  character: number,
  pose: Pose,
  joint: number | undefined,
  degrees: number,
): Pose {
  if (!degrees || joint === undefined || character === SLIDING.model)
    return pose;
  const [x, y, z, w] = pose[joint].rotation,
    half = (degrees * Math.PI) / 360,
    sin = Math.sin(half),
    cos = Math.cos(half);
  return pose.with(joint, {
    ...pose[joint],
    rotation:
      character === SIDEWAYS
        ? [
            x * cos - y * sin,
            y * cos + x * sin,
            z * cos + w * sin,
            w * cos - z * sin,
          ]
        : [
            x * cos + w * sin,
            y * cos + z * sin,
            z * cos - y * sin,
            w * cos - x * sin,
          ],
  });
}
/** Moves the joints of a sliding mouth, once they are in place (15061D10). */
export function slideJaw(
  character: number,
  joints: number[][],
  degrees: number,
) {
  if (character !== SLIDING.model) return;
  for (const joint of SLIDING.joints)
    joints[joint][7] -= SLIDING.unitsPerDegree * degrees;
}
