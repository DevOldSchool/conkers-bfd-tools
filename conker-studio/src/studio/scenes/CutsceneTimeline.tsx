import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { getAudioContext } from "../audio/audioBuffers.ts";
import { displayText } from "../audio/dialogue.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { cutsceneName } from "../scripts/referenceNames.ts";
import type { StudioController } from "../controller/StudioController.ts";
import type { Asset } from "../types.ts";
import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import {
  clock,
  isPlaced,
  liveCamera,
  readCutscene,
  shots,
  ticksPerSecond,
  trackKind,
  type Cutscene,
} from "./cutscene.ts";
import { CutsceneLinks } from "./CutsceneLinks.tsx";
import { eventLabel, eventsNotShown, trackLabel } from "./cutsceneEvents.ts";
import type { CutsceneFrame } from "./cutsceneOverlay.ts";
import { bubbleAt, readBubbles } from "./cutsceneSubtitles.ts";
import { soundDelay } from "./cutsceneClips.ts";
import { streamsOf } from "./cutsceneSpeech.ts";
import { createEffectPlayer } from "./effectPlayer.ts";
import { createSpeechPlayer } from "./speechPlayer.ts";
import { loadMusic, type Score } from "./cutsceneMusic.ts";
import { createMusicPlayer } from "./musicPlayer.ts";

const views = ["Camera", "Outside"] as const;
/**
 * A window that was in the background must not jump ahead. After a slow frame,
 * the picture catches up with the sound.
 */
const LONGEST_STEP = 1000;

/** Everything that a cutscene lets you hear. */
function createSound(
  studio: StudioController,
  cutscene: Cutscene,
  script: Asset,
  scores: Map<number, Score>,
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

export function CutsceneTimeline({
  id,
  show,
  frameCameras,
  close,
}: {
  id: string;
  show: (frame: CutsceneFrame | null) => void;
  frameCameras: () => void;
  close: () => void;
}) {
  const studio = useStudio(),
    tab = studio.tab,
    script = studio.catalog.get(id),
    { value: loaded, error } = useResource(async () => {
      const bytes = await readViewerBytes(script.file);
      return loadMusic(
        readCutscene(script, JSON.parse(new TextDecoder().decode(bytes))),
        script,
        studio.catalog.records,
        readViewerBytes,
      );
    }, [script]),
    cutscene = loaded?.cutscene,
    subtitles = useMemo(
      () => (cutscene ? readBubbles(cutscene, script.texts) : []),
      [cutscene, script],
    ),
    edits = JSON.stringify(
      cutscene &&
        streamsOf(cutscene).map(
          (stream) => studio.edited["stream:" + stream]?.trim,
        ),
    ),
    sound = useRef<ReturnType<typeof createSound> | null>(null),
    [silent, setSilent] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [playing, setPlaying] = useState(false),
    frame = useRef(0),
    [, redraw] = useReducer((count: number) => count + 1, 0),
    framed = useRef(false);
  // The tab holds the time, because opening a cutscene and going back set it.
  const time = tab.cutsceneTime ?? script.start,
    view = tab.cutsceneView ?? "Camera",
    tick = Math.floor(time);
  function seek(next: number) {
    tab.cutsceneTime = next;
    redraw();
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
    seek(next);
  }

  useEffect(() => () => show(null), []);
  useEffect(() => {
    if (!loaded) return;
    const player = createSound(studio, loaded.cutscene, script, loaded.scores);
    let open = true;
    sound.current = player;
    player.load().then((failed) => {
      if (!open) return;
      setSilent(failed);
      setReady(true);
    });
    return () => {
      open = false;
      player.close();
      sound.current = null;
    };
    // What the project has in place of a recording is played instead.
  }, [loaded, studio.project?.id, studio.revision]);
  useEffect(() => {
    studio.stopAudio = pause;
    return () => {
      studio.stopAudio = null;
    };
  }, []);
  useLayoutEffect(() => {
    if (cutscene)
      show({
        id,
        edits,
        cutscene,
        time: tick,
        live: liveCamera(cutscene, tick),
        through: view === "Camera",
        subtitles,
      });
  }, [cutscene, edits, tick, view, subtitles]);
  useEffect(() => {
    if (!playing || !cutscene) return;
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
  }, [playing, cutscene]);

  const closeButton = (
    <Button
      icon="X"
      aria-label="Close cutscene"
      title="Close cutscene"
      onClick={close}
    />
  );
  if (!cutscene)
    return (
      <Toolbar>
        <small role={error && "alert"}>{error || "Reading cutscene…"}</small>
        <span className="flexible-spacer" />
        {closeButton}
      </Toolbar>
    );
  const { start, length } = cutscene,
    list = shots(cutscene),
    shot = list.findLastIndex(({ from }) => from <= tick),
    notShown = eventsNotShown(cutscene);
  const share = (ticks: number) => (100 * ticks) / (length - start) + "%";
  function choose(next: (typeof views)[number]) {
    studio.set({ cutsceneView: next });
    if (next === "Camera" || framed.current) return;
    framed.current = true;
    frameCameras();
  }
  return (
    <section className="cutscene-timeline" aria-label="Cutscene">
      <Toolbar>
        <Button
          icon="SkipBack"
          aria-label="Previous shot"
          title="Previous shot"
          onClick={() => {
            // Playback has passed the start of the shot by the next click.
            const before = tick - (playing ? ticksPerSecond : 0);
            jump(list.findLast(({ from }) => from < before)?.from ?? start);
          }}
        />
        <Button
          icon={playing ? "Pause" : "Play"}
          primary
          onClick={() => {
            if (playing) return pause();
            if (time >= length) jump(start);
            studio.claimAudio?.();
            getAudioContext().resume().catch(studio.fail);
            setPlaying(true);
          }}
        >
          {playing ? "Pause" : "Play"}
        </Button>
        <Button
          icon="SkipForward"
          aria-label="Next shot"
          title="Next shot"
          onClick={() => jump(list[shot + 1]?.from ?? length)}
        />
        <span className="cutscene-clock">
          {clock(tick)} / {clock(length)}
        </span>
        <small>
          Shot {shot + 1} of {list.length} ·{" "}
          {trackLabel(cutscene.tracks[list[shot]?.track], list[shot]?.track)}
        </small>
        <span className="flexible-spacer" />
        {!ready && <small role="status">Loading sound…</small>}
        <Button
          active={!!tab.mute}
          icon="Volume2"
          onClick={() => {
            sound.current?.mute(time, !tab.mute);
            studio.set({ mute: !tab.mute });
          }}
        >
          Mute
        </Button>
        <SegmentedControl values={views} value={view} onChange={choose} />
        {view === "Outside" && (
          <Button icon="Focus" onClick={frameCameras}>
            Frame cameras
          </Button>
        )}
        {closeButton}
      </Toolbar>
      <div className="cutscene-track">
        <div className="cutscene-shots" role="group" aria-label="Shots">
          {list.map(({ track, from, to }, index) => (
            <button
              key={from}
              type="button"
              // Previous shot and Next shot reach these from the keyboard.
              tabIndex={-1}
              aria-current={index === shot}
              aria-label={`Shot ${index + 1}`}
              title={`Shot ${index + 1} · ${trackLabel(cutscene.tracks[track], track)} · ${clock(from)}`}
              style={{ left: share(from - start), width: share(to - from) }}
              onClick={() => jump(from)}
            >
              <span>{index + 1}</span>
            </button>
          ))}
        </div>
        <input
          type="range"
          aria-label="Cutscene time"
          aria-valuetext={clock(tick)}
          min={start}
          max={length}
          value={tick}
          onPointerDown={pause}
          onChange={(event) => {
            pause();
            seek(+event.target.value);
          }}
        />
      </div>
      <p className="cutscene-subtitle" role="group" aria-label="Subtitle">
        {subtitles.map((bubble, index) => {
          const state = bubbleAt(bubble, tick);
          return (
            state && (
              <span key={index}>{displayText(bubble.pages[state.page])}</span>
            )
          );
        })}
      </p>
      {silent.length > 0 && (
        <p className="cutscene-warning" role="alert">
          Studio could not read {silent.join(", ")}, so you will not hear it.
        </p>
      )}
      <details>
        <summary>Characters, sound and scripts</summary>
        <CutsceneLinks script={script} cutscene={cutscene} jump={jump} />
      </details>
      <details>
        <summary>
          {cutsceneName(script) || script.label} · {notShown.length} events not
          shown
        </summary>
        <p>
          Studio plays the cameras, characters, objects, speech, subtitles,
          sound effects and music, without the echo of sound effects or the
          background sounds of the scene. The game does not store what music
          already plays when a cutscene starts, so Studio uses the most likely
          tune. Characters that the cutscene does not move are hidden, as in the
          game. Objects are where the events before the cutscene leave them, as
          far as the game always does the same. Eyes do not look around yet, and
          items that change their picture keep the first one.
          {cutscene.tracks.some(
            (track) => track.kind === trackKind.set && isPlaced(track),
          ) &&
            " The game can also move this whole set to where the cutscene is started."}
        </p>
        <AssetLink id={id}>Open its commands in Scripts</AssetLink>
        <ExpandableList
          rows={notShown}
          empty="Every event is shown."
          render={(event) => (
            <Button
              className="cutscene-event"
              key={event.track + ":" + event.position}
              onClick={() =>
                jump(Math.max(start, Math.min(event.time, length)))
              }
            >
              <span>{clock(event.time)}</span>
              <span>{eventLabel(event, script.texts)}</span>
              <small>
                {trackLabel(cutscene.tracks[event.track], event.track)}
              </small>
            </Button>
          )}
        />
      </details>
    </section>
  );
}
