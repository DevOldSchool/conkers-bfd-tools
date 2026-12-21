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
    const lib = await window.nativeViewer.catalog(true);
    if (lib) {
      if (!studio) Object.assign(initialCatalog, lib);
      await replaceViewerCatalog(studio ? lib : initialCatalog);
      await studio?.reindex(lib);
      showLoadTime(lib);
    }
  } catch (e) {
    showNotice(String(e));
  } finally {
    if (studio) {
      studio.busy = false;
      studio.update();
    }
  }
}
async function replaceViewerCatalog(lib: ViewerCatalog) {
  const id = viewerState.id;
  for (const v of textureCache.values())
    v.then((pic) => {
      if (pic?.src?.startsWith("blob:")) URL.revokeObjectURL(pic.src!);
    });

  viewerRequests.thumbnail++;
  thumbnailCache.clear();
  setCatalog(lib);
  viewerState.query = "";
  viewerState.bank = viewerState.filter = "all";
  reviewState.coverage = "all";
  reviewState.preview = null;
  viewerState.scroll = viewerState.gScroll = 0;
  await selectModel(modelCatalog.items[id] ? id : allModelIds()[0]);
}

export { chooseViewerSources };
