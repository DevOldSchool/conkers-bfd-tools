import type { Caption } from "../types.ts";
// Optional user-supplied captions. Embedded MP3 callbacks are a separate
// record type with no verified mapping to speakers or subtitles.
import { requireThat } from "../catalog.ts";
export const maxCaptionBytes = 256 * 1024;
export function validateCaptions(
  lines: unknown,
  { frames, rate }: { frames: number; rate: number },
): Caption[] {
  requireThat(
    Array.isArray(lines) && lines.length > 0 && lines.length <= 2048,
    "Supply between 1 and 2,048 subtitle cues",
  );
  let previous = 0,
    total = 0;
  for (const line of lines) {
    requireThat(
      line &&
        ["start", "end", "text"].every((key) => Object.hasOwn(line, key)) &&
        Object.keys(line).length === 3,
      "Invalid subtitle cue",
    );
    const { start, end, text } = line;
    requireThat(
      Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= previous &&
        start < end &&
        end <= frames,
      "Subtitle cues must be ordered and fit the waveform",
      "OUT_OF_RANGE",
      "subtitles",
    );
    requireThat(
      typeof text === "string" &&
        text.trim() &&
        text.length <= 2048 &&
        !/[\x00-\x08\x0b-\x1f]/.test(text),
      "Invalid subtitle text",
    );
    total += new TextEncoder().encode(text).length;
    previous = start;
  }
  requireThat(
    total <= maxCaptionBytes && rate > 0,
    "Invalid or oversized subtitle track",
  );
  return lines;
}
export function parseCaptions(
  input: string,
  source: { frames: number; rate: number },
) {
  requireThat(
    new TextEncoder().encode(input).length <= maxCaptionBytes,
    "Use a UTF-8 SRT or WebVTT file up to 256 KiB",
  );
  const blocks = input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n[ \t]*\n+/);
  const isWebVtt = /^WEBVTT(?:[ \t]|\n|$)/.test(blocks[0]);
  if (isWebVtt) {
    requireThat(!blocks[0].includes("-->"), "Leave a blank line after WEBVTT");
    blocks.shift();
  }
  function sample(raw: string) {
    const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(raw);
    requireThat(match, "Use hh:mm:ss.mmm or mm:ss.mmm subtitle times");
    const [, hours = "0", minutes, seconds, milliseconds] = match;
    const offset =
      (+hours * 3600 + +minutes * 60 + +seconds) * 1000 + +milliseconds;
    // A final timestamp rounded to milliseconds may exceed the last sample.
    return Math.round((source.frames / source.rate) * 1000) === offset
      ? source.frames
      : Math.round((offset * source.rate) / 1000);
  }
  const cues = [];
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (isWebVtt && /^NOTE(?:\s|$)/.test(lines[0])) continue;
    if (!lines[0].includes("-->")) lines.shift();
    const time = /^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines.shift() || "");
    requireThat(
      time && lines.length && !lines.some((line) => line.includes("-->")),
      "Use plain SRT or WebVTT cues separated by blank lines",
    );
    cues.push({
      start: sample(time[1]),
      end: sample(time[2]),
      text: lines.join("\n").trim(),
    });
  }
  return validateCaptions(cues, source);
}
export function captionOffsets(
  lines: Caption[] | null | undefined,
  [start, end]: number[],
) {
  return (lines || []).map((line) => {
    const clippedStart = Math.max(line.start, start),
      clippedEnd = Math.min(line.end, end);
    return {
      ...line,
      trimmed:
        clippedStart >= clippedEnd
          ? null
          : [clippedStart - start, clippedEnd - start],
      clipped:
        clippedStart < clippedEnd &&
        (clippedStart !== line.start || clippedEnd !== line.end),
    };
  });
}
