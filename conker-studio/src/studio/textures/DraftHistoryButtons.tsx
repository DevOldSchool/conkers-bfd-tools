import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";

/** Undo and redo for unstaged strokes, apart from the project's history. */
export function DraftHistoryButtons() {
  const studio = useStudio(),
    { step, nextToStep } = studio.textureDrafts;
  return (["undo", "redo"] as const).map((direction) => {
    const isUndo = direction === "undo",
      name = isUndo ? "Undo" : "Redo",
      draft = nextToStep(direction),
      last = draft?.[isUndo ? "undoSteps" : "redoSteps"].at(-1);
    // On a model the next step can belong to any of its textures.
    const texture =
      draft && studio.space === 0
        ? " · " + studio.catalog.get(draft.id).label
        : "";
    return (
      <Button
        key={direction}
        icon={isUndo ? "Undo2" : "Redo2"}
        aria-label={name + " edit"}
        title={
          last ? `${name} ${last.label}${texture}` : `Nothing to ${direction}`
        }
        // Disabling the button would drop keyboard focus after the last step.
        aria-disabled={!draft}
        onClick={() => step(direction)}
      />
    );
  });
}
