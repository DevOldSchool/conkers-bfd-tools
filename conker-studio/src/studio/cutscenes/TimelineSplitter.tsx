import { useLayoutEffect, useRef, useState } from "react";
import { useStudio } from "../StudioContext.ts";

/** The styles keep these too: the height of the picture, and of the rows. */
const LEAST_PICTURE = 140;
const LEAST_ROWS = 96;
const STEP = 16;

/** The picture, the timeline and its rows. */
const parts = (edge: HTMLElement) =>
  [".scene-viewport", ".cutscene-timeline", ".timeline-tracks"].map((part) =>
    edge.parentElement!.querySelector<HTMLElement>(part)!,
  );

/** The edge between the picture and the timeline, which shares out the room. */
export function TimelineSplitter() {
  const studio = useStudio(),
    edge = useRef<HTMLDivElement>(null),
    drag = useRef<{ y: number; height: number } | null>(null),
    [size, setSize] = useState({ height: 0, least: 0, most: 0 });
  function measure() {
    const [picture, timeline, rows] = parts(edge.current!).map(
        (part) => part.offsetHeight,
      ),
      least = timeline - rows + LEAST_ROWS;
    return {
      height: timeline,
      least,
      most: Math.max(least, timeline + picture - LEAST_PICTURE),
    };
  }
  useLayoutEffect(() => {
    const sizes = new ResizeObserver(() => setSize(measure()));
    for (const part of parts(edge.current!)) sizes.observe(part);
    return () => sizes.disconnect();
  }, []);
  function resize(height: number) {
    const { least, most } = measure();
    studio.layout.timeline = Math.round(
      Math.max(least, Math.min(height, most)),
    );
    studio.update();
  }
  return (
    <div
      ref={edge}
      className="timeline-splitter"
      role="separator"
      aria-label="Timeline height"
      title="Drag to share out the room · Double-click to reset"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-valuenow={size.height}
      aria-valuemin={size.least}
      aria-valuemax={size.most}
      onPointerDown={(event) => {
        drag.current = { y: event.clientY, height: measure().height };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        resize(drag.current.height + drag.current.y - event.clientY);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => {
        delete studio.layout.timeline;
        studio.update();
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        resize(measure().height + (event.key === "ArrowUp" ? STEP : -STEP));
      }}
    />
  );
}
