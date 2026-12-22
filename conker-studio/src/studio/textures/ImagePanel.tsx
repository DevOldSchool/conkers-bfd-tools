import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import React, { useEffect, useRef, useState } from "react";
import { pixels } from "../pack/pack.ts";
import { layer } from "./textureLayer.ts";

export function ImagePanel({
  name,
  onPixel,
}: {
  name: string;
  onPixel: (text: string) => void;
}) {
  const studio = useStudio(),
    row = studio.catalog.get(studio.tab.id),
    tab = studio.tab,
    canvas = useRef<HTMLCanvasElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState([1, 1]);
  const { value, error } = useResource(async () => {
    const { source, data } = await layer(studio, row, name);
    return { source, ...pixels(data) };
  }, [row, name, studio.edited[row.id], tab.temp, row.winner]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setBounds([entry.contentRect.width, entry.contentRect.height]),
    );
    if (panel.current) observer.observe(panel.current);
    return () => observer.disconnect();
  }, []);
  const grid = tab.tiles ? 3 : 1;
  const scale =
    tab.zoom * Math.min((bounds[0] - 24) / row.w, (bounds[1] - 44) / row.h);
  const displayWidth = Math.max(1, Math.round(row.w * scale)),
    displayHeight = Math.max(1, Math.round(row.h * scale));
  useEffect(() => {
    if (!value) return;
    const { width, height, data } = value,
      view = new Uint8ClampedArray(data);
    for (let i = 0; i < view.length; i += 4) {
      if (tab.channel === "Alpha")
        view[i] = view[i + 1] = view[i + 2] = view[i + 3];
      if (tab.channel !== "RGBA") view[i + 3] = 255;
    }
    const tile = document.createElement("canvas");
    tile.width = width;
    tile.height = height;
    tile
      .getContext("2d")!
      .putImageData(new ImageData(view, width, height), 0, 0);
    const surface = canvas.current!,
      context = surface.getContext("2d")!;
    // Avoid a ninefold memory spike for large replacement images.
    const limit = Math.min(grid, 4096 / Math.max(width, height));
    surface.width = Math.max(1, Math.floor((width * limit) / grid)) * grid;
    surface.height = Math.max(1, Math.floor((height * limit) / grid)) * grid;
    context.imageSmoothingEnabled = false;
    for (let i = 0; i < grid; i++)
      for (let j = 0; j < grid; j++) {
        context.drawImage(
          tile,
          (i * surface.width) / grid,
          (j * surface.height) / grid,
          surface.width / grid,
          surface.height / grid,
        );
      }
  }, [value, tab.channel, grid]);
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
  }, [row, displayWidth, displayHeight, value]);
  function inspect(event: React.MouseEvent<HTMLCanvasElement>) {
    if (!value) return;
    const bounds = event.currentTarget.getBoundingClientRect(),
      x =
        Math.floor(
          ((event.clientX - bounds.left) / bounds.width) * grid * value.width,
        ) % value.width,
      y =
        Math.floor(
          ((event.clientY - bounds.top) / bounds.height) * grid * value.height,
        ) % value.height;
    if (x >= 0 && y >= 0) {
      const i = (x + y * value.width) * 4;
      onPixel(
        value.source +
          "    X " +
          x +
          "   Y " +
          y +
          "     RGBA  " +
          value.data.slice(i, i + 4).join("  "),
      );
    }
  }
  function sync(event: React.UIEvent<HTMLDivElement>) {
    const viewport = event.currentTarget;
    const panels = viewport.parentElement?.parentElement;
    if (!panels) return;
    for (const other of panels.querySelectorAll(".texture-scroll-area")) {
      if (other === viewport) continue;
      if (Math.abs(viewport.scrollTop - other.scrollTop) > 1)
        other.scrollTop = viewport.scrollTop;
      if (Math.abs(viewport.scrollLeft - other.scrollLeft) > 1)
        other.scrollLeft = viewport.scrollLeft;
    }
  }
  return (
    <section className="texture-preview">
      {value && (
        <span className="texture-source-label">
          {name}
          {name !== value.source ? " → " + value.source : ""} · {value.width} ×{" "}
          {value.height}
        </span>
      )}
      <div className="texture-scroll-area" ref={panel} onScroll={sync}>
        {value ? (
          <div style={{ width: displayWidth, height: displayHeight }}>
            <canvas
              ref={canvas}
              aria-label={name + " texture"}
              onPointerMove={inspect}
            />
          </div>
        ) : (
          <p>{error || "Decoding image…"}</p>
        )}
      </div>
    </section>
  );
}
