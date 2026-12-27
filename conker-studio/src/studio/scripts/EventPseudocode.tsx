import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { Button } from "../../components/Button/Button.tsx";
import type { Asset } from "../types.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import {
  readProgram,
  type CodePart,
  type NameEvidence,
  type ReadableFunction,
} from "./pseudocode.ts";
import { referenceNames } from "./referenceNames.ts";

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

function heading({ runs, called, name }: ReadableFunction) {
  if (runs.length) return runs.join(" · ");
  return called ? name : name + " · Never called";
}

/** Shows an event program as code. Offsets open the stored command. */
export function EventPseudocode({
  row,
  onOffset,
}: {
  row: Asset;
  onOffset: (offset: number) => void;
}) {
  const { catalog } = useStudio();
  const { value: functions, error } = useResource(
    () => readProgram(row, readViewerBytes, referenceNames(catalog, row)),
    [row],
  );
  if (error) return <p className="warning-message">{error}</p>;
  if (!functions) return <p>Reading program…</p>;
  const written = functions.filter((item) => item.lines.length);
  const empty = functions.filter((item) => !item.lines.length);
  return (
    <div className="event-pseudocode">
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
            {item.lines.map((line, i) => (
              <li key={i}>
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
                  {line.parts.map((part, n) => (
                    <Part key={n} part={part} />
                  ))}
                </code>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {empty.length > 0 && (
        <p>Empty: {empty.map((item) => heading(item)).join(", ")}</p>
      )}
    </div>
  );
}
