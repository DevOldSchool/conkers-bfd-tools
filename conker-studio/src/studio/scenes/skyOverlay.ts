import * as THREE from "three";
import type { ViewerTexture } from "../../viewer/viewerTypes.ts";
import type { CutsceneCamera } from "./cutscene.ts";
import {
  GRADIENT_TURN,
  skyTile,
  type Sky,
  type skyRows,
} from "./cutsceneSky.ts";
import { disposeSceneResources, radians } from "./sceneGeometry.ts";

/** Lines of the game's picture, in which a star is one pixel. */
const LINES = 240;
const STARS = 8000;
const STAR_DISTANCE = 256;
/** By a random number up to 4. The rest are white. */
const starColors = [
  [255, 205, 205],
  [205, 211, 255],
  [218, 251, 220],
];
/** The gradient's square, as far away as the game has it. */
const SQUARE = { half: 1750, distance: 1000 };

type Tile = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
type Rows = ReturnType<typeof skyRows>;

/** The same stars each time. The game throws them anew (15111858). */
function starField() {
  const positions: number[] = [],
    colors: number[] = [];
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < STARS; i++) {
    const around = random() * 2 * Math.PI,
      // There are more towards the horizon, but not as many as on a sphere.
      from = (random() * 2 - 1) * 79.22,
      up = radians(Math.sign(from) * (89 - Math.sqrt(Math.abs(from * 100)))),
      flat = Math.cos(up) * STAR_DISTANCE;
    positions.push(
      Math.sin(around) * flat,
      Math.sin(up) * STAR_DISTANCE,
      Math.cos(around) * flat,
    );
    const color = starColors[Math.floor(random() * 5)] ?? [255, 255, 255];
    colors.push(
      ...color.map((part) => part / 255),
      (64 + Math.floor(random() * 191)) / 255,
    );
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      vertexColors: true,
      transparent: true,
      sizeAttenuation: false,
      depthTest: false,
      depthWrite: false,
    }),
  );
}

function gradientSquare({ rows }: Extract<Sky, { kind: "gradient" }>) {
  const map = new THREE.DataTexture(
    new Uint8Array(rows.flatMap((color) => [...color, 255])),
    1,
    rows.length,
  );
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const square = new THREE.Mesh(
    new THREE.PlaneGeometry(SQUARE.half * 2, SQUARE.half * 2),
    new THREE.MeshBasicMaterial({ map, depthTest: false, depthWrite: false }),
  );
  square.position.z = -SQUARE.distance;
  return square;
}

/** One tile of a face, seen from inside. */
function tileShape(
  { corner, across, down }: Extract<Sky, { kind: "pictures" }>["faces"][number],
  column: number,
  row: number,
) {
  const { width, height } = skyTile,
    place = (x: number, y: number) =>
      corner.map(
        (start, axis) =>
          start +
          across[axis] * (column + x) * width +
          down[axis] * (row + y) * height,
      ),
    // A tile has 64 by 32 texels and shares its last ones with the next.
    at = (texels: number, size: number, all: number) =>
      (texels * size + 1) / all,
    corners = [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ];
  return new THREE.BufferGeometry()
    .setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        corners.flatMap(([x, y]) => place(x, y)),
        3,
      ),
    )
    .setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(
        corners.flatMap(([x, y]) => [at(x, width, 64), at(y, height, 32)]),
        2,
      ),
    )
    .setIndex([0, 1, 2, 0, 2, 3]);
}

/** Draws the sky of a scene behind the picture of a cutscene's camera. */
export function createSkyOverlay(
  /** Shares a texture with its edits. Nothing if it is not there. */
  textured: (
    image: string,
    apply: (original: ViewerTexture) => THREE.MeshBasicMaterial,
  ) => Promise<THREE.MeshBasicMaterial | null>,
  changed: () => void,
) {
  const scene = new THREE.Scene(),
    turned = new THREE.Group(),
    lens = new THREE.PerspectiveCamera(),
    /** The faces of each set of pictures that was asked for. */
    pictures = new Map<string, THREE.Group>(),
    materials = new Map<number, Promise<THREE.MeshBasicMaterial | null>>();
  scene.add(turned);
  let stars: ReturnType<typeof starField> | null = null,
    gradient: ReturnType<typeof gradientSquare> | null = null,
    closed = false;

  function materialOf(tile: number) {
    if (!materials.has(tile))
      materials.set(
        tile,
        textured(
          `flat-${tile}-0.png`,
          () =>
            new THREE.MeshBasicMaterial({
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            }),
        ).catch(() => null),
      );
    return materials.get(tile)!;
  }
  function facesOf(sky: Extract<Sky, { kind: "pictures" }>) {
    const key = JSON.stringify(sky.faces.map(({ tiles }) => tiles)),
      known = pictures.get(key);
    if (known) return known;
    const group = new THREE.Group();
    pictures.set(key, group);
    turned.add(group);
    void Promise.all(
      sky.faces.flatMap((face, index) =>
        face.tiles.map(async (tile, i) => {
          const material = await materialOf(tile);
          if (!material || closed) return;
          const row = i % skyTile.rows,
            mesh: Tile = new THREE.Mesh(
              tileShape(face, Math.floor(i / skyTile.rows), row),
              material,
            );
          mesh.userData = { face: index, row };
          group.add(mesh);
        }),
      ),
    ).then(() => {
      if (!closed) changed();
    });
    return group;
  }

  return {
    /** Fills the area that is set, and leaves it to the level to draw over. */
    draw(
      renderer: THREE.WebGLRenderer,
      sky: Sky,
      rows: Rows,
      camera: Pick<CutsceneCamera, "roll">,
      through: THREE.PerspectiveCamera,
      height: number,
    ) {
      const [red, green, blue] = sky.kind === "color" ? sky.color : [0, 0, 0];
      renderer.setClearColor(
        new THREE.Color().setRGB(red / 255, green / 255, blue / 255),
      );
      renderer.clear();
      if (sky.kind === "color" || !rows) return;
      for (const group of pictures.values()) group.visible = false;
      if (stars) stars.visible = false;
      if (gradient) gradient.visible = false;
      lens.projectionMatrix.copy(through.projectionMatrix);
      lens.projectionMatrixInverse.copy(through.projectionMatrixInverse);
      lens.quaternion.copy(through.quaternion);
      turned.rotation.y = 0;
      if (sky.kind === "stars") {
        if (!stars) scene.add((stars = starField()));
        stars.visible = true;
        stars.material.size = height / LINES;
      } else if (sky.kind === "gradient") {
        if (!gradient) scene.add((gradient = gradientSquare(sky)));
        gradient.visible = true;
        // The game moves its colors instead of turning it.
        lens.quaternion.setFromAxisAngle(
          new THREE.Vector3(0, 0, 1),
          radians(camera.roll),
        );
        const { uv } = gradient.geometry.attributes,
          moved = rows.down * GRADIENT_TURN;
        for (let i = 0; i < uv.count; i++)
          uv.setY(
            i,
            ((i < 2 ? sky.top : sky.bottom) + moved) / sky.rows.length,
          );
        uv.needsUpdate = true;
      } else {
        const group = facesOf(sky),
          [r, g, b] = sky.color;
        group.visible = true;
        turned.rotation.y = radians(sky.turn);
        for (const mesh of group.children as Tile[]) {
          const { face, row } = mesh.userData;
          mesh.visible =
            (!sky.faces[face].isLimited || row < rows.sides) &&
            (!sky.faces[face].isFloor || rows.hasFloor);
          mesh.material.color.setRGB(r / 255, g / 255, b / 255);
        }
      }
      renderer.render(scene, lens);
    },
    close() {
      closed = true;
      // Whoever shares the textures disposes of their materials.
      for (const group of pictures.values())
        for (const mesh of group.children as Tile[]) mesh.geometry.dispose();
      turned.clear();
      stars?.geometry.dispose();
      stars?.material.dispose();
      disposeSceneResources(scene);
    },
  };
}
