import type { KeyboardEvent } from "react";
import { controlsHelp } from "./SceneViewTools.tsx";
import type { SceneView } from "./useSceneView.ts";

const TURN = 0.2;
const TILT = 0.15;
const turns: Record<string, [angle: number, tilt: number]> = {
  ArrowLeft: [-TURN, 0],
  ArrowRight: [TURN, 0],
  ArrowUp: [0, TILT],
  ArrowDown: [0, -TILT],
};

/** The picture of a scene, which turns with the arrow keys. */
export function SceneViewport({
  view: { canvas, isLocked, fit, turn },
}: {
  view: SceneView;
}) {
  function keyDown({ key }: KeyboardEvent) {
    if (key === "f") fit(false);
    if (!isLocked && turns[key]) turn(...turns[key]);
  }
  return (
    <canvas
      className={"scene-viewport" + (isLocked ? " in-camera" : "")}
      ref={canvas}
      tabIndex={0}
      title={
        isLocked
          ? "Choose Outside to move around"
          : controlsHelp + " · Wheel to zoom · F to frame"
      }
      aria-label="Scene viewport"
      onKeyDown={keyDown}
    />
  );
}
