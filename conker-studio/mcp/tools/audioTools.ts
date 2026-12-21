import {
  musicCaptions,
  musicPlan,
  renderMusic,
  mixChannels,
  modes,
} from "../../src/studio/audio/music.ts";
import { nativeTrack } from "../../src/studio/audio/dialogue.ts";
import { captionOffsets } from "../../src/studio/audio/subtitles.ts";
import { z } from "zod";
import { output } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import { audioData, cueOffsets } from "../../src/studio/audio/audio-edits.ts";
import { wav } from "../../src/studio/audio/audio.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, asset, destination } from "../toolSchemas.ts";

export function registerAudioTools({
  registerTool,
  options,
  library,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "audio_export",
      "Render a B1 sample, sequence or MPEG stream as PCM16 WAV. Vocal sequences default to Full mix. Start inclusive and end exclusive.",
      {
        ...asset,
        layer: z.enum(["Original", "Project"]).default("Original"),
        project: text.optional(),
        revision: index.optional(),
        start: index.optional(),
        end: index.optional(),
        mix: z.enum(modes).optional(),
        ...destination,
      },
      "export",
      async (input, catalog, signal) => {
        const row = catalog.audioSource(input.id);
        requireThat(
          row?.format === "Sequence" ||
            row?.format === "VADPCM" ||
            (row?.format === "MP3" && row.bytes),
          "Choose a playable sample or stream",
          "UNSUPPORTED",
        );
        const project =
          input.layer === "Project" ? projects.requireRevision(input) : null;
        const override = project?.edits[input.id] || project?.edits[row.id];
        const edit = override?.trim ? override : undefined;
        const music = row.format === "Sequence";
        const plan = music ? musicPlan(catalog, row) : null;
        requireThat(
          !input.mix || plan || (music && input.mix === "Instrumental"),
          "No vocal layers on this asset",
          "UNSUPPORTED",
        );
        const selected = input.mix ?? (plan ? "Full mix" : "Instrumental");
        const rendered = music
          ? await renderMusic(row, catalog.instruments, library.read, plan)
          : null;
        requireThat(
          !music || rendered?.channels,
          "Sequence has no audible notes",
          "UNSUPPORTED",
        );
        const mix: import("../../src/studio/audio/music.ts").Mix | null =
          rendered?.channels ? rendered : null;
        const data = mix
            ? mixChannels(mix, selected)
            : await audioData(row, edit, library.read),
          start = input.start ?? edit?.trim[0] ?? 0,
          end = input.end ?? edit?.trim[1] ?? data[0].length;
        requireThat(
          !edit || (start >= edit.trim[0] && end <= edit.trim[1]),
          "Export range outside the active trim",
        );

        const vocal = mix && selected !== "Instrumental";
        const track = nativeTrack(row);
        const lines =
          vocal && mix
            ? musicCaptions(catalog, mix.cues, row.rate)
            : (edit?.subtitles ?? track?.lines);
        return {
          ...(await output(
            options,
            input.file,
            "wav",
            wav(data, row.rate, start, end),
            input.overwrite,
            signal,
          )),
          rate: row.rate,
          channels: data.length,
          frames: end - start,
          start,
          end,
          revision: project?.revision,
          resolved: edit ? "Project" : "Original",
          loop: edit?.loop,
          subtitles: captionOffsets(lines, [start, end]),
          subtitleSource: vocal
            ? "vocal cues"
            : edit?.subtitles
              ? "external"
              : track?.script,
          subtitleEvidence: vocal
            ? "estimated"
            : !edit?.subtitles && track
              ? "inferred"
              : undefined,
          mix: music ? selected : undefined,
          vocalCues: mix?.cues,
          unmappedNotes: mix?.missing,
          cues: cueOffsets(row, [start, end]).length,
          sample: row.sample,
          evidence: plan
            ? "reconstructed song"
            : music
              ? "instrument preview"
              : catalog.get(input.id).kind === "sound"
                ? "base effect"
                : "decoded",
        };
      },
    ),
  ] as const;
}
