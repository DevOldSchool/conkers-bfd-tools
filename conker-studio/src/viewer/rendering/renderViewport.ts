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
import type {
  PosedGeometry,
  RenderOptions,
  ViewerCanvas,
  ViewerImage,
} from "../viewerTypes.ts";
import { createSurfaceFinder, texelAt } from "../viewport/surfacePoint.ts";
import { cameraLayout, drawFloor } from "../viewport/ViewportGrid.ts";
import { cameraDrag } from "../viewport/cameraNavigation.ts";
import { currentGeometry, geometryOf } from "../viewport/visibleGeometry.ts";
import { cameraProjection } from "./cameraProjection.ts";
import { drawSoftwareMesh } from "./softwareRenderer.ts";
import { samples } from "./viewerBenchmark.ts";

function shownTexture(
  { groups }: PosedGeometry,
  index: number,
  options: RenderOptions,
) {
  const part = groups.find((group) => group.part.index === index)!.part;
  return (
    options.project?.get(part.image) || (options.hd && part.hd) || part.original
  );
}
function isClearTexel(
  texture: ViewerImage | null | undefined,
  u: number,
  v: number,
) {
  if (!texture?.data || !texture.w || !texture.h) return false;
  const [x, y] = texelAt(
    { width: texture.w, height: texture.h },
    u,
    texture.flip ? 1 - v : v,
  );
  return texture.data[(y * texture.w + x) * 4 + 3] < 128;
}

let pendingRenderFrame = 0;
function scheduleViewportRender() {
  if (pendingRenderFrame) return;
  pendingRenderFrame = requestAnimationFrame(() => {
    pendingRenderFrame = 0;
    if (!viewerState.model) return;
    const started = performance.now(),
      originalGeometry = currentGeometry(),
      posed = performance.now();
    for (let canvas of $$(".scene canvas")) {
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      if (!width || !height) continue;
      const scale = Math.min(
        viewerState.playing || cameraDrag || panelLayout.drag ? 1 : 1.85,
        Math.sqrt((viewerState.playing ? 700000 : 1900000) / (width * height)),
      );
      if (
        canvas.width !== Math.round(width * scale) ||
        canvas.height !== Math.round(height * scale)
      ) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      const key =
        viewerState.page === "compare"
          ? viewerState.sides[+canvas.dataset.n!]
          : "";
      const options: RenderOptions = key
        ? comparisonStyle(key)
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
          (options.hd && editor.projectLayer))
          ? editor.modelFor(viewerState.model, true)
          : viewerState.model;
      const pose =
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
      const layout = cameraLayout(canvas),
        ratio = canvas.width / width;
      const projection = cameraProjection(
        viewerCamera(),
        canvas.width,
        canvas.height,
        {
          ...layout,
          panWidth: layout.panWidth * ratio,
          inset: layout.inset.map((inset) => inset * ratio),
        },
      );
      const screen = cameraProjection(viewerCamera(), width, height, layout);
      drawFloor(canvas, screen);
      if (viewerState.page === "animation") drawRig(canvas, pose, screen);
      applyPreview(options, key);
      if (options.hd && window.studio?.projectLayer)
        options.project = window.studio.previewPictures;
      const slot = canvas;
      if (window.nativeViewer.webgl2) {
        canvas = window.nativeViewer.draw(canvas, pose, {
          ...options,
          proj: projection,
        });
      } else {
        // Do not retry a rejected context on every animation frame.
        drawSoftwareMesh(canvas, pose, viewerCamera(), {
          ...options,
          proj: projection,
        });
      }
      if (slot !== canvas) {
        viewerResizeObserver.unobserve(slot);
        viewerResizeObserver.observe(canvas);
      }
      canvas.pick = (x: number, y: number) => {
        const buffer: ViewerCanvas = document.createElement("canvas");
        buffer.width = canvas.width;
        buffer.height = canvas.height;
        drawSoftwareMesh(buffer, pose, viewerCamera(), {
          ...options,
          proj: projection,
        });
        return buffer._buf!.ids[y * canvas.width + x] - 1;
      };
      const findSurface = createSurfaceFinder(pose, projection, options);
      canvas.surfaceAt = (x, y, isClear) => {
        const surface = findSurface(
          x * ratio,
          y * ratio,
          (image, part, u, v) =>
            isClear(image, u, v) ??
            isClearTexel(shownTexture(pose, part, options), u, v),
        );
        if (!surface) return null;
        const { across, down } = surface.slope;
        return {
          ...surface,
          slope: {
            across: [across[0] * ratio, across[1] * ratio],
            down: [down[0] * ratio, down[1] * ratio],
          },
        };
      };
      canvas.style.cursor =
        window.studio?.textureDrafts.modelPainting.isOn &&
        viewerState.page !== "compare"
          ? "crosshair"
          : cameraDrag?.kind === "zoom"
            ? "ns-resize"
            : cameraDrag?.kind === "look"
              ? "crosshair"
              : cameraDrag?.kind === "pan" || viewerState.tool === "pan"
                ? "move"
                : cameraDrag
                  ? "grabbing"
                  : "grab";
    }
    if (samples) samples.push([posed - started, performance.now() - posed]);
    refreshControls();
  });
}

export { scheduleViewportRender };
