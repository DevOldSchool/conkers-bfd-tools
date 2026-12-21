import type { StudioController } from "../controller/StudioController.ts";

// Scene references also include audio callers, which are not world objects.
export function sceneRecords(c: StudioController, scene: number) {
  return c.cat
    .refs("scene:" + scene)
    .outgoing.map((e) => c.cat.get(e.to))
    .filter((row) => row.space === 3);
}
