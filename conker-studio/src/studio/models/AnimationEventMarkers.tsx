import { useStudio } from "../StudioContext.ts";
import { createPortal } from "react-dom";
import { modelViewer } from "../desktopViewer.ts";

export function AnimationEventMarkers() {
  const c = useStudio(),
    r = c.selected,
    ruler = document.querySelector("#desk .ruler"),
    count = Number(ruler?.querySelector("input")?.max);
  if (!ruler || !r?.events || !count) return null;
  const stack = new Map();
  return createPortal(
    <div className="animation-markers">
      {r.events.map((e) => {
        const n = stack.get(e.time) || 0;
        stack.set(e.time, n + 1);
        const title = "Time " + e.time + " · " + e.meaning + " " + e.arg;
        return (
          <button
            type="button"
            key={e.index}
            style={{
              left:
                Math.min(100, (e.time / Math.max(1, count - 1)) * 100) + "%",
              bottom: 13 + n * 9,
            }}
            aria-label={title}
            title={title}
            onClick={() => {
              modelViewer().seek(e.time);
              c.open("events");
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
