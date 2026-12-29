import { getAudioContext } from "../audio/audioBuffers.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { ticksPerSecond, type Cutscene } from "./cutscene.ts";
import { LARGEST_GAP, loadClip, type Clip } from "./cutsceneClips.ts";
import {
  effectsVolume,
  firstSide,
  readSounds,
  soundLevel,
  soundRecord,
  soundSide,
  waveTime,
  type CutsceneSound,
} from "./cutsceneSounds.ts";

interface Sounding {
  source: AudioBufferSourceNode;
  gain: GainNode;
  side: StereoPannerNode;
  /** When it started or will start, by the clock of the sound card. */
  at: number;
}
/** Ticks that a sound is prepared ahead, so that a slow frame cannot clip it. */
const AHEAD = 6;

/** Plays the sound effects of a cutscene along with its timeline. */
export function createEffectPlayer(
  studio: StudioController,
  cutscene: Cutscene,
  scene: number | undefined,
) {
  const sounds = readSounds(cutscene, studio.catalog.records),
    clips = new Map<number, Clip>(),
    sounding = new Map<CutsceneSound, Sounding>();
  let output: GainNode | null = null,
    closed = false;
  function drop(sound: CutsceneSound) {
    const { source, gain, side } = sounding.get(sound)!;
    source.stop();
    for (const node of [source, gain, side]) node.disconnect();
    sounding.delete(sound);
  }
  function stop() {
    for (const sound of sounding.keys()) drop(sound);
  }
  function start(sound: CutsceneSound, clip: Clip, time: number) {
    const audio = getAudioContext(),
      source = audio.createBufferSource(),
      gain = audio.createGain(),
      side = audio.createStereoPanner(),
      now = audio.currentTime,
      at = now + (sound.from - time) / ticksPerSecond,
      clockAt = (tick: number) => at + (tick - sound.from) / ticksPerSecond,
      first = Math.max(time, sound.from),
      begin = Math.max(now, at),
      // A held sound goes on until its end, whatever takes its place.
      loop = clip.loop ?? (sound.held ? [0, clip.length] : null),
      from = Math.min(waveTime(sound, loop, first), clip.length);
    source.buffer = clip.buffer;
    source.playbackRate.value = sound.rate;
    if (sound.glide) {
      const bend = (tick: number) => sound.glide * (tick - sound.from);
      source.detune.setValueAtTime(bend(first), begin);
      source.detune.linearRampToValueAtTime(
        bend(sound.end),
        clockAt(sound.end),
      );
    }
    if (loop) {
      source.loop = true;
      source.loopStart = clip.trimmed + loop[0];
      source.loopEnd = clip.trimmed + loop[1];
    }
    gain.gain.setValueAtTime(soundLevel(sound, first), begin);
    for (const [tick, level] of sound.levels)
      if (tick > first) gain.gain.linearRampToValueAtTime(level, clockAt(tick));
    side.pan.value = sound.held
      ? soundSide(cutscene, sound, first)
      : firstSide(cutscene, sound);
    source.connect(gain).connect(side).connect(output!);
    if (loop) source.start(begin, clip.trimmed + from);
    else source.start(begin, clip.trimmed + from, clip.length - from);
    // It ends by itself, even after the last tick of the cutscene.
    source.stop(clockAt(sound.end));
    sounding.set(sound, { source, gain, side, at });
  }
  const setVolume = (time: number, muted: boolean) => {
    if (output)
      output.gain.value = muted ? 0 : effectsVolume(cutscene, scene, time);
  };
  return {
    /** Decodes the sounds. Returns the numbers of those it cannot play. */
    async load() {
      const failed: number[] = [];
      await Promise.all(
        [...new Set(sounds.map(({ number }) => number))].map(async (number) => {
          const id = soundRecord(number),
            named = "sound:" + number;
          try {
            clips.set(
              number,
              await loadClip(
                studio,
                id,
                studio.edited[named]?.trim ? named : id,
              ),
            );
          } catch (error) {
            console.warn("Sound effect unavailable", id, error);
            failed.push(number);
          }
        }),
      );
      return failed.sort((a, b) => a - b);
    },
    /** Brings the sound to where the timeline is. */
    follow(time: number, muted: boolean) {
      if (closed) return;
      const audio = getAudioContext();
      if (!output) {
        output = audio.createGain();
        output.connect(audio.destination);
      }
      setVolume(time, muted);
      for (const [sound, { at, side }] of sounding) {
        const heard = (audio.currentTime - at) * ticksPerSecond + sound.from;
        if (
          time >= sound.end ||
          Math.abs(heard - time) > LARGEST_GAP * ticksPerSecond
        )
          drop(sound);
        else if (sound.held && time > sound.from)
          side.pan.value = soundSide(cutscene, sound, time);
      }
      for (const sound of sounds) {
        const clip = clips.get(sound.number);
        if (
          clip &&
          !sounding.has(sound) &&
          sound.from < time + AHEAD &&
          time < sound.end
        )
          start(sound, clip, time);
      }
    },
    mute(time: number, muted: boolean) {
      setVolume(time, muted);
    },
    stop,
    close() {
      closed = true;
      stop();
      output?.disconnect();
    },
  };
}
