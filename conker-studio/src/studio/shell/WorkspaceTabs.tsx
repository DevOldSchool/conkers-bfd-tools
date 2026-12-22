import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { useLayoutEffect, useRef } from "react";

const viewType = "application/x-studio-view";

export function WorkspaceTabs() {
  const studio = useStudio();
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    container.current
      ?.querySelector("[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [studio.tab.uid]);
  return (
    <div className="workspace-tabs" ref={container}>
      {studio.tabs[studio.space].map((view, index) => (
        <Button
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(viewType, String(view.uid));
            event.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(viewType)) {
              event.preventDefault();
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            studio.navigation.moveTab(
              Number(event.dataTransfer.getData(viewType)),
              index,
            );
          }}
          onKeyDown={(event) => {
            if (
              event.altKey &&
              event.shiftKey &&
              ["ArrowLeft", "ArrowRight"].includes(event.key)
            ) {
              event.preventDefault();
              studio.navigation.moveTab(
                view.uid,
                index + (event.key === "ArrowLeft" ? -1 : 1),
              );
            }
          }}
          active={studio.tab === view}
          key={view.uid}
          title={studio.describe(view)}
          onClick={() => studio.navigate({ tab: view })}
        >
          {studio.describe(view)} · {index + 1}
        </Button>
      ))}
    </div>
  );
}
