import { cutsceneSpace } from "../catalog.ts";
import type { StudioController } from "../controller/StudioController.ts";
import type { Asset, Tab } from "../types.ts";

/** Whether a view is what the camera of a cutscene sees. */
export const isInCamera = (tab: Tab) =>
  tab.space === cutsceneSpace && tab.cutsceneView !== "Outside";

/** Opens a cutscene in its workspace, where it was left if it is open. */
export const openCutscene = (studio: StudioController, script: Asset) =>
  studio.navigate({ space: cutsceneSpace, id: script.id });
