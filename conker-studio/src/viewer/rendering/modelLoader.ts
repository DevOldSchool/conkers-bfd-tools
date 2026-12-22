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
  catalog = modelCatalog,
  cache = textureCache,
) {
  if (!key || !Object.hasOwn(catalog.png, key)) return Promise.resolve(null);
  if (cache.size >= 256 && !cache.has(key))
    cache.delete(cache.keys().next().value!);
  if (!cache.has(key))
    cacheUntilFailure(
      cache,
      key,
      (async () => {
        const element = new Image();
        element.src = URL.createObjectURL(
          new Blob(
            [await window.nativeViewer.read(catalog.hdFiles?.[key] || key)],
            {
              type: "image/png",
            },
          ),
        );
        try {
          await element.decode();
          const width = element.naturalWidth,
            height = element.naturalHeight;
          if (width * height > 16777216) throw Error("Image too large");
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(element, 0, 0);
          const result = {
            w: width,
            h: height,
            data: ctx.getImageData(0, 0, width, height).data,
            src: element.src,
          };
          imageURLs.register(result, element.src);
          return result;
        } catch {
          URL.revokeObjectURL(element.src);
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
function validateModel(model: ViewerModel) {
  const isVec = (value: unknown, length: number) =>
    Array.isArray(value) &&
    value.length >= length &&
    value.every(Number.isFinite);
  if (
    !model ||
    !Array.isArray(model.parts) ||
    !model.parts.length ||
    !Array.isArray(model.joints) ||
    !Array.isArray(model.clips) ||
    !model.clips.every((clip) => typeof clip === "string")
  )
    throw Error("Incomplete preview");
  if (
    !model.joints.every(
      (joint: SkeletonJoint, index: number) =>
        Array.isArray(joint) &&
        Number.isInteger(joint[0]) &&
        joint[0] < index &&
        isVec(joint[1], 3) &&
        isVec(joint[2], 3),
    )
  )
    throw Error("Invalid joints");
  for (const part of model.parts) {
    if (
      !Number.isInteger(part.texture) ||
      !(part.image == null || typeof part.image === "string") ||
      !Array.isArray(part.wrap) ||
      !Array.isArray(part.indices) ||
      !part.indices.length ||
      !Array.isArray(part.vertices) ||
      part.indices.length % 3 ||
      part.indices.some((i) => !Number.isInteger(i) || !part.vertices[i]) ||
      !part.vertices.every((vertex) => isVec(vertex, 8))
    )
      throw Error("Invalid part");
  }
}
async function loadModelMesh(
  id: string,
  catalog = modelCatalog,
  cache = modelCache,
  textureLookup = textureCache,
) {
  if (cache.size >= 64 && !cache.has(id))
    cache.delete(cache.keys().next().value!);
  if (!cache.has(id)) {
    const load = (async () => {
      const item = catalog.items[id],
        model = await readViewerJson(item.model);
      validateModel(model);
      model.id = id;
      model.rec = item;
      model.animations = new Map();
      // Culling is live ROM metadata, independent of the mesh cache.
      // Only B is proven back-culling. D and unknown inherit Show.
      const flags = catalog.modelCulling?.[id];
      let cursor = 0;
      if (
        flags?.length ===
        model.parts.reduce((sum, part) => sum + part.indices.length / 3, 0)
      ) {
        for (const part of model.parts) {
          const end = cursor + part.indices.length / 3;
          const span = flags.slice(cursor, end);
          part.cullBack = !span.includes("B")
            ? false
            : /^B+$/.test(span)
              ? true
              : span;
          cursor = end;
        }
      }
      model.tris = 0;
      model.hdCount = model.parts.filter(
        (part) => part.image && catalog.png["hd/" + part.image],
      ).length;
      model.imageCount = model.parts.filter((part) => part.image).length;
      // Let the selected clip and HD textures load alongside originals.
      // Gallery thumbnails only need the original textures.
      model.originalReady = Promise.all(
        model.parts.map(async (part, i) => {
          part.index = i;
          part.n = part.indices.length / 3;
          model.tris += part.n;
          part.original = await loadViewerTexture(
            part.image,
            catalog,
            textureLookup,
          );
        }),
      ).then(() => {
        model.missing = model.parts.filter(
          (part) => part.image && !part.original,
        ).length;
        model.order = model.parts
          .slice()
          .sort((a, b) => partDrawOrder(model, b) - partDrawOrder(model, a));
      });
      model.originalReady.catch(() => forgetFailure(cache, id, load));
      return model;
    })();
    cacheUntilFailure(cache, id, load);
  }

  return cache.get(id)!;
}
async function loadViewerModel(...args: Parameters<typeof loadModelMesh>) {
  const model = await loadModelMesh(...args);
  await model.originalReady;
  return model;
}
async function loadHighResolutionTextures(
  model: ViewerModel,
  catalog = modelCatalog,
  cache = textureCache,
) {
  if (!model.hdReady) {
    const version = model.layerVersion;
    let hasFailure = false;
    const ready = Promise.all(
      model.parts.map(async (part) => {
        const image = part.image
          ? await loadViewerTexture("hd/" + part.image, catalog, cache).catch(
              (error) => {
                // The original image is shown instead.
                console.warn("HD texture unavailable", part.image, error);
                hasFailure = true;
                return null;
              },
            )
          : null;
        if (model.layerVersion === version) part.hd = image;
      }),
    ).then(() => {
      model.hdCount = model.parts.filter((part) => part.hd).length;
      if (hasFailure && model.hdReady === ready) model.hdReady = null;
    });
    model.hdReady = ready;
  }
  await model.hdReady;
}

const loadAnimationClip = (model: ViewerModel, clipIndex: number) =>
  loadClip(model, clipIndex, window.nativeViewer.read);

export {
  loadHighResolutionTextures,
  loadViewerModel,
  loadViewerTexture,
  readViewerJson,
  loadAnimationClip,
  loadModelMesh,
};
