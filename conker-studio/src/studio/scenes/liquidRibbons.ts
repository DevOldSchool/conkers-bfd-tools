import * as THREE from "three";
import type { ViewerTexture } from "../../viewer/viewerTypes.ts";
import type { Cutscene } from "./cutscene.ts";
import { columnAt, liquidColumns, type LiquidColumn } from "./liquidColumns.ts";
import type { Asset } from "../types.ts";

/** Texels down a picture, which goes across the ribbon once. */
const PICTURE_HEIGHT = 64;

/** Turns each pair of points so that the ribbon faces whoever looks at it. */
function facesViewer(material: THREE.MeshBasicMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "attribute float side;\n#include <common>")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec2 ahead = vec2(viewMatrix[0][2], viewMatrix[2][2]);
        transformed.xz += side * vec2(ahead.y, -ahead.x) / max(length(ahead), 0.0001);`,
      );
  };
}

/** The liquid that a cutscene pours, as ribbons in the scene. */
export function createLiquidRibbons(
  /** Gives a picture a material that follows the edits of the project. */
  prepare: (
    image: string,
    create: (original: ViewerTexture) => THREE.MeshBasicMaterial,
  ) => Promise<THREE.MeshBasicMaterial | null>,
) {
  const group = new THREE.Group(),
    materials = new Map<string, Promise<THREE.MeshBasicMaterial | null>>();
  let ribbons: { column: LiquidColumn; mesh: THREE.Mesh }[] = [],
    opening: symbol | null = null;

  function materialOf(image: string) {
    if (!materials.has(image))
      materials.set(
        image,
        prepare(image, () => {
          const material = new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          facesViewer(material);
          return material;
        }).catch(() => null),
      );
    return materials.get(image)!;
  }

  function shape(column: LiquidColumn, time: number) {
    const points = time < column.from ? [] : columnAt(column, time),
      pairs = points.flatMap((point) => [
        { ...point, side: 1 },
        { ...point, side: -1 },
      ]),
      attribute = (size: number, values: number[]) =>
        new THREE.Float32BufferAttribute(values, size);
    return new THREE.BufferGeometry()
      .setAttribute(
        "position",
        attribute(
          3,
          pairs.flatMap(({ position }) => position),
        ),
      )
      .setAttribute(
        "side",
        attribute(
          1,
          pairs.map(({ side, half }) => side * half),
        ),
      )
      .setAttribute(
        "uv",
        attribute(
          2,
          // The stored picture is upside down.
          pairs.flatMap(({ side, texel }) => [
            side > 0 ? 0 : 1,
            -texel / PICTURE_HEIGHT,
          ]),
        ),
      )
      .setAttribute(
        "color",
        attribute(
          4,
          pairs.flatMap(({ opacity }) => [1, 1, 1, opacity]),
        ),
      )
      .setIndex(
        points
          .slice(1)
          .flatMap((_, i) => [0, 1, 2, 1, 3, 2].map((at) => 2 * i + at)),
      );
  }

  function clear() {
    opening = null;
    for (const { mesh } of ribbons) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    ribbons = [];
  }

  return {
    group,
    clear,
    async open(cutscene: Cutscene, rows: Asset[]) {
      clear();
      const own = (opening = Symbol()),
        made = await Promise.all(
          liquidColumns(cutscene, rows).map(async (column) => ({
            column,
            material: await materialOf(column.image),
          })),
        );
      if (opening !== own) return;
      for (const { column, material } of made) {
        if (!material) continue;
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
        // It is wider than its points.
        mesh.frustumCulled = false;
        // The game draws it after the level, whose see-through faces would
        // otherwise cover it.
        mesh.renderOrder = 1;
        ribbons.push({ column, mesh });
        group.add(mesh);
      }
    },
    pose(time: number) {
      for (const { column, mesh } of ribbons) {
        mesh.geometry.dispose();
        mesh.geometry = shape(column, time);
      }
    },
  };
}
