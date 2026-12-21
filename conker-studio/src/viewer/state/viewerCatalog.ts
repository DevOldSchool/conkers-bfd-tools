import type {
  ViewerCatalog,
  ViewerModel,
  ViewerTexture,
} from "../viewerTypes.ts";

let initialCatalog: ViewerCatalog;
let modelCatalog: ViewerCatalog;
let modelCache: Map<string, Promise<ViewerModel>>;
let textureCache: Map<string, Promise<ViewerTexture | null>>;
function setCatalog(catalog: ViewerCatalog) {
  // The desktop keeps the original catalog object while the viewer can switch libraries.
  initialCatalog ??= catalog;
  modelCatalog = catalog;
  modelCache = new Map();
  textureCache = new Map();
}
export { textureCache, modelCache, initialCatalog, modelCatalog, setCatalog };
