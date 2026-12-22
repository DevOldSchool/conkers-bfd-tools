import { loadClip } from "../../models/playback.ts";
import {
  modelCache,
  modelCatalog,
  textureCache,
} from "../state/viewerCatalog.ts";
import type { SkeletonJoint, ViewerModel } from "../viewerTypes.ts";
import { partDrawOrder } from "./meshPose.ts";

const imageURLs = new FinalizationRegistry<string>((url) =>
  URL.revokeObjectURL(url),
);

// A failed read can succeed later. Keep it out of the cache so opening the
// model again retries instead of failing until restart.
function cacheUntilFailure<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: Promise<T>,
) {
  cache.set(key, load);
  load.catch(() => forgetFailure(cache, key, load));
}
function forgetFailure<T>(
  cache: Map<string, Promise<T>>,
  key: string,
  load: Promise<T>,
) {
  if (cache.get(key) === load) {
    cache.delete(key);
  }
}

function loadViewerTexture(
  key: string,
  lib = modelCatalog,
  cache = textureCache,
) {
  if (!key || !Object.hasOwn(lib.png, key)) return Promise.resolve(null);
  if (cache.size >= 256 && !cache.has(key))
    cache.delete(cache.keys().next().value!);
  if (!cache.has(key))
    cacheUntilFailure(
      cache,
      key,
      (async () => {
        const im = new Image();
        im.src = URL.createObjectURL(
          new Blob(
            [await window.nativeViewer.read(lib.hdFiles?.[key] || key)],
            {
              type: "image/png",
            },
          ),
        );
        try {
          await im.decode();
          const w = im.naturalWidth,
            h = im.naturalHeight;
          if (w * h > 16777216) throw Error("Image too large");
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(im, 0, 0);
          const result = {
            w,
            h,
            data: ctx.getImageData(0, 0, w, h).data,
            src: im.src,
          };
          imageURLs.register(result, im.src);
          return result;
        } catch {
          URL.revokeObjectURL(im.src);
          return null;
        }
      })(),
    );
  return cache.get(key)!;
}
async function readViewerJson<T = ViewerModel>(key: string): Promise<T> {
  return JSON.parse(
    new TextDecoder().decode(await window.nativeViewer.read(key)),
  );
}
function validateModel(m: ViewerModel) {
  const isVec = (v: unknown, n: number) =>
    Array.isArray(v) && v.length >= n && v.every(Number.isFinite);
  if (
    !m ||
    !Array.isArray(m.parts) ||
    !m.parts.length ||
    !Array.isArray(m.joints) ||
    !Array.isArray(m.clips) ||
    !m.clips.every((v) => typeof v === "string")
  )
    throw Error("Incomplete preview");
  if (
    !m.joints.every(
      (j: SkeletonJoint, i: number) =>
        Array.isArray(j) &&
        Number.isInteger(j[0]) &&
        j[0] < i &&
        isVec(j[1], 3) &&
        isVec(j[2], 3),
    )
  )
    throw Error("Invalid joints");
  for (const p of m.parts) {
    if (
      !Number.isInteger(p.texture) ||
      !(p.image == null || typeof p.image === "string") ||
      !Array.isArray(p.wrap) ||
      !Array.isArray(p.indices) ||
      !p.indices.length ||
      !Array.isArray(p.vertices) ||
      p.indices.length % 3 ||
      p.indices.some((i) => !Number.isInteger(i) || !p.vertices[i]) ||
      !p.vertices.every((v) => isVec(v, 8))
    )
      throw Error("Invalid part");
  }
}
async function loadModelMesh(
  id: string,
  lib = modelCatalog,
  cache = modelCache,
  textureLookup = textureCache,
) {
  if (cache.size >= 64 && !cache.has(id))
    cache.delete(cache.keys().next().value!);
  if (!cache.has(id)) {
    const load = (async () => {
      const rec = lib.items[id],
        m = await readViewerJson(rec.model);
      validateModel(m);
      m.id = id;
      m.rec = rec;
      m.animations = new Map();
      // Culling is live ROM metadata, independent of the mesh cache.
      // Only B is proven back-culling. D and unknown inherit Show.
      const flags = lib.modelCulling?.[id];
      let cursor = 0;
      if (
        flags?.length ===
        m.parts.reduce((sum, p) => sum + p.indices.length / 3, 0)
      ) {
        for (const p of m.parts) {
          const end = cursor + p.indices.length / 3;
          const span = flags.slice(cursor, end);
          p.cullBack = !span.includes("B")
            ? false
            : /^B+$/.test(span)
              ? true
              : span;
          cursor = end;
        }
      }
      m.tris = 0;
      m.hdCount = m.parts.filter(
        (p) => p.image && lib.png["hd/" + p.image],
      ).length;
      m.imageCount = m.parts.filter((p) => p.image).length;
      // Let the selected clip and HD textures load alongside originals.
      // Gallery thumbnails only need the original textures.
      m.originalReady = Promise.all(
        m.parts.map(async (p, i) => {
          p.index = i;
          p.n = p.indices.length / 3;
          m.tris += p.n;
          p.original = await loadViewerTexture(p.image, lib, textureLookup);
        }),
      ).then(() => {
        m.missing = m.parts.filter((p) => p.image && !p.original).length;
        m.order = m.parts
          .slice()
          .sort((a, b) => partDrawOrder(m, b) - partDrawOrder(m, a));
      });
      m.originalReady.catch(() => forgetFailure(cache, id, load));
      return m;
    })();
    cacheUntilFailure(cache, id, load);
  }

  return cache.get(id)!;
}
async function loadViewerModel(...args: Parameters<typeof loadModelMesh>) {
  const m = await loadModelMesh(...args);
  await m.originalReady;
  return m;
}
async function loadHighResolutionTextures(
  m: ViewerModel,
  lib = modelCatalog,
  cache = textureCache,
) {
  if (!m.hdReady) {
    const version = m.layerVersion;
    let hasFailure = false;
    const ready = Promise.all(
      m.parts.map(async (p) => {
        const pic = p.image
          ? await loadViewerTexture("hd/" + p.image, lib, cache).catch(
              (error) => {
                // The original image is shown instead.
                console.warn("HD texture unavailable", p.image, error);
                hasFailure = true;
                return null;
              },
            )
          : null;
        if (m.layerVersion === version) p.hd = pic;
      }),
    ).then(() => {
      m.hdCount = m.parts.filter((p) => p.hd).length;
      if (hasFailure && m.hdReady === ready) m.hdReady = null;
    });
    m.hdReady = ready;
  }
  await m.hdReady;
}

const loadAnimationClip = (m: ViewerModel, n: number) =>
  loadClip(m, n, window.nativeViewer.read);

export {
  loadHighResolutionTextures,
  loadViewerModel,
  loadViewerTexture,
  readViewerJson,
  loadAnimationClip,
  loadModelMesh,
};
