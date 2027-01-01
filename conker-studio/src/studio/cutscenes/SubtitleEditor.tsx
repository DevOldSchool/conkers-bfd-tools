import { useMemo, useRef } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import { displayText } from "../audio/dialogue.ts";
import { pagesOutside, readFont } from "../scenes/bubbleBox.ts";
import { clock, eventKind, toSeconds } from "../scenes/cutscene.ts";
import {
  readBubbles,
  subtitleAction,
  timeToRead,
  type Bubble,
  type BubbleShape,
} from "../scenes/cutsceneSubtitles.ts";
import type { EventGroup, EventTime } from "../scenes/cutsceneTimes.ts";
import { subtitlePages, type SubtitlePages } from "../scenes/subtitlePages.ts";
import {
  pageProblem,
  readPage,
  readText,
  writeText,
} from "../scenes/subtitleText.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  changeText,
  newPage,
  putPageBack,
  takePage,
  takePart,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { MovableTime } from "./MovableTime.tsx";
import { PageField } from "./PageField.tsx";
import { SubtitlePlace } from "./SubtitlePlace.tsx";
import { useCutsceneTime } from "./useCutsceneTime.ts";

const shapes: Record<BubbleShape, string> = {
  speech: "Speech",
  thought: "Thought",
  shout: "Shout",
};

/** The words and place of a subtitle, and when its pages come and go. */
export function SubtitleEditor({
  script,
  opened,
  bubble,
  group,
  onRemoved,
}: {
  script: Asset;
  opened: OpenCutscene;
  bubble: Bubble;
  group: EventGroup;
  onRemoved: () => void;
}) {
  const studio = useStudio(),
    { cutscene, texts, stored } = opened,
    [first, ...others] = group.events,
    index = first.record[2],
    text = readText(texts[index]),
    ownPages = subtitlePages(stored, opened.edit, first),
    { originals, problem: fixed } = ownPages,
    font = useMemo(() => readFont(studio.catalog.list), [studio.catalog]),
    outside = useMemo(() => pagesOutside(font, bubble), [font, bubble]),
    uses = cutscene.events.filter(
      ({ kind, value, arguments: [action] }) =>
        kind === eventKind.subtitle &&
        action === subtitleAction.open &&
        value === index,
    ).length;
  const isLocked = studio.busy || studio.readOnly,
    pagesTitle = useRef<HTMLHeadingElement>(null),
    shapeField = useRef<HTMLSelectElement>(null);
  useRestoredFocus(shapeField, isLocked);
  const change = (next: Partial<typeof text>) =>
    changeText(studio, script, opened, index, writeText({ ...text, ...next }));

  /** Its words are not changed out of sight. */
  function show(page: number) {
    const now = Math.floor(studio.tab.cutsceneTime ?? cutscene.start),
      time = timeToRead(bubble, now, page);
    if (time !== now) studio.seekCutscene?.(time);
  }

  /** What each event after the first does, in the order they come. */
  const isTurn = ({ record }: (typeof others)[number]) =>
      record[3] !== subtitleAction.close,
    turns = others.filter(isTurn).slice(0, text.pages.length - 1),
    ends = others.filter((event) => !turns.includes(event)),
    unseen = text.pages.flatMap((_, page) =>
      page > bubble.turns.length ? [page + 1] : [],
    );
  return (
    <div className="subtitle-editor">
      <PropertyRow label="Shape">
        <select
          ref={shapeField}
          aria-label="Shape of the bubble"
          value={text.shape}
          disabled={isLocked}
          onChange={(event) => {
            const shape = event.target.value as BubbleShape;
            studio.run(() => change({ shape }));
          }}
        >
          {Object.entries(shapes).map(([shape, name]) => (
            <option key={shape} value={shape}>
              {name}
            </option>
          ))}
        </select>
      </PropertyRow>
      {others.length > 0 && (
        <MovableTime
          script={script}
          opened={opened}
          moving={group}
          label="Whole subtitle"
        />
      )}
      <h4 ref={pagesTitle} tabIndex={-1}>
        Pages · {text.pages.length}
      </h4>
      {text.pages.map((page, i) => {
        const event = i ? turns[i - 1] : first,
          name = `Page ${i + 1}`;
        return (
          <div key={i} role="group" aria-label={name}>
            {event ? (
              <MovableTime
                script={script}
                opened={opened}
                moving={others.length ? event : group}
                label={name}
              />
            ) : (
              <span>{name}</span>
            )}
            <PageField
              label={`Text of page ${i + 1}`}
              value={page}
              original={originalOf(originals[i])}
              problem={(value) => pageProblem(value, i)}
              onFocus={() => show(i)}
              onCommit={(value) => change({ pages: text.pages.with(i, value) })}
            />
            {text.pages.length > 1 && !fixed && (
              <Button
                icon="Trash2"
                aria-label={`Remove page ${i + 1}`}
                title={
                  i
                    ? "The page before it stays until the next one"
                    : "The next page opens the subtitle"
                }
                disabled={isLocked}
                onClick={() => {
                  pagesTitle.current?.focus({ preventScroll: true });
                  return takePage(studio, script, opened, first, i);
                }}
              >
                Remove page
              </Button>
            )}
          </div>
        );
      })}
      {ends.map((event, i) => (
        <MovableTime
          key={i}
          script={script}
          opened={opened}
          moving={event}
          label="Closes"
        />
      ))}
      <PageTools
        script={script}
        opened={opened}
        first={first}
        pages={ownPages}
        focusTitle={() => pagesTitle.current?.focus({ preventScroll: true })}
      />
      <SubtitlePlace
        script={script}
        opened={opened}
        bubble={bubble}
        first={first}
      />
      <Button
        icon="Trash2"
        disabled={isLocked}
        title={
          group.isNew
            ? "Undo brings it back"
            : "You can put it back below, with its original words"
        }
        onClick={async () => {
          if (await takePart(studio, script, opened, first)) onRemoved();
        }}
      >
        Remove subtitle
      </Button>
      <Notes
        isHeldOpen={isHeldOpen(opened, bubble)}
        unseen={unseen}
        outside={[...outside].map((page) => page + 1)}
        uses={uses}
      />
      <details>
        <summary>Colors and signs</summary>
        <p>
          {"{red}"}, {"{green}"}, {"{blue}"} and {"{yellow}"} color the rest of
          a line, or the part before {"{plain}"}. {"{pulse}"} makes it fade in
          and out. {"{B}"} and {"{L}"} are buttons, and {"{@}"}, {"{#}"},{" "}
          {"{!}"} and {"{%}"} are the moving signs of a swear word. The game has
          no small letters and does not break lines, so start each one yourself.
        </p>
      </details>
    </div>
  );
}

const originalOf = (page: string | null | undefined) =>
  page == null ? null : readPage(page);

/** Adds a page at the time of the picture, and puts back those that are gone. */
function PageTools({
  script,
  opened,
  first,
  pages: { room, removed, problem },
  focusTitle,
}: {
  script: Asset;
  opened: OpenCutscene;
  first: EventTime;
  pages: SubtitlePages;
  /** For a button that goes away. */
  focusTitle: () => void;
}) {
  const studio = useStudio(),
    now = useCutsceneTime(opened.cutscene),
    isLocked = studio.busy || studio.readOnly,
    hasRoom = room.some(([min, max]) => now >= min && now <= max);
  if (problem) return <small>{problem}.</small>;
  return (
    <>
      <Button
        icon="Plus"
        disabled={isLocked || !hasRoom}
        title={
          hasRoom
            ? "The page before it turns to it then"
            : room.length
              ? `Go to ${room.map(([min, max]) => `${clock(min)} to ${clock(max)}`).join(" or ")}, so that each page can be read`
              : "There is no time for another page. Close the subtitle later first"
        }
        onPointerDownCapture={() => studio.stopAudio?.()}
        onFocus={() => studio.stopAudio?.()}
        onClick={() => {
          // There is a page now, so the button turns off.
          focusTitle();
          return newPage(studio, script, opened, first, now);
        }}
      >
        New page at {clock(now)}
      </Button>
      {!hasRoom && room.length > 0 && (
        <small>
          A new page can start from{" "}
          {room
            .map(([min, max]) => `${toSeconds(min)} to ${toSeconds(max)}`)
            .join(" or ")}{" "}
          s.
        </small>
      )}
      {removed.length > 0 && (
        <section aria-label="Removed pages">
          <small>Removed pages</small>
          {removed.map(({ page, text, problem }) => (
            <PropertyRow key={page} label={displayText(text) || "Empty"}>
              <Button
                icon="RotateCcw"
                aria-label={`Put back the original page ${page + 1}`}
                title={problem ?? "Put this page back"}
                disabled={isLocked || !!problem}
                onClick={() => {
                  focusTitle();
                  return putPageBack(studio, script, opened, first, page);
                }}
              />
            </PropertyRow>
          ))}
        </section>
      )}
    </>
  );
}

/** Whether a subtitle that closed before this one keeps it from closing. */
function isHeldOpen({ cutscene, texts }: OpenCutscene, bubble: Bubble) {
  if (bubble.closes !== null || bubble.until < cutscene.length) return false;
  const alone = readBubbles(
    {
      ...cutscene,
      events: cutscene.events.filter(
        ({ track }) => track === bubble.track.index,
      ),
    },
    texts,
  ).find(({ position }) => position === bubble.position);
  return !!alone && alone.until < bubble.until;
}

function Notes({
  isHeldOpen,
  unseen,
  outside,
  uses,
}: {
  isHeldOpen: boolean;
  /** Numbers of pages, as is the next one. */
  unseen: number[];
  outside: number[];
  /** How often the cutscene shows this text. */
  uses: number;
}) {
  const pages = (list: number[]) =>
    (list.length === 1 ? "Page " : "Pages ") + list.join(", ");
  const notes = [
    unseen.length > 0 && `${pages(unseen)} will not show with these times.`,
    outside.length > 0 &&
      `${pages(outside)} ${outside.length === 1 ? "does" : "do"} not fit in the picture.`,
    isHeldOpen &&
      "It stays until the end, because another subtitle closes before it. The game then loses track of this one.",
    uses > 1 &&
      `The cutscene shows this text ${uses} times. All of them change.`,
  ].filter((note) => typeof note === "string");
  return (
    <div role="status">
      {notes.map((note) => (
        <p key={note} className="warning-message">
          {note}
        </p>
      ))}
    </div>
  );
}
