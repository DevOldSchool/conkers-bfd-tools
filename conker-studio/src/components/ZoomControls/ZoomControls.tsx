import type { ReactNode } from "react";
import { Button } from "../Button/Button.tsx";

export function ZoomControls({
  onZoomIn,
  onZoomOut,
  children,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      <Button icon="Minus" aria-label="Zoom out" onClick={onZoomOut} />
      {children}
      <Button icon="Plus" aria-label="Zoom in" onClick={onZoomIn} />
    </>
  );
}
