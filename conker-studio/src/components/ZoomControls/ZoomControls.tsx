import type { ReactNode } from "react";
import { Button } from "../Button/Button.tsx";

export function ZoomControls({
  onZoomIn,
  onZoomOut,
  target,
  children,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  /** Tells these controls from others on the screen. */
  target?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <Button
        icon="Minus"
        aria-label={"Zoom out" + (target ? " of " + target : "")}
        onClick={onZoomOut}
      />
      {children}
      <Button
        icon="Plus"
        aria-label={"Zoom in" + (target ? " on " + target : "")}
        onClick={onZoomIn}
      />
    </>
  );
}
