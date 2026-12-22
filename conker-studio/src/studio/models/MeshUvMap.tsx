import type { Part } from "../types.ts";
import { useEffect, useRef } from "react";
import { modelViewer } from "../desktopViewer.ts";

export function MeshUvMap({ part }: { part: Part }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    let closed = false;
    async function draw() {
      const pic = part.image ? await modelViewer().texture(part.image) : null;
      if (closed) return;
      const UV = part.vertices.map((v) => v.slice(3, 5));
      let x = 0,
        y = 0,
        u = 1,
        v = 1;
      for (const [a, b] of UV) {
        x = Math.min(x, a);
        y = Math.min(y, b);
        u = Math.max(u, a);
        v = Math.max(v, b);
      }
      const w = pic?.w || 128,
        h = pic?.h || 128;
      const scale = Math.min(
        (canvas.width - 42) / ((u - x) * w),
        (canvas.height - 42) / ((v - y) * h),
      );
      const dx = w * scale,
        dy = h * scale,
        ox = (canvas.width - (u + x) * dx) / 2,
        oy = (canvas.height - (v + y) * dy) / 2;
      ctx.fillStyle = "#161920";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (pic) {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d")!.putImageData(
          new ImageData(new Uint8ClampedArray(pic.data), w, h),
          0,
          0,
        );
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(c, ox, oy, dx, dy);
      }
      ctx.strokeStyle = "#94a3ba";
      ctx.strokeRect(ox, oy, dx, dy);
      ctx.beginPath();
      for (let i = 0; i < part.indices.length; i++) {
        const [u, v] = UV[part.indices[i]];
        if (i % 3 === 0) ctx.moveTo(ox + dx * u, oy + dy * v);
        else ctx.lineTo(ox + dx * u, oy + dy * v);
        if (i % 3 === 2) ctx.closePath();
      }
      ctx.strokeStyle = "#171820";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = "#ffad67";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    draw();
    return () => {
      closed = true;
    };
  }, [part]);
  return (
    <canvas
      className="mesh-uv-map"
      aria-label="UV layout"
      width={980}
      height={470}
      ref={ref}
    />
  );
}
