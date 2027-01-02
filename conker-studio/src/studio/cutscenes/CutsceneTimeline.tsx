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
import { captionPageAt } from "../scenes/captionLook.ts";
import {
  clock,
  liveCamera,
  shots,
  ticksPerSecond,
  type CutsceneTrack,
} from "../scenes/cutscene.ts";
import { editedCutscene } from "../scenes/cutsceneEdit.ts";
import { trackLabel } from "../scenes/cutsceneEvents.ts";
import { fadeAt } from "../scenes/cutsceneFades.ts";
import type { PointDrag } from "../scenes/cutsceneOverlay.ts";
import { cutAt, isCutChanged, type CutTime } from "../scenes/cutsceneTimes.ts";
import { bubbleAt, timeToRead } from "../scenes/cutsceneSubtitles.ts";
import type { SceneView } from "../scenes/useSceneView.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { chosenCamera } from "./cameraPoints.ts";
import {
  changeCut,
  changePoint,
  cutOf,
  movedPoint,
  moveTo,
  movementFor,
} from "./editTimes.ts";
import { timelineOf, type OpenCutscene } from "./loadCutscene.ts";
import {
  TimelineTracks,
  type EventDrag,
  type TimelineHandle,
} from "./TimelineTracks.tsx";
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
    { cutscene, bubbles, captions } = opened,
    { start, length, tracks } = cutscene,
    playback = useCutscenePlayback(script, opened),
    { playing, ready, silent, jump } = playback,
    tick = Math.floor(playback.time),
    { edits, groups, rows } = timelineOf(studio, script, opened),
    chosen = rows.get(tab.timelineRow ?? ""),
    [note, setNote] = useState<TimelineMark | null>(null),
    /** A cut that is dragged, or that the project does not have yet. */
    [moved, setMoved] = useState<{ cut: CutTime; time: number } | null>(null),
    picked = chosenCamera(cutscene, chosen, tab),
    /** A camera whose point is dragged, or that the project does not have yet. */
    [draft, setDraft] = useState<CutsceneTrack | null>(null);
  // Only what follows the cuts sees the move, so that the stage stays.
  const shown = moved
    ? {
        ...cutscene,
        cuts: cutscene.cuts.map((each) =>
          each.time === moved.cut.time ? { ...each, time: moved.time } : each,
        ),
      }
    : cutscene;
  const filmed = draft
    ? { ...cutscene, tracks: tracks.with(draft.index, draft) }
    : cutscene;
  // Close enough to tell one tick from the next.
  const mostZoom = Math.max(1, (length - start) / ticksPerSecond),
    zoom = Math.max(1, Math.min(tab.zoom, mostZoom));
  const through = view.isLocked,
    isLocked = studio.readOnly || !!studio.busy,
    /** One that stays, so that the 3D view is not drawn again for it. */
    [dragPoint] = useState<PointDrag>(() => ({
      grab: () => latestPoints.current.grab(),
      show: (to) => latestPoints.current.show(to),
      drop: (to) => latestPoints.current.drop(to),
    }));

  useEffect(() => () => view.showCutscene(null), []);
  useLayoutEffect(
    () =>
      view.showCutscene({
        id: script.id,
        edits,
        cutscene: filmed,
        time: tick,
        live: liveCamera(shown, tick),
        through,
        subtitles: bubbles,
        captions,
        chosen: chosen?.tracks ?? [],
        chosenSubtitle: chosen?.subtitle ?? null,
        chosenCamera: picked?.camera.index ?? null,
        chosenPoint: picked?.point ?? null,
        dragPoint: isLocked ? null : dragPoint,
      }),
    [
      ...[cutscene, edits, tick, through, bubbles, captions, chosen, moved],
      ...[draft, picked?.point, isLocked],
    ],
  );
  useEffect(() => setMoved(null), [opened]);
  useEffect(() => setDraft(null), [opened, chosen?.id, picked?.point, through]);
  async function dropCut(cut: CutTime, time: number) {
    if (time === cut.time) return setMoved(null);
    let isMoved = false;
    try {
      isMoved = await changeCut(studio, script, opened, cut, time);
    } finally {
      if (!isMoved) setMoved(null);
    }
  }
  const place = picked &&
    picked.point !== null && {
      track: picked.camera.index,
      point: picked.point,
    };
  const points: PointDrag = {
      grab: playback.pause,
      show(to) {
        if (!to || !place) return setDraft(null);
        const edit = movedPoint(studio, opened, place, to) ?? undefined;
        setDraft(
          editedCutscene(script, opened.stored, edit).tracks[place.track],
        );
      },
      drop(to) {
        if (!place) return;
        const [x, y, z] = picked.camera.points[place.point];
        if (to.join() === [x, y, z].join()) return setDraft(null);
        points.show(to);
        studio.run(async () => {
          let isMoved = false;
          try {
            isMoved = !!(await changePoint(studio, script, opened, place, to));
          } finally {
            if (!isMoved) setDraft(null);
          }
        });
      },
    },
    latestPoints = useRef(points);
  latestPoints.current = points;
  const draggedTo = useRef<number | null>(null);
  function showTime(time: number) {
    draggedTo.current = Math.max(start, Math.min(time, length));
    playback.pause();
    playback.seek(draggedTo.current);
  }
  const events: EventDrag = {
      range(what) {
        const { back, forth } = movementFor(studio, opened, what),
          { time } = what;
        return { time, min: time + back, max: time + forth };
      },
      follow: showTime,
      async drop(what, time) {
        let isMoved = false;
        await studio.run(async () => {
          isMoved = !!(await moveTo(studio, script, opened, what, time));
        });
        return isMoved;
      },
    },
    latestEvents = useRef(events),
    /** One that stays, so that the rows are not drawn again on each frame. */
    [dragEvent] = useState<EventDrag>(() => ({
      range: (what) => latestEvents.current.range(what),
      follow: (time) => latestEvents.current.follow(time),
      drop: (what, time) => latestEvents.current.drop(what, time),
    }));
  latestEvents.current = events;
  const latest = useRef({ jump, show });
  latest.current = { jump, show };
  /** Goes to where the subtitle of a row can be read. */
  function show(id: string | null) {
    const subtitle = rows.get(id ?? "")?.subtitle,
      time = subtitle ? timeToRead(subtitle, tick) : tick;
    if (time !== tick) jump(time);
  }
  useEffect(() => {
    const seek = (time: number) => latest.current.jump(time);
    studio.seekCutscene = seek;
    return () => {
      if (studio.seekCutscene === seek) studio.seekCutscene = null;
    };
  }, []);

  // These keep the rows from being drawn again on each frame.
  const goTo = useCallback((mark: TimelineMark) => {
      latest.current.jump(mark.time);
      setNote(mark);
    }, []),
    choose = useCallback((id: string | null, isThere = false) => {
      studio.set({ timelineRow: id, cameraPoint: null });
      if (!isThere) latest.current.show(id);
    }, []),
    timeline = useRef<TimelineHandle>(null),
    setZoom = (next: number) =>
      studio.set({ zoom: Math.max(1, Math.min(next, mostZoom)) });

  const list = shots(shown),
    shot = list.findLastIndex(({ from }) => from <= tick),
    camera = list[shot]?.track,
    fade = fadeAt(cutscene, tick),
    // Or a picture of one color could be taken for a mistake.
    shotName =
      `Shot ${shot + 1} of ${list.length} · ${trackLabel(tracks[camera], camera)}` +
      (fade?.opacity === 1 ? ` · faded to ${fade.name}` : "");
  const { timeline: height } = studio.layout,
    { times } = opened;
  return (
    <section
      className={"cutscene-timeline" + (height ? " sized" : "")}
      aria-label="Cutscene"
      style={height ? { flexBasis: height } : undefined}
    >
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
        <small className="cutscene-shot" title={shotName}>
          {shotName}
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
        cutOf={({ track, from }) =>
          isLocked
            ? undefined
            : moved?.time === from
              ? moved.cut
              : cutOf(opened.times, { track, from })
        }
        isLengthEdited={times.length !== times.originalLength}
        hasRemovedCuts={times.removed.length > 0}
        isCutEdited={({ from }) => {
          const cut = cutAt(times, from);
          return (
            !!cut && (cut.time === from || from === start) && isCutChanged(cut)
          );
        }}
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
        dragCut={{
          range: (cut) => cut,
          show(cut, time) {
            setMoved(time === null ? null : { cut, time });
            showTime(time ?? cut.time);
          },
          drop: (cut, time) => studio.run(() => dropCut(cut, time)),
        }}
        dragEvent={isLocked ? null : dragEvent}
        draggedTo={draggedTo}
      />
      {/* Through the camera, the picture has the game's own text. */}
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
          {captions.map((caption, index) => {
            const shown = captionPageAt(caption, tick),
              words = shown && displayText(caption.pages[shown.page]);
            return words && <span key={`caption ${index}`}>{words}</span>;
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
