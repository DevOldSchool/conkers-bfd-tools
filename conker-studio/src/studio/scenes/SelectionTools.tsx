import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { selection, locked } from "./placements.ts";
import { sceneAction } from "./sceneEdit.ts";

export function SelectionTools() {
  const studio = useStudio(),
    tab = studio.tab;
  const list = selection(tab),
    frozen = locked(tab, tab.id);
  return (
    <>
      <div className="control-row">
        {tab.edit && (
          <Button
            icon="Lock"
            onClick={() =>
              studio.set({
                locks: frozen
                  ? tab.locks?.filter((lockedId) => lockedId !== tab.id)
                  : [...(tab.locks || []), tab.id],
              })
            }
          >
            {frozen ? "Unlock" : "Lock"}
          </Button>
        )}
        {list.length > 1 && (
          <Button onClick={() => studio.set({ selection: [] })}>
            Clear selection · {list.length}
          </Button>
        )}
      </div>
      {list.length > 1 && (
        <p>
          Only compatible unlocked records receive the edited field. Use
          Shift-click to adjust the selection.
        </p>
      )}
      {tab.edit && (
        <div className="control-row">
          {["Copy", "Paste", "Duplicate", "Place"].map((action) => (
            <Button
              key={action}
              disabled={
                studio.readOnly ||
                frozen ||
                (action === "Paste" && !studio.clipboard?.length)
              }
              onClick={() => sceneAction(studio, action.toLowerCase())}
            >
              {action}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
