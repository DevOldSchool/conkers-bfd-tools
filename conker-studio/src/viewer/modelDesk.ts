import { loadClip, loadFitted } from "../models/playback.ts";
import { renderModelThumbnail } from "./catalog/ModelLibrary.ts";
import { chooseViewerSources } from "./catalog/catalogSelection.ts";
import { modelName } from "./catalog/modelLabels.ts";
import { selectModel, selectModelPart } from "./catalog/modelSelection.ts";
import { showModelExportDialog } from "./dialogs/ModelExportDialog.ts";
import { showViewerHelp } from "./dialogs/ViewerHelpDialog.ts";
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
import {
  recallView,
  showSavedViewsDialog,
  viewSnapshot,
} from "./reviews/SavedViewsDialog.ts";
import { reviewState } from "./reviews/reviewState.ts";
import {
  finishPanelDrag,
  panelLayout,
  panelNames,
  resetLayout,
  savePanelSizes,
} from "./shell/ResizablePanels.ts";
import {
  renderViewerLayout,
  switchViewerPage,
  togglePanels,
  toggleTheme,
} from "./shell/ViewerLayout.ts";
import { modelCache, textureCache } from "./state/viewerCatalog.ts";
import { viewerState, views } from "./state/viewerState.ts";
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
        const size = sizes?.[key];
        if (Number.isFinite(size) && size > 0 && size < 10000)
          panelLayout.sizes[key] = size;
      }
      savePanelSizes();
      renderViewerLayout();
    },
    reviews: () => Array.from(reviewState.labels),
    thumbnail: (element: HTMLElement) => renderModelThumbnail(element),
    bind: (model: ViewerModel) => computeMeshPose(model, null, 0).groups,
    /** The pose in a file that the reader made for a character. */
    async startPose(model: ViewerModel, file: string) {
      const clip = await loadMotion(model, file);
      return computeMeshPose(model, clip, 0).groups;
    },
    motion: loadMotion,
    async refreshLayers(changed: Set<string>) {
      for (const image of changed) textureCache.delete("hd/" + image);
      const affected = new Set([
        viewerState.model,
        ...(await Promise.all(
          [...modelCache.values()].map((pending) => pending.catch(() => null)),
        )),
      ]);
      await Promise.all(
        [...affected].map(async (model) => {
          if (!model?.parts.some((part) => changed.has(part.image))) return;
          model.hdReady = null;
          model.layerVersion = (model.layerVersion || 0) + 1;
          for (const part of model.parts)
            if (changed.has(part.image)) part.hd = null;
          if (model === viewerState.model)
            await loadHighResolutionTextures(model);
        }),
      );
      renderViewerLayout();
    },
    capture() {
      pausePlayback();
      const pane = document.querySelector("#desk .scene canvas");
      if (!pane) throw Error("Select Model, Compare or Animation first");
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
      preferences:
        | (SavedViewerView &
            Pick<
              typeof viewerState,
              "query" | "bank" | "filter" | "scroll" | "gScroll"
            >)
        | null,
    ) {
      if (!preferences) return;
      await recallView(preferences, true);
      const { query, bank, filter, scroll, gScroll } = preferences;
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
    /** Shows textures the way edits to them are drawn. False if it did. */
    showTextured() {
      if (viewerState.hd && !viewerState.untextured) return false;
      reviewState.layer = "hd";
      viewerState.hd = true;
      viewerState.untextured = false;
      refreshInspector();
      return true;
    },
    stop: () => pausePlayback(),
    seek: (frame: number) => seekFrame(frame),
    reset: () => resetLayout(),
    draw: () => scheduleViewportRender(),
    refreshInspector,
    library: () => chooseViewerSources(),
    title: (id: string) => modelName(id),
    pages: views.map(([page, label]) => ({ page, label })),
    show: (page: string) => switchViewerPage(page),
    savedViews: () => showSavedViewsDialog(),
    help: () => showViewerHelp(),
    toggleTheme,
    togglePanels,
    export: () => showModelExportDialog(),
    mesh: (id: string) => loadViewerModel(id),
    hd: (model: ViewerModel) => loadHighResolutionTextures(model),
    texture: (key: string) => loadViewerTexture(key),
    notify: (message: string) => showNotice(message),
  };
}

/**
 * A clip from its own file, or from the ones the model comes with. Without it,
 * the model keeps the pose it is built in.
 */
async function loadMotion(model: ViewerModel, source: string | number) {
  const { read } = window.nativeViewer;
  try {
    return typeof source === "string"
      ? await loadFitted(model, source, read)
      : await loadClip(model, source, read);
  } catch (error) {
    console.warn("Animation unavailable", model.id, source, error);
    return null;
  }
}

export { createModelDesk };
