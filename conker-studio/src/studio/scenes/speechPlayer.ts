import type { StudioController } from "../controller/StudioController.ts";
import { getAudioContext, loadAudioBuffer } from "../audio/audioBuffers.ts";
import type { Cutscene } from "./cutscene.ts";
import {
  streamLength,
  streamsOf,
  voiceAt,
  type Voice,
} from "./cutsceneSpeech.ts";

interface Clip {
  buffer: AudioBuffer;
  /** Seconds that an edit leaves out at the start. */
  trimmed: number;
  length: number;
}
interface Sounding extends Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it started, by the clock of the sound card. */
  at: number;
}
/** Seconds that sound and picture may be apart before the sound jumps. */
const LARGEST_GAP = 0.12;

/** Plays the speech of a cutscene along with its timeline. */
export function createSpeechPlayer(
  { catalog, edited }: StudioController,
  cutscene: Cutscene,
) {
  const clips = new Map<number, Clip>();
  let sounding: Sounding | null = null,
    closed = false;
  /** An edit can be longer or shorter than what it replaces. */
  const duration = (stream: number) =>
    clips.get(stream)?.length ?? streamLength(catalog.records, stream);
  function stop() {
    if (!sounding) return;
    sounding.source.stop();
    sounding.source.disconnect();
    sounding.gain.disconnect();
    sounding = null;
  }
  function start(voice: Voice, muted: boolean) {
    stop();
    const clip = clips.get(voice.stream);
    if (!clip) return;
    const audio = getAudioContext(),
      source = audio.createBufferSource(),
      gain = audio.createGain();
    source.buffer = clip.buffer;
    gain.gain.value = muted ? 0 : voice.level;
    source.connect(gain).connect(audio.destination);
    source.start(0, clip.trimmed + voice.elapsed, clip.length - voice.elapsed);
    sounding = { ...voice, source, gain, at: audio.currentTime };
  }
  return {
    /** Decodes what the cutscene says. Returns the streams it cannot play. */
    async load() {
      const failed: number[] = [];
      await Promise.all(
        streamsOf(cutscene).map(async (stream) => {
          const id = "stream:" + stream,
            row = catalog.records.get(id);
          // The game leaves out empty streams as well.
          if (!row?.frames) return;
          const change = edited[id],
            edit = change?.trim ? change : undefined;
          try {
            const { buffer } = await loadAudioBuffer(row, edit, catalog);
            if (!buffer) throw Error("No sound");
            const [from, to] = edit?.trim ?? [0, buffer.length];
            clips.set(stream, {
              buffer,
              trimmed: from / buffer.sampleRate,
              length: (to - from) / buffer.sampleRate,
            });
          } catch (error) {
            console.warn("Speech unavailable", id, error);
            failed.push(stream);
          }
        }),
      );
      return failed;
    },
    /** Brings the sound to where the timeline is. */
    follow(time: number, muted: boolean) {
      const voice = closed ? null : voiceAt(cutscene, duration, time);
      if (!voice) return stop();
      const heard =
        sounding &&
        sounding.elapsed + getAudioContext().currentTime - sounding.at;
      if (
        !sounding ||
        sounding.stream !== voice.stream ||
        sounding.from !== voice.from ||
        Math.abs(heard! - voice.elapsed) > LARGEST_GAP
      )
        start(voice, muted);
      else sounding.gain.gain.value = muted ? 0 : voice.level;
    },
    mute(muted: boolean) {
      if (sounding) sounding.gain.gain.value = muted ? 0 : sounding.level;
    },
    stop,
    close() {
      closed = true;
      stop();
    },
  };
}
