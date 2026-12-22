import type { StudioController } from "../controller/StudioController.ts";
import type { Tab } from "../types.ts";
import { sceneFields } from "../project.ts";
import { previewPlacement, selection, locked } from "./placements.ts";
import { requireThat } from "../catalog.ts";

export function transformChanges(
  c: StudioController,
  t: Tab,
  key: "position" | "rotation" | "scale" | "dimensions",
  next: number[],
  axis: number | null = null,
) {
  const ids = selection(t);
  const changes = [];
  for (const id of ids) {
    const r = c.cat.records.get(id);
    if (!r || locked(t, id) || !sceneFields(r).includes(key)) continue;
    const edits = c.edited[id] || {},
      vector = edits[key] || r[key];
    const after = next.map((n, i) =>
      axis === null || i === axis ? n : vector[i],
    );
    if (after.every((n, i) => n === vector[i])) continue;
    const value = { ...edits, [key]: after };
    if (r.kind !== "draft" && after.every((n, i) => n === r[key][i]))
      delete value[key];
    changes.push({
      target: r.id,
      value: Object.keys(value).length ? value : null,
    });
  }
  return changes;
}

export function sceneAction(c: StudioController, action: string) {
  const t = c.tab;
  const rows = selection(t).map((id) => c.cat.get(id));
  if (action === "copy" || action === "duplicate") {
    const filtered = rows.filter((r) => !locked(t, r.id));
    requireThat(
      filtered.length === rows.length,
      "Unlock selected records before copying",
    );
    if (action === "duplicate") return previewPlacement(c, rows, true);
    requireThat(
      rows.every((r) =>
        ["placement", "scenery", "draft", "initial"].includes(r.kind),
      ),
      "Only model placements can be copied",
    );
    c.clipboard = rows.map((r) => r.id);
    c.note("Copied " + rows.length + " placement(s)");
    return;
  }
  if (action === "paste") {
    requireThat(c.clipboard?.length, "Copy a supported placement first");
    return previewPlacement(
      c,
      c.clipboard.map((id) => c.cat.get(id)),
    );
  }
  if (action === "place") {
    requireThat(
      t.edit && !locked(t, t.id),
      "Enter Edit and unlock the target first",
    );
    c.open("placeAsset");
  }
}
