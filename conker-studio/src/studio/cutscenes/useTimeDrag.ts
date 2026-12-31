import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

/** Pixels that the pointer moves before anything follows it. */
const DRAG_START = 3;

export interface TimeDrag<T> {
  /** Its time and those it can move to, as they are when the drag starts. */
  range: (what: T) => { time: number; min: number; max: number };
  /** Shows it at another time. Null shows it where it was. */
  show: (what: T, time: number | null) => void;
  drop: (what: T, time: number) => void;
}

/**
 * Takes things on a lane of the timeline to another time. A press that does not
 * move is still a click. The side panel has a field for each time, which the
 * keyboard reaches.
 */
export function useTimeDrag<T>(
  /** The time at a part of the lane, from 0 to 1. */
  timeAt: (share: number) => number,
  drag: TimeDrag<T>,
  /** Another one ends the drag, because what is held can be out of date. */
  source: unknown,
) {
  const held = useRef<
      | ({
          what: T;
          x: number;
          now: number;
          isMoved: boolean;
        } & ReturnType<TimeDrag<T>["range"]>)
      | null
    >(null),
    isClick = useRef(true),
    latest = useRef(drag);
  latest.current = drag;
  function cancel() {
    const last = held.current;
    release();
    if (last?.isMoved) latest.current.show(last.what, null);
  }
  const key = useRef((event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    cancel();
  });
  function release() {
    held.current = null;
    removeEventListener("keydown", key.current, true);
  }
  // The press itself can start an edit, by taking the focus from a field.
  useEffect(() => cancel, [source]);

  const hold = (what: T) => ({
    onPointerDown(event: PointerEvent<HTMLElement>) {
      isClick.current = true;
      if (event.button) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const range = latest.current.range(what);
      held.current = {
        ...range,
        what,
        x: event.clientX,
        now: range.time,
        isMoved: false,
      };
      addEventListener("keydown", key.current, true);
    },
    onPointerMove({
      buttons,
      clientX,
      currentTarget,
    }: PointerEvent<HTMLElement>) {
      const last = held.current;
      if (!last) return;
      // It was let go of somewhere that this did not hear about.
      if (!buttons) return cancel();
      // A click can slip a little.
      if (Math.abs(clientX - last.x) >= DRAG_START) last.isMoved = true;
      if (!last.isMoved) return;
      isClick.current = false;
      const { width } = currentTarget
          .closest(".timeline-lane")!
          .getBoundingClientRect(),
        time = Math.round(
          last.time + timeAt((clientX - last.x) / width) - timeAt(0),
        ),
        next = Math.max(last.min, Math.min(time, last.max));
      if (next === last.now) return;
      last.now = next;
      latest.current.show(last.what, next);
    },
    onPointerUp() {
      const last = held.current;
      release();
      if (last?.isMoved) latest.current.drop(last.what, last.now);
    },
    onPointerCancel: cancel,
  });
  /** For the click at the end of a drag, also when nothing can move by then. */
  function skipClick(event: MouseEvent) {
    if (!isClick.current) event.stopPropagation();
    isClick.current = true;
  }
  return { hold, skipClick };
}
