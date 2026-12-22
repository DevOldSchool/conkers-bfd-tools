import { useRef, type ReactNode } from "react";
import { useRestoredFocus } from "../useRestoredFocus.ts";

type CheckboxProps = {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
  /** Names the box when its text is a separate control beside it. */
  "aria-label"?: string;
  children?: ReactNode;
};

export function Checkbox({
  checked,
  disabled,
  onChange,
  className,
  "aria-label": label,
  children,
}: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  useRestoredFocus(input, !!disabled);
  return (
    <label className={className}>
      <input
        ref={input}
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      {children}
    </label>
  );
}
