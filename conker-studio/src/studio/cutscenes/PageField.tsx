import { useId, useRef, useState } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import { useStudio } from "../StudioContext.ts";

/**
 * The words of one page. It commits when the focus leaves. Text that `problem`
 * rejects, or that was not saved, stays in the field with the reason beneath it.
 * Escape restores the current text.
 */
export function PageField({
  label,
  value,
  original,
  problem,
  onFocus,
  onCommit,
}: {
  label: string;
  value: string;
  /** The text in the ROM, or null for a new one. */
  original: string | null;
  problem: (value: string) => string | null;
  onFocus: () => void;
  /** Whether the project has it now. */
  onCommit: (value: string) => Promise<boolean>;
}) {
  const studio = useStudio(),
    isLocked = studio.busy || studio.readOnly,
    [draft, setDraft] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    errorId = useId(),
    input = useRef<HTMLTextAreaElement>(null);
  useRestoredFocus(input, isLocked);
  function reset() {
    setDraft(null);
    setError(null);
  }
  // Text that was refused does not hide a text that changed elsewhere.
  const [known, setKnown] = useState(value);
  if (known !== value) {
    setKnown(value);
    if (error) reset();
  }
  function commit() {
    if (draft === null) return;
    if (draft === value) return reset();
    const reason = problem(draft);
    setError(reason);
    if (reason) return;
    studio.run(async () => {
      let isSaved = false;
      try {
        isSaved = await onCommit(draft);
      } finally {
        // Keep anything typed while the change was being applied.
        if (isSaved)
          setDraft((current) => (current === draft ? null : current));
        else setError("Not saved. Leave the field again to save it.");
      }
    });
  }
  const shown = draft ?? value;
  return (
    <div className="page-field">
      <textarea
        ref={input}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        rows={Math.max(2, shown.split("\n").length)}
        disabled={isLocked}
        value={shown}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || draft === null) return;
          event.stopPropagation();
          reset();
        }}
        onFocus={onFocus}
        onBlur={commit}
      />
      {original !== null && value !== original && (
        <Button
          icon="RotateCcw"
          aria-label={`${label}: back to the original`}
          title="Back to the original text"
          disabled={isLocked}
          onClick={() => {
            reset();
            // The button goes away, so the field takes the focus.
            input.current?.focus();
            return onCommit(original);
          }}
        />
      )}
      <small id={errorId} role="alert" className="field-error">
        {error}
      </small>
    </div>
  );
}
