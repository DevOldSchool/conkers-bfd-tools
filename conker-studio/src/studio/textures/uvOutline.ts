import type { Part } from "../types.ts";

const maxRepeats = 4;

/** An SVG path of a part's triangles in texel units, folded onto one tile. */
export function uvOutline(
  part: Pick<Part, "indices" | "vertices"> | undefined,
  width: number,
  height: number,
) {
  if (!part) return "";
  const triangles = new Set<string>();
  const text = (value: number) => Number(value.toFixed(2));
  for (let i = 0; i + 2 < part.indices.length; i += 3) {
    const corners = part.indices
      .slice(i, i + 3)
      .map((index) => part.vertices[index].slice(3, 5));
    const [us, vs] = [0, 1].map((axis) =>
      corners.map((corner) => corner[axis]),
    );
    const firstU = Math.floor(Math.min(...us)),
      firstV = Math.floor(Math.min(...vs));
    // A triangle ending exactly on an edge does not reach the next tile.
    const repeatsU = Math.min(maxRepeats, Math.ceil(Math.max(...us)) - firstU),
      repeatsV = Math.min(maxRepeats, Math.ceil(Math.max(...vs)) - firstV);
    for (let u = 0; u < Math.max(1, repeatsU); u++)
      for (let v = 0; v < Math.max(1, repeatsV); v++)
        triangles.add(
          "M" +
            corners
              .map(
                (corner) =>
                  text((corner[0] - firstU - u) * width) +
                  " " +
                  text((corner[1] - firstV - v) * height),
              )
              .join("L") +
            "Z",
        );
  }
  return [...triangles].join("");
}
