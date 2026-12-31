import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { eventLabel, trackLabel } from "../scenes/cutsceneEvents.ts";
import { clock, shots } from "../scenes/cutscene.ts";
import { lengthRange, type CutsceneTimes } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  changeCut,
  changeLength,
  cutOf,
  timeProblem,
  toSeconds,
  toTicks,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";

/** A time in seconds, with a way back to the one in the ROM. */
function TimeField({
  label,
  time,
  original,
  range,
  where,
  onChange,
}: {
  label: string;
  /** In ticks, as are the rest. */
  time: number;
  original: number;
  range: [min: number, max: number];
  /** What stops it at either end. */
  where?: string;
  onChange: (time: number) => unknown;
}) {
  const { busy, readOnly } = useStudio(),
    isLocked = busy || readOnly;
  return (
    <>
      <NumberField
        label={label}
        value={toSeconds(time)}
        step={0.1}
        disabled={isLocked}
        problem={(seconds) => timeProblem(seconds, range, where)}
        onCommit={(seconds) => {
          if (toTicks(seconds) !== time) return onChange(toTicks(seconds));
        }}
      />
      {time !== original && (
        <Button
          icon="RotateCcw"
          aria-label={`${label}: back to the original`}
          title={`Back to the original ${toSeconds(original)} s`}
          disabled={isLocked || !!timeProblem(toSeconds(original), range)}
          onClick={({ currentTarget }) => {
            // The button goes away, so the field takes the focus.
            currentTarget
              .closest(".property-row")
              ?.querySelector("input")
              ?.focus();
            return onChange(original);
          }}
        />
      )}
    </>
  );
}

/** Sets how long a cutscene is and when each shot starts. */
export function CutsceneTiming({
  script,
  opened,
}: {
  script: Asset;
  opened: OpenCutscene;
}) {
  const studio = useStudio(),
    { cutscene, times } = opened,
    { start, length, originalLength } = times,
    list = shots(cutscene),
    [shortest, longest] = lengthRange(times);
  return (
    <section className="cutscene-timing" aria-label="Times">
      <PropertyRow label="Length in seconds">
        <TimeField
          label="Length in seconds"
          time={length - start}
          original={originalLength - start}
          range={[shortest - start, longest - start]}
          onChange={(ticks) =>
            changeLength(studio, script, opened, start + ticks)
          }
        />
      </PropertyRow>
      <Missed times={times} texts={opened.texts} />
      <details open>
        <summary>Shots · {list.length}</summary>
        <small>Seconds at which each one starts</small>
        <ExpandableList
          rows={list}
          empty="It has no camera."
          render={(shot, index) => {
            const cut = cutOf(times, shot),
              name = `Shot ${index + 1}`;
            return (
              <PropertyRow
                // The field stays when its cut moves.
                key={index}
                label={
                  <Button
                    title={`Go to ${clock(shot.from)}`}
                    onClick={() => studio.seekCutscene?.(shot.from)}
                  >
                    {name} ·{" "}
                    {trackLabel(cutscene.tracks[shot.track], shot.track)}
                  </Button>
                }
              >
                {cut ? (
                  <TimeField
                    label={`Start of shot ${index + 1} in seconds`}
                    time={cut.time}
                    original={cut.original}
                    range={[cut.min, cut.max]}
                    where=", between the cuts before and after it"
                    onChange={(time) =>
                      changeCut(studio, script, opened, cut, time)
                    }
                  />
                ) : (
                  toSeconds(shot.from)
                )}
              </PropertyRow>
            );
          }}
        />
      </details>
    </section>
  );
}

/** What the new length leaves out, or lets happen for the first time. */
function Missed({
  times: { lost, gained },
  texts,
}: {
  times: CutsceneTimes;
  texts: string[];
}) {
  const events = [...lost, ...gained];
  if (!events.length) return null;
  const count = (number: number) =>
    number === 1 ? "1 event" : `${number} events`;
  return (
    <details>
      <summary>
        {[
          lost.length && `${count(lost.length)} after the end`,
          gained.length && `${count(gained.length)} the game never reached`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </summary>
      {lost.length > 0 && (
        <p>Those after the end no longer happen. A longer cutscene has them.</p>
      )}
      <ExpandableList
        rows={events}
        render={({ time, record: [kind, , value, ...rest] }, index) => (
          <p key={index}>
            {clock(time)} {eventLabel({ kind, value, arguments: rest }, texts)}
          </p>
        )}
      />
    </details>
  );
}
