import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { cutsceneSpace, isCutscene } from "../catalog.ts";
import { toSeconds } from "../cutscenes/editTimes.ts";
import { changedLists } from "../scenes/cutsceneEdit.ts";
import { cutsceneTimes } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset, CutsceneEdit } from "../types.ts";
import { useResource } from "../useResource.ts";

interface TimeChange {
  title: string;
  before: number;
  after: number;
  /** Where to look at it. */
  time: number;
}

/** Lists the times that a cutscene edit changes. Each one opens there. */
export function CutsceneEdits({
  row,
  edit,
}: {
  row: Asset;
  edit: CutsceneEdit;
}) {
  const studio = useStudio(),
    { value: stored, error } = useResource(
      () => studio.catalog.cutscene(row.id),
      [row],
    );
  if (error) return <p className="warning-message">{error}</p>;
  if (!stored) return <p>Reading changes…</p>;
  const { start, length, originalLength, cuts } = cutsceneTimes(stored, edit);
  const changes: TimeChange[] = cuts
    .filter(({ time, original }) => time !== original && time < length)
    .map(({ time, original, camera }) => ({
      title: `Cut to camera ${camera}`,
      before: original,
      after: time,
      time,
    }));
  if (length !== originalLength)
    changes.unshift({
      title: "Length",
      before: originalLength - start,
      after: length - start,
      time: length,
    });
  if (!changes.length) return <p>Changed {changedLists(edit).join(", ")}</p>;
  return (
    <div className="script-edits">
      <ExpandableList
        rows={changes}
        render={({ title, before, after, time }, index) => (
          <Button
            key={index}
            title={isCutscene(row) ? "Show in the cutscene" : "Open the script"}
            onClick={async () => {
              if (!isCutscene(row)) return studio.navigate({ id: row.id });
              await studio.navigate({ space: cutsceneSpace, id: row.id });
              studio.set({ cutsceneTime: time });
            }}
          >
            <span>{title}</span>
            <b>
              {toSeconds(before)} s → {toSeconds(after)} s
            </b>
          </Button>
        )}
      />
    </div>
  );
}
