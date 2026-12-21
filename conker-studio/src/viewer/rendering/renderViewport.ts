import { drawRig } from "../animation/SkeletonInspector.ts";
import { comparisonStyle } from "../comparison/ModelComparison.ts";
import { applyPreview } from "../inspector/TextureInspector.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { panelLayout } from "../shell/ResizablePanels.ts";
import {
  refreshControls,
  viewerResizeObserver,
} from "../shell/ViewerLayout.ts";
import { viewerCamera, viewerState } from "../state/viewerState.ts";
import { $$ } from "../ui/viewerControls.ts";
import type { RenderOptions, ViewerCanvas } from "../viewerTypes.ts";
import { cameraLayout, drawFloor } from "../viewport/ViewportGrid.ts";
import { cameraDrag } from "../viewport/cameraNavigation.ts";
import { currentGeometry, geometryOf } from "../viewport/visibleGeometry.ts";
import { cameraProjection } from "./cameraProjection.ts";
import { drawSoftwareMesh } from "./softwareRenderer.ts";
import { samples } from "./viewerBenchmark.ts";

let pendingRenderFrame = 0;
function scheduleViewportRender() {
  if (pendingRenderFrame) return;
  pendingRenderFrame = requestAnimationFrame(() => {
    pendingRenderFrame = 0;
    if (!viewerState.model) return;
    const t0 = performance.now(),
      originalGeometry = currentGeometry(),
      t1 = performance.now();
    for (let c of $$(".scene canvas")) {
      const w = c.clientWidth,
        h = c.clientHeight;
      if (!w || !h) continue;
      const scale = Math.min(
        viewerState.playing || cameraDrag || panelLayout.drag ? 1 : 1.85,
        Math.sqrt((viewerState.playing ? 700000 : 1900000) / (w * h)),
      );
      if (
        c.width !== Math.round(w * scale) ||
        c.height !== Math.round(h * scale)
      ) {
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
      }
      const k =
        viewerState.page === "compare" ? viewerState.sides[+c.dataset.n!] : "";
      const opt: RenderOptions = k
        ? comparisonStyle(k)
        : {
            hd: viewerState.hd,
            wire: viewerState.wire,
            alpha: viewerState.alpha,
            untextured: viewerState.untextured,
            back: viewerState.back,
            hover: viewerState.hover,
          };
      const editor = window.studio;
      const mesh =
        editor &&
        (editor.tab?.meshTemp?.model === viewerState.id ||
          (opt.hd && editor.projectLayer))
          ? editor.modelFor(viewerState.model, true)
          : viewerState.model;
      const g =
        mesh === viewerState.model
          ? originalGeometry
          : geometryOf(
              mesh,
              viewerState.clip,
              viewerState.frame,
              viewerState.part,
              reviewState,
              viewerState.page,
            );
      const layout = cameraLayout(c),
        ratio = c.width / w;
      const proj = cameraProjection(viewerCamera(), c.width, c.height, {
        ...layout,
        panWidth: layout.panWidth * ratio,
        inset: layout.inset.map((n) => n * ratio),
      });
      const screen = cameraProjection(viewerCamera(), w, h, layout);
      drawFloor(c, screen);
      if (viewerState.page === "animation") drawRig(c, g, screen);
      applyPreview(opt, k);
      if (opt.hd && window.studio?.projectLayer)
        opt.project = window.studio.pictures;
      const slot = c;
      if (window.nativeViewer.webgl2) {
        c = window.nativeViewer.draw(c, g, { ...opt, proj });
      } else {
        // Do not retry a rejected context on every animation frame.
        drawSoftwareMesh(c, g, viewerCamera(), { ...opt, proj });
      }
      if (slot !== c) {
        viewerResizeObserver.unobserve(slot);
        viewerResizeObserver.observe(c);
      }
      c.pick = (x: number, y: number) => {
        const buffer: ViewerCanvas = document.createElement("canvas");
        buffer.width = c.width;
        buffer.height = c.height;
        drawSoftwareMesh(buffer, g, viewerCamera(), { ...opt, proj });
        return buffer._buf!.ids[y * c.width + x] - 1;
      };
      c.style.cursor =
        cameraDrag?.kind === "zoom"
          ? "ns-resize"
          : cameraDrag?.kind === "look"
            ? "crosshair"
            : cameraDrag?.kind === "pan" || viewerState.tool === "pan"
              ? "move"
              : cameraDrag
                ? "grabbing"
                : "grab";
    }
    if (samples) samples.push([t1 - t0, performance.now() - t1]);
    refreshControls();
  });
}

export { scheduleViewportRender };
