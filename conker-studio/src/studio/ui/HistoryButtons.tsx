import { useRef } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { isFocusLost } from "../../components/useRestoredFocus.ts";
import { useStudio } from "../StudioContext.ts";

const steps = [
  { action: "undo", name: "Undo", icon: "Undo2" },
  { action: "redo", name: "Redo", icon: "Redo2" },
] as const;

/** Undo and Redo for the project. `showsLabel` adds the change they affect. */
export function HistoryButtons({ showsLabel }: { showsLabel?: boolean }) {
  const studio = useStudio();
  const group = useRef<HTMLSpanElement>(null);

  async function step(action: "undo" | "redo") {
    const hadFocus = group.current?.contains(document.activeElement);
    await studio.edit(action);
    // The last step disables its own button, so continue from the other one.
    requestAnimationFrame(() => {
      if (hadFocus && isFocusLost()) {
        group.current
          ?.querySelector<HTMLButtonElement>("button:enabled")
          ?.focus();
      }
    });
  }

  return (
    <span className="history-buttons" ref={group}>
      {steps.map(({ action, name, icon }) => {
        const change = studio.session?.[action].at(-1);
        return (
          <Button
            key={action}
            icon={icon}
            aria-label={change ? `${name} ${change.label}` : name}
            title={change ? `${name} ${change.label}` : `Nothing to ${action}`}
            disabled={!change || studio.panel || studio.busy || studio.readOnly}
            onClick={() => step(action)}
          >
            <span>
              {name} {showsLabel && change?.label}
            </span>
          </Button>
        );
      })}
    </span>
  );
}
