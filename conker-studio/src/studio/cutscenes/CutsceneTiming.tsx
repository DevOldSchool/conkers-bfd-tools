import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { eventLabel, trackLabel } from "../scenes/cutsceneEvents.ts";
import { clock, shots, toSeconds } from "../scenes/cutscene.ts";
import {
  lengthRange,
  newCutProblem,
  type CutsceneTimes,
} from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  changeCut,
  changeLength,
  cutOf,
  newCut,
  takeCut,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { ShotEditor } from "./ShotEditor.tsx";
import { TimeField } from "./TimeField.tsx";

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
        <ShotEditor script={script} opened={opened} />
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
        <LateCuts script={script} opened={opened} />
        <RemovedCuts script={script} opened={opened} />
      </details>
    </section>
  );
}

/** Keeps the focus near when the row of a pressed button goes away. */
const focusSummary = (button: HTMLElement) =>
  button
    .closest("details")
    ?.querySelector("summary")
    ?.focus({ preventScroll: true });

/** New cuts that a shorter cutscene no longer reaches. */
function LateCuts({ script, opened }: { script: Asset; opened: OpenCutscene }) {
  const studio = useStudio(),
    { times } = opened,
    late = times.cuts.filter(
      ({ time, originalCamera }) =>
        originalCamera === null && time >= times.length,
    );
  if (!late.length) return null;
  return (
    <section aria-label="New cuts after the end">
      <small>New cuts after the end</small>
      {late.map((cut) => (
        <PropertyRow
          key={cut.id}
          label={`${toSeconds(cut.time)} s · Camera ${cut.camera}`}
        >
          <Button
            icon="Trash2"
            aria-label={`Remove the cut to camera ${cut.camera} at ${toSeconds(cut.time)} seconds`}
            title="Remove this cut"
            disabled={studio.busy || studio.readOnly}
            onClick={({ currentTarget }) => {
              focusSummary(currentTarget);
              return takeCut(studio, script, opened, cut);
            }}
          />
        </PropertyRow>
      ))}
    </section>
  );
}

/** The cuts that the project took away, with a way back for each. */
function RemovedCuts({
  script,
  opened,
}: {
  script: Asset;
  opened: OpenCutscene;
}) {
  const studio = useStudio(),
    { times } = opened;
  if (!times.removed.length) return null;
  return (
    <section aria-label="Removed cuts">
      <small>Removed cuts</small>
      {times.removed.map(({ time, camera }) => {
        const problem = newCutProblem(times, time);
        return (
          <PropertyRow
            key={time}
            label={`${toSeconds(time)} s · Camera ${camera}`}
          >
            <Button
              icon="RotateCcw"
              aria-label={`Put back the cut to camera ${camera} at ${toSeconds(time)} seconds`}
              title={problem ?? "Put this cut back"}
              disabled={studio.busy || studio.readOnly || !!problem}
              onClick={({ currentTarget }) => {
                focusSummary(currentTarget);
                return newCut(studio, script, opened, time, camera);
              }}
            />
          </PropertyRow>
        );
      })}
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
