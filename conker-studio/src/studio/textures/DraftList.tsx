import type { ReactNode } from "react";
import { useStudio } from "../StudioContext.ts";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { PixelThumbnail } from "./PixelThumbnail.tsx";
import type { PixelImage } from "./pixelEdits.ts";

/** Names textures with unstaged edits and shows how they look now. */
export function DraftList({
  ids,
  pictures,
  actions,
}: {
  ids: string[];
  /** How edits that are not open look. */
  pictures?: Map<string, PixelImage>;
  actions?: (id: string) => ReactNode;
}) {
  const { catalog, textureDrafts } = useStudio();
  return (
    <ul className="draft-list">
      {ids.map((id) => {
        const row = catalog.records.get(id),
          draft = textureDrafts.drafts.get(id),
          picture = pictures?.get(id);
        return (
          <li key={id}>
            {draft ? (
              <PixelThumbnail image={draft} version={draft.version} />
            ) : picture ? (
              <PixelThumbnail image={picture} />
            ) : (
              <AssetThumbnail image={row?.image} />
            )}
            <span>
              {row?.label ?? "Unknown texture"}
              {row && (
                <small>
                  {row.w} × {row.h} · {row.format}
                </small>
              )}
            </span>
            {actions?.(id)}
          </li>
        );
      })}
    </ul>
  );
}
