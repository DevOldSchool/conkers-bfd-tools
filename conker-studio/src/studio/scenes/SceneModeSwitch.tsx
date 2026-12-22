import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";

export function SceneModeSwitch() {
  const studio = useStudio(),
    tab = studio.tab;
  if (tab.previewModel) return null;
  async function startEditing() {
    if ((await studio.projects.ensureWritableProject()) && !studio.readOnly)
      studio.set({ edit: true, original: false });
  }
  return (
    <div className="segmented-control">
      <Button active={!tab.edit} onClick={() => studio.set({ edit: false })}>
        Inspect
      </Button>
      <Button
        active={!!tab.edit}
        disabled={studio.readOnly}
        onClick={startEditing}
      >
        Edit
      </Button>
    </div>
  );
}
