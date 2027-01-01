import { useId, useRef, useState } from "react";
import { useStudio } from "../../studio/StudioContext.ts";
import { useRestoredFocus } from "../useRestoredFocus.ts";

/**
 * Commits a typed number on Enter or when focus leaves. A value that `problem`
 * rejects stays in the field, with the reason beneath it. Escape restores the
 * current value.
 */
export function NumberField({
  label,
  value,
  step,
  disabled,
  problem,
  onCommit,
}: {
  label: string;
  /** Null leaves the field empty. */
  value: number | null;
  step?: number | "any";
  disabled?: boolean;
  problem: (value: number) => string | null;
  onCommit: (value: number) => unknown;
}) {
  const studio = useStudio();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  useRestoredFocus(input, !!disabled);
  // Leaving the field after Enter must not apply the same change twice.
  const pending = useRef<string | null>(null);

  function reset() {
    setDraft(null);
    setError(null);
  }
  // A number that was refused does not hide a value that changed elsewhere.
  const [known, setKnown] = useState(value);
  if (!Object.is(known, value)) {
    setKnown(value);
    if (error) reset();
  }
  function commit(field: HTMLInputElement) {
    if (draft === null || draft === pending.current) return;
    const next = field.valueAsNumber;
    const reason = problem(next);
    setError(reason);
    if (reason) return;
    pending.current = draft;
    studio.run(async () => {
      try {
        await onCommit(next);
      } finally {
        pending.current = null;
        // Keep anything typed while the change was being applied.
        setDraft((current) => (current === draft ? null : current));
      }
    });
  }

  return (
    <>
      <input
        ref={input}
        type="number"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        step={step}
        disabled={disabled}
        value={draft ?? String(value ?? "")}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            // Else it also presses the first button of a dialog that opens.
            event.preventDefault();
            commit(event.currentTarget);
          }
          if (event.key === "Escape" && draft !== null) {
            event.stopPropagation();
            reset();
          }
        }}
        onBlur={(event) => commit(event.currentTarget)}
      />
      <small id={errorId} role="alert" className="field-error">
        {error}
      </small>
    </>
  );
}
