import { useEffect, useReducer, useRef, useState } from "react";
import { getAudioContext } from "../audio/audioBuffers.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { ticksPerSecond } from "../scenes/cutscene.ts";
import { soundDelay } from "../scenes/cutsceneClips.ts";
import { createEffectPlayer } from "../scenes/effectPlayer.ts";
import { createMusicPlayer } from "../scenes/musicPlayer.ts";
import { createSpeechPlayer } from "../scenes/speechPlayer.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { timeChanged } from "./useCutsceneTime.ts";

/**
 * A window that was in the background must not jump ahead. After a slow frame,
 * the picture catches up with the sound.
 */
const LONGEST_STEP = 1000;
/** Milliseconds after which the timeline says that sound is loading. */
const SLOW_LOAD = 300;

/** Everything that a cutscene lets you hear. */
function createSound(
  studio: StudioController,
  { cutscene, scores }: OpenCutscene,
  script: Asset,
) {
  const speech = createSpeechPlayer(studio, cutscene),
    effects = createEffectPlayer(studio, cutscene, script.scene),
    music = createMusicPlayer(studio, cutscene, script, scores),
    players = [speech, effects, music];
  return {
    /** Returns the names of what it cannot play. */
    async load() {
      const [streams, sounds, sequences] = await Promise.all(
        players.map((player) => player.load()),
      );
      return [
        ...streams.map((stream) => `speech ${stream}`),
        ...sounds.map((sound) => `sound effect ${sound}`),
        ...sequences.map((sequence) => `music ${sequence}`),
      ];
    },
    follow(time: number, muted: boolean) {
      for (const player of players) player.follow(time, muted);
    },
    mute(time: number, muted: boolean) {
      speech.mute(muted);
      effects.mute(time, muted);
      music.mute(muted);
    },
    stop() {
      for (const player of players) player.stop();
    },
    close() {
      for (const player of players) player.close();
    },
  };
}

/** Plays a cutscene with its sound, and holds the time it is at. */
export function useCutscenePlayback(script: Asset, opened: OpenCutscene) {
  const studio = useStudio(),
    tab = studio.tab,
    { cutscene } = opened,
    sound = useRef<ReturnType<typeof createSound> | null>(null),
    [silent, setSilent] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [playing, setPlaying] = useState(false),
    frame = useRef(0),
    [, redraw] = useReducer((count: number) => count + 1, 0);
  // The tab holds the time, because going back restores it.
  const time = Math.min(tab.cutsceneTime ?? cutscene.start, cutscene.length);
  function seek(next: number) {
    tab.cutsceneTime = next;
    redraw();
    timeChanged();
  }
  function pause() {
    // Another window can pause it too, and then a frame could still follow.
    cancelAnimationFrame(frame.current);
    sound.current?.stop();
    setPlaying(false);
  }
  /** A voice can go on after the end, but not when the time changes. */
  function jump(next: number) {
    if (!playing) sound.current?.stop();
    seek(Math.max(cutscene.start, Math.min(next, cutscene.length)));
  }
  function toggle() {
    if (playing) return pause();
    if (time >= cutscene.length) jump(cutscene.start);
    studio.claimAudio?.();
    getAudioContext().resume().catch(studio.fail);
    setPlaying(true);
  }
  function mute() {
    sound.current?.mute(time, !tab.mute);
    studio.set({ mute: !tab.mute });
  }

  useEffect(() => {
    const player = createSound(studio, opened, script);
    let open = true;
    sound.current = player;
    // Most edits leave nothing to load, and then the message would only flash.
    const slow = setTimeout(() => setReady(false), SLOW_LOAD);
    player.load().then((failed) => {
      if (!open) return;
      clearTimeout(slow);
      setSilent(failed);
      setReady(true);
    });
    return () => {
      open = false;
      clearTimeout(slow);
      player.close();
      sound.current = null;
    };
    // What the project has in place of a recording is played instead.
  }, [opened, studio.project?.id, studio.revision]);
  useEffect(() => {
    studio.stopAudio = pause;
    return () => {
      studio.stopAudio = null;
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now(),
      /** Ticks that the sound is ahead, so that it is heard on time. */
      ahead = 0;
    frame.current = requestAnimationFrame(function step(now) {
      const elapsed =
          (Math.max(0, Math.min(now - last, LONGEST_STEP)) * ticksPerSecond) /
          1000,
        // The picture waits for it, as no word may be cut short.
        wait = Math.min(elapsed, Math.max(0, soundDelay() - ahead));
      last = now;
      ahead += wait;
      seek(
        Math.min(
          cutscene.length,
          (tab.cutsceneTime ?? cutscene.start) + elapsed - wait,
        ),
      );
      if (!document.hidden)
        sound.current?.follow(tab.cutsceneTime! + ahead, !!tab.mute);
      if (tab.cutsceneTime! < cutscene.length)
        frame.current = requestAnimationFrame(step);
      else setPlaying(false);
    });
    // The picture stops while the window is hidden, so the sound does too.
    const visibility = () => {
      last = performance.now();
      if (document.hidden) sound.current?.stop();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(frame.current);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [playing, opened]);

  return { time, playing, ready, silent, seek, jump, pause, toggle, mute };
}
