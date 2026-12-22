import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import type { Asset } from "../types.ts";
import { nativeTrack } from "./dialogue.ts";
import { captionOffsets } from "./subtitles.ts";
import { resolveAudioLayer } from "./resolveAudioLayer.ts";

export function NativeSubtitleInspector({ row }: { row: Asset }) {
  const studio = useStudio(),
    tab = studio.tab,
    play = nativeTrack(row, tab.nativeEvent);
  const choices = row.playbacks?.filter((playback) => playback.lines.length);
  if (!play || !choices?.length)
    return <p>No timed script subtitles matched.</p>;
  const { edit, timing } = resolveAudioLayer(studio, row);
  const lines = captionOffsets(
    play.lines,
    tab.range || edit?.trim || [0, row.frames],
  );
  return (
    <>
      <h4>Script subtitles · {lines.length}</h4>
      <small>
        Inferred at 60 ticks/s · Speaker unknown
        {timing ? " · External track active" : ""}
      </small>
      {choices.length > 1 && (
        <select
          aria-label="Subtitle event"
          value={play.script + "." + play.event}
          onChange={(event) => studio.set({ nativeEvent: event.target.value })}
        >
          {choices.map((playback) => (
            <option
              key={playback.script + "." + playback.event}
              value={playback.script + "." + playback.event}
            >
              {playback.script} · {playback.event}
            </option>
          ))}
        </select>
      )}
      <AssetLink id={play.scene} />
      <AssetLink id={play.script} />
      <details>
        <summary>Transcript · Seek to page</summary>
        {lines.map((line, i) => (
          <Button
            key={i}
            disabled={!line.trimmed}
            onClick={() => {
              studio.stopAudio?.();
              studio.seekAudio?.(
                Math.max(line.start, (tab.range || edit?.trim)?.[0] || 0),
              );
            }}
          >
            {(line.start / row.rate).toFixed(2)} s · {line.text}
          </Button>
        ))}
      </details>
    </>
  );
}
