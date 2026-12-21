import type {
  ModelCatalogItem,
  ViewerCatalog,
} from "../src/viewer/viewerTypes.ts";
export function catalogItem(
  fields: Partial<ModelCatalogItem> = {},
): ModelCatalogItem {
  return {
    model: "",
    linked: 0,
    tex: [],
    name: "Unnamed",
    materials: [],
    routes: [],
    total: 0,
    tris: 0,
    hd: 0,
    vertexCounts: [],
    clips: [],
    ...fields,
  };
}
export function viewerCatalog(
  items: Record<string, ModelCatalogItem>,
): ViewerCatalog {
  return {
    items,
    source: "Test",
    sourceId: "fixture",
    problems: [],
    hashes: {},
    png: {},
    selected: {},
    imageHashes: {},
    benchmark: false,
    fresh: false,
    started: 0,
    index: {},
  };
}
