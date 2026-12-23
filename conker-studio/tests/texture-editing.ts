// Pixel editing without a ROM or a window.
import assert from "node:assert/strict";
import { encode } from "fast-png";
import { createCatalog } from "../src/studio/catalog.ts";
import { pixels, unbase64 } from "../src/studio/pack/pack.ts";
import {
  adjustedReplacement,
  encodeReplacement,
} from "../src/studio/textures/adjustTexture.ts";
import {
  adjustPixels,
  constrain,
  copyRect,
  enlarge,
  fillArea,
  imagePalette,
  isNeutral,
  neutralAdjustments,
  paintLine,
  paintRectangle,
  pngSize,
  readPixel,
  rectBetween,
  shrink,
  transformClip,
  type Adjustments,
  type PixelImage,
  type Point,
  type Rgba,
} from "../src/studio/textures/pixelEdits.ts";
import { decodeDraft, encodeDraft } from "../src/studio/textures/draftFile.ts";
import { looksSame } from "../src/studio/textures/imageClipboard.ts";
import { defaultKeys, freeKeys } from "../src/studio/textures/textureKeys.ts";
import {
  nextInHistory,
  TextureDraft,
} from "../src/studio/textures/textureDraft.ts";
import { brushOnSurface } from "../src/studio/models/brushOnSurface.ts";
import { uvOutline } from "../src/studio/textures/uvOutline.ts";
import {
  createSurfaceFinder,
  texelAt,
} from "../src/viewer/viewport/surfacePoint.ts";

const red: Rgba = [255, 0, 0, 255],
  blue: Rgba = [0, 0, 255, 255];
/** Every pixel differs, and some are clear but keep a color. */
function pattern(width: number, height: number): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++)
    data.set([i * 7, 200 - i * 3, i * 11, i % 5 ? 255 : 0], i * 4);
  return { width, height, data };
}
const blank = (width: number, height: number): PixelImage => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(255),
});
function painted(image: PixelImage, color: Rgba) {
  const points: string[] = [];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++)
      if (readPixel(image, [x, y]).join() === color.join())
        points.push(x + "," + y);
  return points;
}
const draftOf = (image: PixelImage) =>
  new TextureDraft("texture:1", "Original", image, ["0".repeat(16)]);
const brush = (size = 1, color: Rgba | null = red) => ({ size, color });

// Enlarging repeats pixels exactly.
const large = enlarge(pattern(3, 2), 2);
assert.deepEqual([large.width, large.height], [6, 4]);
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 6; x++)
    assert.deepEqual(
      readPixel(large, [x, y]),
      readPixel(pattern(3, 2), [x >> 1, y >> 1]),
    );

// Lines have no gaps. Paint past an edge is dropped, or wraps when asked.
const line = blank(5, 5);
paintLine(line, [0, 0], [4, 2], brush());
assert.equal(painted(line, red).length, 5);
const edge = blank(4, 4);
paintLine(edge, [-1, 0], [0, 0], brush());
assert.deepEqual(painted(edge, red), ["0,0"]);
const tiled = blank(4, 4);
paintLine(tiled, [-1, -1], [-1, -1], { ...brush(), wrap: true });
assert.deepEqual(painted(tiled, red), ["3,3"]);
const corner = blank(4, 4);
paintLine(corner, [0, 0], [0, 0], { ...brush(2), wrap: true });
paintLine(corner, [3, 3], [3, 3], { ...brush(2), wrap: true });
assert.deepEqual(
  painted(corner, red).sort(),
  ["0,0", "0,1", "0,3", "1,0", "1,1", "3,0", "3,3"].sort(),
);

// The eraser clears alpha only.
const erased = blank(2, 1);
erased.data.set([9, 8, 7, 255]);
paintLine(erased, [0, 0], [0, 0], brush(1, null));
assert.deepEqual(readPixel(erased, [0, 0]), [9, 8, 7, 0]);

// Fills stop at other colors and at the selection.
const walls = blank(5, 1);
paintLine(walls, [2, 0], [2, 0], brush());
fillArea(walls, [0, 0], blue);
assert.deepEqual(painted(walls, blue), ["0,0", "1,0"]);
fillArea(walls, [4, 0], blue, {
  selection: { x: 4, y: 0, width: 1, height: 1 },
});
assert.deepEqual(painted(walls, blue), ["0,0", "1,0", "4,0"]);
const shades = blank(3, 1);
shades.data.set([250, 250, 250, 255], 4);
fillArea(shades, [0, 0], red);
assert.deepEqual(painted(shades, red), ["0,0"]);
fillArea(shades, [1, 0], blue, { tolerance: 5 });
assert.deepEqual(painted(shades, blue), ["1,0", "2,0"]);

// Adjustments leave neutral channels and pixels outside the area alone.
const same = pattern(8, 8);
adjustPixels(same, neutralAdjustments);
assert.deepEqual(same.data, pattern(8, 8).data);
const shifted = blank(1, 1);
shifted.data.set(red);
adjustPixels(shifted, { ...neutralAdjustments, hue: 120 });
assert.deepEqual(readPixel(shifted, [0, 0]), [0, 255, 0, 255]);
adjustPixels(shifted, { ...neutralAdjustments, saturation: -100 });
assert.deepEqual(readPixel(shifted, [0, 0]), [128, 128, 128, 255]);
adjustPixels(shifted, {
  ...neutralAdjustments,
  tint: [255, 0, 0],
  tintAmount: 100,
});
assert.deepEqual(readPixel(shifted, [0, 0]), [128, 0, 0, 255]);
const soft = blank(2, 1);
soft.data[3] = 127;
soft.data[7] = 128;
adjustPixels(soft, { ...neutralAdjustments, alphaThreshold: 128 });
assert.deepEqual([soft.data[3], soft.data[7]], [0, 255]);

// Undo and redo restore every byte, including colors under zero alpha.
const draft = draftOf(pattern(8, 8));
const states = [draft.data.slice()];
const remember = () => states.push(draft.data.slice());
draft.startStroke();
draft.stroke([0, 0], [5, 3], brush(3));
draft.stroke([5, 3], [7, 7], brush(3));
draft.endStroke("Pencil");
remember();
draft.fill([0, 7], blue, 0);
remember();
draft.selection = rectBetween(draft, [6, 6], [1, 1]);
draft.adjust({ ...neutralAdjustments, brightness: 40 });
draft.adjust({ ...neutralAdjustments, hue: 90 });
draft.apply();
remember();
draft.lift();
draft.moveTo({ x: 5, y: 5 });
draft.moveTo({ x: -3, y: 2 });
draft.apply();
remember();
draft.clearSelection();
remember();
assert.equal(draft.undoSteps.length, 5);
for (const state of states.slice(0, -1).reverse()) {
  draft.undo();
  assert.deepEqual(draft.data, state);
}
assert.equal(draft.isChanged, false);
for (const state of states.slice(1)) {
  draft.redo();
  assert.deepEqual(draft.data, state);
}

// An adjustment stays inside the selection and can be cancelled.
const limited = draftOf(pattern(6, 6));
limited.select({ x: 1, y: 2, width: 3, height: 2 });
limited.adjust({ ...neutralAdjustments, brightness: 60 });
for (let y = 0; y < 6; y++)
  for (let x = 0; x < 6; x++) {
    const isInside = x >= 1 && x < 4 && y >= 2 && y < 4;
    const before = readPixel(pattern(6, 6), [x, y]);
    if (!isInside) assert.deepEqual(readPixel(limited, [x, y]), before);
  }
assert.notDeepEqual(limited.data, pattern(6, 6).data);
limited.undo();
assert.deepEqual(limited.data, pattern(6, 6).data);
assert.equal(limited.undoSteps.length, 0);

// Moving carries alpha, leaves a clear hole and never paints clear pixels.
const moving = draftOf(blank(6, 1));
moving.data.set([1, 2, 3, 100], 0);
moving.data.set([4, 5, 6, 0], 4);
moving.select({ x: 0, y: 0, width: 2, height: 1 });
moving.lift();
moving.moveTo({ x: 3, y: 0 });
assert.deepEqual(readPixel(moving, [3, 0]), [1, 2, 3, 100]);
assert.deepEqual(readPixel(moving, [4, 0]), [255, 255, 255, 255]);
assert.deepEqual(readPixel(moving, [0, 0]), [1, 2, 3, 0]);
moving.apply();
assert.deepEqual(moving.selection, { x: 3, y: 0, width: 2, height: 1 });

// A pasted clip can hang over an edge and be picked up again.
const pasting = draftOf(blank(4, 4));
pasting.paste(
  enlarge({ ...blank(1, 1), data: Uint8ClampedArray.from(red) }, 3),
);
pasting.moveTo({ x: 100, y: -100 });
assert.deepEqual(painted(pasting, red), ["3,0"]);
pasting.apply();
assert.deepEqual(pasting.selection, { x: 3, y: 0, width: 1, height: 1 });
assert.equal(pasting.undoSteps.length, 1);

// The editor and MCP produce the same bytes for the same adjustment.
const hash = "0000111122223333";
const texture = { kind: "texture", hashes: [hash], label: "Test", w: 8, h: 8 };
const source = encode({ ...pattern(8, 8), channels: 4, depth: 8 });
const settings = {
  ...neutralAdjustments,
  hue: -35,
  saturation: 20,
  contrast: 15,
  tint: [200, 150, 90] as const,
  tintAmount: 30,
  replaceColor: {
    from: [28, 188, 44] as const,
    to: [200, 40, 90] as const,
    tolerance: 12,
  },
};
const region = { x: 4, y: 2, width: 6, height: 9 };
const automated = await adjustedReplacement(texture, source, {
  settings,
  hashes: [hash],
  scale: 2,
  region,
});
const manual = draftOf(enlarge(pattern(8, 8), 2));
manual.select(region);
manual.adjust(settings);
manual.apply();
assert.deepEqual(await encodeReplacement(texture, manual, [hash]), automated);
assert.deepEqual([automated.width, automated.alpha], [16, true]);
// Projects that do not use extra keys keep their format.
assert.equal("otherHashes" in automated, false);
// Colors under zero alpha reach the stored PNG.
assert.deepEqual(
  pixels(unbase64(automated.png)).data,
  new Uint8Array(manual.data),
);
await assert.rejects(
  adjustedReplacement(texture, source, {
    settings,
    hashes: [hash],
    region: { x: 8, y: 0, width: 1, height: 1 },
  }),
  { code: "OUT_OF_RANGE" },
);

// UV outlines are in pixels. Coordinates past one tile fold back onto it.
const vertex = (u: number, v: number) => [0, 0, 0, u, v];
const triangle = (...corners: Point[]) => ({
  indices: [0, 1, 2],
  vertices: corners.map(([u, v]) => vertex(u, v)),
});
assert.equal(
  uvOutline(triangle([0, 0], [1, 0], [0, 1]), 8, 4),
  "M0 0L8 0L0 4Z",
);
assert.equal(
  uvOutline(triangle([2, -1], [3, -1], [2, 0]), 8, 4),
  "M0 0L8 0L0 4Z",
);
assert.equal(
  uvOutline(triangle([0, 0], [2, 0], [0, 1]), 8, 4),
  "M0 0L16 0L0 4ZM-8 0L8 0L-8 4Z",
);
assert.equal(uvOutline(undefined, 8, 4), "");

// Mirrored paint lands on the opposite half, for every brush size.
const mirrored = blank(6, 4);
paintLine(mirrored, [0, 1], [0, 1], { ...brush(), mirror: "Both" });
assert.deepEqual(painted(mirrored, red), ["0,1", "5,1", "0,2", "5,2"]);
const symmetric = blank(9, 9);
paintLine(symmetric, [1, 1], [3, 2], {
  ...brush(2),
  mirror: "Left and right",
});
assert.deepEqual(
  transformClip(symmetric, "flipHorizontal").data,
  symmetric.data,
);

// Rectangles are an outline or filled, from any pair of corners.
const outlined = blank(5, 5);
paintRectangle(outlined, [3, 3], [1, 1], brush(), false);
assert.equal(painted(outlined, red).length, 8);
paintRectangle(outlined, [3, 3], [1, 1], brush(), true);
assert.equal(painted(outlined, red).length, 9);
assert.deepEqual(constrain([0, 0], [9, 2], true), [9, 0]);
assert.deepEqual(constrain([0, 0], [-9, 7], true), [-9, 9]);
assert.deepEqual(constrain([5, 5], [6, 1], false), [9, 1]);

// Dragging a shape leaves only its last position, as one undo step.
const shaping = draftOf(blank(8, 8));
shaping.startStroke();
shaping.shape("Rectangle", [0, 0], [7, 7], brush(3), { isFilled: true });
shaping.shape("Line", [0, 0], [3, 0], brush());
shaping.endStroke("Line");
assert.deepEqual(painted(shaping, red), ["0,0", "1,0", "2,0", "3,0"]);
shaping.undo();
assert.deepEqual(shaping.data, blank(8, 8).data);

// Turning a selection keeps every byte. Four turns bring it back.
const clip = pattern(3, 2);
assert.deepEqual(
  readPixel(transformClip(clip, "rotateRight"), [1, 0]),
  readPixel(clip, [0, 0]),
);
assert.deepEqual(
  readPixel(transformClip(clip, "rotateLeft"), [0, 2]),
  readPixel(clip, [0, 0]),
);
assert.deepEqual(
  transformClip(transformClip(clip, "rotateLeft"), "rotateRight"),
  clip,
);
for (const flip of ["flipHorizontal", "flipVertical"] as const)
  assert.deepEqual(transformClip(transformClip(clip, flip), flip), clip);
const turning = draftOf(pattern(8, 8));
turning.select({ x: 2, y: 3, width: 3, height: 2 });
for (let i = 0; i < 4; i++) turning.transformSelection("rotateRight");
assert.deepEqual(
  copyRect(turning, { x: 2, y: 3, width: 3, height: 2 }).data[3],
  pattern(8, 8).data[(3 * 8 + 2) * 4 + 3],
);
turning.undo();
assert.deepEqual(turning.data, pattern(8, 8).data);

// Palettes list real colors only, at most as many as asked for.
const detailed = pattern(32, 32),
  palette = imagePalette(detailed, 16);
assert(palette.length > 4 && palette.length <= 16);
for (const color of palette) assert(painted(detailed, color).length);
assert.deepEqual(imagePalette(walls, 16), [blue, red, [255, 255, 255, 255]]);

// Replacing a color keeps shades apart and leaves other colors alone.
const recolored = blank(3, 1);
recolored.data.set([100, 50, 20, 255, 110, 55, 20, 0]);
adjustPixels(recolored, {
  ...neutralAdjustments,
  replaceColor: { from: [100, 50, 20], to: [20, 200, 250], tolerance: 10 },
});
assert.deepEqual(
  [...recolored.data],
  [20, 200, 250, 255, 30, 205, 250, 0, 255, 255, 255, 255],
);

// A clipboard copy that lost clear colors still counts as the same picture.
const copied = pattern(5, 5),
  returned = { ...copied, data: copied.data.slice() };
for (let i = 0; i < returned.data.length; i += 4)
  if (!returned.data[i + 3]) returned.data.fill(0, i, i + 3);
assert(looksSame(copied, returned));
returned.data[4] += 40;
assert(!looksSame(copied, returned));

// New edits cover every key that nothing else replaces.
const keyed = { id: "texture:1", hashes: ["a", "b", "c"], hd: "b" };
const other = { ...automated, hash: "c" };
assert.deepEqual(freeKeys(keyed, {}), ["b", "a", "c"]);
assert.deepEqual(defaultKeys(keyed, { "texture:2": other }), ["b", "a"]);
assert.deepEqual(
  defaultKeys(keyed, { "texture:1": { ...other, otherHashes: ["a"] } }),
  ["c", "a"],
);
assert.deepEqual(defaultKeys(keyed, {}, new Set(keyed.hashes)), ["b"]);

// Staged edits stay open. Undoing or changing them makes them unstaged again.
const staging = draftOf(blank(8, 8));
staging.fill([0, 0], red, 0);
staging.markStaged("first", staging.undoSteps.at(-1), staging.hashes);
assert.deepEqual([staging.isChanged, staging.stagedAs], [false, "first"]);
staging.undo();
assert(staging.isChanged);
staging.redo();
assert(!staging.isChanged);
staging.fill([0, 0], blue, 0);
assert(staging.isChanged);
staging.undo();
staging.hashes = ["1".repeat(16)];
assert(staging.isChanged);
staging.markUnstaged();
assert.deepEqual([staging.isChanged, staging.stagedAs], [true, undefined]);

// Several textures can share one history, newest step first.
const first = draftOf(blank(8, 8)),
  second = draftOf(blank(8, 8)),
  both = [first, second];
assert.equal(nextInHistory(both, "undo"), undefined);
first.fill([0, 0], red, 0);
second.fill([0, 0], red, 0);
first.fill([0, 0], blue, 0);
for (const direction of ["undo", "redo"] as const) {
  const expected = [first, second, first];
  for (const draft of expected) {
    assert.equal(nextInHistory(both, direction), draft);
    draft[direction]();
  }
  assert.equal(nextInHistory(both, direction), undefined);
}
// New paint ends the redo history of every texture.
first.undo();
second.undo();
first.fill([0, 0], blue, 0);
assert.equal(nextInHistory(both, "redo"), undefined);

// Settings that change nothing do not start a preview.
const idle = draftOf(blank(8, 8)),
  sameColor = {
    ...neutralAdjustments,
    replaceColor: { from: [1, 2, 3], to: [1, 2, 3], tolerance: 0 },
  } satisfies Adjustments;
assert(isNeutral(sameColor) && !isNeutral({ ...sameColor, hue: 1 }));
idle.adjust(sameColor);
assert.equal(idle.pending, null);
assert.equal(idle.settings, sameColor);
idle.adjust({
  ...sameColor,
  replaceColor: { ...sameColor.replaceColor, from: [255, 255, 255] },
});
assert.deepEqual(readPixel(idle, [0, 0]), [1, 2, 3, 255]);
assert.deepEqual(idle.colorAt([0, 0]), [255, 255, 255, 255]);
idle.adjust(neutralAdjustments);
assert.deepEqual([idle.pending, idle.isChanged], [null, false]);

// Giving up a shape leaves no trace.
idle.startStroke();
idle.shape("Line", [0, 0], [7, 7], { size: 1, color: red });
idle.cancelStroke();
assert.deepEqual(idle.data, blank(8, 8).data);
assert(!idle.isChanged && !idle.isPainting);

// Cancelling a move puts the pixels and the selection back.
const from = { x: 1, y: 2, width: 3, height: 3 };
idle.select(from);
idle.lift();
idle.moveTo({ x: 7, y: 7 });
idle.cancel();
assert.deepEqual([idle.selection, idle.isChanged], [from, false]);

// Thumbnails keep real pixels and the shape of the image.
const small = shrink(pattern(64, 32), 16);
assert.deepEqual([small.width, small.height], [16, 8]);
assert(painted(pattern(64, 32), readPixel(small, [3, 3])).length);
const file16 = encode({ ...pattern(16, 9), channels: 4, depth: 8 });
assert.deepEqual(pngSize(file16.subarray(0, 24)), { width: 16, height: 9 });
assert.equal(pngSize(new Uint8Array(24)), null);

// The brush outline follows the surface: twice as wide as high here.
const outline = brushOnSurface(
  { slope: { across: [1 / 64, 0], down: [0, 1 / 32] } },
  { width: 32, height: 32 },
  4,
)!;
const reach = (axis: 0 | 1) => Math.max(...outline.map((point) => point[axis]));
assert(Math.abs(reach(0) - 4) < 0.001 && Math.abs(reach(1) - 2) < 0.001);
assert.equal(
  brushOnSurface(
    { slope: { across: [1, 1], down: [1, 1] } },
    { width: 8, height: 8 },
    1,
  ),
  null,
);

// A recovery copy restores every byte, but only for the same ROM and texture.
const rom = {
  source: "rom",
  get: () => ({ kind: "texture", hashes: [hash], w: 8, h: 8 }),
} as unknown as ReturnType<typeof createCatalog>;
const kept = new TextureDraft("texture:1", "HD", enlarge(pattern(8, 8), 2), [
  hash,
]);
kept.fill([0, 0], red, 0);
const file = encodeDraft(rom, kept),
  recovered = decodeDraft(rom, file);
assert.deepEqual(recovered.data, kept.data);
assert.deepEqual(
  [recovered.source, recovered.hashes, recovered.isChanged, recovered.width],
  ["HD", [hash], true, 16],
);
assert.throws(() => decodeDraft({ ...rom, source: "other" }, file), {
  code: "SOURCE_MISMATCH",
});
for (const damaged of [
  file.subarray(0, 3),
  file.subarray(0, 40),
  file.subarray(0, -4),
])
  assert.throws(() => decodeDraft(rom, damaged), /damaged/);
assert.throws(
  () => decodeDraft(rom, encodeDraft(rom, draftOf(enlarge(pattern(8, 8), 2)))),
  /damaged/,
);

// The surface finder follows perspective, depth, culling and clear texels.
const quad = (z: number, index: number, cullBack = false) => ({
  part: {
    image: "image-" + index,
    index,
    indices: [0, 1, 2, 0, 2, 3],
    wrap: [33071, 33071],
    cullBack,
  },
  // The far edge is on the right, so the middle is not half way across.
  points: [
    [-10, -10, z, 0, 0, 1, 1, 1],
    [10, -10, z - 10, 1, 0, 1, 1, 1],
    [10, 10, z - 10, 1, 1, 1, 1, 1],
    [-10, 10, z, 0, 1, 1, 1, 1],
  ],
});
const lens = {
  origin: [0, 0, 0],
  mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  near: -1,
  project: (point: number[]) => {
    const near = 1 / -point[2];
    return [
      point[0] * near,
      point[1] * near,
      near,
      ...point.slice(3),
      near,
      point,
    ];
  },
} as unknown as Parameters<typeof createSurfaceFinder>[1];
const finder = (...groups: ReturnType<typeof quad>[]) =>
  createSurfaceFinder(
    { groups } as unknown as Parameters<typeof createSurfaceFinder>[0],
    lens,
    {},
  );
const solid = () => false;
const hit = finder(quad(-10, 1), quad(-20, 2))(0, 0, solid)!;
assert.equal(hit.image, "image-1");
assert(Math.abs(hit.u - 0.5) < 1e-9 && Math.abs(hit.v - 0.5) < 1e-9);
const side = finder(quad(-10, 1))(-0.5, 0, solid)!;
// x / (10 + 5 (x + 10) / 10) = -0.5 at x = -6.
assert(Math.abs(side.u - 0.2) < 1e-9, String(side.u));
// The slope is how far the texture moves toward the next screen position.
const beside = finder(quad(-10, 1))(-0.499, 0, solid)!;
assert(Math.abs((beside.u - side.u) / 0.001 / side.slope.across[0] - 1) < 0.02);
assert(Math.abs(side.slope.down[0]) < 1e-9 && side.slope.down[1] !== 0);
assert.deepEqual(texelAt({ width: 8, height: 8 }, 1, 0.5), [7, 4]);
assert.equal(
  finder(quad(-10, 1), quad(-20, 2))(0, 0, (image) => image === "image-1")!
    .image,
  "image-2",
);
assert.equal(finder(quad(-10, 1))(5, 5, solid), null);
assert.equal(finder(quad(5, 1))(0, 0, solid), null);
const facing = finder(quad(-10, 1, true))(0, 0, solid),
  away = finder({
    ...quad(-10, 1, true),
    points: quad(-10, 1).points.toReversed(),
  })(0, 0, solid);
assert.equal(Number(!!facing) + Number(!!away), 1);

console.log(
  "Texture editing passed • painting, selections, undo and matching MCP output",
);
