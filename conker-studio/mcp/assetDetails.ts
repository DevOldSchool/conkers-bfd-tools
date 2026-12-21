import type { Asset } from "../src/studio/types.ts";
import { spaces } from "../src/studio/catalog.ts";

export const summarizeAsset = (record: Asset) => ({
  id: record.id,
  label: record.label,
  projectLabel: record.review?.name,
  kind: record.kind,
  workspace: spaces[record.space],
});
export function describeRecord<T extends object>(row: T | null | undefined) {
  if (!row) return null;
  const { search, book, png, wav, points, ...rest } = row as T &
    Partial<Record<"search" | "book" | "png" | "wav" | "points", unknown>>;
  return rest;
}
