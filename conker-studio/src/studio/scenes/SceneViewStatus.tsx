import type { ReactNode } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { useStudio } from "../StudioContext.ts";
import type { SceneView } from "./useSceneView.ts";

/** What a scene has loaded, how fast the view moves, and its saved place. */
export function SceneViewStatus({
  view,
  children,
}: {
  view: SceneView;
  children?: ReactNode;
}) {
  const studio = useStudio();
  return (
    <Toolbar className="scene-view-status">
      <small title={view.status}>{view.status}</small>
      <small className="movement-keys">
        WASD move · Q/E height · Shift fast
      </small>
      <Button
        title="Hold right mouse and scroll to change speed · Click to reset"
        onClick={() => view.setSpeed(studio.sceneDefault)}
      >
        Speed · {+studio.sceneSpeed.toFixed(2)}×
      </Button>
      <span className="flexible-spacer" />
      {children}
      <Button onClick={view.bookmark}>Bookmark</Button>
      <Button disabled={!studio.tab.bookmark} onClick={view.recall}>
        Recall
      </Button>
    </Toolbar>
  );
}
