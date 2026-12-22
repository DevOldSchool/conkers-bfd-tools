import { renderModelThumbnail } from "./catalog/ModelLibrary.ts";
import { chooseViewerSources } from "./catalog/catalogSelection.ts";
import { modelName } from "./catalog/modelLabels.ts";
import { selectModel, selectModelPart } from "./catalog/modelSelection.ts";
import { showModelExportDialog } from "./dialogs/ModelExportDialog.ts";
import { refreshInspector } from "./inspector/ModelInspector.ts";
import { pausePlayback, selectAnimationClip } from "./playback/clipPlayback.ts";
import { seekFrame } from "./playback/frameNavigation.ts";
import { cameraProjection } from "./rendering/cameraProjection.ts";
import { computeMeshPose } from "./rendering/meshPose.ts";
import {
  loadHighResolutionTextures,
  loadViewerModel,
  loadViewerTexture,
} from "./rendering/modelLoader.ts";
import { scheduleViewportRender } from "./rendering/renderViewport.ts";
import { drawSoftwareMesh } from "./rendering/softwareRenderer.ts";
import { recallView, viewSnapshot } from "./reviews/SavedViewsDialog.ts";
import { reviewState } from "./reviews/reviewState.ts";
import {
  finishPanelDrag,
  panelLayout,
  panelNames,
  resetLayout,
  savePanelSizes,
} from "./shell/ResizablePanels.ts";
import { renderViewerLayout, switchViewerPage } from "./shell/ViewerLayout.ts";
import { modelCache, textureCache } from "./state/viewerCatalog.ts";
import { viewerState } from "./state/viewerState.ts";
import { showNotice } from "./ui/ViewerNotice.ts";
import type { SavedViewerView, ViewerModel } from "./viewerTypes.ts";
import { makeCamera } from "./viewport/CameraControls.ts";
import { currentGeometry } from "./viewport/visibleGeometry.ts";

// Narrow interface to the original, stateful viewer. The shell never rebuilds
// its WebGL context when a different workspace is selected.
function createModelDesk() {
  return {
    cameraProjection,
    drawSoftwareMesh,
    panelSizes: () => ({ ...panelLayout.sizes }),
    restorePanels(sizes: Record<string, number>) {
      if (panelLayout.drag) finishPanelDrag(true);
      panelLayout.sizes = {};
      for (const key of Object.keys(panelNames)) {
        const n = sizes?.[key];
        if (Number.isFinite(n) && n > 0 && n < 10000)
          panelLayout.sizes[key] = n;
      }
      savePanelSizes();
      renderViewerLayout();
    },
    reviews: () => Array.from(reviewState.labels),
    thumbnail: (el: HTMLElement) => renderModelThumbnail(el),
    bind: (m: ViewerModel) => computeMeshPose(m, null, 0).groups,
    async refreshLayers(changed: Set<string>) {
      for (const k of changed) textureCache.delete("hd/" + k);
      const affected = new Set([
        viewerState.model,
        ...(await Promise.all(
          [...modelCache.values()].map((p) => p.catch(() => null)),
        )),
      ]);
      await Promise.all(
        [...affected].map(async (m) => {
          if (!m?.parts.some((p) => changed.has(p.image))) return;
          m.hdReady = null;
          m.layerVersion = (m.layerVersion || 0) + 1;
          for (const p of m.parts) if (changed.has(p.image)) p.hd = null;
          if (m === viewerState.model) await loadHighResolutionTextures(m);
        }),
      );
      renderViewerLayout();
    },
    capture() {
      pausePlayback();
      const pane = document.querySelector("#desk .scene canvas");
      if (!pane) throw Error("Select Studio, Compare or Animation first");
      // Re-render and encode in one callback, before WebGL discards its buffer.
      return new Promise<string>((resolve, reject) => {
        const old = window.nativeViewer.draw;
        const timeout = setTimeout(() => {
          window.nativeViewer.draw = old;
          reject(Error("Viewport not visible"));
        }, 3000);
        window.nativeViewer.draw = (...args) => {
          const canvas = old(...args);
          clearTimeout(timeout);
          window.nativeViewer.draw = old;
          resolve(canvas.toDataURL("image/png").split(",")[1]);
          return canvas;
        };
        scheduleViewportRender();
      });
    },
    frame() {
      if (viewerState.model) {
        viewerState.cam = makeCamera(
          viewerState.model,
          currentGeometry(),
          viewerState.part,
        );
        scheduleViewportRender();
      }
    },
    snapshot() {
      if (!viewerState.model) return null;
      return {
        ...viewSnapshot("Tab"),
        query: viewerState.query,
        bank: viewerState.bank,
        filter: viewerState.filter,
        scroll: viewerState.scroll,
        gScroll: viewerState.gScroll,
      };
    },
    async restore(
      v:
        | (SavedViewerView &
            Pick<
              typeof viewerState,
              "query" | "bank" | "filter" | "scroll" | "gScroll"
            >)
        | null,
    ) {
      if (!v) return;
      await recallView(v, true);
      const { query, bank, filter, scroll, gScroll } = v;
      Object.assign(viewerState, { query, bank, filter, scroll, gScroll });
      renderViewerLayout();
    },
    async open(
      key: string,
      route?: { slot: number } | null,
      part?: number | null,
      time?: number,
    ) {
      if (key !== viewerState.id) await selectModel(key);
      if (route) {
        switchViewerPage("animation");
        if (viewerState.clip?.n !== route.slot)
          await selectAnimationClip(route.slot);
        seekFrame(time ?? 0);
      } else {
        if (viewerState.page === "gallery") switchViewerPage("studio");
        if (part != null && viewerState.part !== part) selectModelPart(part);
      }
    },
    selection() {
      return {
        key: viewerState.id,
        clip: viewerState.model?.clips[viewerState.clip?.n ?? -1],
        page: viewerState.page,
        part: viewerState.part,
        texture:
          viewerState.model?.parts[
            viewerState.part >= 0 ? viewerState.part : reviewState.tex
          ]?.image,
      };
    },
    stop: () => pausePlayback(),
    seek: (n: number) => seekFrame(n),
    reset: () => resetLayout(),
    draw: () => scheduleViewportRender(),
    refreshInspector,
    library: () => chooseViewerSources(),
    title: (id: string) => modelName(id),
    animation: () => switchViewerPage("animation"),
    export: () => showModelExportDialog(),
    mesh: (id: string) => loadViewerModel(id),
    hd: (m: ViewerModel) => loadHighResolutionTextures(m),
    texture: (key: string) => loadViewerTexture(key),
    notify: (msg: string) => showNotice(msg),
  };
}

export { createModelDesk };
