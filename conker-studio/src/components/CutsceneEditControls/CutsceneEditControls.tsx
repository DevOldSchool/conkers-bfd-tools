import {
  canTest,
  TestStatus,
  TryButtons,
} from "../../studio/scripts/ScriptTest.tsx";
import { useStudio } from "../../studio/StudioContext.ts";
import type { Asset } from "../../studio/types.ts";
import { RestoreScriptButton } from "../RestoreScriptButton/RestoreScriptButton.tsx";

/** Tries or restores a cutscene that the project changes. */
export function CutsceneEditControls({ row }: { row: Asset }) {
  const studio = useStudio(),
    isTestable = canTest(studio, row),
    isEdited = !!studio.edited[row.id];
  if (!isTestable && !isEdited) return null;
  return (
    <>
      <div className="control-row">
        {isTestable && <TryButtons row={row} />}
        {isEdited && <RestoreScriptButton row={row} />}
      </div>
      {isTestable && <TestStatus row={row} />}
    </>
  );
}
