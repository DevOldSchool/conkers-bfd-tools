import type { StudioController } from "../controller/StudioController.ts";
import { scriptSpace } from "../catalog.ts";
import type { Asset } from "../types.ts";

// Scene references also include audio callers, which are not world objects.
export function sceneRecords(
  studio: Pick<StudioController, "catalog">,
  scene: number,
) {
  return studio.catalog
    .refs("scene:" + scene)
    .outgoing.map((edge) => studio.catalog.get(edge.to))
    .filter((row) => row.space === 3);
}

export function sceneScripts(studio: StudioController, scene: number) {
  return studio.catalog
    .refs("scene:" + scene)
    .outgoing.map((edge) => studio.catalog.get(edge.to))
    .filter((row) => row.space === scriptSpace);
}

// 15112A80 skips a model while its state byte is 1, whatever its draw flags say.
// 150A1DA0 never matches a trigger while its disabled byte is 1.
export const offAtStart = (
  row: Pick<Asset, "model" | "initialState" | "disabled">,
) => (row.model ? row.initialState === 1 : !!row.disabled);
