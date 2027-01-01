import { useId, useRef } from "react";
import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import {
  isFocusLost,
  useRestoredFocus,
} from "../../components/useRestoredFocus.ts";
import type { Asset, ScriptEdit } from "../types.ts";
import { sceneName } from "../catalog.ts";
import { editValue, valueProblem, type StoredProgram } from "./eventProgram.ts";
import type { ArgumentForm } from "./gameCalls.ts";
import {
  keepValues,
  referenceClass,
  valueTitle,
  type EditableValue,
} from "./pseudocode.ts";
import { DEFAULT_BEHAVIORS } from "./behaviorNames.ts";
import { referenceChoices } from "./referenceNames.ts";
import { runsBehavior, type ValueNames } from "./valueNames.ts";

const MAX_INDEX = 0xfff;

/** How a stored number is typed: a fraction, or a record's own number. */
function shownValue(value: number, form?: ArgumentForm) {
  if (form && keepValues[form] === value) return null;
  if (form === "fixed") return +(value / 65536).toFixed(4);
  return form === "reference" ? value & MAX_INDEX : value;
}
function storedValue(shown: number, { form, value }: EditableValue) {
  if (form === "fixed") return Math.round(shown * 65536);
  return form === "reference" ? (value & ~MAX_INDEX) | shown : shown;
}
/** Changes one number of an event program. */
export function ValueEditor({
  row,
  program,
  values,
  item,
  onClose,
}: {
  row: Asset;
  program: StoredProgram;
  values: ValueNames;
  /** The number as the project has it now. */
  item: EditableValue;
  onClose: () => void;
}) {
  const studio = useStudio(),
    { catalog } = studio,
    { form, offset, operand } = item;
  const pickerId = useId();
  const command = program.rows.find((stored) => stored[0] === offset)!;
  const original = command[3][operand][1];
  const locked = studio.busy || studio.readOnly;
  const editor = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLSelectElement>(null);
  useRestoredFocus(picker, locked);
  const current = shownValue(item.value, form);
  const choices =
    form === "scene"
      ? catalog.list
          .filter((scene) => scene.kind === "scene")
          .map((scene) => ({
            value: scene.scene,
            text: sceneName(scene.scene),
          }))
      : form === "reference"
        ? referenceChoices(
            catalog,
            row,
            referenceClass(item.value),
            item.spawning,
            item.scene,
          )
        : values.choices(form, original, item.actors);
  const isBehavior = runsBehavior(form);
  const nameOf = (value: number | null) =>
    choices.find((choice) => choice.value === value)?.text;
  // A scene's name already ends with its number.
  const labelled = (value: number, name?: string) =>
    !name ? String(value) : form === "scene" ? name : value + " · " + name;
  const originalShown = shownValue(original, form);

  function problem(shown: number) {
    if (
      isBehavior &&
      choices.length &&
      shown !== original &&
      !DEFAULT_BEHAVIORS.includes(shown) &&
      !choices.some((choice) => choice.value === shown)
    ) {
      const owners = values.behaviorOwners(original, item.actors);
      return `${owners.join(" or ")} has no behavior ${shown}. The game would freeze. Choose one from the list.`;
    }
    if (
      form === "reference" &&
      !(Number.isInteger(shown) && shown >= 0 && shown <= MAX_INDEX)
    )
      return `Enter a whole number from 0 to ${MAX_INDEX.toLocaleString("en")}.`;
    if (form === "fixed") {
      const fits = !valueProblem(command, operand, storedValue(shown, item));
      return fits ? null : "Enter a number from -32,768 to 32,767.";
    }
    return valueProblem(command, operand, storedValue(shown, item));
  }
  const change = (stored: number) =>
    studio.edit(`Script ${row.native} · ${valueTitle(item)}`, [
      {
        target: row.id,
        value: editValue(
          program.rows,
          studio.edited[row.id] as ScriptEdit | undefined,
          { offset, operand },
          stored,
        ),
      },
    ]);
  const pick = (shown: number) =>
    studio.run(() => change(storedValue(shown, item)));
  async function put(stored: number) {
    await change(stored);
    // The button that did this is gone once its number is in place.
    requestAnimationFrame(() => {
      if (isFocusLost())
        editor.current?.querySelector<HTMLElement>("input")?.focus();
    });
  }

  const keep = form && keepValues[form];
  const canKeep =
    keep !== undefined &&
    item.value !== keep &&
    !valueProblem(command, operand, keep);
  return (
    <div
      ref={editor}
      className="value-editor"
      role="group"
      aria-label={valueTitle(item)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      {choices.length > 0 && (
        <label htmlFor={pickerId}>
          Name
          <select
            ref={picker}
            id={pickerId}
            disabled={locked}
            value={nameOf(current) ? String(current) : ""}
            onChange={(event) => pick(Number(event.target.value))}
          >
            {!nameOf(current) && (
              <option value="" disabled>
                No known name
              </option>
            )}
            {choices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {labelled(choice.value, choice.text)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="value-field">
        <span aria-hidden="true">{valueTitle(item)}</span>
        <NumberField
          key={offset + ":" + operand}
          label={valueTitle(item)}
          value={current}
          step={form === "fixed" ? "any" : 1}
          disabled={locked}
          problem={problem}
          onCommit={(shown) => change(storedValue(shown, item))}
        />
      </div>
      {current === null && <small>The call leaves this value as it is.</small>}
      <small>
        Original:{" "}
        {originalShown === null
          ? "keep"
          : labelled(originalShown, nameOf(originalShown))}
      </small>
      {isBehavior && !choices.length && (
        <p className="warning-message">
          Studio cannot tell which behaviors this actor has. The game freezes if
          it does not have the one you enter.
        </p>
      )}
      {item.isControl && (
        <p className="warning-message">
          This number controls how the script runs. A wrong one can stop the
          scene from working.
        </p>
      )}
      <div className="control-row">
        {canKeep && (
          <Button disabled={locked} onClick={() => put(keep)}>
            Leave as it is
          </Button>
        )}
        {item.value !== original && (
          <Button disabled={locked} onClick={() => put(original)}>
            Restore original
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}
