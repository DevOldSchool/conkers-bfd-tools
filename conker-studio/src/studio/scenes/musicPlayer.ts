import { performedAudio } from "../audio/audio-cache.ts";
import { getAudioContext, makeBuffer } from "../audio/audioBuffers.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import type { Asset } from "../types.ts";
import {
  contentKey,
  eventKind,
  ticksPerSecond,
  type Cutscene,
  type CutsceneEvent,
} from "./cutscene.ts";
import { AHEAD, LARGEST_GAP, loadClip } from "./cutsceneClips.ts";
import {
  readMusic,
  SEA_SCENE,
  type Score,
  type Tune,
} from "./cutsceneMusic.ts";
import { spokenParts, streamLength, streamsOf } from "./cutsceneSpeech.ts";

interface Sounding {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it started or will start, by the clock of the sound card. */
  at: number;
}
/** Ticks that music takes to fade when the cutscene ends. The game goes on. */
const FADE_OUT = ticksPerSecond;

let rendered: {
  key: string;
  buffers: Map<string, Promise<AudioBuffer | null>>;
} | null = null;

/** The open one. Its players share what they render. */
let current: string | null = null;

/** Plays the music of a cutscene along with its timeline. */
export function createMusicPlayer(
  studio: StudioController,
  cutscene: Cutscene,
  script: Asset,
  scores: Map<number, Score>,
) {
  const { records } = studio.catalog,
    buffers = new Map<Tune, AudioBuffer>(),
    sounding = new Map<Tune, Sounding>();
  let tunes: Tune[] = [],
    output: GainNode | null = null,
    closed = false;
  // Speech changes how loud music is, but not what has to be rendered.
  const isRendered = ({ kind }: CutsceneEvent) =>
      kind === eventKind.music ||
      (kind === eventKind.cut && script.scene === SEA_SCENE),
    id = script.id + contentKey(cutscene, (event) => !isRendered(event));
  current = id;
  // Only the last cutscene keeps its music, which can take 40 MB.
  if (rendered?.key !== id) rendered = { key: id, buffers: new Map() };
  const ready = rendered.buffers;
  function render(tune: Tune) {
    const key = [tune.sequence, tune.marker, tune.from].join(":"),
      row = records.get("sequence:" + tune.sequence)!,
      seconds = (tune.volume.length + FADE_OUT) / ticksPerSecond;
    if (!ready.has(key)) {
      const job = performedAudio(
        studio.catalog,
        row,
        { marker: tune.marker, seconds, levels: tune.channels },
        readViewerBytes,
        () => current === id,
      ).then((channels) => channels && makeBuffer(channels, row.rate));
      ready.set(key, job);
      // One that was closed too early or failed can be asked for again.
      const forget = () => ready.delete(key);
      job.then((buffer) => buffer || forget(), forget);
    }
    return ready.get(key)!;
  }
  function drop(tune: Tune) {
    const { source, gain } = sounding.get(tune)!;
    source.stop();
    source.disconnect();
    gain.disconnect();
    sounding.delete(tune);
  }
  function stop() {
    for (const tune of sounding.keys()) drop(tune);
  }
  function start(tune: Tune, buffer: AudioBuffer, time: number) {
    const audio = getAudioContext(),
      source = audio.createBufferSource(),
      gain = audio.createGain(),
      now = audio.currentTime,
      at = now + (tune.from - time) / ticksPerSecond,
      first = Math.max(0, time - tune.from),
      last = tune.volume.length - 1,
      begin = Math.max(now, at),
      levels = Float32Array.from(
        { length: last - Math.floor(first) + 1 + FADE_OUT },
        (_, index) => {
          const tick = Math.floor(first) + index;
          return tick <= last
            ? tune.volume[tick]
            : tune.volume[last] * (1 - (tick - last) / FADE_OUT);
        },
      );
    source.buffer = buffer;
    gain.gain.setValueCurveAtTime(
      levels,
      begin,
      (levels.length - 1) / ticksPerSecond,
    );
    source.connect(gain).connect(output!);
    source.start(begin, first / ticksPerSecond);
    sounding.set(tune, { source, gain, at });
  }
  const setVolume = (muted: boolean) => {
    if (output) output.gain.value = muted ? 0 : 1;
  };
  return {
    /** Renders the music. Returns the sequences it cannot play. */
    async load() {
      const failed = new Set<number>(),
        // Edits can make speech longer or shorter.
        lengths = new Map(
          await Promise.all(
            streamsOf(cutscene).map(async (stream) => {
              const id = "stream:" + stream,
                stored = streamLength(records, stream),
                clip =
                  stored && studio.edited[id]?.trim
                    ? await loadClip(studio, id).catch(() => null)
                    : null;
              return [stream, clip?.length ?? stored] as const;
            }),
          ),
        );
      tunes = readMusic(
        cutscene,
        script,
        records,
        scores,
        spokenParts(cutscene, (stream) => lengths.get(stream) ?? 0),
      );
      await Promise.all(
        tunes.map(async (tune) => {
          try {
            const buffer = await render(tune);
            if (buffer) buffers.set(tune, buffer);
          } catch (error) {
            console.warn("Music unavailable", tune.sequence, error);
            failed.add(tune.sequence);
          }
        }),
      );
      return [...failed];
    },
    /** Brings the sound to where the timeline is. */
    follow(time: number, muted: boolean) {
      if (closed) return;
      const audio = getAudioContext();
      if (!output) {
        output = audio.createGain();
        output.connect(audio.destination);
      }
      setVolume(muted);
      for (const [tune, { at }] of sounding) {
        const heard = (audio.currentTime - at) * ticksPerSecond + tune.from;
        if (Math.abs(heard - time) > LARGEST_GAP * ticksPerSecond) drop(tune);
      }
      for (const [tune, buffer] of buffers)
        if (
          !sounding.has(tune) &&
          tune.from < time + AHEAD &&
          time < tune.from + tune.volume.length
        )
          start(tune, buffer, time);
    },
    mute: setVolume,
    stop,
    close() {
      closed = true;
      current = null;
      stop();
      output?.disconnect();
    },
  };
}
