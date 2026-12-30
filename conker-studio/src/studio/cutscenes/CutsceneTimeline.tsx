import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import { displayText } from "../audio/dialogue.ts";
import {
  clock,
  liveCamera,
  shots,
  ticksPerSecond,
} from "../scenes/cutscene.ts";
import { trackLabel } from "../scenes/cutsceneEvents.ts";
import { bubbleAt } from "../scenes/cutsceneSubtitles.ts";
import type { SceneView } from "../scenes/useSceneView.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { timelineOf, type OpenCutscene } from "./loadCutscene.ts";
import { TimelineTracks, type TimelineHandle } from "./TimelineTracks.tsx";
import type { TimelineMark } from "./timelineRows.ts";
import { useCutscenePlayback } from "./useCutscenePlayback.ts";

const ZOOM_STEP = 1.5;

/** Plays a cutscene, and shows all that happens in it on one timeline. */
export function CutsceneTimeline({
  script,
  opened,
  view,
}: {
  script: Asset;
  opened: OpenCutscene;
  view: SceneView;
}) {
  const studio = useStudio(),
    tab = studio.tab,
    { cutscene, bubbles } = opened,
    { start, length, tracks } = cutscene,
    playback = useCutscenePlayback(script, opened),
    { playing, ready, silent, jump } = playback,
    tick = Math.floor(playback.time),
    { edits, groups, rows } = timelineOf(studio, script, opened),
    chosen = rows.get(tab.timelineRow ?? ""),
    [note, setNote] = useState<TimelineMark | null>(null);
  // Close enough to tell one tick from the next.
  const mostZoom = Math.max(1, (length - start) / ticksPerSecond),
    zoom = Math.max(1, Math.min(tab.zoom, mostZoom));
  const through = view.isLocked;

  useEffect(() => () => view.showCutscene(null), []);
  useLayoutEffect(
    () =>
      view.showCutscene({
        id: script.id,
        edits,
        cutscene,
        time: tick,
        live: liveCamera(cutscene, tick),
        through,
        subtitles: bubbles,
        chosen: chosen?.tracks ?? [],
        chosenSubtitle: chosen?.subtitle ?? null,
      }),
    [cutscene, edits, tick, through, bubbles, chosen],
  );
  const latest = useRef(jump);
  latest.current = jump;
  useEffect(() => {
    const seek = (time: number) => latest.current(time);
    studio.seekCutscene = seek;
    return () => {
      if (studio.seekCutscene === seek) studio.seekCutscene = null;
    };
  }, []);

  // These keep the rows from being drawn again on each frame.
  const goTo = useCallback((mark: TimelineMark) => {
      latest.current(mark.time);
      setNote(mark);
    }, []),
    choose = useCallback(
      (id: string | null) => studio.set({ timelineRow: id }),
      [],
    ),
    timeline = useRef<TimelineHandle>(null),
    setZoom = (next: number) =>
      studio.set({ zoom: Math.max(1, Math.min(next, mostZoom)) });

  const list = shots(cutscene),
    shot = list.findLastIndex(({ from }) => from <= tick);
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
          onClick={playback.toggle}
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
        <small className="cutscene-shot">
          Shot {shot + 1} of {list.length} ·{" "}
          {trackLabel(tracks[list[shot]?.track], list[shot]?.track)}
        </small>
        <small className="cutscene-note" role="status" title={note?.text}>
          {note?.time === tick && note.text}
        </small>
        <span className="flexible-spacer" />
        {!ready && <small role="status">Loading sound…</small>}
        <Button active={!!tab.mute} icon="Volume2" onClick={playback.mute}>
          Mute
        </Button>
        <ZoomControls
          target="timeline"
          onZoomOut={() => timeline.current?.zoomTo(zoom / ZOOM_STEP)}
          onZoomIn={() => timeline.current?.zoomTo(zoom * ZOOM_STEP)}
        >
          <Button
            title="Show the whole cutscene"
            disabled={zoom === 1}
            onClick={() => setZoom(1)}
          >
            Fit
          </Button>
        </ZoomControls>
      </Toolbar>
      <TimelineTracks
        ref={timeline}
        cutscene={cutscene}
        groups={groups}
        shots={list}
        shot={shot}
        chosen={chosen?.id ?? null}
        tick={tick}
        playing={playing}
        zoom={zoom}
        setZoom={setZoom}
        choose={choose}
        goTo={goTo}
        jump={jump}
        scrub={(time) => {
          playback.pause();
          playback.seek(time);
        }}
        grab={playback.pause}
      />
      {/* Through the camera, the picture has the game's own bubbles. */}
      {!through && (
        <p className="cutscene-subtitle" role="group" aria-label="Subtitle">
          {bubbles.map((bubble, index) => {
            const state = bubbleAt(bubble, tick);
            return (
              state && (
                <span key={index}>{displayText(bubble.pages[state.page])}</span>
              )
            );
          })}
        </p>
      )}
      {silent.length > 0 && (
        <p className="cutscene-message" role="alert">
          Studio could not read {silent.join(", ")}, so you will not hear it.
        </p>
      )}
    </section>
  );
}
