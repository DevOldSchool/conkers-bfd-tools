import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";

export function MissingSelectionDialog() {
  const studio = useStudio(),
    { entry, direction } = studio.missingSelection;
  return (
    <>
      <h4>{entry.id}</h4>
      <p>
        This record is unavailable at the current revision. Undo the removal or
        reopen the original project to revisit it.
      </p>
      {direction && (
        <Button
          onClick={() => {
            studio.navigation.history[direction].pop();
            studio.open(null);
          }}
        >
          Forget this entry
        </Button>
      )}
      <Button onClick={() => studio.open(null)}>Keep in history</Button>
      <Button onClick={() => studio.open("assets")}>Find another asset</Button>
    </>
  );
}
