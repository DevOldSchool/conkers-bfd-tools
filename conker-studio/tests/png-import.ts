// PNG files come from other people's projects and tools, so they are untrusted.
import assert from "node:assert/strict";
import { crc32, deflateSync } from "node:zlib";
import { pixels, replacement } from "../src/studio/pack/pack.ts";

function chunk(type: string, data: Uint8Array) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const output = Buffer.alloc(body.length + 8);
  output.writeUInt32BE(data.length);
  body.copy(output, 4);
  output.writeUInt32BE(crc32(body), output.length - 4);
  return output;
}
function png(
  [width, height, depth, colorType, interlace = 0]: number[],
  raw: Uint8Array,
  extra: Buffer[] = [],
) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([depth, colorType, 0, 0, interlace], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      ...extra,
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
const colorKey = (...samples: number[]) =>
  chunk("tRNS", Buffer.from(samples.flatMap((value) => [0, value])));

// Color-key transparency in RGB and greyscale images becomes alpha.
const rgb = pixels(
  png([3, 1, 8, 2], Buffer.from([0, 255, 0, 255, 255, 0, 254, 0, 0, 0]), [
    colorKey(255, 0, 255),
  ]),
);
assert.deepEqual(
  [...rgb.data],
  [255, 0, 255, 0, 255, 0, 254, 255, 0, 0, 0, 255],
);
assert.equal(rgb.alpha, true);
const grey = pixels(png([2, 1, 8, 0], Buffer.from([0, 7, 8]), [colorKey(7)]));
assert.deepEqual([...grey.data], [7, 7, 7, 0, 8, 8, 8, 255]);
assert.equal(pixels(png([1, 1, 8, 2], Buffer.from([0, 1, 2, 3]))).alpha, false);

// Palettes, RGBA rows and interlacing still decode.
const palette = pixels(
  png([2, 1, 8, 3], Buffer.from([0, 0, 1]), [
    chunk("PLTE", Buffer.from([1, 2, 3, 4, 5, 6])),
    chunk("tRNS", Buffer.from([0])),
  ]),
);
assert.deepEqual([...palette.data], [1, 2, 3, 0, 4, 5, 6, 255]);
const tall = pixels(png([1, 9, 8, 0, 1], Buffer.alloc(18)));
assert.equal(tall.height, 9);

// A small file may not expand far beyond the size its header promises, in the
// pixel data or in a color profile that Studio does not use.
const bomb = Buffer.alloc(64 * 1024 * 1024);
assert.throws(() => pixels(png([1, 1, 8, 2], bomb)), {
  message: /damaged/,
  code: "INVALID_INPUT",
});
const profile = chunk(
  "iCCP",
  Buffer.concat([Buffer.from("x\0\0"), deflateSync(bomb)]),
);
assert.equal(
  pixels(png([1, 1, 8, 2], Buffer.from([0, 1, 2, 3]), [profile])).width,
  1,
);

// Each message names the actual problem.
assert.throws(() => pixels(new TextEncoder().encode("not an image")), {
  message: /not a PNG/,
});
assert.throws(() => pixels(png([4, 4, 8, 6], Buffer.alloc(68)).slice(0, 50)), {
  message: /damaged/,
});
assert.throws(() => pixels(new Uint8Array(25 * 1024 * 1024)), {
  message: /24 MiB/,
});
const target = {
  kind: "texture",
  hashes: ["0000111122223333"],
  label: "Test",
  w: 64,
  h: 32,
};
await assert.rejects(
  replacement(target, png([1, 1, 8, 2], Buffer.from([0, 1, 2, 3]))),
  { message: /1 × 1.*64 × 32, such as 128 × 64/ },
);
console.log("PNG import passed • color keys, size limits and messages");
