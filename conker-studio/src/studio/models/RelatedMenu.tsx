import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { useEffect, useId, useRef, useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { textureId } from "../catalog.ts";

/** Records and tools connected to the open model, one click from the bar. */
export function RelatedMenu() {
  const studio = useStudio(),
    { tab, row, selected } = studio;
  const [isOpen, setIsOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();
  const behavior = studio.catalog
    .refs(tab.id)
    .outgoing.find((edge) => edge.to.startsWith("behavior:"));

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: Event) => {
      if (!container.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [isOpen]);

  function closeAndFocusButton() {
    setIsOpen(false);
    container.current?.querySelector("button")?.focus();
  }

  return (
    <div
      className="related-menu"
      ref={container}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          event.stopPropagation();
          closeAndFocusButton();
        }
      }}
    >
      <Button
        icon="Link"
        aria-label="Related"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        title="Records and tools for this model"
        onClick={() => setIsOpen(!isOpen)}
      >
        <span>Related</span>
        <Icon name="ChevronDown" />
      </Button>
      {isOpen && (
        <div
          className="related-list"
          id={listId}
          role="group"
          aria-label="Related to this model"
          onClick={closeAndFocusButton}
        >
          <Button
            icon="Box"
            active={!!tab.meshTemp}
            onClick={() => studio.open("mesh")}
          >
            {tab.meshTemp ? "Preview mesh" : "Mesh"}
          </Button>
          {tab.texture && (
            <Button
              icon="Images"
              onClick={() => studio.go(textureId(tab.texture!))}
            >
              Texture
            </Button>
          )}
          {behavior && (
            <Button icon="Workflow" onClick={() => studio.go(behavior.to)}>
              Behavior
            </Button>
          )}
          {tab.route && (
            <Button icon="Activity" onClick={() => studio.open("events")}>
              Events · {selected?.events?.length || 0}
            </Button>
          )}
          {row && (
            <Button icon="Network" onClick={() => studio.open("refs")}>
              References
            </Button>
          )}
          <hr />
          {(studio.session || studio.previewPictures.size > 0) && (
            <Button
              icon="Layers"
              active={studio.projectLayer}
              onClick={() => {
                studio.projectLayer = !studio.projectLayer;
                studio.update();
                modelViewer().draw();
              }}
            >
              Project on HD
            </Button>
          )}
          {row && (
            <Button
              icon="Lock"
              active={!!studio.pin}
              onClick={() => studio.togglePin()}
            >
              {studio.pin ? "Unpin inspector" : "Pin inspector"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
