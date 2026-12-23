import { useMemo } from "react";
import { useStudio } from "../StudioContext.ts";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { PixelThumbnail } from "./PixelThumbnail.tsx";

/** Unstaged edits beside the versions that an agent put in the project. */
export function VersionComparison({ ids }: { ids: string[] }) {
  return (
    <ul className="draft-list version-comparison">
      {ids.map((id) => (
        <Versions key={id} id={id} />
      ))}
    </ul>
  );
}

function Versions({ id }: { id: string }) {
  const studio = useStudio(),
    { image, label } = studio.catalog.get(id);
  const draft = studio.textureDrafts.drafts.get(id),
    staged = studio.pictures.get(image);
  const agents = useMemo(
    () => staged && { width: staged.w, height: staged.h, data: staged.data },
    [staged],
  );
  return (
    <li>
      <span>{label}</span>
      <figure>
        {draft && <PixelThumbnail image={draft} version={draft.version} />}
        <figcaption>Yours</figcaption>
      </figure>
      <figure>
        {/* An agent can also remove the replacement. */}
        {agents ? (
          <PixelThumbnail image={agents} />
        ) : (
          <AssetThumbnail image={image} />
        )}
        <figcaption>Agent’s</figcaption>
      </figure>
    </li>
  );
}
