import { useRef, useState, type RefObject } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import {
  camerasAt,
  clock,
  shots,
  valueTimes,
  type Cutscene,
} from "../scenes/cutscene.ts";
import { cutAt, newCutProblem } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { changeCutCamera, cutOf, newCut, takeCut } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { useCutsceneTime } from "./useCutsceneTime.ts";

/** How many shots of a camera are named before they are only counted. */
const NAMED = 3;

/** Changes the camera of the shot in the picture, and adds or removes cuts. */
export function ShotEditor({
  script,
  opened,
}: {
  script: Asset;
  opened: OpenCutscene;
}) {
  const studio = useStudio(),
    { cutscene, times } = opened,
    now = useCutsceneTime(cutscene),
    list = shots(cutscene),
    index = Math.max(
      0,
      list.findLastIndex(({ from }) => from <= now),
    ),
    [picked, setPicked] = useState<number | null>(null),
    cameraField = useRef<HTMLSelectElement>(null),
    isLocked = studio.busy || studio.readOnly;
  const shot = list[index],
    cut = shot && cutAt(times, shot.from),
    cameras = camerasAt(cutscene, now);
  if (!shot) return null;
  const others = cameras.filter((camera) => camera !== shot.track),
    before = list[index - 1]?.track,
    // Most cuts go back to the camera before.
    next = [picked, before, others[0]].find(
      (camera): camera is number => camera != null && others.includes(camera),
    ),
    ownCut = cutOf(times, shot),
    problem = newCutProblem(times, now),
    heading = (
      <h4>
        Shot {index + 1} of {list.length} · {clock(shot.from)} to{" "}
        {clock(shot.to)}
      </h4>
    );
  if (!cut || (!others.length && !ownCut))
    return (
      <section className="shot-editor" aria-label="Shot in the picture">
        {heading}
        <small>This cutscene has no other camera to cut to.</small>
      </section>
    );
  const { originalCamera } = cut;
  // One that cannot film anything can still be the one that is there.
  const choices = [...new Set([...cameras, shot.track])].sort((a, b) => a - b);
  return (
    <section
      className="shot-editor"
      aria-label="Shot in the picture"
      // It is for the time of the picture, so that has to stand still. A click
      // gives a button no focus in the Mac app.
      onFocus={() => studio.stopAudio?.()}
      onPointerDownCapture={({ target }) => {
        if ((target as Element).closest("button, select")) studio.stopAudio?.();
      }}
    >
      {heading}
      <PropertyRow label="Camera">
        <CameraSelect
          field={cameraField}
          label="Camera of this shot"
          cutscene={cutscene}
          cameras={choices}
          value={shot.track}
          disabled={isLocked}
          onChange={(camera) =>
            changeCutCamera(studio, script, opened, cut, camera)
          }
        />
        {originalCamera !== null && originalCamera !== shot.track && (
          <Button
            icon="RotateCcw"
            aria-label="Camera of this shot: back to the original"
            title={`Back to the original camera ${originalCamera}`}
            disabled={isLocked}
            onClick={() => {
              // The button goes away.
              cameraField.current?.focus();
              return changeCutCamera(
                studio,
                script,
                opened,
                cut,
                originalCamera,
              );
            }}
          />
        )}
      </PropertyRow>
      {isStill(cutscene, shot) && (
        <small>
          Camera {shot.track} has no keys in this shot, so it stays in one
          place.
        </small>
      )}
      <Button
        icon="Trash2"
        disabled={isLocked || !ownCut}
        title={
          ownCut
            ? "The shot before it goes on until the next cut"
            : "The cutscene opens with this shot"
        }
        onClick={() => {
          if (!ownCut) return;
          // It turns off if the shot before it is the first one.
          cameraField.current?.focus({ preventScroll: true });
          return takeCut(studio, script, opened, ownCut);
        }}
      >
        Remove this cut
      </Button>
      {next !== undefined && (
        <div
          className="control-row"
          role="group"
          aria-label={`New cut at ${clock(now)}`}
        >
          <CameraSelect
            label="Camera after the new cut"
            cutscene={cutscene}
            cameras={others}
            value={next}
            disabled={isLocked}
            onChange={setPicked}
          />
          <Button
            icon="Plus"
            disabled={isLocked || !!problem}
            title={
              problem ?? `The camera stays until the cut after ${clock(now)}`
            }
            onClick={async () => {
              // There is a cut now, so the button turns off.
              cameraField.current?.focus({ preventScroll: true });
              if (await newCut(studio, script, opened, now, next))
                setPicked(null);
            }}
          >
            Cut at {clock(now)}
          </Button>
        </div>
      )}
    </section>
  );
}

function CameraSelect({
  field,
  label,
  cutscene,
  cameras,
  value,
  disabled,
  onChange,
}: {
  field?: RefObject<HTMLSelectElement | null>;
  label: string;
  cutscene: Cutscene;
  cameras: number[];
  value: number;
  disabled: boolean;
  onChange: (camera: number) => unknown;
}) {
  const studio = useStudio(),
    list = shots(cutscene),
    own = useRef<HTMLSelectElement>(null),
    select = field ?? own;
  useRestoredFocus(select, disabled);
  function uses(camera: number) {
    const own = list.flatMap(({ track }, i) => (track === camera ? i + 1 : []));
    if (!own.length) return "no shot";
    if (own.length > NAMED) return `${own.length} shots`;
    return `${own.length > 1 ? "shots" : "shot"} ${own.join(", ")}`;
  }
  return (
    <select
      ref={select}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const camera = +event.target.value;
        studio.run(async () => void (await onChange(camera)));
      }}
    >
      {cameras.map((camera) => (
        <option key={camera} value={camera}>
          Camera {camera} · {uses(camera)}
        </option>
      ))}
    </select>
  );
}

/** Whether a camera only moves before or after a shot. */
function isStill(
  { tracks }: Cutscene,
  { track, from, to }: { track: number; from: number; to: number },
) {
  const times = valueTimes(tracks[track]);
  return (
    times.length > 1 &&
    (times.every((time) => time <= from) || times.every((time) => time >= to))
  );
}
