import type { Layer, Data, Asset, Project } from "./types.ts";
// Fingerprints and priority belong to the project. Availability is local.
// The first enabled pack with a match wins. Never borrow a disabled pack.
type LayerCatalog = { pack?: string; data: Data; list: Asset[] };
export class PackStack {
  catalog: LayerCatalog;
  local: Map<string, Layer>;
  primary?: string;
  defaultOrder: string[];
  files: Record<string, string>;
  order!: string[];
  disabled!: string[];
  missing!: string[];
  available!: Layer[];
  constructor(catalog: LayerCatalog) {
    this.catalog = catalog;
    this.local = new Map<string, Layer>();
    this.primary = catalog.pack;
    const data = catalog.data;
    if (data.packId)
      this.add({
        id: data.packId,
        name: data.source || "Source pack",
        selected: data.selected || {},
        matches: data.imageHashes,
      });
    for (const layer of data.layers || []) this.add(layer);
    this.defaultOrder = [...this.local.keys()].reverse();
    this.files = {};
    this.apply(null);
  }
  add(layer: Layer) {
    if (layer?.selected && layer.id) this.local.set(layer.id, layer);
  }
  apply(project?: Project | null) {
    const data = this.catalog.data;
    const order = project?.packs || this.defaultOrder;
    this.order = order;
    this.disabled = project?.disabledPacks || [];
    const enabled = order.filter((id) => !this.disabled.includes(id));
    this.missing = enabled.filter((id) => !this.local.has(id));
    this.available = enabled.flatMap((id) =>
      this.local.has(id) ? [this.local.get(id)!] : [],
    );
    const files: Record<string, string> = {},
      selected: Record<string, string> = {},
      matches: Record<string, string[]> = {},
      changed = new Set<string>();
    for (const row of this.catalog.list) {
      if (!row.hashes?.length) continue;
      const image = row.image;
      const hits = this.available.filter(
        (pack) =>
          pack.selected[image] && row.hashes.includes(pack.selected[image]),
      );
      const winner = hits[0];
      const from = winner?.id;
      const key = "hd/" + image;
      row.winner = from;
      row.candidates = hits.map((pack) => ({
        id: pack.id,
        name: pack.name,
        hash: pack.selected[image],
      }));
      row.hd = winner?.selected[image];
      row.search = row.search?.replace(
        / (?:hd|original) material\b/,
        winner ? " hd material" : " original material",
      );
      if (winner) {
        selected[image] = winner.selected[image];
        matches[image] = winner.matches?.[image] || [winner.selected[image]];
        files[key] =
          from === this.primary ? key : "layer-" + from + "-" + image;
      }
      if (!Array.isArray(data.png) && data.png) {
        if (winner) data.png[key] = true;
        else delete data.png[key];
      }
      if (this.files[key] !== files[key]) changed.add(image);
    }
    if (changed.size) {
      for (const item of Object.values(data.items)) {
        if (item.materials.some((image) => changed.has(image)))
          item.hd = item.materials.filter((image) => selected[image]).length;
      }
    }
    this.files = data.hdFiles = files;
    data.selected = selected;
    data.imageHashes = matches;
    return changed;
  }
  resolve(key: string) {
    return this.files[key] || key;
  }
  get conflicts() {
    return this.catalog.list.filter((row) => row.candidates?.length > 1);
  }
}
