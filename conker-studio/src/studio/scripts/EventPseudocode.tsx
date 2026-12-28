import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { Button } from "../../components/Button/Button.tsx";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
} from "react";
import type { Asset } from "../types.ts";
import { withValues, type ValuePlace } from "./eventProgram.ts";
import { ValueEditor } from "./ValueEditor.tsx";
import {
  readableProgram,
  valueTitle,
  type CodePart,
  type EditableValue,
  type NameEvidence,
  type ReadableFunction,
} from "./pseudocode.ts";
import { referenceNames } from "./referenceNames.ts";
import { openValue } from "./valueEditing.ts";

const hex = (value: number) => "0x" + value.toString(16).toUpperCase();
const evidenceTitles: Record<NameEvidence, string> = {
  decoded: "Decoded from the game code",
  inferred: "Inferred. The name or the kind of record is a likely reading",
  unknown: "Not named yet. The number is the stored one",
};

function Part({ part }: { part: CodePart }) {
  const studio = useStudio(),
    { asset, evidence, note, scenes, text } = part;
  const record = asset && studio.catalog.records.get(asset);
  if (record)
    return (
      <button
        type="button"
        className={"code-link" + (note ? " code-note" : "")}
        title={[record.label, scenes].filter(Boolean).join("\n")}
        onClick={() => studio.run(() => studio.navigate({ id: record.id }))}
      >
        {text}
      </button>
    );
  if (note)
    return (
      <span className="code-note" title={scenes || undefined}>
        {text}
      </span>
    );
  if (!evidence) return text;
  return (
    <span className={"code-" + evidence} title={evidenceTitles[evidence]}>
      {text}
    </span>
  );
}

const samePlace = (left: ValuePlace, right?: ValuePlace | null) =>
  left.offset === right?.offset && left.operand === right.operand;

const placeOf = ({ offset, operand }: ValuePlace) => offset + ":" + operand;

/**
 * Scrolls the view that holds an editor, and nothing around it. Keeps its line
 * above it visible, and leaves room for a message at the bottom.
 */
function showInView(editor: Element) {
  const view = editor.closest(
    ".dialog-body,.inspector-content,.workspace-content",
  );
  if (!view) return;
  const frame = view.getBoundingClientRect(),
    box = editor.getBoundingClientRect();
  const above = box.top - frame.top - 40,
    below = box.bottom - frame.bottom + 80;
  if (above < 0) view.scrollBy({ top: above });
  else if (below > 0) view.scrollBy({ top: Math.min(above, below) });
}

/** Moves between numbers with the arrow keys, by number or by line. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const from = event.target;
  if (!(from instanceof HTMLElement) || !from.matches(".code-value")) return;
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[
    event.key
  ];
  if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const byLine = event.key === "ArrowUp" || event.key === "ArrowDown";
  const all = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(".code-value"),
  ];
  const line = from.closest("li");
  let next = all.indexOf(from) + step;
  if (byLine) {
    while (all[next]?.closest("li") === line) next += step;
    const first = all[next]?.closest("li")?.querySelector(".code-value");
    if (first) next = all.indexOf(first as HTMLElement);
  }
  all[next]?.focus();
}

/** A number that opens its editor. */
function ValueButton({
  part,
  value,
  isEdited,
  isOpen,
  onOpen,
}: {
  part: CodePart;
  value: EditableValue;
  isEdited: boolean;
  isOpen: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={
        "code-value" +
        (value.isControl ? " code-control" : "") +
        (isEdited ? " code-edited" : "")
      }
      data-place={placeOf(value)}
      aria-expanded={isOpen}
      aria-label={
        valueTitle(value) + ": " + part.text + (isEdited ? ", edited" : "")
      }
      title={valueTitle(value) + (isEdited ? " · Edited" : "")}
      onClick={onOpen}
    >
      {part.text}
    </button>
  );
}

function heading({ runs, called, name }: ReadableFunction) {
  if (runs.length) return runs.join(" · ");
  return called ? name : name + " · Never called";
}

/**
 * Shows an event program as code, with the project's values. Offsets open the
 * stored command.
 */
export function EventPseudocode({
  row,
  isEditing,
  onOffset,
}: {
  row: Asset;
  isEditing: boolean;
  onOffset: (offset: number) => void;
}) {
  const studio = useStudio(),
    { catalog, edited } = studio,
    edit = edited[row.id];
  const view = useRef<HTMLDivElement>(null);
  const request = studio.valueEditing?.open;
  const open = isEditing && request?.script === row.id ? request : null;
  const setOpen = (place: ValuePlace | null) =>
    openValue(
      studio,
      place && {
        script: row.id,
        offset: place.offset,
        operand: place.operand,
      },
    );
  const { value: loaded, error } = useResource(
    () => Promise.all([catalog.program(row.id), catalog.valueNames(row.id)]),
    [row],
  );
  const [program, values] = loaded ?? [];
  const functions = useMemo(
    () =>
      program &&
      readableProgram(
        withValues(program.rows, edit),
        program.strings,
        row.entrypoints,
        referenceNames(catalog, row),
        values,
      ),
    [program, values, edit, catalog, row],
  );
  const isReady = !!functions;
  // Each request is a new object, so asking for an open number shows it again.
  useEffect(() => {
    if (!open || !isReady) return;
    const editor = view.current?.querySelector(".value-editor");
    if (editor) showInView(editor);
    editor
      ?.querySelector<HTMLElement>("select, input")
      ?.focus({ preventScroll: true });
  }, [open, isReady]);
  // Coming back to a script later should not open its last number again.
  useEffect(
    () => () => {
      if (studio.valueEditing?.open?.script === row.id)
        studio.valueEditing.open = null;
    },
    [studio, row.id],
  );
  function close() {
    const place = open && placeOf(open);
    setOpen(null);
    requestAnimationFrame(() =>
      view.current
        ?.querySelector<HTMLElement>(`[data-place="${place}"]`)
        ?.focus(),
    );
  }
  if (error) return <p className="warning-message">{error}</p>;
  if (!program || !values || !functions) return <p>Reading program…</p>;
  const changed = new Set(
    edit?.values?.map(([offset, operand]) => offset + ":" + operand),
  );
  const isChanged = ({ offset, operand }: EditableValue) =>
    changed.has(offset + ":" + operand);
  const written = functions.filter((item) => item.lines.length);
  const empty = functions.filter((item) => !item.lines.length);
  return (
    <div
      ref={view}
      className={"event-pseudocode" + (isEditing ? " editing-values" : "")}
      onKeyDown={moveFocus}
    >
      <p className="code-legend">
        <span className="code-decoded">Decoded</span>
        <span className="code-inferred">Inferred</span>
        <span className="code-unknown">Unknown</span>
      </p>
      {written.map((item) => (
        <section key={item.offset} aria-label={heading(item)}>
          <h4>{heading(item)}</h4>
          {item.runs.length > 0 && item.called && <small>{item.name}</small>}
          <ol>
            {item.lines.map((line, i) => {
              const chosen = line.parts.find(
                (part) => part.edit && samePlace(part.edit, open),
              )?.edit;
              return (
                <Fragment key={i}>
                  <li>
                    {line.offset != null && (
                      <Button
                        className="code-offset"
                        title="Show the stored command"
                        aria-label={
                          "Show the stored command at " + hex(line.offset)
                        }
                        onClick={(event) => {
                          onOffset(line.offset!);
                          event.currentTarget
                            .closest(
                              ".dialog-body,.inspector-content,.workspace-content",
                            )
                            ?.scrollTo({ top: 0 });
                        }}
                      >
                        {line.offset.toString(16).toUpperCase()}
                      </Button>
                    )}
                    <code style={{ paddingLeft: line.depth * 14 + 14 }}>
                      {line.parts.map((part, n) => {
                        const { edit } = part;
                        if (edit && isEditing)
                          return (
                            <ValueButton
                              key={n}
                              part={part}
                              value={edit}
                              isEdited={isChanged(edit)}
                              isOpen={samePlace(edit, open)}
                              onOpen={() =>
                                samePlace(edit, open) ? close() : setOpen(edit)
                              }
                            />
                          );
                        const shown = <Part key={n} part={part} />;
                        return edit && isChanged(edit) ? (
                          <span key={n} className="code-edited" title="Edited">
                            {shown}
                          </span>
                        ) : (
                          shown
                        );
                      })}
                    </code>
                  </li>
                  {isEditing && chosen && (
                    <li>
                      <ValueEditor
                        key={placeOf(chosen)}
                        row={row}
                        program={program}
                        values={values}
                        item={chosen}
                        onClose={close}
                      />
                    </li>
                  )}
                </Fragment>
              );
            })}
          </ol>
        </section>
      ))}
      {empty.length > 0 && (
        <p>Empty: {empty.map((item) => heading(item)).join(", ")}</p>
      )}
    </div>
  );
}
