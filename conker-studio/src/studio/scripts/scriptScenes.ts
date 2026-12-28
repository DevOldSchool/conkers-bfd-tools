import type { Asset } from "../types.ts";

/** The scenes that load a script. Actor behavior tables are not tied to one. */
export const scriptScenes = (row: Asset): number[] =>
  row.kind === "script" ? [row.scene] : (row.scenes ?? []);
