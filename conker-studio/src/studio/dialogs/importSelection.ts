import type { Asset } from "../types.ts";

export function isSelected<
  T extends { checked?: boolean; value?: unknown; row?: Asset },
>(row: T): row is T & Required<Pick<T, "value" | "row">> {
  return !!row.checked && !!row.value && !!row.row;
}
