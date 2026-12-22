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
      const image = part.image ? await modelViewer().texture(part.image) : null;
      if (closed) return;
      const coordinates = part.vertices.map((vertex) => vertex.slice(3, 5));
      let minU = 0,
        minV = 0,
        maxU = 1,
        maxV = 1;
      for (const [u, v] of coordinates) {
        minU = Math.min(minU, u);
        minV = Math.min(minV, v);
        maxU = Math.max(maxU, u);
        maxV = Math.max(maxV, v);
      }
      const width = image?.w || 128,
        height = image?.h || 128;
      const scale = Math.min(
        (canvas.width - 42) / ((maxU - minU) * width),
        (canvas.height - 42) / ((maxV - minV) * height),
      );
      const drawWidth = width * scale,
        drawHeight = height * scale,
        left = (canvas.width - (maxU + minU) * drawWidth) / 2,
        top = (canvas.height - (maxV + minV) * drawHeight) / 2;
      ctx.fillStyle = "#161920";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (image) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas
          .getContext("2d")!
          .putImageData(
            new ImageData(new Uint8ClampedArray(image.data), width, height),
            0,
            0,
          );
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(canvas, left, top, drawWidth, drawHeight);
      }
      ctx.strokeStyle = "#94a3ba";
      ctx.strokeRect(left, top, drawWidth, drawHeight);
      ctx.beginPath();
      for (let i = 0; i < part.indices.length; i++) {
        const [u, v] = coordinates[part.indices[i]];
        if (i % 3 === 0) ctx.moveTo(left + drawWidth * u, top + drawHeight * v);
        else ctx.lineTo(left + drawWidth * u, top + drawHeight * v);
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
