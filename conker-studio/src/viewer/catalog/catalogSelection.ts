import { pausePlayback } from "../playback/clipPlayback.ts";
import { showLoadTime } from "../rendering/viewerBenchmark.ts";
import { reviewState } from "../reviews/reviewState.ts";
import {
  initialCatalog,
  modelCatalog,
  setCatalog,
  textureCache,
} from "../state/viewerCatalog.ts";
import { viewerRequests, viewerState } from "../state/viewerState.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import type { ViewerCatalog } from "../viewerTypes.ts";
import { thumbnailCache } from "./ModelLibrary.ts";
import { allModelIds } from "./modelSearch.ts";
import { selectModel } from "./modelSelection.ts";

async function chooseViewerSources() {
  const studio = window.studio;
  if (studio?.busy || studio?.job) return;
  if (studio?.test?.running) {
    studio.open("runtime");
    studio.note("Stop the playtest before changing sources.");
    return;
  }
  if (window.studio?.secondary || window.studio?.views?.size) {
    showNotice("Close secondary views before switching sources");
    return;
  }
  pausePlayback();
  try {
    if (studio) {
      studio.busy = true;
      studio.stopAudio?.();
      studio.update();
    }
    const catalog = await window.nativeViewer.catalog(true);
    if (catalog) {
      if (!studio) Object.assign(initialCatalog, catalog);
      await replaceViewerCatalog(studio ? catalog : initialCatalog);
      await studio?.reindex(catalog);
      showLoadTime(catalog);
    }
  } catch (error) {
    showNotice(String(error));
  } finally {
    if (studio) {
      studio.busy = false;
      studio.update();
    }
  }
}
async function replaceViewerCatalog(catalog: ViewerCatalog) {
  const id = viewerState.id;
  for (const texture of textureCache.values())
    texture.then((image) => {
      if (image?.src?.startsWith("blob:")) URL.revokeObjectURL(image.src!);
    });

  viewerRequests.thumbnail++;
  thumbnailCache.clear();
  setCatalog(catalog);
  viewerState.query = "";
  viewerState.bank = viewerState.filter = "all";
  reviewState.coverage = "all";
  reviewState.preview = null;
  viewerState.scroll = viewerState.gScroll = 0;
  await selectModel(modelCatalog.items[id] ? id : allModelIds()[0]);
}

export { chooseViewerSources };
