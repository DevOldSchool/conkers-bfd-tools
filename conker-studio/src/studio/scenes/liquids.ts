import type { Asset } from "../types.ts";
// Phase is in 30 Hz object updates. 1511A494 repeats the last position
// on reversal, then jumps from position zero to one full frame period.
export function sequenceFrame(
  {
    frames,
    period,
    bounce,
  }: { frames: number[]; period: number; bounce: boolean },
  tick: number,
) {
  const end = (frames.length - 1) * period;
  if (!bounce) return Math.floor(tick / period) % frames.length;
  const span = end + period;
  const phase =
    tick < period ? tick : period + ((tick - period) % (2 * end + 1));
  return Math.floor((phase < span ? phase : end - (phase - span)) / period);
}
const sin = (a: number) => Math.sin((a * Math.PI) / 128);

// 1511CB44 decreases a 16-bit phase by a wave-dependent step on the
// beach. Build the repeating orbit once so skipped frames cost no work.
function beachCycle() {
  const cycle: number[] = [],
    seen = new Map<number, number>();
  let phase = 0;
  while (!seen.has(phase)) {
    seen.set(phase, cycle.length);
    cycle.push(phase >> 8);
    phase =
      (phase - 2 * Math.floor(237 * (1.5 + 0.5 * sin((phase >> 8) + 109)))) &
      65535;
  }
  const start = seen.get(phase)!;
  return (tick: number) =>
    cycle[
      tick < start ? tick : start + ((tick - start) % (cycle.length - start))
    ];
}
const beach = beachCycle();
export function deformation(
  row: Partial<
    Pick<Asset, "rippleRadius" | "callbacks" | "scene" | "model" | "position">
  >,
  mesh: {
    geometry: import("three").BufferGeometry;
    material?: { opacity?: number };
  },
  pinned?: number[][],
) {
  const cb = row.callbacks?.[0];
  const lava = cb === "0x1511A838" && row.rippleRadius;
  const ocean = cb === "0x1511CB44" && [4, 19].includes(row.scene!);
  const shore = cb === "0x1511D394" && row.scene === 4;
  if (!lava && !ocean && !shore) return;
  const g = (mesh.geometry = mesh.geometry.clone());
  const attr = shore ? g.attributes.uv : g.attributes.position;
  const base = attr.array.slice(),
    out = attr.array;
  const foam = ocean && row.scene === 4 && /-0[56]$/.test(row.model!);

  // The animation layers include red authoring colours. Keep the
  // opacity channel while shading surf from its texture.
  const colors = g.attributes.color;
  if ((foam || shore) && colors) {
    for (let i = 0; i < colors.count; i++)
      if (colors.getX(i) > 0.8 && colors.getY(i) === 0 && colors.getZ(i) === 0)
        colors.setXYZ(i, 1, 1, 1);
  }
  let last = -1,
    level = 0,
    velocity = 0,
    drift = 0;
  // 1511A838 assigns random phase bytes. Use a stable position hash
  // across duplicate corners and material boundaries.
  const fixed = new Set(pinned?.map((v) => v.join()));
  const phases = new Int16Array(attr.count);
  for (let i = 0; i < attr.count; i++) {
    const j = i * 3,
      x = base[j],
      y = base[j + 1],
      z = base[j + 2];
    if (lava)
      phases[i] = fixed.has([x, y, z].join())
        ? -1
        : Math.imul(x * 31 + y * 17 + z, 0x9e3779b1) >>> 24;
    else if (ocean)
      phases[i] =
        Math.trunc(
          (22000 - row.position![2] - z) * (row.scene === 4 ? 0.1 : 1),
        ) & 255;
  }
  return (tick: number) => {
    if (shore) {
      // 1511D394 follows the ocean phase. Both records at 80089444
      // use the same spring and UV scale, with opposite alpha phases.
      for (; last < tick;) {
        const a = beach(++last) + 230;
        const target = (1 + sin(a)) / 2;
        if (!last) level = target;
        const desired = (target - level) * 0.67;
        velocity =
          desired > 0
            ? Math.min(velocity + 0.026, desired)
            : Math.max(velocity - 0.026, desired);
        level += velocity;
        drift = (drift + Math.trunc(12.5 * (sin(a + 64) + 0.5))) % 2048;
      }
      const shift = (73 + Math.trunc(level * 794)) / 2048;
      mesh.material!.opacity =
        (50 +
          102.5 * (1 + sin(tick * 4 + (row.model!.endsWith("08") ? 128 : 0)))) /
        255;
      for (let j = 0; j < out.length; j += 2) {
        out[j] = base[j] - shift;
        out[j + 1] = base[j + 1] - drift / 2048;
      }
    } else {
      const angle = row.scene === 4 ? beach(tick) : -((tick * 601 * 2) >> 8);
      if (foam)
        mesh.material!.opacity =
          (50 +
            102.5 *
              (1 + sin(tick * 4 + (row.model!.endsWith("06") ? 128 : 0)))) /
          255;
      for (let i = 0; i < attr.count; i++) {
        const j = 3 * i,
          p = phases[i];
        if (p < 0) continue;
        if (lava) {
          const a = (p + tick * ((p & 3) + 1)) * (p & 128 ? -1 : 1);
          out[j] = base[j] + Math.trunc(lava * sin(a + 64));
          out[j + 2] = base[j + 2] + Math.trunc(lava * sin(a));
        } else {
          const wave = sin(p + angle);
          out[j + 1] =
            base[j + 1] + Math.trunc(wave * (row.scene === 4 ? 100 : 36));
          if (!foam && colors) {
            const shade = (190 + 32.5 * (1 + wave)) / 255;
            colors.setXYZ(i, shade, shade, shade);
          }
          const dz = base[j + 2] + row.position![2] - 12000;
          if (row.scene === 4 && dz < 0)
            out[j + 2] = base[j + 2] + dz * 0.095 * (wave - 1);
        }
      }
    }
    if (ocean && !foam && colors) colors.needsUpdate = true;
    attr.needsUpdate = true;
  };
}
