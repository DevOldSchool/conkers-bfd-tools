import type { ReactNode } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { clock } from "../scenes/cutscene.ts";
import type { Moving } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { movementFor, moveTo } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { TimeField } from "./TimeField.tsx";

/** A field for when something happens, beside a button that goes there. */
export function MovableTime({
  script,
  opened,
  moving,
  label,
  children,
}: {
  script: Asset;
  opened: OpenCutscene;
  moving: Moving;
  /** What the field is called. */
  label: string;
  /** What the button says, if that is shorter. */
  children?: ReactNode;
}) {
  const studio = useStudio(),
    { time, original } = moving,
    { back, forth } = movementFor(studio, opened, moving);
  return (
    <PropertyRow
      label={
        <Button
          title={`Go to ${clock(time)}`}
          onClick={() => studio.seekCutscene?.(time)}
        >
          {children ?? label}
        </Button>
      }
    >
      <TimeField
        label={`${label}, in seconds`}
        time={time}
        original={original}
        range={[time + back, time + forth]}
        where={
          "animation" in moving
            ? ", between the animations before and after it"
            : ", so that nothing beside it is lost"
        }
        onChange={(next) => moveTo(studio, script, opened, moving, next)}
      />
    </PropertyRow>
  );
}
