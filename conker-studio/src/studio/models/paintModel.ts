import { textureId } from "../catalog.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { modelViewer } from "../desktopViewer.ts";
import { editableImage } from "../textures/adjustTexture.ts";
import { pngSize, readPixel, type Point } from "../textures/pixelEdits.ts";
import type { TextureDraft } from "../textures/textureDraft.ts";
import { layer } from "../textures/textureLayer.ts";
import type { Asset } from "../types.ts";
import { brushOnSurface } from "./brushOnSurface.ts";
import type { ViewerCanvas } from "../../viewer/viewerTypes.ts";
import {
  texelAt,
  type SurfacePoint,
} from "../../viewer/viewport/surfacePoint.ts";

const viewerCanvas = "#desk .scene canvas";

interface ModelStroke {
  canvas: ViewerCanvas;
  pointer: number;
  model: string;
  /** A stroke stays on the texture it started on. */
  image: string;
  start: SurfacePoint;
  position: Point;
  /** Pointer positions that are not painted yet. */
  queue: Point[];
  previous: { surface: SurfacePoint; texel: Point } | null;
  draft?: TextureDraft;
  isReleased: boolean;
}
/** What the pointer is over, for the readout and the brush outline. */
export interface PaintTarget {
  row: Asset;
  /** The pixel, once the size of the image in use is known. */
  texel?: Point;
  pointer: Point;
  outline: Point[] | null;
}

/**
 * Paints textures where they show on the open model until disconnected.
 * Reports what the pointer is over as it moves.
 */
export function connectModelPainting(
  studio: StudioController,
  onTarget: (target: PaintTarget | null) => void,
) {
  const { textureDrafts } = studio,
    { tools, drafts } = textureDrafts;
  let stroke: ModelStroke | null = null;

  function surfaceAt(canvas: ViewerCanvas, [clientX, clientY]: Point) {
    const box = canvas.getBoundingClientRect();
    return canvas.surfaceAt?.(
      clientX - box.left,
      clientY - box.top,
      (image, u, v) => {
        // Erased pixels must not let the same stroke through to the far side.
        const draft = drafts.get(textureId(image));
        return draft?.wasClear(texelAt(draft, u, v));
      },
    );
  }
  // Sizes of the images in use, by texture and version.
  const sizes = new Map<string, { width: number; height: number } | null>();
  function sizeOf(row: Asset) {
    const draft = drafts.get(row.id);
    if (draft) return draft;
    const key = [row.id, studio.edited[row.id]?.sha256, row.winner].join("|");
    if (!sizes.has(key)) {
      sizes.set(key, null);
      studio.run(async () => {
        sizes.set(key, pngSize((await layer(studio, row, "Project")).data));
        trackPointer();
      });
    }
    return sizes.get(key);
  }
  let hover: { canvas: ViewerCanvas; point: Point } | null = null,
    frame = 0;
  /** Measures under the pointer at most once per drawn frame. */
  function trackPointer() {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      onTarget(hover && targetAt(hover.canvas, hover.point));
    });
  }
  function targetAt(canvas: ViewerCanvas, [x, y]: Point): PaintTarget | null {
    const surface = canvas.isConnected && surfaceAt(canvas, [x, y]);
    const row = surface && studio.catalog.records.get(textureId(surface.image));
    if (!surface || !row) return null;
    const size = sizeOf(row);
    const hasBrush = tools.tool === "Pencil" || tools.tool === "Eraser";
    return {
      row,
      pointer: [x, y],
      texel: size ? [...texelAt(size, surface.u, surface.v)] : undefined,
      outline:
        size && hasBrush ? brushOnSurface(surface, size, tools.size) : null,
    };
  }
  function paintQueue(current: ModelStroke) {
    const { draft } = current;
    if (!draft) return;
    for (const to of current.queue.splice(0)) {
      const [fromX, fromY] = current.position,
        steps = Math.max(
          1,
          Math.ceil(Math.hypot(to[0] - fromX, to[1] - fromY)),
        );
      for (let step = 1; step <= steps; step++)
        paintPoint(current, draft, [
          fromX + ((to[0] - fromX) * step) / steps,
          fromY + ((to[1] - fromY) * step) / steps,
        ]);
      current.position = to;
    }
    modelViewer().draw();
  }
  function paintPoint(
    current: ModelStroke,
    draft: TextureDraft,
    position: Point,
  ) {
    const surface = surfaceAt(current.canvas, position);
    if (!surface || surface.image !== current.image) {
      current.previous = null;
      return;
    }
    const texel = texelAt(draft, surface.u, surface.v),
      { previous } = current;
    // Texture positions only run straight within one triangle and one tile.
    const isJoined =
      !!previous &&
      previous.surface.part === surface.part &&
      previous.surface.triangle === surface.triangle &&
      Math.abs(texel[0] - previous.texel[0]) <= draft.width / 2 &&
      Math.abs(texel[1] - previous.texel[1]) <= draft.height / 2;
    draft.stroke(isJoined ? previous.texel : texel, texel, {
      size: tools.size,
      color: tools.tool === "Eraser" ? null : tools.color,
      wrap: surface.isTiled,
    });
    current.previous = { surface, texel };
  }
  async function begin(current: ModelStroke) {
    const id = textureId(current.image);
    try {
      if (!drafts.has(id)) await textureDrafts.start(id, "Project", 1);
      const draft = drafts.get(id);
      if (!draft) return;
      textureDrafts.markPainted(id, current.model);
      draft.select(null);
      studio.projectLayer = true;
      if (tools.tool === "Fill") {
        const { u, v } = current.start;
        draft.fill(texelAt(draft, u, v), tools.color, tools.tolerance);
        textureDrafts.rememberColor();
        textureDrafts.refresh();
        return;
      }
      draft.startStroke();
      current.draft = draft;
      paintQueue(current);
      if (current.isReleased) finish(current);
    } finally {
      if (stroke === current && !current.draft) stroke = null;
    }
  }
  function finish({ draft }: ModelStroke) {
    stroke = null;
    draft?.endStroke(tools.tool === "Eraser" ? "Erase" : "Paint");
    if (tools.tool !== "Eraser") textureDrafts.rememberColor();
    textureDrafts.refresh();
  }
  async function pick({ image, u, v }: SurfacePoint) {
    const row = studio.catalog.get(textureId(image));
    const source =
      drafts.get(row.id) ??
      editableImage((await layer(studio, row, "Project")).data, 1);
    tools.color = readPixel(source, texelAt(source, u, v));
    studio.update();
  }

  function press(event: PointerEvent) {
    const canvas = event.target as ViewerCanvas;
    if (
      !(canvas instanceof HTMLCanvasElement) ||
      !canvas.matches(viewerCanvas) ||
      event.button !== 0 ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const point: Point = [event.clientX, event.clientY],
      surface = surfaceAt(canvas, point);
    // A drag beside the model still turns it.
    if (!surface || stroke) return;
    event.stopPropagation();
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    if (event.altKey || tools.tool === "Pick")
      return studio.run(() => pick(surface));
    if (studio.busy) return;
    if (!studio.catalog.records.get(textureId(surface.image))?.hashes?.length)
      return studio.note(
        "This texture has no RT64 key, so it cannot be replaced",
      );
    // Paint shows on this surface only.
    if (modelViewer().showTextured())
      studio.note("Switched to HD to show your paint");
    modelViewer().stop();
    canvas.setPointerCapture(event.pointerId);
    const current: ModelStroke = {
      canvas,
      pointer: event.pointerId,
      model: studio.tab.id,
      image: surface.image,
      start: surface,
      position: point,
      queue: [point],
      previous: null,
      isReleased: false,
    };
    stroke = current;
    studio.run(() => begin(current));
  }
  function move(event: PointerEvent) {
    const isOverModel =
      event.target instanceof HTMLCanvasElement &&
      event.target.matches(viewerCanvas) &&
      (stroke || !event.buttons);
    hover = isOverModel
      ? {
          canvas: event.target as ViewerCanvas,
          point: [event.clientX, event.clientY],
        }
      : null;
    trackPointer();
    if (stroke?.pointer !== event.pointerId) return;
    event.stopPropagation();
    stroke.queue.push([event.clientX, event.clientY]);
    paintQueue(stroke);
  }
  function release(event: PointerEvent) {
    if (stroke?.pointer !== event.pointerId) return;
    event.stopPropagation();
    stroke.isReleased = true;
    if (stroke.draft) finish(stroke);
  }

  // The viewer listens on the document, so handle these before they get there.
  window.addEventListener("pointerdown", press, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  modelViewer().showTextured();
  return () => {
    cancelAnimationFrame(frame);
    if (stroke?.draft) finish(stroke);
    stroke = null;
    window.removeEventListener("pointerdown", press, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
    modelViewer().draw();
  };
}
