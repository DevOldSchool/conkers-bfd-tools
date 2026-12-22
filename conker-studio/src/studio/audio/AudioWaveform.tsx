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
      : (original ? [original, current] : [current]).map((buffer) =>
          peaks(buffer.getChannelData(0), total),
        );
    let peak = 0.02;
    for (const list of lines)
      for (const [, , top, bottom] of list) peak = Math.max(peak, top, -bottom);
    return { lines, peak };
  }, [current, original, total, prepared]);
  useEffect(() => {
    const surface = canvas.current!,
      ctx = surface.getContext("2d")!,
      width = surface.width,
      height = surface.height;
    ctx.clearRect(0, 0, width, height);
    const line = height / lines.length;
    lines.forEach((list, layer) => {
      const mid = (layer + 0.5) * line;
      for (const [i, x, top, bottom] of list) {
        ctx.fillStyle =
          i < start || i >= end
            ? "#677583"
            : i < time
              ? "#ffa057"
              : layer === 0 && original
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
    for (const cue of cues || []) {
      ctx.fillStyle = "#aaaeca";
      ctx.fillRect((cue / total) * width, 0, 2, 24);
    }
    for (const boundary of loop || []) {
      ctx.fillStyle = "#f6da7c";
      ctx.fillRect((boundary / total) * width, 0, 2, height);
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
        onClick={(event) => {
          const { left, width } = event.currentTarget.getBoundingClientRect();
          onSeek(
            Math.max(
              0,
              Math.min(
                current.length,
                Math.round((total * (event.clientX - left)) / width),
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
        onChange={(event) => onSeek(+event.target.value)}
      />
    </div>
  );
}
