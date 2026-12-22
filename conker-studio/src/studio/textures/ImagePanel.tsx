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
  onPixel: (s: string) => void;
}) {
  const c = useStudio(),
    r = c.cat.get(c.tab.id),
    t = c.tab,
    canvas = useRef<HTMLCanvasElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState([1, 1]);
  const { value, error } = useResource(async () => {
    const { source, data } = await layer(c, r, name);
    return { source, ...pixels(data) };
  }, [r, name, c.edited[r.id], t.temp, r.winner]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setBounds([entry.contentRect.width, entry.contentRect.height]),
    );
    if (panel.current) observer.observe(panel.current);
    return () => observer.disconnect();
  }, []);
  const grid = t.tiles ? 3 : 1;
  const scale =
    t.zoom * Math.min((bounds[0] - 24) / r.w, (bounds[1] - 44) / r.h);
  const w = Math.max(1, Math.round(r.w * scale)),
    h = Math.max(1, Math.round(r.h * scale));
  useEffect(() => {
    if (!value) return;
    const { width, height, data } = value,
      view = new Uint8ClampedArray(data);
    for (let i = 0; i < view.length; i += 4) {
      if (t.channel === "Alpha")
        view[i] = view[i + 1] = view[i + 2] = view[i + 3];
      if (t.channel !== "RGBA") view[i + 3] = 255;
    }
    const tile = document.createElement("canvas");
    tile.width = width;
    tile.height = height;
    tile
      .getContext("2d")!
      .putImageData(new ImageData(view, width, height), 0, 0);
    const dest = canvas.current!,
      context = dest.getContext("2d")!;
    // Avoid a ninefold memory spike for large replacement images.
    const limit = Math.min(grid, 4096 / Math.max(width, height));
    dest.width = Math.max(1, Math.floor((width * limit) / grid)) * grid;
    dest.height = Math.max(1, Math.floor((height * limit) / grid)) * grid;
    context.imageSmoothingEnabled = false;
    for (let i = 0; i < grid; i++)
      for (let j = 0; j < grid; j++) {
        context.drawImage(
          tile,
          (i * dest.width) / grid,
          (j * dest.height) / grid,
          dest.width / grid,
          dest.height / grid,
        );
      }
  }, [value, t.channel, grid]);
  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    p.scrollLeft = (p.scrollWidth - p.clientWidth) / 2;
    p.scrollTop = (p.scrollHeight - p.clientHeight) / 2;
  }, [r, w, h, value]);
  function inspect(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!value) return;
    const b = e.currentTarget.getBoundingClientRect(),
      x =
        Math.floor(((e.clientX - b.left) / b.width) * grid * value.width) %
        value.width,
      y =
        Math.floor(((e.clientY - b.top) / b.height) * grid * value.height) %
        value.height;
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
  function sync(e: React.UIEvent<HTMLDivElement>) {
    const p = e.currentTarget;
    const panels = p.parentElement?.parentElement;
    if (!panels) return;
    for (const other of panels.querySelectorAll(".texture-scroll-area")) {
      if (other === p) continue;
      if (Math.abs(p.scrollTop - other.scrollTop) > 1)
        other.scrollTop = p.scrollTop;
      if (Math.abs(p.scrollLeft - other.scrollLeft) > 1)
        other.scrollLeft = p.scrollLeft;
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
          <div style={{ width: w, height: h }}>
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
