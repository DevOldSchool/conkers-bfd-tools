import { useMemo } from "react";
import { useStudio } from "../StudioContext.ts";
import { ColorSwatches } from "./ColorSwatches.tsx";
import { imagePalette, type Rgba } from "./pixelEdits.ts";
import type { TextureDraft } from "./textureDraft.ts";

const maxSwatches = 32;

/** Colors to paint with: those in the image and those used recently. */
export function TexturePalette({ draft }: { draft: TextureDraft }) {
  const { tools, refresh } = useStudio().textureDrafts;
  const isChosen = (color: Rgba) => color.join() === tools.color.join();
  function choose(color: Rgba) {
    tools.color = color;
    refresh();
  }
  const colors = useMemo(
    () => imagePalette(draft, maxSwatches),
    [draft, draft.version],
  );
  return (
    <>
      <h4>Palette</h4>
      <ColorSwatches
        label="Colors in this image"
        colors={colors}
        isChosen={isChosen}
        onChoose={choose}
      />
      {tools.recent.length > 0 && (
        <>
          <p>Recent</p>
          <ColorSwatches
            label="Recent colors"
            colors={tools.recent}
            isChosen={isChosen}
            onChoose={choose}
          />
        </>
      )}
    </>
  );
}
