import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { useStudio } from "../StudioContext.ts";
import { toSeconds } from "../scenes/cutscene.ts";
import { timeProblem, toTicks } from "./editTimes.ts";

/** A time in seconds, with a way back to the one in the ROM. */
export function TimeField({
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
