import type { ReactNode } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import { useStudio } from "../StudioContext.ts";
import type { SceneView } from "./useSceneView.ts";

export const controlsHelp =
  "WASD to move · Q/E down/up · Shift for speed · Drag to orbit · Right-drag to look · Right button + wheel for speed · Middle or Option-drag to pan";

/** How a scene is drawn, and how it is seen unless a camera has the view. */
export function SceneViewTools({
  view,
  hasSurfaces = true,
  children,
}: {
  view: SceneView;
  /** Whether what the surfaces look like is chosen here. */
  hasSurfaces?: boolean;
  children?: ReactNode;
}) {
  const studio = useStudio(),
    tab = studio.tab;
  return (
    <Toolbar>
      {children}
      {!view.isLocked && (
        <>
          <Button icon="Focus" onClick={() => view.fit(false)}>
            Frame
          </Button>
          <Button onClick={() => view.fit(true)}>Fit all</Button>
          <Button
            icon="Orbit"
            title={controlsHelp}
            onClick={() => view.turn(0.3)}
          >
            Orbit
          </Button>
          <Button
            title="Ground grid at world Y = 0"
            active={tab.grid !== false}
            onClick={() => studio.set({ grid: tab.grid === false })}
          >
            Grid
          </Button>
          <ZoomControls
            onZoomOut={() => view.zoom(1.25)}
            onZoomIn={() => view.zoom(0.8)}
          />
        </>
      )}
      {view.hasAnimatedSurface && (
        <Button onClick={() => studio.set({ paused: !tab.paused })}>
          {tab.paused ? "Play animations" : "Pause animations"}
        </Button>
      )}
      <span className="flexible-spacer" />
      {hasSurfaces && <SurfaceChoices />}
    </Toolbar>
  );
}

/** Which sides and pictures the surfaces of a scene show. */
export function SurfaceChoices() {
  const studio = useStudio(),
    tab = studio.tab;
  return (
    <>
      {!tab.previewModel && (
        <label
          className="control-row"
          title="Auto hides the backs of one-sided level surfaces. Solid shows both sides."
        >
          Faces
          <select
            aria-label="Level faces"
            value={tab.faces || "Auto"}
            onChange={(event) => studio.set({ faces: event.target.value })}
          >
            <option>Auto</option>
            <option>Solid</option>
          </select>
        </label>
      )}
      <select
        aria-label="Scene surface"
        value={tab.surface || "Original"}
        onChange={(event) => studio.set({ surface: event.target.value })}
      >
        <option>Original</option>
        <option>HD</option>
        {(studio.project || studio.previewPictures.size > 0) && (
          <option>Project</option>
        )}
      </select>
    </>
  );
}
