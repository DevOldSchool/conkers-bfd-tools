import { useStudio } from "../StudioContext.ts";
import { useRef } from "react";

const minWidth = 185;
const maxWidth = 490;
const keyboardStep = 16;

export function PanelSplitter({ side }: { side: "left" | "right" }) {
  const direction = side === "left" ? 1 : -1;
  const studio = useStudio(),
    drag = useRef<[number, number] | null>(null);
  const resize = (width: number) => {
    studio.layout[side] = Math.max(minWidth, Math.min(maxWidth, width));
    studio.update();
  };
  return (
    <div
      className="panel-splitter"
      role="separator"
      aria-label={side + " panel width"}
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuenow={studio.layout[side]}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      onPointerDown={(event) => {
        drag.current = [event.clientX, studio.layout[side]];
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) {
          return;
        }

        resize(drag.current[1] + (event.clientX - drag.current[0]) * direction);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => resize(side === "left" ? 256 : 320)}
      onKeyDown={(event) => {
        if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
          event.preventDefault();
          resize(
            studio.layout[side] +
              (event.key === "ArrowLeft" ? -keyboardStep : keyboardStep) *
                direction,
          );
        }
      }}
    />
  );
}
