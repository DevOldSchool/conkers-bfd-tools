import type { StudioController } from "../controller/StudioController.ts";
import type { Asset, Tab } from "../types.ts";

/** Whether the scene is seen through a cutscene's camera. */
export const isInCamera = (tab: Tab) =>
  !!tab.cutscene &&
  !tab.edit &&
  !tab.previewModel &&
  tab.cutsceneView !== "Outside";

/** Opens the scene a cutscene belongs to and puts it on the timeline. */
export async function openCutscene(studio: StudioController, script: Asset) {
  const shown = studio.catalog.records.get(studio.tab.id);
  if (shown?.space !== 3 || shown.scene !== script.scene)
    await studio.navigate({ id: "scene:" + script.scene });
  if (studio.tab.previewModel) studio.navigation.endModelPreview();
  studio.set({
    cutscene: script.id,
    cutsceneTime: script.start,
    cutsceneView: "Camera",
    edit: false,
  });
}
