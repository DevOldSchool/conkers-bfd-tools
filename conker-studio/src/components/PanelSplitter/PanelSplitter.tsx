import { useStudio } from "../../studio/StudioContext.ts";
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
      onPointerDown={(e) => {
        drag.current = [e.clientX, studio.layout[side]];
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) {
          return;
        }

        resize(drag.current[1] + (e.clientX - drag.current[0]) * direction);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => resize(side === "left" ? 256 : 320)}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          resize(
            studio.layout[side] +
              (e.key === "ArrowLeft" ? -keyboardStep : keyboardStep) *
                direction,
          );
        }
      }}
    />
  );
}
