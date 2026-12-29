import type { StudioController } from "../controller/StudioController.ts";
import { getAudioContext } from "../audio/audioBuffers.ts";
import { LARGEST_GAP, loadClip, type Clip } from "./cutsceneClips.ts";
import { type Cutscene } from "./cutscene.ts";
import {
  streamLength,
  streamsOf,
  voiceAt,
  type Voice,
} from "./cutsceneSpeech.ts";

interface Sounding extends Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it started, by the clock of the sound card. */
  at: number;
}
/** On each side. The game puts speech in the middle, as loud as it can be. */
const MIDDLE = Math.SQRT1_2;
const loudness = ({ level }: Voice, muted: boolean) =>
  muted ? 0 : level * MIDDLE;

/** Plays the speech of a cutscene along with its timeline. */
export function createSpeechPlayer(
  studio: StudioController,
  cutscene: Cutscene,
) {
  const { records } = studio.catalog,
    clips = new Map<number, Clip>();
  let sounding: Sounding | null = null,
    closed = false;
  /** An edit can be longer or shorter than what it replaces. */
  const duration = (stream: number) =>
    clips.get(stream)?.length ?? streamLength(records, stream);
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
    gain.gain.value = loudness(voice, muted);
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
          const id = "stream:" + stream;
          // The game leaves out empty streams as well.
          if (!records.get(id)?.frames) return;
          try {
            clips.set(stream, await loadClip(studio, id));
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
      else sounding.gain.gain.value = loudness(voice, muted);
    },
    mute(muted: boolean) {
      if (sounding) sounding.gain.gain.value = loudness(sounding, muted);
    },
    stop,
    close() {
      closed = true;
      stop();
    },
  };
}
