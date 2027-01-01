/** X, Y, Z and whether the path runs straight from here. 0 is a curve. */
export type StoredPoint = [x: number, y: number, z: number, straight: number];
export type Vector = [number, number, number];

const { fround } = Math;
const sampleCount = 100;
// The game adds 0.01 up as a 32-bit float, so the last step is just below 1.
const steps = Array.from({ length: sampleCount }).reduce<number[]>(
  (list) => [...list, fround((list.at(-1) ?? 0) + fround(0.01))],
  [],
);

/** The curve through the middle two of four values, as the game writes it. */
function curve([p0, p1, p2, p3]: number[]) {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3,
    b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3,
    c = -0.5 * p0 + 0.5 * p2;
  return (t: number) => fround(((a * t + b) * t + c) * t + p1);
}
export function catmullRom(values: number[], t: number) {
  return curve(values)(t);
}

function lastAtOrBelow(distances: number[], distance: number) {
  let low = 0,
    high = distances.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (distances[middle] <= distance) low = middle;
    else high = middle - 1;
  }
  return low;
}
function along(from: Vector, to: Vector, t: number) {
  return from.map(
    (value, axis) => value + (to[axis] - value) * t,
  ) as unknown as Vector;
}
const space = (a: Vector, b: Vector) =>
  fround(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));

/**
 * A path measured the way the game does (15020388). How far something is along
 * it is a percentage of its length, not of its number of points.
 */
export function measurePath(points: StoredPoint[]) {
  const xyz = points.map(([x, y, z]): Vector => [x, y, z]);
  let length = 0;
  const segments = xyz.slice(0, -1).map((from, index) => {
    const to = xyz[index + 1],
      start = length;
    if (points[index][3]) {
      length = fround(length + space(from, to));
      return { samples: [from, to], distances: [start, length], back: 1 };
    }
    const axes = [0, 1, 2].map((axis) =>
      curve(
        [index - 1, index, index + 1, index + 2].map(
          (at) => xyz[Math.max(0, Math.min(at, xyz.length - 1))][axis],
        ),
      ),
    );
    const samples = [
      from,
      ...steps.map((t) => axes.map((at) => at(t)) as unknown as Vector),
    ];
    const distances = samples.map((sample, at) => {
      if (at) length = fround(length + space(samples[at - 1], sample));
      return length;
    });
    return { samples, distances, back: -1 };
  });
  const starts = [...segments.map(({ distances }) => distances[0]), length];
  /** The two samples that a place lies between. */
  function find(percent: number) {
    const distance = fround(
      fround(length * Math.max(0, Math.min(percent, 100))) * 0.01,
    );
    const { samples, distances, back } =
        segments[lastAtOrBelow(starts, distance)],
      at = lastAtOrBelow(distances, distance),
      span = distances[at + 1] - distances[at];
    return {
      from: samples[at],
      to: samples[at + 1],
      t: span ? (distance - distances[at]) / span : 0,
      back,
    };
  }
  return {
    /** Every sampled position, for drawing. */
    line: xyz.length < 2 ? xyz : segments.flatMap(({ samples }) => samples),
    position(percent: number): Vector {
      if (!segments.length) return xyz[0];
      const { from, to, t } = find(percent);
      return along(from, to, t);
    },
    /**
     * The turn, in degrees, that the game takes from the path for something
     * that faces along it. On a curve it measures backward (1501F950).
     */
    yaw(percent: number) {
      if (!segments.length) return 0;
      const { from, to, back } = find(percent);
      return (
        (Math.atan2((to[0] - from[0]) * back, (to[2] - from[2]) * back) * 180) /
        Math.PI
      );
    },
  };
}
