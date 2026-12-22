import type { Transform } from "../types.ts";

const fields = ["position", "rotation", "scale", "dimensions"] as const;

/** Lists transform values for people, such as "Position 10, 0, -4". */
export function describeTransform(value: Partial<Transform>) {
  return fields
    .flatMap((key) => {
      const vector = value[key];
      return vector
        ? [key[0].toUpperCase() + key.slice(1) + " " + vector.join(", ")]
        : [];
    })
    .join(" · ");
}
