import { useStudio } from "../../studio/StudioContext.ts";
import type { Asset } from "../../studio/types.ts";
import { Button } from "../Button/Button.tsx";

/** Drops all that the project changes in an event script or a cutscene. */
export function RestoreScriptButton({ row }: { row: Asset }) {
  const studio = useStudio();
  return (
    <Button
      disabled={studio.busy || studio.readOnly}
      onClick={() =>
        studio.edit(`Script ${row.native} · Restore original`, [
          { target: row.id, value: null },
        ])
      }
    >
      Restore original script
    </Button>
  );
}
