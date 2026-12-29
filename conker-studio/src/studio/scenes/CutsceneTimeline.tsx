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
} from "./cutscene.ts";
import { eventLabel, eventsNotShown, trackLabel } from "./cutsceneEvents.ts";
import type { CutsceneFrame } from "./cutsceneOverlay.ts";
import { bubbleAt, readBubbles } from "./cutsceneSubtitles.ts";
import { createSpeechPlayer } from "./speechPlayer.ts";

const views = ["Camera", "Outside"] as const;
/**
 * A window that was in the background must not jump ahead. After a slow frame,
 * the picture catches up with the sound.
 */
const LONGEST_STEP = 1000;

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
    { value: cutscene, error } = useResource(async () => {
      const bytes = await readViewerBytes(script.file);
      return readCutscene(script, JSON.parse(new TextDecoder().decode(bytes)));
    }, [script]),
    subtitles = useMemo(
      () => (cutscene ? readBubbles(cutscene, script.texts) : []),
      [cutscene, script],
    ),
    speech = useRef<ReturnType<typeof createSpeechPlayer> | null>(null),
    [silent, setSilent] = useState<number[]>([]),
    [playing, setPlaying] = useState(false),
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
    speech.current?.stop();
    setPlaying(false);
  }
  /** A voice can go on after the end, but not when the time changes. */
  function jump(next: number) {
    if (!playing) speech.current?.stop();
    seek(next);
  }

  useEffect(() => () => show(null), []);
  useEffect(() => {
    if (!cutscene) return;
    const player = createSpeechPlayer(studio, cutscene);
    let open = true;
    speech.current = player;
    player.load().then((failed) => open && setSilent(failed));
    return () => {
      open = false;
      player.close();
      speech.current = null;
    };
    // An edited stream in the project replaces the original.
  }, [cutscene, studio.project?.id, studio.revision]);
  useEffect(() => {
    studio.stopAudio = pause;
    return () => {
      studio.stopAudio = null;
    };
  }, []);
  useLayoutEffect(() => {
    if (cutscene)
      show({
        cutscene,
        time: tick,
        live: liveCamera(cutscene, tick),
        through: view === "Camera",
        subtitles,
      });
  }, [cutscene, tick, view, subtitles]);
  useEffect(() => {
    if (!playing || !cutscene) return;
    let last = performance.now(),
      frame = requestAnimationFrame(function step(now) {
        const elapsed = Math.max(0, Math.min(now - last, LONGEST_STEP));
        last = now;
        seek(
          Math.min(
            cutscene.length,
            (tab.cutsceneTime ?? cutscene.start) +
              (elapsed * ticksPerSecond) / 1000,
          ),
        );
        if (!document.hidden)
          speech.current?.follow(tab.cutsceneTime!, !!tab.mute);
        if (tab.cutsceneTime! < cutscene.length)
          frame = requestAnimationFrame(step);
        else setPlaying(false);
      });
    // The picture stops while the window is hidden, so the sound does too.
    const visibility = () => {
      last = performance.now();
      if (document.hidden) speech.current?.stop();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(frame);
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
        <Button
          active={!!tab.mute}
          icon="Volume2"
          onClick={() => {
            speech.current?.mute(!tab.mute);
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
          Speech {silent.join(", ")} could not be read and stays silent.
        </p>
      )}
      <details>
        <summary>
          {cutsceneName(script) || script.label} · {notShown.length} events not
          shown
        </summary>
        <p>
          Studio plays the cameras, characters, objects, speech and subtitles,
          without music or sound effects. Characters that the cutscene does not
          move are hidden, as in the game. Faces do not move yet, and items such
          as gloves are missing.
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
