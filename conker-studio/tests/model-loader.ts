// A texture or model that fails to load once must load on a later attempt.
import assert from "node:assert/strict";

const failing = new Set<string>();
const reads: string[] = [];
const model = {
  parts: [
    {
      texture: 1,
      image: "a.png",
      wrap: [0, 0],
      indices: [0, 1, 2],
      vertices: Array.from({ length: 3 }, () => [0, 0, 0, 0, 0, 0, 0, 0]),
    },
  ],
  joints: [],
  clips: [],
};
async function read(key: string) {
  reads.push(key);
  if (failing.has(key)) {
    throw Error("Read failed: " + key);
  }

  return key.endsWith(".json")
    ? new TextEncoder().encode(JSON.stringify(model)).buffer
    : new ArrayBuffer(4);
}
class FakeImage {
  src = "";
  naturalWidth = 1;
  naturalHeight = 1;
  async decode() {}
}
const canvas = {
  width: 0,
  height: 0,
  getContext: () => ({
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  }),
};
Object.assign(globalThis, {
  Image: FakeImage,
  localStorage: { getItem: () => null, setItem() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: {
    createElement: () => canvas,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  },
  window: { nativeViewer: { read } },
});
console.warn = () => {};

const { loadHighResolutionTextures, loadViewerModel, loadViewerTexture } =
  await import("../src/viewer/rendering/modelLoader.ts");
type Catalog = NonNullable<Parameters<typeof loadViewerModel>[1]>;
const catalog = {
  items: { m: { model: "m.json", clips: [] } },
  png: { "a.png": true, "hd/a.png": true },
} as unknown as Catalog;
const models: NonNullable<Parameters<typeof loadViewerModel>[2]> = new Map();
const textures: NonNullable<Parameters<typeof loadViewerTexture>[2]> =
  new Map();

// A failed HD read shows the original and is tried again next time.
failing.add("hd/a.png");
const loaded = await loadViewerModel("m", catalog, models, textures);
await loadHighResolutionTextures(loaded, catalog, textures);
assert(loaded.parts[0].original);
assert.equal(loaded.parts[0].hd, null);
assert.equal(loaded.hdCount, 0);
failing.clear();
await loadHighResolutionTextures(loaded, catalog, textures);
assert(loaded.parts[0].hd);
assert.equal(loaded.hdCount, 1);

// Successful reads stay cached.
const count = reads.length;
await loadHighResolutionTextures(loaded, catalog, textures);
await loadViewerModel("m", catalog, models, textures);
assert.equal(reads.length, count);

// Failed originals and model files reach the caller and can also be retried.
for (const key of ["a.png", "m.json"]) {
  models.clear();
  textures.clear();
  failing.add(key);
  await assert.rejects(loadViewerModel("m", catalog, models, textures), {
    message: "Read failed: " + key,
  });
  failing.clear();
  assert((await loadViewerModel("m", catalog, models, textures)).order);
}

console.log("Model loader passed • HD fallback, retries and caching");
