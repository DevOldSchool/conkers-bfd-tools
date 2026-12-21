import { Button } from "../Button/Button.tsx";

export function SegmentedControl<T extends string>({
  values,
  value,
  onChange,
}: {
  values: readonly T[];
  value: T;
  onChange: (option: T) => void;
}) {
  return (
    <div className="segmented-control">
      {values.map((option) => (
        <Button
          key={option}
          active={option === value}
          onClick={() => onChange(option)}
        >
          {option}
        </Button>
      ))}
    </div>
  );
}
