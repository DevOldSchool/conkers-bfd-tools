import type { StudioController } from "../controller/StudioController.ts";
import type { Asset } from "../types.ts";

export function resolveAudioLayer(studio: StudioController, asset: Asset) {
  const tab = studio.tab,
    candidate =
      studio.edited[asset.id] ||
      studio.edited[studio.catalog.audioSource(asset.id)?.id ?? asset.id],
    project = candidate?.trim ? candidate : undefined;
  const layer =
    tab.audioLayer === "Original"
      ? "Original"
      : tab.audioTemp
        ? "Temporary"
        : project
          ? "Project"
          : "Original";
  return {
    layer,
    project,
    timing: tab.timing === undefined ? project?.subtitles : tab.timing,
    edit:
      layer === "Temporary"
        ? tab.audioTemp
        : layer === "Project"
          ? project
          : null,
  };
}
