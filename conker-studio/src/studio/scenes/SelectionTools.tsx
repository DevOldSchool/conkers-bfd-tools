import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { selection, locked } from "./placements.ts";
import { sceneAction } from "./sceneEdit.ts";

export function SelectionTools() {
  const c = useStudio(),
    t = c.tab;
  const list = selection(t),
    frozen = locked(t, t.id);
  return (
    <>
      <div className="control-row">
        {t.edit && (
          <Button
            icon="Lock"
            onClick={() =>
              c.set({
                locks: frozen
                  ? t.locks?.filter((k) => k !== t.id)
                  : [...(t.locks || []), t.id],
              })
            }
          >
            {frozen ? "Unlock" : "Lock"}
          </Button>
        )}
        {list.length > 1 && (
          <Button onClick={() => c.set({ selection: [] })}>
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
      {t.edit && (
        <div className="control-row">
          {["Copy", "Paste", "Duplicate", "Place"].map((a) => (
            <Button
              key={a}
              disabled={
                c.readOnly || frozen || (a === "Paste" && !c.clipboard?.length)
              }
              onClick={() => sceneAction(c, a.toLowerCase())}
            >
              {a}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
