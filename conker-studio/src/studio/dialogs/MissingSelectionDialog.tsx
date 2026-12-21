import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";

export function MissingSelectionDialog() {
  const c = useStudio(),
    { entry, direction } = c.missingSelection;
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
            c.navigation.history[direction].pop();
            c.open(null);
          }}
        >
          Forget this entry
        </Button>
      )}
      <Button onClick={() => c.open(null)}>Keep in history</Button>
      <Button onClick={() => c.open("assets")}>Find another asset</Button>
    </>
  );
}
