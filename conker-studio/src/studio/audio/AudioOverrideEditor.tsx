import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { captionOffsets, parseCaptions, maxCaptionBytes } from "./subtitles.ts";
import { useState, useRef, useEffect } from "react";
import { audioEdit, cueOffsets } from "./audio-edits.ts";
import { resolveAudioLayer } from "./resolveAudioLayer.ts";

export function AudioOverrideEditor({ row, a }: { row: Asset; a: Asset }) {
  const c = useStudio(),
    t = c.tab,
    input = useRef<HTMLInputElement>(null),
    track = useRef<HTMLInputElement>(null),
    { project, edit, layer, timing } = resolveAudioLayer(c, row);
  const range = t.range || edit?.trim || [0, a.frames];
  const cues = cueOffsets(a, range);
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
  const outside = timing?.some((l) => l.end > (edit?.frames ?? a.frames));
  async function importTiming(file: File) {
    if (!file) return;
    if (file.size > maxCaptionBytes)
      throw Error("Use a caption file up to 256 KiB");
    const lines = parseCaptions(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
      edit || a,
    );
    if (c.row === row && t === c.tab) c.set({ timing: lines });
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
    const temp = await audioEdit(a, new Uint8Array(await file.arrayBuffer()));
    if (c.row === row && t === c.tab) {
      c.stopAudio?.();
      c.set({ audioLayer: "Temporary", audioTemp: temp, range: null });
    }
  }
  const target = c.edited[row.id] ? row.id : a.id;
  // Staging the original layer would replace the project's WAV with trim only.
  const wouldDropWav = layer === "Original" && !!project?.wav;
  async function stage() {
    const source = edit || (await audioEdit(a, null));
    const value = {
      ...source,
      trim: range,
      loop:
        first === ""
          ? (loop ?? (t.loop && !clearLoop ? range : null))
          : [+first, +last],
    };
    if (timing) value.subtitles = timing;
    else delete value.subtitles;
    if (await c.edit("Audio · " + row.label, [{ target, value }])) {
      // Another sound may be open by now. Its unsaved settings are not ours.
      if (t.id === row.id)
        c.set(
          {
            audioLayer: "Project",
            audioTemp: null,
            range: null,
            timing: undefined,
          },
          t,
        );
      setIn("");
      setOut("");
    }
  }
  return (
    <>
      <h4>Trim & replacement</h4>
      <small>
        Matching 16-bit PCM WAV · {a.rate} Hz · {a.channels || 1} ch. The
        complete waveform stays intact. Scene and RT64 builds exclude audio.
      </small>
      <input
        type="file"
        accept="audio/wav,.wav"
        ref={input}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) c.run(() => c.attempt("import", () => load(file)));
          e.target.value = "";
        }}
      />
      <div className="control-row">
        <Button onClick={() => input.current?.click()}>Import WAV…</Button>
        <Button
          disabled={c.readOnly}
          onClick={async () => {
            if (await c.projects.ensureWritableProject()) c.open("audioBatch");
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
          onChange={(e) => setIn(e.target.value)}
        />
      </label>
      <label>
        Loop out
        <input
          type="number"
          value={last}
          placeholder="Exclusive"
          onChange={(e) => setOut(e.target.value)}
        />
      </label>
      {!valid && (
        <p className="warning-message">
          Loop must stay inside the selected trim.
        </p>
      )}
      {cues.length > 0 && (
        <p>
          {cues.filter((c) => c.trimmed == null).length} of {cues.length} source
          callbacks outside trim. Independent of speech timing.
        </p>
      )}
      <input
        ref={track}
        type="file"
        accept=".vtt,.srt"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) c.run(() => c.attempt("import", () => importTiming(file)));
          e.target.value = "";
        }}
      />
      <div className="control-row">
        <Button onClick={() => track.current?.click()}>Load subtitles…</Button>
        {timing && (
          <Button onClick={() => c.set({ timing: null })}>Remove track</Button>
        )}
      </div>
      {timing ? (
        <details>
          <summary>
            External timing · {offsets.length} cues ·{" "}
            {offsets.filter((l) => l.clipped).length} clipped ·{" "}
            {offsets.filter((l) => !l.trimmed).length} excluded
          </summary>
          {offsets.map((l, i) => (
            <div key={i}>
              <Button
                onClick={() => {
                  c.stopAudio?.();
                  c.seekAudio?.(l.start);
                }}
              >
                {(l.start / a.rate).toFixed(3)} s
              </Button>{" "}
              {l.text}
              <p>
                {l.trimmed
                  ? "Trimmed samples " + l.trimmed.join(" – ")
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
          c.readOnly ||
          c.busy ||
          wouldDropWav ||
          (layer === "Original" && !!t.audioTemp)
        }
        onClick={stage}
      >
        Stage audio preview
      </Button>
      {t.audioTemp && (
        <Button
          onClick={() =>
            c.set({ audioTemp: null, audioLayer: null, range: null })
          }
        >
          Discard WAV
        </Button>
      )}
      {project && (
        <Button
          onClick={() =>
            c.edit("Remove audio override", [{ target, value: null }])
          }
        >
          Remove audio override
        </Button>
      )}
    </>
  );
}
