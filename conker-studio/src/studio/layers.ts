import type { Layer, Data, Asset, Project } from "./types.ts";
// Fingerprints and priority belong to the project. Availability is local.
// The first enabled pack with a match wins. Never borrow a disabled pack.
type LayerCatalog = { pack?: string; data: Data; list: Asset[] };
export class PackStack {
  cat: LayerCatalog;
  local: Map<string, Layer>;
  primary?: string;
  defaultOrder: string[];
  files: Record<string, string>;
  order!: string[];
  disabled!: string[];
  missing!: string[];
  available!: Layer[];
  constructor(cat: LayerCatalog) {
    this.cat = cat;
    this.local = new Map<string, Layer>();
    this.primary = cat.pack;
    const data = cat.data;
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
    const data = this.cat.data;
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
    for (const r of this.cat.list) {
      if (!r.hashes?.length) continue;
      const k = r.image;
      const hits = this.available.filter(
        (pack) => pack.selected[k] && r.hashes.includes(pack.selected[k]),
      );
      const winner = hits[0];
      const from = winner?.id;
      const key = "hd/" + k;
      r.winner = from;
      r.candidates = hits.map((p) => ({
        id: p.id,
        name: p.name,
        hash: p.selected[k],
      }));
      r.hd = winner?.selected[k];
      r.search = r.search?.replace(
        / (?:hd|original) material\b/,
        winner ? " hd material" : " original material",
      );
      if (winner) {
        selected[k] = winner.selected[k];
        matches[k] = winner.matches?.[k] || [winner.selected[k]];
        files[key] = from === this.primary ? key : "layer-" + from + "-" + k;
      }
      if (!Array.isArray(data.png) && data.png) {
        if (winner) data.png[key] = true;
        else delete data.png[key];
      }
      if (this.files[key] !== files[key]) changed.add(k);
    }
    if (changed.size) {
      for (const m of Object.values(data.items)) {
        if (m.materials.some((k) => changed.has(k)))
          m.hd = m.materials.filter((k) => selected[k]).length;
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
    return this.cat.list.filter((r) => r.candidates?.length > 1);
  }
}
