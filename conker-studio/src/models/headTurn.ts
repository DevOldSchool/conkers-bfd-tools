import type { JointTurn } from "./playback.ts";

export interface HeadAngles {
  pitch: number;
  yaw: number;
  roll: number;
}
/** A joint, the joint it turns away from and the axes it uses. */
type Head = [joint: number, against: number, axes?: keyof typeof turnAxes];

/** The turns about X, Y and Z for each way that 15038620 applies angles. */
const turnAxes = {
  usual: ({ pitch, yaw, roll }: HeadAngles) => [-pitch, yaw, roll],
  sideways: ({ pitch, yaw, roll }: HeadAngles) => [roll, yaw, pitch],
  mirrored: ({ pitch, yaw, roll }: HeadAngles) => [roll, yaw, -pitch],
  lying: ({ pitch, yaw, roll }: HeadAngles) => [-yaw, roll, -pitch],
};

/** The head joints of each bank 01 model (15036CE8 and 15036F34). */
const heads: [models: number[], joints: Head[]][] = [
  [
    [
      0, 59, 117, 128, 136, 144, 150, 152, 156, 157, 159, 160, 176, 177, 178,
      180,
    ],
    [[12, 0]],
  ],
  [
    [12, 22, 34, 54, 88, 91, 94, 105, 118, 125, 135, 151, 162, 164, 179],
    [[4, 3]],
  ],
  [
    [17, 20, 134, 153],
    [
      [4, 3],
      [5, 4],
    ],
  ],
  [[45, 49, 58], [[5, 4]]],
  [[90, 95, 141], [[3, 2]]],
  [[41], [[2, 1]]],
  [[74], [[1, 0]]],
  [[124], [[1, 0, "lying"]]],
  [[83], [[5, 0]]],
  [[80], [[13, 2]]],
  [[33], [[25, 24]]],
  [[121], [[27, 26]]],
  [[84], [[29, 28]]],
  [[139], [[33, 32]]],
  [[68], [[3, 3]]],
  [
    [123],
    [
      [3, 2],
      [22, 22, "mirrored"],
      [26, 26, "sideways"],
    ],
  ],
];
const byModel = new Map(
  heads.flatMap(([models, joints]) => models.map((model) => [model, joints])),
);

/** Turns about Z, then X, then Y, as a row-major matrix. */
function rotation(degrees: number[]) {
  const [[sinX, cosX], [sinY, cosY], [sinZ, cosZ]] = degrees.map((angle) => {
    const radians = (angle * Math.PI) / 180;
    return [Math.sin(radians), Math.cos(radians)];
  });
  return [
    cosY * cosZ + sinY * sinX * sinZ,
    sinY * sinX * cosZ - cosY * sinZ,
    sinY * cosX,
    cosX * sinZ,
    cosX * cosZ,
    -sinX,
    cosY * sinX * sinZ - sinY * cosZ,
    sinY * sinZ + cosY * sinX * cosZ,
    cosY * cosX,
  ];
}

/** How a cutscene turns a character's head. Some models have none to turn. */
export const headTurns = (model: number, angles: HeadAngles): JointTurn[] =>
  (byModel.get(model) ?? []).map(([joint, against, axes = "usual"]) => ({
    joint,
    against,
    rotation: rotation(turnAxes[axes](angles)),
  }));
