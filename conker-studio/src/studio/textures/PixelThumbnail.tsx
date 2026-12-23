import { useLayoutEffect, useRef } from "react";
import { shrink, type PixelImage } from "./pixelEdits.ts";

/** Twice its size on screen, so it stays sharp on dense displays. */
export const thumbnailPixels = 96;

/** A small picture of pixels that are not in a file, such as unstaged edits. */
export function PixelThumbnail({
  image,
  version,
}: {
  image: PixelImage;
  /** Changes when the same image object holds new pixels. */
  version?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const { width, height, data } = shrink(image, thumbnailPixels);
    canvas.current!.width = width;
    canvas.current!.height = height;
    canvas
      .current!.getContext("2d")!
      .putImageData(new ImageData(data, width, height), 0, 0);
  }, [image, version]);
  return (
    <span className="pixel-thumbnail">
      <canvas ref={canvas} aria-hidden="true" />
    </span>
  );
}
