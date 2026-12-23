import { useMemo, useState } from "react";
import { useStudio } from "../StudioContext.ts";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import type { StudioController } from "../controller/StudioController.ts";
import { useResource } from "../useResource.ts";
import { editableImage } from "./adjustTexture.ts";
import {
  adjustPixels,
  shrink,
  type Adjustments,
  type PixelImage,
} from "./pixelEdits.ts";
import { PixelThumbnail, thumbnailPixels } from "./PixelThumbnail.tsx";
import { layer } from "./textureLayer.ts";

const initialPreviews = 12;

/** A small copy of a layer. The full image is not kept. */
export async function textureSample(
  studio: StudioController,
  id: string,
  source: string,
) {
  const { data } = await layer(studio, studio.catalog.get(id), source);
  return shrink(editableImage(data, 1), thumbnailPixels);
}

function adjusted(image: PixelImage, settings: Adjustments): PixelImage {
  const result = { ...image, data: image.data.slice() };
  adjustPixels(result, settings);
  return result;
}

function Comparison({
  id,
  source,
  settings,
}: {
  id: string;
  source: string;
  settings: Adjustments;
}) {
  const studio = useStudio(),
    { label } = studio.catalog.get(id);
  const { value: before, error } = useResource(
    () => textureSample(studio, id, source),
    [id, source, studio.edited[id]],
  );
  const after = useMemo(
    () => before && adjusted(before, settings),
    [before, settings],
  );
  return (
    <figure>
      <div>
        {before && after ? (
          <>
            <PixelThumbnail image={before} />
            <span aria-hidden="true">→</span>
            <PixelThumbnail image={after} />
          </>
        ) : (
          <span className="pixel-thumbnail" />
        )}
      </div>
      <figcaption>{error ? "Preview unavailable" : label}</figcaption>
    </figure>
  );
}

/** Shows textures before and after a color adjustment. */
export function AdjustmentPreview({
  ids,
  source,
  settings,
}: {
  ids: string[];
  source: string;
  settings: Adjustments;
}) {
  const [limit, setLimit] = useState(initialPreviews);
  return (
    <div className="adjustment-preview" role="group" aria-label="Preview">
      <ExpandableList
        rows={ids}
        pagination={{ limit, onChange: setLimit }}
        render={(id) => (
          <Comparison key={id} id={id} source={source} settings={settings} />
        )}
      />
    </div>
  );
}
