import { useRef } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { clock } from "../scenes/cutscene.ts";
import type { Bubble } from "../scenes/cutsceneSubtitles.ts";
import type { EventTime } from "../scenes/cutsceneTimes.ts";
import { placeRange, subtitlePlace } from "../scenes/subtitlePages.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { changePlace } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { useCutsceneTime } from "./useCutsceneTime.ts";

const fields = [
  {
    name: "across",
    label: "Across",
    hint: "Where it points, from the left edge to the right",
  },
  { name: "up", label: "Up", hint: "Where it points, from the bottom up" },
  {
    name: "lean",
    label: "Lean",
    hint: "At 50 the box is straight above, lower is to its right and higher to its left",
  },
] as const;
const { min, max } = placeRange;

/** Where the bubble of a subtitle points, in percent of the picture. */
export function SubtitlePlace({
  script,
  opened,
  bubble,
  first,
}: {
  script: Asset;
  opened: OpenCutscene;
  bubble: Bubble;
  /** What opens it. */
  first: EventTime;
}) {
  const studio = useStudio(),
    group = useRef<HTMLDivElement>(null),
    now = useCutsceneTime(opened.cutscene),
    time = Math.max(bubble.from, Math.min(now, bubble.closes ?? bubble.until)),
    {
      now: place,
      original,
      problem,
    } = subtitlePlace(opened.stored, opened.edit, first, time),
    isMoved = original?.some((value, i) => value !== place[i]),
    isLocked = studio.busy || studio.readOnly || !!problem;
  return (
    <div
      ref={group}
      className="subtitle-place"
      role="group"
      aria-label="Place of the bubble in percent"
      tabIndex={-1}
      onFocusCapture={({ target }) => {
        // The numbers follow the picture, so it has to stand still.
        if (target instanceof HTMLInputElement) studio.stopAudio?.();
      }}
    >
      <h4>
        Place at {clock(time)}{" "}
        {isMoved && (
          <Button
            icon="RotateCcw"
            aria-label="Place of the bubble: back to the original"
            title={`Back to the original ${original!.join(", ")}`}
            disabled={isLocked}
            onClick={() => {
              // The button goes away.
              group.current?.focus({ preventScroll: true });
              return changePlace(studio, script, opened, first, time, null);
            }}
          />
        )}
      </h4>
      {fields.map(({ name, label, hint }, i) => (
        <PropertyRow key={name} label={<span title={hint}>{label}</span>}>
          <NumberField
            label={`${label} in percent`}
            value={place[i]}
            step={1}
            disabled={isLocked}
            problem={(value) =>
              value >= min && value <= max
                ? null
                : `Enter ${min} to ${max} percent.`
            }
            onCommit={(value) => {
              if (value !== place[i])
                return changePlace(studio, script, opened, first, time, {
                  [name]: value,
                });
            }}
          />
        </PropertyRow>
      ))}
      <small>
        {problem
          ? `${problem}.`
          : "In percent, for where the bubble points. One that moves along keeps its movement."}
      </small>
    </div>
  );
}
