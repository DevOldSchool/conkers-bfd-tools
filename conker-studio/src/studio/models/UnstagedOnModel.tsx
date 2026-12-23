import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PixelThumbnail } from "../textures/PixelThumbnail.tsx";

const maxShown = 3;

/** The painted textures that Stage edits would add to the project. */
export function UnstagedOnModel({ ids }: { ids: string[] }) {
  const studio = useStudio(),
    { drafts, openEditor } = studio.textureDrafts;
  const hidden = ids.length - maxShown;
  return (
    <div
      className="unstaged-on-model"
      role="group"
      aria-label="Unstaged on this model"
    >
      {ids.slice(0, maxShown).map((id) => {
        const draft = drafts.get(id)!,
          { label } = studio.catalog.get(id);
        return (
          <Button
            key={id}
            aria-label={`Edit ${label}`}
            title={`Open ${label} in the editor`}
            onClick={() => openEditor(id)}
          >
            <PixelThumbnail image={draft} version={draft.version} />
            <span>{label}</span>
          </Button>
        );
      })}
      {hidden > 0 && (
        <Button
          aria-label={`Show ${hidden} more unstaged textures`}
          title="Review all unstaged edits"
          onClick={() => studio.open("unstaged")}
        >
          +{hidden}
        </Button>
      )}
    </div>
  );
}
