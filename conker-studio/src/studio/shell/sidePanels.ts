import type { StudioController } from "../controller/StudioController.ts";

export type SidePanel = "hideLeft" | "hideRight";

/** Below this width the texture editor hides the library by default. */
export const crampedWidth = "(max-width: 1150px)";

/** Whether a side panel is hidden, by choice or to leave room for painting. */
export function isPanelHidden(studio: StudioController, panel: SidePanel) {
  const chosen = studio.layout[panel];
  if (chosen !== undefined) return chosen;
  return (
    panel === "hideLeft" &&
    studio.space === 1 &&
    !!studio.textureDrafts.active() &&
    matchMedia(crampedWidth).matches
  );
}
