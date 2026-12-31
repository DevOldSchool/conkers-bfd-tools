import { useMemo, useRef } from "react";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import { pagesOutside, readFont } from "../scenes/bubbleBox.ts";
import { eventKind } from "../scenes/cutscene.ts";
import {
  readBubbles,
  subtitleAction,
  timeToRead,
  type Bubble,
  type BubbleShape,
} from "../scenes/cutsceneSubtitles.ts";
import type { EventGroup } from "../scenes/cutsceneTimes.ts";
import { pageProblem, readText, writeText } from "../scenes/subtitleText.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { changeText } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { MovableTime } from "./MovableTime.tsx";
import { PageField } from "./PageField.tsx";

const shapes: Record<BubbleShape, string> = {
  speech: "Speech",
  thought: "Thought",
  shout: "Shout",
};

/** The words of a subtitle, and when its pages come and go. */
export function SubtitleEditor({
  script,
  opened,
  bubble,
  group,
}: {
  script: Asset;
  opened: OpenCutscene;
  bubble: Bubble;
  group: EventGroup;
}) {
  const studio = useStudio(),
    { cutscene, texts, stored } = opened,
    [first, ...others] = group.events,
    index = first.record[2],
    text = readText(texts[index]),
    original = readText(stored.texts[index]),
    font = useMemo(() => readFont(studio.catalog.list), [studio.catalog]),
    outside = useMemo(() => pagesOutside(font, bubble), [font, bubble]),
    uses = cutscene.events.filter(
      ({ kind, value, arguments: [action] }) =>
        kind === eventKind.subtitle &&
        action === subtitleAction.open &&
        value === index,
    ).length;
  const isLocked = studio.busy || studio.readOnly,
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
    <div>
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
              original={original.pages[i]}
              problem={(value) => pageProblem(value, i)}
              onFocus={() => show(i)}
              onCommit={(value) => change({ pages: text.pages.with(i, value) })}
            />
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
