import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
} from "react";
import { useStudio } from "../StudioContext.ts";
import { modelViewer } from "../desktopViewer.ts";
import { useResource } from "../useResource.ts";
import { isPainting } from "../controller/textureDrafts.ts";
import { zoomBy } from "./editorZoom.ts";
import {
  mirroredPoints,
  readPixel,
  rectBetween,
  wholeImage,
  type Brush,
  type Point,
  type Rect,
} from "./pixelEdits.ts";
import type { TextureDraft } from "./textureDraft.ts";
import { uvOutline } from "./uvOutline.ts";

const gridPixelSize = 6;
const cursorSteps: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The image being edited, with its grid, selection and UV outlines. */
export function DraftCanvas({
  draft,
  onScale,
}: {
  draft: TextureDraft;
  /** Reports how many screen pixels one texel covers. */
  onScale: (scale: number) => void;
}) {
  const studio = useStudio(),
    { tab } = studio,
    { tools, refresh, rememberColor } = studio.textureDrafts;
  const canvas = useRef<HTMLCanvasElement>(null),
    viewport = useRef<HTMLDivElement>(null);

  const [isFocused, setFocused] = useState(false);
  const [bounds, setBounds] = useState([1, 1]);
  const [hovered, setHovered] = useState<Point | null>(null);
  // The gesture in progress. Painting draws straight to the canvas, so moving
  // the pointer does not render the whole window.
  const gesture = useRef<
    | { kind: "paint"; last: Point }
    // After a click without a drag, a shape waits for a second click.
    | { kind: "shape"; start: Point; isWaiting?: boolean }
    | { kind: "pan"; x: number; y: number }
    | { kind: "select"; start: Point; isWaiting?: boolean }
    | { kind: "move"; offset: Point }
    | null
  >(null);

  // Where the last stroke ended, so a Shift-click can continue it.
  const lastPainted = useRef<Point | null>(null);
  const isSpaceHeld = useRef(false),
    isPointerOver = useRef(false);

  const fit = Math.min(
    (bounds[0] - 24) / draft.width,
    (bounds[1] - 24) / draft.height,
  );
  // Whole screen pixels per texel keep every texel the same size.
  const wanted = Math.max(fit * tab.zoom, 1 / draft.width),
    scale = wanted > 1 ? Math.floor(wanted) : wanted;
  const width = draft.width * scale,
    height = draft.height * scale;
  useEffect(() => onScale(scale), [scale]);

  function draw(area: Rect = wholeImage(draft)) {
    const view = new Uint8ClampedArray(area.width * area.height * 4);
    for (let y = 0; y < area.height; y++) {
      const start = ((area.y + y) * draft.width + area.x) * 4;
      view.set(
        draft.data.subarray(start, start + area.width * 4),
        y * area.width * 4,
      );
    }
    if (tab.channel !== "RGBA")
      for (let i = 0; i < view.length; i += 4) {
        if (tab.channel === "Alpha")
          view[i] = view[i + 1] = view[i + 2] = view[i + 3];
        view[i + 3] = 255;
      }
    canvas
      .current!.getContext("2d")!
      .putImageData(
        new ImageData(view, area.width, area.height),
        area.x,
        area.y,
      );
  }
  useLayoutEffect(draw, [draft, draft.version, tab.channel]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setBounds([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);
  // The part of the image to keep in place while zooming, as fractions of its
  // size, and where it is in the window. Without a pointer that is the middle.
  const anchor = useRef<{ image: Point; client: Point } | null>(null);
  function anchorAt(clientX: number, clientY: number) {
    const box = canvas.current!.getBoundingClientRect();
    anchor.current = {
      image: [
        (clientX - box.left) / box.width,
        (clientY - box.top) / box.height,
      ],
      client: [clientX, clientY],
    };
  }
  function anchorToMiddle() {
    const box = viewport.current!.getBoundingClientRect();
    anchorAt(box.left + box.width / 2, box.top + box.height / 2);
  }
  useLayoutEffect(() => {
    const element = viewport.current!,
      box = canvas.current!.getBoundingClientRect();
    if (anchor.current) {
      const { image, client } = anchor.current;
      element.scrollLeft += box.left + image[0] * box.width - client[0];
      element.scrollTop += box.top + image[1] * box.height - client[1];
    }
    anchorToMiddle();
  }, [width, height, bounds, tab.zoom]);

  useEffect(() => {
    const element = viewport.current!;
    function zoomAt(factor: number, clientX: number, clientY: number) {
      if (gesture.current) return;
      anchorAt(clientX, clientY);
      studio.set({ zoom: zoomBy(tab.zoom, factor) });
    }
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const unit = [1, 26, 240][event.deltaMode],
        delta = Math.max(-240, Math.min(240, event.deltaY * unit));
      // Browsers report a trackpad pinch as a wheel with Control held.
      zoomAt(
        Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002)),
        event.clientX,
        event.clientY,
      );
    }
    // WebKit on macOS has its own pinch events, with a running scale.
    let pinched = 1;
    function pinch(event: Event) {
      const { scale, clientX, clientY } = event as MouseEvent & {
        scale: number;
      };
      event.preventDefault();
      if (event.type === "gesturechange")
        zoomAt(scale / pinched, clientX, clientY);
      pinched = event.type === "gesturestart" ? 1 : scale;
    }
    const pinchEvents = ["gesturestart", "gesturechange", "gestureend"];
    element.addEventListener("wheel", wheel, { passive: false });
    for (const type of pinchEvents) element.addEventListener(type, pinch);
    return () => {
      element.removeEventListener("wheel", wheel);
      for (const type of pinchEvents) element.removeEventListener(type, pinch);
    };
  }, [studio, tab]);

  // Space pans while the pointer is over the image. Elsewhere it still
  // activates the focused control.
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        event.key !== " " ||
        (event.type === "keydown" && !isPointerOver.current) ||
        (event.target instanceof Element &&
          event.target.closest("input,textarea,select"))
      )
        return;
      if (event.type === "keydown" || isSpaceHeld.current)
        event.preventDefault();
      isSpaceHeld.current = event.type === "keydown";
      viewport.current!.classList.toggle("is-panning", isSpaceHeld.current);
    }
    function reset() {
      isSpaceHeld.current = false;
      viewport.current?.classList.remove("is-panning");
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", reset);
    };
  }, []);

  function pointAt(event: PointerEvent): Point {
    const box = canvas.current!.getBoundingClientRect();
    return [
      Math.floor(((event.clientX - box.left) / box.width) * draft.width),
      Math.floor(((event.clientY - box.top) / box.height) * draft.height),
    ];
  }
  const isInside = ([x, y]: Point, area: Rect | null) =>
    !!area &&
    x >= area.x &&
    y >= area.y &&
    x < area.x + area.width &&
    y < area.y + area.height;

  const brush = (): Brush => ({
    size: tools.size,
    wrap: tools.wrap,
    mirror: tools.mirror,
    color: tools.tool === "Eraser" ? null : tools.color,
  });
  function paint(from: Point, to: Point) {
    const changed = draft.stroke(from, to, brush());
    if (changed) draw(changed);
  }
  function drawShape(from: Point, to: Point, isConstrained: boolean) {
    if (tools.tool !== "Line" && tools.tool !== "Rectangle") return;
    const changed = draft.shape(tools.tool, from, to, brush(), {
      isConstrained,
      isFilled: tools.isFilled,
    });
    if (changed) draw(changed);
  }
  function press(event: PointerEvent<HTMLElement>) {
    if (isWaiting()) {
      if (event.button === 0) finishShape(pointAt(event), event.shiftKey);
      return;
    }
    if (gesture.current) return;
    if (event.button === 1 || (event.button === 0 && isSpaceHeld.current)) {
      event.preventDefault();
      gesture.current = { kind: "pan", x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0 || studio.busy) return;
    if (begin(pointAt(event), event))
      event.currentTarget.setPointerCapture(event.pointerId);
  }
  const isWaiting = () => {
    const current = gesture.current;
    return !!current && "isWaiting" in current && !!current.isWaiting;
  };
  /** Ends a shape or selection that was started with a click. */
  function finishShape(point: Point, isConstrained: boolean) {
    const current = gesture.current;
    if (current?.kind === "shape")
      drawShape(current.start, point, isConstrained);
    if (current?.kind === "select")
      draft.selection = rectBetween(draft, current.start, point);
    if (current && "isWaiting" in current) current.isWaiting = false;
    release();
  }
  function cancelShape() {
    if (!isWaiting()) return;
    if (gesture.current?.kind === "shape") draft.cancelStroke();
    gesture.current = null;
    refresh();
  }
  /** Uses the tool at a point. Returns whether a gesture started. */
  function begin(
    point: Point,
    event: { altKey: boolean; shiftKey: boolean },
  ): boolean {
    if (tools.isChoosingReplaced) {
      if (!isInside(point, wholeImage(draft))) return false;
      const [red, green, blue] = draft.colorAt(point),
        { settings } = draft;
      tools.isChoosingReplaced = false;
      draft.adjust({
        ...settings,
        replaceColor: {
          to: [tools.color[0], tools.color[1], tools.color[2]],
          tolerance: 0,
          ...settings.replaceColor,
          from: [red, green, blue],
        },
      });
      refresh();
      return false;
    }
    if (event.altKey && tools.tool !== "Select") {
      if (!isInside(point, wholeImage(draft))) return false;
      tools.color = readPixel(draft, point);
      refresh();
      return false;
    }
    if (tools.tool === "Pencil" || tools.tool === "Eraser") {
      const from = event.shiftKey ? (lastPainted.current ?? point) : point;
      draft.startStroke();
      gesture.current = { kind: "paint", last: point };
      paint(from, point);
    } else if (tools.tool === "Line" || tools.tool === "Rectangle") {
      draft.startStroke();
      gesture.current = { kind: "shape", start: point };
      drawShape(point, point, event.shiftKey);
    } else if (tools.tool === "Select") {
      if (isInside(point, draft.selection)) {
        draft.lift();
        const { x, y } = draft.selection!;
        gesture.current = {
          kind: "move",
          offset: [point[0] - x, point[1] - y],
        };
      } else {
        draft.select(null);
        gesture.current = { kind: "select", start: point };
      }
      refresh();
    } else if (isInside(point, wholeImage(draft))) {
      if (tools.tool === "Fill") {
        draft.fill(point, tools.color, tools.tolerance, tools.mirror);
        rememberColor();
      } else tools.color = readPixel(draft, point);
      refresh();
      return false;
    } else return false;
    return true;
  }
  /** Moves the pointer pixel with the keyboard and uses the tool there. */
  function pressKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey || studio.busy) return;
    if (event.key === "Escape" && isWaiting()) cancelShape();
    else if (draft.pending && !tools.isChoosingReplaced) return;
    else if (event.key === "Enter") {
      const point = hovered ?? middle();
      setHovered(point);
      if (isWaiting()) finishShape(point, event.shiftKey);
      else if (begin(point, event)) {
        const current = gesture.current;
        if (current?.kind === "shape" || current?.kind === "select")
          current.isWaiting = true;
        else release();
      }
    } else if (cursorSteps[event.key]) {
      // With a selection the arrow keys move its pixels instead.
      if (
        tools.tool === "Select" &&
        draft.selection &&
        !isWaiting() &&
        !tools.isChoosingReplaced
      )
        return;
      const [dx, dy] = cursorSteps[event.key],
        step = event.shiftKey ? 10 : 1,
        [x, y] = hovered ?? middle();
      moveCursor([
        Math.max(0, Math.min(draft.width - 1, x + dx * step)),
        Math.max(0, Math.min(draft.height - 1, y + dy * step)),
      ]);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const middle = (): Point => [draft.width >> 1, draft.height >> 1];
  function moveCursor(point: Point) {
    setHovered(point);
    preview(point, false);
    // Keep the cursor in view when the image is larger than the window.
    const view = viewport.current!.getBoundingClientRect(),
      box = canvas.current!.getBoundingClientRect(),
      margin = 24;
    const x = box.left + (point[0] + 0.5) * scale,
      y = box.top + (point[1] + 0.5) * scale;
    viewport.current!.scrollBy(
      Math.min(0, x - view.left - margin) +
        Math.max(0, x - view.right + margin),
      Math.min(0, y - view.top - margin) +
        Math.max(0, y - view.bottom + margin),
    );
  }
  /** Shows the shape or selection that would end at a point. */
  function preview(point: Point, isConstrained: boolean) {
    const current = gesture.current;
    if (current?.kind === "shape")
      drawShape(current.start, point, isConstrained);
    if (current?.kind === "select") {
      draft.selection = rectBetween(draft, current.start, point);
      studio.update();
    }
  }
  function move(event: PointerEvent<HTMLElement>) {
    const point = pointAt(event),
      current = gesture.current;
    setHovered(isInside(point, wholeImage(draft)) ? point : null);
    if (current?.kind === "pan") {
      viewport.current!.scrollLeft -= event.clientX - current.x;
      viewport.current!.scrollTop -= event.clientY - current.y;
      current.x = event.clientX;
      current.y = event.clientY;
    }
    preview(point, event.shiftKey);
    if (current?.kind === "paint") {
      paint(current.last, point);
      current.last = point;
    }
    if (current?.kind === "move") {
      draft.moveTo({
        x: point[0] - current.offset[0],
        y: point[1] - current.offset[1],
      });
      studio.update();
    }
  }
  function releasePointer(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (isWaiting()) return;
    if (current?.kind === "shape") {
      const [x, y] = pointAt(event);
      if (x === current.start[0] && y === current.start[1]) {
        current.isWaiting = true;
        return;
      }
    }
    release();
  }
  function release() {
    const finished = gesture.current;
    gesture.current = null;
    if (!finished || finished.kind === "pan") return;
    if (finished.kind === "paint") lastPainted.current = finished.last;
    if (finished.kind === "paint" || finished.kind === "shape") {
      draft.endStroke(tools.tool === "Eraser" ? "Erase" : tools.tool);
      if (tools.tool !== "Eraser") rememberColor();
    }
    refresh();
  }
  // Leaving mid-stroke must not lose what was already painted.
  useEffect(
    () => () => {
      if (isWaiting()) draft.cancelStroke();
      else draft.endStroke("Pencil");
      gesture.current = null;
    },
    [draft],
  );
  useEffect(() => cancelShape, [tools.tool]);
  // Using anything else gives up a shape that waits for its second click.
  useEffect(() => {
    const cancel = (event: Event) => {
      if (
        event.target instanceof Node &&
        !viewport.current?.contains(event.target)
      )
        cancelShape();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isWaiting()) return;
      event.preventDefault();
      event.stopPropagation();
      cancelShape();
    };
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("focusin", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", cancel, true);
      window.removeEventListener("focusin", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, [draft]);

  const outline = useResource(async () => {
    if (!draft.uvTarget) return "";
    const [model, part] = draft.uvTarget.split("|");
    const mesh = await modelViewer().mesh(model);
    return uvOutline(mesh.parts[Number(part)], draft.width, draft.height);
  }, [draft, draft.uvTarget]);

  const { selection } = draft,
    isMoving = draft.pending?.kind === "move";
  const pixel = hovered && readPixel(draft, hovered);
  const brushStart = Math.floor((tools.size - 1) / 2);
  // A brush of even size reaches one pixel further on its mirrored side.
  const brushOutlines =
    hovered && isPainting(tools.tool)
      ? mirroredPoints(draft, hovered, tools.mirror).map(([x, y]): Point => [
          x === hovered[0] ? x - brushStart : x - (tools.size - 1 - brushStart),
          y === hovered[1] ? y - brushStart : y - (tools.size - 1 - brushStart),
        ])
      : [];
  return (
    <>
      <section className="texture-preview">
        <div
          className="texture-scroll-area"
          ref={viewport}
          onScroll={anchorToMiddle}
          onPointerEnter={() => (isPointerOver.current = true)}
          onPointerLeave={() => (isPointerOver.current = false)}
        >
          <div
            className="draft-surface"
            style={{ width, height }}
            tabIndex={0}
            role="application"
            aria-label="Image. Arrow keys move the pointer and Enter uses the tool."
            onPointerDown={press}
            onPointerMove={move}
            onPointerUp={releasePointer}
            onPointerCancel={release}
            onPointerLeave={() => setHovered(null)}
            onKeyDown={pressKey}
            onFocus={(event) => {
              if (!event.currentTarget.matches(":focus-visible")) return;
              setFocused(true);
              setHovered((point) => point ?? middle());
            }}
            onBlur={() => {
              setFocused(false);
              setHovered(null);
            }}
          >
            <canvas
              ref={canvas}
              width={draft.width}
              height={draft.height}
              aria-label="Texture being edited"
            />
            {tools.grid && scale >= gridPixelSize && (
              <div
                className="pixel-grid"
                style={{ backgroundSize: `${scale}px ${scale}px` }}
              />
            )}
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${draft.width} ${draft.height}`}
              preserveAspectRatio="none"
            >
              {outline.value && (
                <>
                  <path className="uv-shadow" d={outline.value} />
                  <path className="uv-outline" d={outline.value} />
                </>
              )}
              {selection && (
                <>
                  <rect className="selection-shadow" {...selection} />
                  <rect className="selection-outline" {...selection} />
                </>
              )}
            </svg>
            {brushOutlines.map(([x, y], i) => (
              <div
                key={i}
                className="brush-outline"
                style={{
                  left: x * scale,
                  top: y * scale,
                  width: tools.size * scale,
                  height: tools.size * scale,
                }}
              />
            ))}
          </div>
        </div>
      </section>
      <div className="pixel-readout">
        <span aria-live={isFocused ? "polite" : "off"}>
          {outline.error
            ? "UV outline unavailable · " + outline.error
            : hovered && pixel && !isMoving
              ? `X ${hovered[0]}   Y ${hovered[1]}     RGBA  ${pixel.join("  ")}`
              : selection
                ? `Selection ${selection.width} × ${selection.height} at ${selection.x}, ${selection.y}`
                : `${draft.width} × ${draft.height} · started from ${draft.source === "HD" ? "Pack" : draft.source}`}
        </span>
        {isMoving && " · Drag the pixels or use the arrow keys"}
      </div>
    </>
  );
}
