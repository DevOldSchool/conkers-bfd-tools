import type { StudioController } from "../controller/StudioController.ts";

// Scene references also include audio callers, which are not world objects.
export function sceneRecords(studio: StudioController, scene: number) {
  return studio.catalog
    .refs("scene:" + scene)
    .outgoing.map((edge) => studio.catalog.get(edge.to))
    .filter((row) => row.space === 3);
}
