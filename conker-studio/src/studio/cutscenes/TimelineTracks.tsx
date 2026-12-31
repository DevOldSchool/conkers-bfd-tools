import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Icon } from "../../components/Icon/Icon.tsx";
import {
  clock,
  ticksPerSecond,
  type Cutscene,
  type shots,
} from "../scenes/cutscene.ts";
import { trackLabel } from "../scenes/cutsceneEvents.ts";
import type { CutTime } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import {
  rulerStep,
  type TimelineGroup,
  type TimelineMark,
  type TimelineRow,
} from "./timelineRows.ts";

/** Space before the first tick and after the last, for the slider's handle. */
const PADDING = 10;
/** Where the time comes back into view, as a part of what is visible. */
const LEAD = 0.1;
/** What the time on the ruler takes, in pixels. */
const LABEL = 40;
const none: string[] = [];

type Shots = ReturnType<typeof shots>;
type Place = (time: number) => string;
export interface TimelineHandle {
  /** Zooms around the current time, or the middle if that is out of view. */
  zoomTo: (zoom: number) => void;
}

/** A timeline that zooms and scrolls, with a row for each thing on it. */
export function TimelineTracks({
  ref,
  cutscene,
  groups,
  shots,
  shot,
  cutOf,
  chosen,
  tick,
  playing,
  zoom,
  setZoom,
  choose,
  goTo,
  jump,
  scrub,
  grab,
  dragCut,
  dropCut,
}: {
  ref: Ref<TimelineHandle>;
  cutscene: Cutscene;
  groups: TimelineGroup[];
  shots: Shots;
  shot: number;
  /** The cut that a shot starts with, if it can move. */
  cutOf: (shot: Shots[number]) => CutTime | undefined;
  /** The ID of a row. */
  chosen: string | null;
  tick: number;
  playing: boolean;
  zoom: number;
  setZoom: (zoom: number) => void;
  choose: (id: string | null) => void;
  goTo: (mark: TimelineMark) => void;
  jump: (time: number) => void;
  scrub: (time: number) => void;
  /** The slider was taken hold of. */
  grab: () => void;
  /** Shows a cut at another time. Null shows it where it was. */
  dragCut: (cut: CutTime, time: number | null) => void;
  dropCut: (cut: CutTime, time: number) => void;
}) {
  const studio = useStudio(),
    { start, length, tracks } = cutscene,
    scroller = useRef<HTMLDivElement>(null),
    corner = useRef<HTMLDivElement>(null),
    /** What stays in place while the zoom changes. */
    anchor = useRef<{ share: number; x: number } | null>(null),
    shownAt = useRef(tick),
    isPlaying = useRef(playing),
    [width, setWidth] = useState(0),
    latest = useRef({ zoom, zoomTo });
  latest.current = { zoom, zoomTo };
  isPlaying.current = playing;
  const place = useCallback(
    (time: number) => (100 * (time - start)) / (length - start) + "%",
    [start, length],
  );
  /** Where the lanes are in the part that scrolls, in pixels. */
  function lanes() {
    const box = scroller.current!,
      left = corner.current!.offsetWidth,
      width = box.firstElementChild!.clientWidth - left - 2 * PADDING;
    return {
      box,
      left,
      width,
      /** Where a time is in what is visible. */
      x: (time: number) =>
        left +
        PADDING +
        (width * (time - start)) / (length - start) -
        box.scrollLeft,
    };
  }
  function zoomTo(next: number, at?: number) {
    const { box, left, width, x } = lanes(),
      now = x(tick),
      from =
        at ??
        (now >= left && now <= box.clientWidth
          ? now
          : (left + box.clientWidth) / 2);
    anchor.current = {
      share: (box.scrollLeft + from - left - PADDING) / width,
      x: from,
    };
    setZoom(next);
  }

  useImperativeHandle(ref, () => ({
    zoomTo: (next) => latest.current.zoomTo(next),
  }));

  useLayoutEffect(() => {
    const { box, left, width } = lanes();
    setWidth(width);
    if (!anchor.current) return;
    const { share, x } = anchor.current;
    anchor.current = null;
    box.scrollLeft = share * width + left + PADDING - x;
  }, [zoom]);
  useEffect(() => {
    const box = scroller.current!,
      sizes = new ResizeObserver(() => setWidth(lanes().width));
    sizes.observe(box);
    // React listens passively, so the page would zoom or scroll too.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      latest.current.zoomTo(
        latest.current.zoom * Math.exp(-event.deltaY * 0.01),
        event.clientX - box.getBoundingClientRect().left,
      );
    };
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      sizes.disconnect();
      box.removeEventListener("wheel", wheel);
    };
  }, []);
  // The time stays in view, unless someone scrolled away while it plays.
  useLayoutEffect(() => {
    const view = lanes(),
      { box, left } = view,
      isVisible = (time: number) =>
        view.x(time) >= left && view.x(time) <= box.clientWidth;
    if (!isVisible(tick) && (!playing || isVisible(shownAt.current)))
      box.scrollLeft += view.x(tick) - left - LEAD * (box.clientWidth - left);
    shownAt.current = tick;
  }, [tick]);

  const step = rulerStep(length - start, width);
  return (
    <div className="timeline-tracks" ref={scroller}>
      <div
        className="timeline-content"
        style={{ "--zoom": zoom } as CSSProperties}
      >
        <div className="timeline-head">
          <div className="timeline-row">
            <div className="timeline-name" ref={corner}>
              <small>Time</small>
            </div>
            <div className="timeline-lane timeline-ruler">
              <Ruler
                start={start}
                length={length}
                step={step}
                width={width}
                place={place}
              />
              <input
                type="range"
                aria-label="Cutscene time"
                aria-valuetext={clock(tick)}
                min={start}
                max={length}
                value={tick}
                onPointerDown={grab}
                onChange={(event) => scrub(+event.target.value)}
              />
            </div>
          </div>
          <div className="timeline-row">
            <div className="timeline-name">
              <small>Shots</small>
            </div>
            <div className="timeline-lane" role="group" aria-label="Shots">
              {shots.map(({ track, from, to }, index) => (
                <button
                  key={from}
                  type="button"
                  className="timeline-shot"
                  // Previous shot and Next shot reach these from the keyboard.
                  tabIndex={-1}
                  aria-current={index === shot}
                  aria-label={`Shot ${index + 1}`}
                  title={`Shot ${index + 1} · ${trackLabel(tracks[track], track)} · ${clock(from)}`}
                  style={{
                    left: place(from),
                    width: `calc(${place(to)} - ${place(from)})`,
                  }}
                  onClick={() => jump(from)}
                >
                  <span>{index + 1}</span>
                </button>
              ))}
              {shots.map((each, index) => {
                const cut = cutOf(each);
                return (
                  cut && (
                    <CutHandle
                      key={index}
                      cut={cut}
                      at={each.from}
                      place={place}
                      timeAt={(share) => start + share * (length - start)}
                      jump={jump}
                      drag={dragCut}
                      drop={dropCut}
                    />
                  )
                );
              })}
            </div>
          </div>
        </div>
        <Groups
          groups={groups}
          closed={studio.tab.closedGroups ?? none}
          chosen={chosen}
          place={place}
          choose={choose}
          goTo={goTo}
          now={shownAt}
          isPlaying={isPlaying}
        />
        <div className="timeline-playhead" aria-hidden="true">
          <div style={{ left: place(tick) }} />
        </div>
      </div>
    </div>
  );
}

/** Pixels that the pointer moves before a cut follows it. */
const DRAG_START = 3;
/**
 * Takes a cut to another time. The side panel has a field for each cut, which
 * the keyboard reaches.
 */
function CutHandle({
  cut,
  at,
  place,
  timeAt,
  jump,
  drag,
  drop,
}: {
  cut: CutTime;
  at: number;
  place: Place;
  /** The time at a part of the lane, from 0 to 1. */
  timeAt: (share: number) => number;
  /** Goes to the cut, when it is only clicked. */
  jump: (time: number) => void;
  drag: (cut: CutTime, time: number | null) => void;
  drop: (cut: CutTime, time: number) => void;
}) {
  const held = useRef<{ x: number; time: number; isMoved: boolean } | null>(
    null,
  );
  function cancel() {
    if (!held.current) return;
    held.current = null;
    drag(cut, null);
  }
  // It goes when the project is busy, also in the middle of a drag.
  const latest = useRef(cancel);
  latest.current = cancel;
  useEffect(() => () => latest.current(), []);
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !held.current) return;
      event.stopPropagation();
      cancel();
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  });
  return (
    <span
      className="timeline-cut"
      aria-hidden="true"
      title={`Drag to move this cut · ${clock(at)}`}
      style={{ left: place(at) }}
      onPointerDown={(event) => {
        if (event.button) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current = {
          x: event.clientX,
          time: cut.time,
          isMoved: false,
        };
      }}
      onPointerMove={({ clientX, currentTarget }) => {
        if (!held.current) return;
        // A click can slip a little.
        if (Math.abs(clientX - held.current.x) >= DRAG_START)
          held.current.isMoved = true;
        if (!held.current.isMoved) return;
        const { left, width } =
            currentTarget.parentElement!.getBoundingClientRect(),
          time = Math.round(
            timeAt((clientX - left) / width) -
              timeAt((held.current.x - left) / width) +
              cut.time,
          ),
          next = Math.max(cut.min, Math.min(time, cut.max));
        if (next === held.current.time) return;
        held.current.time = next;
        drag(cut, next);
      }}
      onPointerUp={() => {
        const drag = held.current;
        held.current = null;
        if (drag?.isMoved) drop(cut, drag.time);
        else if (drag) jump(at);
      }}
      onPointerCancel={cancel}
    />
  );
}

const Ruler = memo(function Ruler({
  start,
  length,
  step,
  width,
  place,
}: {
  start: number;
  length: number;
  step: number;
  /** Pixels from start to end. */
  width: number;
  place: Place;
}) {
  const first = Math.ceil(start / step) * step,
    count = Math.floor((length - first) / step) + 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const time = first + i * step,
      room = ((length - time) * width) / (length - start) + PADDING;
    return (
      <span
        key={time}
        className="timeline-tick"
        aria-hidden="true"
        style={{ left: place(time) }}
      >
        {room >= LABEL && clock(time)}
      </span>
    );
  });
});

/**
 * Brings a row into view below the time and the shots. The browser's own way
 * would scroll the workspace too, and the picture out of a small window.
 */
function scrollToRow(row: Element) {
  const box = row.closest(".timeline-tracks")!,
    workspace = row.closest(".workspace-content")!,
    head = box.querySelector(".timeline-head")!.getBoundingClientRect(),
    { top, bottom, height } = row.getBoundingClientRect(),
    last = box.getBoundingClientRect().top + box.clientHeight,
    // A small window can cut off the end of the timeline.
    visible = workspace.getBoundingClientRect().bottom,
    end = visible - head.bottom < height ? last : Math.min(last, visible);
  if (top < head.bottom) box.scrollTop -= head.bottom - top;
  else if (bottom > end) {
    box.scrollTop += bottom - end;
    // The last rows cannot go further up in their list.
    workspace.scrollTop += Math.max(
      0,
      row.getBoundingClientRect().bottom - end,
    );
  }
}

/** The rows under their titles. The arrow keys go from one to the next. */
const Groups = memo(function Groups({
  groups,
  closed,
  chosen,
  place,
  choose,
  goTo,
  now,
  isPlaying,
}: {
  groups: TimelineGroup[];
  /** The titles of those that do not show their rows. */
  closed: string[];
  chosen: string | null;
  place: Place;
  choose: (id: string | null) => void;
  goTo: (mark: TimelineMark) => void;
  now: { current: number };
  isPlaying: { current: boolean };
}) {
  const studio = useStudio(),
    list = useRef<HTMLDivElement>(null),
    /** Whether the chosen row still has to come into view. */
    isUnseen = useRef(false),
    /** The mark that the left arrow key went to. */
    wentTo = useRef<{ row: string; time: number } | null>(null),
    [focused, setFocused] = useState<string | null>(null);
  const names = groups.flatMap(({ title, rows }) => [
      "group:" + title,
      ...(closed.includes(title) ? [] : rows.map(({ id }) => id)),
    ]),
    // One of them is in the tab order, and the arrow keys reach the rest.
    current = [focused, chosen, names[0]].find(
      (id) => id && names.includes(id),
    );
  const close = (title: string, isClosed: boolean) =>
    studio.set({
      closedGroups: isClosed
        ? [...closed, title]
        : closed.filter((each) => each !== title),
    });

  useEffect(() => {
    isUnseen.current = !!chosen;
    if (!chosen) return;
    const group = groups.find(({ rows }) =>
      rows.some(({ id }) => id === chosen),
    );
    if (group && closed.includes(group.title)) close(group.title, false);
    setFocused(chosen);
  }, [chosen]);
  useEffect(() => {
    const row = list.current?.querySelector('[aria-pressed="true"]');
    if (!row || !isUnseen.current) return;
    isUnseen.current = false;
    scrollToRow(row);
    // A row whose group was closed is there a moment later.
  }, [chosen, !!chosen && names.includes(chosen)]);

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (event.altKey || event.ctrlKey || event.metaKey || !current) return;
    if (key === "Escape" && chosen) {
      event.stopPropagation();
      return choose(null);
    }
    const at = names.indexOf(current),
      next = {
        ArrowDown: names[at + 1],
        ArrowUp: names[at - 1],
        Home: names[0],
        End: names.at(-1),
      }[key];
    if (next) {
      event.preventDefault();
      setFocused(next);
      list.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.focus();
      return;
    }
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    event.preventDefault();
    // Playback has passed the last mark by the next press.
    const went = wentTo.current,
      since = went?.row === current ? now.current - went.time : -1,
      isRecent = isPlaying.current && since >= 0 && since < ticksPerSecond,
      before = isRecent ? went!.time : now.current;
    const marks =
        groups.flatMap(({ rows }) => rows).find(({ id }) => id === current)
          ?.marks ?? [],
      mark =
        key === "ArrowLeft"
          ? marks.findLast(({ time }) => time < before)
          : marks.find(({ time }) => time > now.current);
    if (!mark) return;
    wentTo.current =
      key === "ArrowLeft" ? { row: current, time: mark.time } : null;
    goTo(mark);
  }
  return (
    <div
      ref={list}
      role="group"
      aria-label="Timeline rows"
      onKeyDown={keyDown}
      onFocus={({ target }) => {
        // A mark that is clicked belongs to a row too.
        const name = target
          .closest(".timeline-row")
          ?.querySelector<HTMLElement>("[data-row]");
        if (name) setFocused(name.dataset.row!);
      }}
    >
      {groups.map(({ title, rows }) => {
        const isClosed = closed.includes(title),
          id = "group:" + title;
        return (
          <div key={title} role="group" aria-label={title}>
            <div className="timeline-row timeline-group">
              <button
                type="button"
                className="timeline-name"
                data-row={id}
                tabIndex={id === current ? 0 : -1}
                aria-expanded={!isClosed}
                onClick={() => close(title, !isClosed)}
              >
                <Icon name="ChevronDown" />
                <span>
                  {title} · {rows.length}
                </span>
              </button>
            </div>
            {!isClosed &&
              rows.map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  isChosen={row.id === chosen}
                  isCurrent={row.id === current}
                  place={place}
                  choose={choose}
                  goTo={goTo}
                />
              ))}
          </div>
        );
      })}
    </div>
  );
});

const Row = memo(function Row({
  row: { id, name, detail, bars, marks },
  isChosen,
  isCurrent,
  place,
  choose,
  goTo,
}: {
  row: TimelineRow;
  isChosen: boolean;
  isCurrent: boolean;
  place: Place;
  choose: (id: string | null) => void;
  goTo: (mark: TimelineMark) => void;
}) {
  return (
    <div className={"timeline-row" + (isChosen ? " chosen" : "")}>
      <button
        type="button"
        className="timeline-name"
        data-row={id}
        tabIndex={isCurrent ? 0 : -1}
        aria-pressed={isChosen}
        title={[
          detail ? `${name} · ${detail}` : name,
          "Left and right arrows go to its keys and events",
        ].join("\n")}
        onClick={() => choose(isChosen ? null : id)}
      >
        <span>{name}</span>
        {detail && <small>{detail}</small>}
      </button>
      <div className="timeline-lane" onClick={() => choose(id)}>
        {bars.map(({ from, to, text }, index) => (
          <span
            key={index}
            className="timeline-bar"
            title={text}
            style={{
              left: place(from),
              width: `calc(${place(to)} - ${place(from)})`,
            }}
          />
        ))}
        {marks.map((mark) => (
          <button
            key={mark.time}
            type="button"
            tabIndex={-1}
            className={
              "timeline-mark" +
              (mark.isKey ? " key" : "") +
              (mark.isMissing ? " missing" : "")
            }
            aria-label={`${clock(mark.time)}, ${mark.text}`}
            title={`${clock(mark.time)} · ${mark.text}`}
            style={{ left: place(mark.time) }}
            onClick={(event) => {
              event.stopPropagation();
              choose(id);
              goTo(mark);
            }}
          />
        ))}
      </div>
    </div>
  );
});
