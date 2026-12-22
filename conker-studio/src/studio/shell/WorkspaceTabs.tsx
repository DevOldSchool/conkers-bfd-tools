import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { isFocusLost } from "../../components/useRestoredFocus.ts";
import { useLayoutEffect, useRef } from "react";
import { primaryKey } from "../shortcutLabels.ts";

const viewType = "application/x-studio-view";

export function WorkspaceTabs() {
  const studio = useStudio();
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    container.current
      ?.querySelector("[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [studio.tab.uid]);
  async function closeView() {
    await studio.navigation.closeTab();
    // Closing the second-last view removes these controls with it.
    requestAnimationFrame(() => {
      if (isFocusLost()) {
        document
          .querySelector<HTMLElement>(
            ".workspace-tabs [aria-pressed=true], .workspace-rail [aria-pressed=true]",
          )
          ?.focus();
      }
    });
  }
  return (
    <>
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
      <span className="workspace-tab-actions">
        <Button
          icon="X"
          aria-label="Close view"
          title={"Close " + studio.describe(studio.tab)}
          onClick={closeView}
        />
        <Button
          icon="Plus"
          aria-label="New view"
          title={"New view · " + primaryKey + "T"}
          onClick={() => studio.navigate({ duplicate: true })}
        />
      </span>
    </>
  );
}
