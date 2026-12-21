import type { ViewerCatalog } from "../viewer/viewerTypes.ts";
import type { Data } from "../studio/types.ts";
import { invoke } from "@tauri-apps/api/core";
export type Sources = {
  rom: string | null;
  pack: string | null;
  original: boolean;
};
export type Catalog = Omit<Data, "png"> &
  Omit<ViewerCatalog, "png" | "started"> & {
    png: string[];

    benchmark: boolean;
    fresh: boolean;
    started?: number;
    source: string;
  };
export const select = (action: string) =>
  invoke<Sources>("sources", { action });

export async function readCatalog(fresh: boolean): Promise<Catalog> {
  const bytes = await invoke<ArrayBuffer>("catalog", { fresh });
  return JSON.parse(new TextDecoder().decode(bytes));
}
