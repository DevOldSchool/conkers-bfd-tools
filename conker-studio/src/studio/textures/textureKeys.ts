import type { Asset, Edit, TextureEdit } from "../types.ts";

type Edits = Record<string, Edit>;
type KeyedTexture = Pick<Asset, "id" | "hd" | "hashes">;

/** Every RT64 key a project override replaces. */
export const overrideKeys = (
  edit: Pick<TextureEdit, "hash" | "otherHashes">,
) => [edit.hash, ...(edit.otherHashes ?? [])];

/** Keys that no other texture in the project replaces, best match first. */
export function freeKeys(
  row: KeyedTexture,
  edits: Edits,
  taken: ReadonlySet<string> = new Set(),
) {
  const used = new Set(taken);
  for (const [id, edit] of Object.entries(edits))
    if (id !== row.id && edit.hash)
      for (const key of overrideKeys(edit)) used.add(key);
  return row.hashes
    .filter((key) => !used.has(key))
    .sort((a, b) => Number(b === row.hd) - Number(a === row.hd));
}

/**
 * The keys an override keeps, or every free key of a new one. A texture with
 * no free key keeps its usual one, so staging it reports the conflict.
 */
export function defaultKeys(
  row: KeyedTexture,
  edits: Edits,
  taken?: ReadonlySet<string>,
) {
  const override = edits[row.id];
  if (override?.hash) return overrideKeys(override);
  const free = freeKeys(row, edits, taken);
  return free.length ? free : [row.hd || row.hashes[0]];
}
