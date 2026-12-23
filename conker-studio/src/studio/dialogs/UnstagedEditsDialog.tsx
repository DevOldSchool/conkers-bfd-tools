import { useState } from "react";
import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { DraftList } from "../textures/DraftList.tsx";

/** Every texture edit that the project does not have yet. */
export function UnstagedEditsDialog() {
  const studio = useStudio(),
    { textureDrafts } = studio;
  const [isStaging, setStaging] = useState(false);
  const ids = textureDrafts.unstaged().map(({ id }) => id);
  if (!ids.length) return <p>Every texture edit is staged.</p>;
  async function stage() {
    setStaging(true);
    try {
      if (await textureDrafts.stage(ids)) studio.open(null);
    } finally {
      setStaging(false);
    }
  }
  return (
    <>
      <p>
        Models and Scenes preview these edits. Exports and packages leave them
        out until you stage them.
      </p>
      <DraftList
        ids={ids}
        actions={(id) => (
          <Button
            aria-label={"Edit " + studio.catalog.get(id).label}
            onClick={async () => {
              studio.open(null);
              await textureDrafts.openEditor(id);
            }}
          >
            Edit
          </Button>
        )}
      />
      <Button
        primary
        disabled={isStaging || studio.busy || studio.readOnly}
        onClick={stage}
      >
        {ids.length === 1 ? "Stage edits" : `Stage all ${ids.length} textures`}
      </Button>
      <Button disabled={isStaging} onClick={() => textureDrafts.discard(ids)}>
        {ids.length === 1 ? "Discard edits" : "Discard all"}
      </Button>
    </>
  );
}
