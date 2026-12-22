import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { nativeTrack } from "./dialogue.ts";
import { modes, musicCaptions } from "./music.ts";
import { useMemo } from "react";
import { wav } from "./audio.ts";
import { loadAudioBuffer } from "./audioBuffers.ts";
import { resolveAudioLayer } from "./resolveAudioLayer.ts";
import { useAudioPlayback } from "./useAudioPlayback.ts";
import { AudioSubtitles } from "./AudioSubtitles.tsx";
import { AudioWaveform } from "./AudioWaveform.tsx";

export function AudioWorkspace() {
  const studio = useStudio(),
    asset = studio.catalog.get(studio.tab.id),
    tab = studio.tab,
    audioSource = studio.catalog.audioSource(asset.id),
    { layer, project, edit, timing } = resolveAudioLayer(studio, asset);
  const { value, error } = useResource(
    () => loadAudioBuffer(audioSource, edit, studio.catalog),
    [audioSource, edit?.wav],
  );
  const original = useResource(
    () =>
      edit?.wav ? loadAudioBuffer(audioSource, null, studio.catalog) : null,
    [audioSource, !!edit?.wav],
  );
  const {
    time,
    playing,
    mode,
    selectMode,
    vocalMix,
    track,
    buffer,
    sampleCount,
    sampleRate,
    start,
    end,
    setTime,
    stop,
    play,
    toggleMute,
  } = useAudioPlayback(value, edit);
  const lyrics = useMemo(
    () => musicCaptions(studio.catalog, value?.cues, sampleRate),
    [studio.catalog, value?.cues, sampleRate],
  );
  const captions = vocalMix
    ? mode === "Instrumental"
      ? null
      : lyrics
    : (timing ?? nativeTrack(audioSource, tab.nativeEvent)?.lines);
  const stamp = (sample: number) => (sample / sampleRate).toFixed(3) + " s";
  const switchLayer = (layer: string) => {
    stop();
    studio.set({ audioLayer: layer, range: null });
    setTime(time);
  };
  return (
    <div className="workspace-content">
      <Toolbar>
        <Button
          disabled={!buffer}
          onClick={() => {
            stop();
            setTime(start);
          }}
        >
          Stop
        </Button>
        <Button active={!!tab.mute} icon="Volume2" onClick={toggleMute}>
          Mute
        </Button>
        <span className="flexible-spacer" />
        <SegmentedControl
          values={[
            "Original",
            ...(tab.audioTemp ? ["Temporary"] : project ? ["Project"] : []),
          ]}
          value={layer}
          onChange={switchLayer}
        />
      </Toolbar>
      <div className="audio-player">
        <h2>{asset.label}</h2>
        {!buffer || !audioSource || !value ? (
          <p>
            {value?.silent
              ? "This instrument mix is silent."
              : value?.blank
                ? "No playable notes in this sequence."
                : error ||
                  (audioSource?.kind === "sequence"
                    ? "Preparing music in the background…"
                    : "Decoding…")}
          </p>
        ) : (
          <>
            <PropertyRow
              label={edit?.wav ? "Imported WAV" : audioSource.format}
            >
              {sampleRate} Hz · {buffer.numberOfChannels} ch ·{" "}
              {stamp(sampleCount)}
            </PropertyRow>
            {vocalMix && (
              <SegmentedControl
                values={modes}
                value={mode}
                onChange={(next) => {
                  if (next === mode) return;
                  selectMode(next);
                  if (playing && value.tracks?.[next])
                    return play(value.tracks[next].buffer);
                }}
              />
            )}
            {audioSource.kind === "sequence" && (
              <small>
                {vocalMix
                  ? value.closing
                    ? "Reconstructed song · Approximate mix"
                    : "Sequence with stream cues · Approximate mix"
                  : "Instrument preview · One pass · Approximate mix"}
                {value.missing ? " · " + value.missing + " unmapped notes" : ""}
              </small>
            )}
            {original.value && (
              <small>
                Original above · Replacement below · Matched time and gain
              </small>
            )}
            <AudioWaveform
              original={original.value?.buffer}
              prepared={track?.lines ?? undefined}
              current={buffer}
              start={start}
              end={end}
              time={time}
              onSeek={(sample) => {
                stop();
                setTime(sample);
              }}
              cues={value.cues?.map((cue) => cue.start) ?? audioSource.cues}
              loop={edit?.loop}
            />
            {captions && (
              <AudioSubtitles
                captions={captions}
                time={time}
                vocalMix={vocalMix}
                external={!!timing}
              />
            )}
            {vocalMix && !!value.cues?.length && (
              <label>
                Jump to vocal{" "}
                <select
                  aria-label="Jump to vocal"
                  value=""
                  onChange={(event) => {
                    stop();
                    setTime(+event.target.value);
                  }}
                >
                  <option disabled value="">
                    First vocal at {stamp(value.cues[0].start)}
                  </option>
                  {value.cues.map((cue) => (
                    <option key={cue.start + "." + cue.id} value={cue.start}>
                      {stamp(cue.start)} · {cue.id} · {cue.role}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <PropertyRow label={stamp(time)}>
              {time} / {sampleCount} samples
            </PropertyRow>
            <div className="control-row">
              <Button
                icon={playing ? "Pause" : "Play"}
                primary
                onClick={playing ? stop : () => play()}
              >
                {playing ? "Pause" : "Play range"}
              </Button>
              <Button
                icon="Repeat"
                active={!!tab.loop}
                onClick={() => {
                  stop();
                  studio.set({ loop: !tab.loop });
                }}
              >
                Loop
              </Button>
              <Button
                disabled={time >= end}
                onClick={() => {
                  stop();
                  studio.set({ range: [time, end] });
                }}
              >
                Set in
              </Button>
              <Button
                disabled={time <= start}
                onClick={() => {
                  stop();
                  studio.set({ range: [start, time] });
                }}
              >
                Set out
              </Button>
              <Button
                onClick={() => {
                  stop();
                  studio.set({ range: [0, sampleCount] });
                }}
              >
                Full
              </Button>
            </div>
            <PropertyRow label="Selected samples">
              {start} – {end} · {stamp(end - start)}
            </PropertyRow>
            <Button
              icon="Download"
              onClick={() =>
                window.nativeViewer.saveExport(
                  asset.id.replaceAll(":", "-") +
                    (vocalMix
                      ? "-" + mode.toLowerCase().replace(" ", "-")
                      : "") +
                    "-" +
                    start +
                    "-" +
                    end +
                    ".wav",
                  wav(
                    value.channels ??
                      Array.from(
                        { length: buffer.numberOfChannels },
                        (_, channel) => buffer.getChannelData(channel),
                      ),
                    sampleRate,
                    start,
                    end,
                  ),
                )
              }
            >
              Export range as WAV…
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
