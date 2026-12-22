import type { Caption } from "../types.ts";

export function AudioSubtitles({
  captions,
  time,
  vocalMix,
  external,
}: {
  captions: readonly Caption[];
  time: number;
  vocalMix: boolean;
  external: boolean;
}) {
  return (
    <div
      className="audio-subtitle"
      title={
        vocalMix
          ? "Script text and sound descriptions · Estimated timing"
          : undefined
      }
      aria-label={
        vocalMix
          ? "Vocal subtitles · estimated timing"
          : external
            ? "External subtitles"
            : "Native subtitles · inferred timing"
      }
    >
      {captions
        .filter((line) => line.start <= time && time < line.end)
        .map((line, i) => (
          <div key={i}>{line.text}</div>
        ))}
    </div>
  );
}
