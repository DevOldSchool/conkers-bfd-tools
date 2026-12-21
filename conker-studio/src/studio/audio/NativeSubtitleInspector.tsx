import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import type { Asset } from "../types.ts";
import { nativeTrack } from "./dialogue.ts";
import { captionOffsets } from "./subtitles.ts";
import { resolveAudioLayer } from "./resolveAudioLayer.ts";

export function NativeSubtitleInspector({ row }: { row: Asset }) {
  const c = useStudio(),
    t = c.tab,
    play = nativeTrack(row, t.nativeEvent);
  const choices = row.playbacks?.filter((p) => p.lines.length);
  if (!play || !choices?.length)
    return <p>No timed script subtitles matched.</p>;
  const { edit, timing } = resolveAudioLayer(c, row);
  const lines = captionOffsets(
    play.lines,
    t.range || edit?.trim || [0, row.frames],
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
          onChange={(e) => c.set({ nativeEvent: e.target.value })}
        >
          {choices.map((p) => (
            <option
              key={p.script + "." + p.event}
              value={p.script + "." + p.event}
            >
              {p.script} · {p.event}
            </option>
          ))}
        </select>
      )}
      <AssetLink id={play.scene} />
      <AssetLink id={play.script} />
      <details>
        <summary>Transcript · Seek to page</summary>
        {lines.map((l, i) => (
          <Button
            key={i}
            disabled={!l.trimmed}
            onClick={() => {
              c.stopAudio?.();
              c.seekAudio?.(
                Math.max(l.start, (t.range || edit?.trim)?.[0] || 0),
              );
            }}
          >
            {(l.start / row.rate).toFixed(2)} s · {l.text}
          </Button>
        ))}
      </details>
    </>
  );
}
