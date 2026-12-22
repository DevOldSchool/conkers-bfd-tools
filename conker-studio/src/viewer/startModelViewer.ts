import { chooseViewerSources } from "./catalog/catalogSelection.ts";
import { selectModel } from "./catalog/modelSelection.ts";
import { createModelDesk } from "./modelDesk.ts";
import { benchmarkViewer, showLoadTime } from "./rendering/viewerBenchmark.ts";
import { scheduleViewportRender } from "./rendering/renderViewport.ts";
import { applyPageState } from "./shell/ViewerLayout.ts";
import { followTheme } from "./shell/theme.ts";
import { bindViewerEvents } from "./shell/viewerEvents.ts";
import { restoreWorkspace } from "./shell/workspaceActions.ts";
import {
  initialCatalog,
  modelCatalog,
  setCatalog,
} from "./state/viewerCatalog.ts";
import { launchOptions, viewerState } from "./state/viewerState.ts";
import { $ } from "./ui/viewerControls.ts";
import type { ViewerCatalog } from "./viewerTypes.ts";

async function initializeModelLibrary() {
  applyPageState();
  $("#desk").innerHTML =
    '<div class="preparing">Preparing the model library…</div>';
  await selectModel(
    Object.hasOwn(initialCatalog.items, launchOptions.get("id")!)
      ? launchOptions.get("id")!
      : Object.keys(modelCatalog.items)[0],
    true,
  );
  // Leave a way to regenerate a damaged persistent cache. Resolve the
  // initial viewer promise only once a model is actually available.
  while (!viewerState.model) {
    $("#desk").innerHTML =
      '<div class="preparing">This preview could not open. <button type="button" id="retryLibrary">Choose sources and reimport…</button></div>';
    await new Promise((resolve) =>
      $("#retryLibrary").addEventListener("click", resolve, { once: true }),
    );
    await chooseViewerSources();
  }
  await restoreWorkspace();
  document.body.dataset.ready = "yes";
  window.dispatchEvent(new Event("viewer-ready"));
}

function startModelViewer(data: ViewerCatalog) {
  setCatalog(data);
  window.modelDesk = createModelDesk();
  bindViewerEvents();
  followTheme(scheduleViewportRender);
  initializeModelLibrary().then(async () => {
    if (window.suiteReady) await window.suiteReady;
    showLoadTime(initialCatalog);
    if (initialCatalog.benchmark && viewerState.model) return benchmarkViewer();
  });
}
export { startModelViewer };
