import { useStudio } from "../StudioContext.ts";
import { Program } from "./Program.tsx";

export function ScriptWorkspace() {
  const { row } = useStudio();
  return (
    <div className="workspace-content script-workspace">
      {row ? (
        <Program key={row.id} row={row} />
      ) : (
        <p>This source has no scripts.</p>
      )}
    </div>
  );
}
