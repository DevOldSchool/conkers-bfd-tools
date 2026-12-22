import { useStudio } from "../StudioContext.ts";
import { createPortal } from "react-dom";
import { modelViewer } from "../desktopViewer.ts";

export function AnimationEventMarkers() {
  const studio = useStudio(),
    row = studio.selected,
    ruler = document.querySelector("#desk .ruler"),
    count = Number(ruler?.querySelector("input")?.max);
  if (!ruler || !row?.events || !count) return null;
  // Events often share a frame. One marker each would cover the timeline.
  const eventsByTime = new Map<number, typeof row.events>();
  for (const event of row.events) {
    const events = eventsByTime.get(event.time) ?? [];
    eventsByTime.set(event.time, [...events, event]);
  }

  return createPortal(
    <div className="animation-markers">
      {[...eventsByTime].map(([time, events]) => {
        const title =
          "Time " +
          time +
          " · " +
          events.map((event) => event.meaning + " " + event.arg).join(", ");
        return (
          <button
            type="button"
            key={time}
            style={{
              left: Math.min(100, (time / Math.max(1, count - 1)) * 100) + "%",
            }}
            aria-label={title}
            title={title}
            onClick={() => {
              modelViewer().seek(time);
              studio.open("events");
            }}
          >
            ◆
          </button>
        );
      })}
    </div>,
    ruler,
  );
}
