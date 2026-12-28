import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { useMemo } from "react";
import type { Asset, ScriptEdit } from "../types.ts";
import { scriptChanges, type ScriptChange } from "../scripts/scriptChanges.ts";
import { openValue } from "../scripts/valueEditing.ts";

/** Lists the numbers a script edit changes. Each one opens in the code. */
export function ScriptEdits({ row, edit }: { row: Asset; edit: ScriptEdit }) {
  const studio = useStudio(),
    { catalog } = studio;
  const { value: loaded, error } = useResource(
    () => Promise.all([catalog.program(row.id), catalog.valueNames(row.id)]),
    [row],
  );
  const changes = useMemo(() => {
    if (!loaded) return undefined;
    const [program, values] = loaded;
    return scriptChanges(catalog, row, program, values, edit);
  }, [catalog, row, loaded, edit]);
  async function show({ offset, operand }: ScriptChange) {
    if (!studio.panel) openValue(studio, { script: row.id, offset, operand });
    await studio.navigate({ id: row.id });
  }
  if (error) return <p className="warning-message">{error}</p>;
  if (!changes) return <p>Reading changes…</p>;
  return (
    <div className="script-edits">
      <ExpandableList
        rows={changes}
        render={(change) => (
          <Button
            key={change.offset + ":" + change.operand}
            title="Show in the code"
            onClick={() => show(change)}
          >
            <span>{change.title}</span>
            <b>
              {change.before} → {change.after}
            </b>
          </Button>
        )}
      />
    </div>
  );
}
