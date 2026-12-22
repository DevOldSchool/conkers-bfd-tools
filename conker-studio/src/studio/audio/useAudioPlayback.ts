import { useStudio } from "../StudioContext.ts";
import type { AudioEdit } from "../types.ts";
import { modes } from "./music.ts";
import { useState, useRef, useEffect } from "react";
import { getAudioContext, type LoadedAudio } from "./audioBuffers.ts";

export function useAudioPlayback(
  value: LoadedAudio | undefined,
  edit: AudioEdit | null | undefined,
) {
  const studio = useStudio(),
    tab = studio.tab,
    asset = studio.catalog.get(tab.id);
  const player = useRef<AudioBufferSourceNode | null>(null),
    gain = useRef<GainNode | null>(null),
    animationFrame = useRef(0),
    token = useRef(0);
  const [time, seek] = useState(tab.time),
    [playing, setPlaying] = useState(false);
  const [mode, selectMode] = useState(modes[0]);
  const vocalMix = !!value?.tracks?.Vocals;
  const track = value?.tracks?.[vocalMix ? mode : "Original"];
  const buffer = track?.buffer ?? value?.buffer,
    sampleCount = buffer?.length || 0,
    sampleRate = buffer?.sampleRate || 1,
    range = tab.range || edit?.trim || [0, sampleCount];
  const [start, end] =
    range[0] >= 0 && range[1] <= sampleCount && range[1] > range[0]
      ? range
      : [0, sampleCount];
  const setTime = (sample: number) => {
    tab.time = sample;
    seek(sample);
  };
  function stop() {
    token.current++;
    cancelAnimationFrame(animationFrame.current);
    if (player.current) {
      player.current.onended = null;
      player.current.stop();
      player.current.disconnect();
      gain.current?.disconnect();
      gain.current = null;
      player.current = null;
    }
    setPlaying(false);
  }
  async function play(selected = buffer) {
    if (!selected) return;
    stop();
    const serial = token.current;
    studio.claimAudio?.();
    const audio = getAudioContext();
    await audio.resume();
    if (serial !== token.current || tab !== studio.tab || asset !== studio.row)
      return;
    const loop = tab.loop ? (tab.range ? range : edit?.loop || range) : null;
    const from = time >= start && time < (loop?.[1] || end) ? time : start,
      source = (player.current = audio.createBufferSource());
    source.buffer = selected;
    source.loop = !!loop;
    if (loop) {
      source.loopStart = loop[0] / sampleRate;
      source.loopEnd = loop[1] / sampleRate;
    }
    const volume = (gain.current = audio.createGain());
    volume.gain.value = tab.mute ? 0 : 1;
    source.connect(volume).connect(audio.destination);
    const begin = audio.currentTime;
    source.onended = () => {
      stop();
      setTime(end);
    };
    if (loop) source.start(0, from / sampleRate);
    else source.start(0, from / sampleRate, (end - from) / sampleRate);
    setPlaying(true);
    const tick = () => {
      const position =
        from + Math.round((audio.currentTime - begin) * sampleRate);
      setTime(
        loop && position >= loop[1]
          ? loop[0] + ((position - loop[0]) % (loop[1] - loop[0]))
          : Math.min(position, end),
      );
      animationFrame.current = requestAnimationFrame(tick);
    };
    tick();
  }
  useEffect(() => {
    studio.stopAudio = stop;
    studio.seekAudio = (sample) => setTime(Math.min(sampleCount, sample));
    return () => {
      stop();
      studio.stopAudio = null;
      studio.seekAudio = null;
    };
  }, [value, edit]);
  useEffect(() => {
    if (buffer && time > buffer.length) setTime(start);
  }, [buffer]);
  function toggleMute() {
    if (gain.current) gain.current.gain.value = tab.mute ? 1 : 0;
    studio.set({ mute: !tab.mute });
  }
  return {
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
  };
}
