import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { captionOffsets, parseCaptions, maxCaptionBytes } from "./subtitles.ts";
import { useState, useRef, useEffect } from "react";
import { audioEdit, cueOffsets } from "./audio-edits.ts";
import { resolveAudioLayer } from "./resolveAudioLayer.ts";

export function AudioOverrideEditor({
  row,
  audio,
}: {
  row: Asset;
  audio: Asset;
}) {
  const studio = useStudio(),
    tab = studio.tab,
    input = useRef<HTMLInputElement>(null),
    track = useRef<HTMLInputElement>(null),
    { project, edit, layer, timing } = resolveAudioLayer(studio, row);
  const range = tab.range || edit?.trim || [0, audio.frames];
  const cues = cueOffsets(audio, range);
  const [first, setIn] = useState(""),
    [last, setOut] = useState(""),
    [clearLoop, setClear] = useState(false);
  useEffect(() => {
    setIn("");
    setOut("");
    setClear(false);
  }, [edit, row]);
  const loop = first === "" && last === "" && !clearLoop ? edit?.loop : null;
  const offsets = captionOffsets(timing, range);
  const outside = timing?.some(
    (line) => line.end > (edit?.frames ?? audio.frames),
  );
  async function importTiming(file: File) {
    if (!file) return;
    if (file.size > maxCaptionBytes)
      throw Error("Use a caption file up to 256 KiB");
    const lines = parseCaptions(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
      edit || audio,
    );
    if (studio.row === row && tab === studio.tab) studio.set({ timing: lines });
  }
  const valid =
    (first === "" &&
      last === "" &&
      (!loop || (loop[0] >= range[0] && loop[1] <= range[1]))) ||
    (first !== "" &&
      last !== "" &&
      Number.isInteger(+first) &&
      Number.isInteger(+last) &&
      +first >= range[0] &&
      +last <= range[1] &&
      +last > +first);
  async function load(file: File) {
    if (!file) return;
    if (file.size > 24 * 1024 * 1024) throw Error("Choose a WAV up to 24 MiB");
    const temp = await audioEdit(
      audio,
      new Uint8Array(await file.arrayBuffer()),
    );
    if (studio.row === row && tab === studio.tab) {
      studio.stopAudio?.();
      studio.set({ audioLayer: "Temporary", audioTemp: temp, range: null });
    }
  }
  const target = studio.edited[row.id] ? row.id : audio.id;
  // Staging the original layer would replace the project's WAV with trim only.
  const wouldDropWav = layer === "Original" && !!project?.wav;
  async function stage() {
    const source = edit || (await audioEdit(audio, null));
    const value = {
      ...source,
      trim: range,
      loop:
        first === ""
          ? (loop ?? (tab.loop && !clearLoop ? range : null))
          : [+first, +last],
    };
    if (timing) value.subtitles = timing;
    else delete value.subtitles;
    if (await studio.edit("Audio · " + row.label, [{ target, value }])) {
      // Another sound may be open by now. Its unsaved settings are not ours.
      if (tab.id === row.id)
        studio.set(
          {
            audioLayer: "Project",
            audioTemp: null,
            range: null,
            timing: undefined,
          },
          tab,
        );
      setIn("");
      setOut("");
    }
  }
  return (
    <>
      <h4>Trim & replacement</h4>
      <small>
        Matching 16-bit PCM WAV · {audio.rate} Hz · {audio.channels || 1} ch.
        The complete waveform stays intact. Scene and RT64 builds exclude audio.
      </small>
      <input
        type="file"
        accept="audio/wav,.wav"
        ref={input}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file)
            studio.run(() => studio.attempt("import", () => load(file)));
          event.target.value = "";
        }}
      />
      <div className="control-row">
        <Button onClick={() => input.current?.click()}>Import WAV…</Button>
        <Button
          disabled={studio.readOnly}
          onClick={async () => {
            if (await studio.projects.ensureWritableProject())
              studio.open("audioBatch");
          }}
        >
          Batch…
        </Button>
      </div>
      <PropertyRow label="Trim">{range.join(" – ")}</PropertyRow>
      {edit?.loop && (
        <PropertyRow label="Stored loop">
          {clearLoop ? "Will remove" : edit.loop.join(" – ")}
          <Button
            onClick={() => {
              setClear(!clearLoop);
              setIn("");
              setOut("");
            }}
          >
            {clearLoop ? "Keep" : "Clear"}
          </Button>
        </PropertyRow>
      )}
      <label>
        Loop in
        <input
          type="number"
          value={first}
          placeholder="Off"
          onChange={(event) => setIn(event.target.value)}
        />
      </label>
      <label>
        Loop out
        <input
          type="number"
          value={last}
          placeholder="Exclusive"
          onChange={(event) => setOut(event.target.value)}
        />
      </label>
      {!valid && (
        <p className="warning-message">
          Loop must stay inside the selected trim.
        </p>
      )}
      {cues.length > 0 && (
        <p>
          {cues.filter((cue) => cue.trimmed == null).length} of {cues.length}{" "}
          source callbacks outside trim. Independent of speech timing.
        </p>
      )}
      <input
        ref={track}
        type="file"
        accept=".vtt,.srt"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file)
            studio.run(() =>
              studio.attempt("import", () => importTiming(file)),
            );
          event.target.value = "";
        }}
      />
      <div className="control-row">
        <Button onClick={() => track.current?.click()}>Load subtitles…</Button>
        {timing && (
          <Button onClick={() => studio.set({ timing: null })}>
            Remove track
          </Button>
        )}
      </div>
      {timing ? (
        <details>
          <summary>
            External timing · {offsets.length} cues ·{" "}
            {offsets.filter((line) => line.clipped).length} clipped ·{" "}
            {offsets.filter((line) => !line.trimmed).length} excluded
          </summary>
          {offsets.map((line, i) => (
            <div key={i}>
              <Button
                onClick={() => {
                  studio.stopAudio?.();
                  studio.seekAudio?.(line.start);
                }}
              >
                {(line.start / audio.rate).toFixed(3)} s
              </Button>{" "}
              {line.text}
              <p>
                {line.trimmed
                  ? "Trimmed samples " + line.trimmed.join(" – ")
                  : "Outside trim"}
              </p>
            </div>
          ))}
        </details>
      ) : (
        <small>Optional SRT or WebVTT on the full source timeline</small>
      )}
      {outside && (
        <p className="warning-message">Subtitles extend past this waveform.</p>
      )}
      {wouldDropWav && (
        <p className="warning-message">
          Select Project above to change its imported WAV, or remove the
          override first.
        </p>
      )}
      <Button
        disabled={
          !valid ||
          outside ||
          studio.readOnly ||
          studio.busy ||
          wouldDropWav ||
          (layer === "Original" && !!tab.audioTemp)
        }
        onClick={stage}
      >
        Stage audio preview
      </Button>
      {tab.audioTemp && (
        <Button
          onClick={() =>
            studio.set({ audioTemp: null, audioLayer: null, range: null })
          }
        >
          Discard WAV
        </Button>
      )}
      {project && (
        <Button
          onClick={() =>
            studio.edit("Remove audio override", [{ target, value: null }])
          }
        >
          Remove audio override
        </Button>
      )}
    </>
  );
}
