import type { StudioController } from "../controller/StudioController.ts";
import type { Tab } from "../types.ts";
import { sceneFields } from "../project.ts";
import { previewPlacement, selection, locked } from "./placements.ts";
import { requireThat } from "../catalog.ts";

export function transformChanges(
  studio: StudioController,
  tab: Tab,
  key: "position" | "rotation" | "scale" | "dimensions",
  next: number[],
  axis: number | null = null,
) {
  const ids = selection(tab);
  const changes = [];
  for (const id of ids) {
    const row = studio.catalog.records.get(id);
    if (!row || locked(tab, id) || !sceneFields(row).includes(key)) continue;
    const edits = studio.edited[id] || {},
      vector = edits[key] || row[key];
    const after = next.map((value, index) =>
      axis === null || index === axis ? value : vector[index],
    );
    if (after.every((value, axis) => value === vector[axis])) continue;
    const value = { ...edits, [key]: after };
    if (
      row.kind !== "draft" &&
      after.every((value, axis) => value === row[key][axis])
    )
      delete value[key];
    changes.push({
      target: row.id,
      value: Object.keys(value).length ? value : null,
    });
  }
  return changes;
}

export function sceneAction(studio: StudioController, action: string) {
  const tab = studio.tab;
  const rows = selection(tab).map((id) => studio.catalog.get(id));
  if (action === "copy" || action === "duplicate") {
    const filtered = rows.filter((row) => !locked(tab, row.id));
    requireThat(
      filtered.length === rows.length,
      "Unlock selected records before copying",
    );
    if (action === "duplicate") return previewPlacement(studio, rows, true);
    requireThat(
      rows.every((row) =>
        ["placement", "scenery", "draft", "initial"].includes(row.kind),
      ),
      "Only model placements can be copied",
    );
    studio.clipboard = rows.map((row) => row.id);
    studio.note("Copied " + rows.length + " placement(s)");
    return;
  }
  if (action === "paste") {
    requireThat(studio.clipboard?.length, "Copy a supported placement first");
    return previewPlacement(
      studio,
      studio.clipboard.map((id) => studio.catalog.get(id)),
    );
  }
  if (action === "place") {
    requireThat(
      tab.edit && !locked(tab, tab.id),
      "Enter Edit and unlock the target first",
    );
    studio.open("placeAsset");
  }
}
