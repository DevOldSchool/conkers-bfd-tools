import React, { useRef, useEffect, useMemo } from "react";
import { peaks } from "./audio.ts";

export function AudioWaveform({
  prepared,
  original,
  current,
  start,
  end,
  time,
  onSeek,
  cues,
  loop,
}: {
  prepared?: ReturnType<typeof peaks>;
  original?: AudioBuffer;
  current: AudioBuffer;
  start: number;
  end: number;
  time: number;
  onSeek: (v: number) => void;
  cues: number[];
  loop?: number[] | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    total = Math.max(original?.length || 0, current.length),
    position = Math.min(time, current.length);
  const { lines, peak } = useMemo(() => {
    const lines = prepared
      ? [prepared]
      : (original ? [original, current] : [current]).map((b) =>
          peaks(b.getChannelData(0), total),
        );
    let peak = 0.02;
    for (const list of lines)
      for (const [, , top, bottom] of list) peak = Math.max(peak, top, -bottom);
    return { lines, peak };
  }, [current, original, total, prepared]);
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext("2d")!,
      w = el.width,
      h = el.height;
    ctx.clearRect(0, 0, w, h);
    const line = h / lines.length;
    lines.forEach((list, k) => {
      const mid = (k + 0.5) * line;
      for (const [i, x, top, bottom] of list) {
        ctx.fillStyle =
          i < start || i >= end
            ? "#677583"
            : i < time
              ? "#ffa057"
              : k === 0 && original
                ? "#83a8cb"
                : "#83c3be";
        ctx.fillRect(
          x,
          mid - (line * 0.45 * top) / peak,
          2,
          Math.max(1, (line * 0.45 * (top - bottom)) / peak),
        );
      }
    });
    for (const n of cues || []) {
      ctx.fillStyle = "#aaaeca";
      ctx.fillRect((n / total) * w, 0, 2, 24);
    }
    for (const n of loop || []) {
      ctx.fillStyle = "#f6da7c";
      ctx.fillRect((n / total) * w, 0, 2, h);
    }
  }, [lines, peak, time, start, end, loop, cues, total]);
  return (
    <div
      className="audio-timeline"
      style={
        {
          "--playhead": (100 * position) / total + "%",
          "--duration": (100 * current.length) / total + "%",
        } as React.CSSProperties
      }
    >
      <canvas
        aria-label="Audio waveform"
        ref={canvas}
        width="1500"
        height="450"
        onClick={(e) => {
          const { left, width } = e.currentTarget.getBoundingClientRect();
          onSeek(
            Math.max(
              0,
              Math.min(
                current.length,
                Math.round((total * (e.clientX - left)) / width),
              ),
            ),
          );
        }}
      />
      <input
        aria-label="Seek sample"
        type="range"
        min={0}
        max={current.length}
        value={position}
        onChange={(e) => onSeek(+e.target.value)}
      />
    </div>
  );
}
