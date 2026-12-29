import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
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

const views = ["Camera", "Outside"] as const;
/** A window that was in the background must not jump ahead. */
const LONGEST_STEP = 100;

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

  useEffect(() => () => show(null), []);
  useLayoutEffect(() => {
    if (cutscene)
      show({
        cutscene,
        time: tick,
        live: liveCamera(cutscene, tick),
        through: view === "Camera",
      });
  }, [cutscene, tick, view]);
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
        if (tab.cutsceneTime! < cutscene.length)
          frame = requestAnimationFrame(step);
        else setPlaying(false);
      });
    return () => cancelAnimationFrame(frame);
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
            seek(list.findLast(({ from }) => from < before)?.from ?? start);
          }}
        />
        <Button
          icon={playing ? "Pause" : "Play"}
          primary
          onClick={() => {
            if (!playing && time >= length) seek(start);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </Button>
        <Button
          icon="SkipForward"
          aria-label="Next shot"
          title="Next shot"
          onClick={() => seek(list[shot + 1]?.from ?? length)}
        />
        <span className="cutscene-clock">
          {clock(tick)} / {clock(length)}
        </span>
        <small>
          Shot {shot + 1} of {list.length} ·{" "}
          {trackLabel(cutscene.tracks[list[shot]?.track], list[shot]?.track)}
        </small>
        <span className="flexible-spacer" />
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
              onClick={() => seek(from)}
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
          onPointerDown={() => setPlaying(false)}
          onChange={(event) => {
            setPlaying(false);
            seek(+event.target.value);
          }}
        />
      </div>
      <details>
        <summary>
          {cutsceneName(script) || script.label} · {notShown.length} events not
          shown
        </summary>
        <p>
          Studio plays the cameras, characters and objects, without sound.
          Characters that the cutscene does not move are hidden, as in the game.
          Faces do not move yet, and items such as gloves are missing.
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
                seek(Math.max(start, Math.min(event.time, length)))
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
