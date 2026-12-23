import { useEffect, useState } from "react";
import { useStudio } from "../StudioContext.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PaintToolSwitch } from "../textures/PaintToolSwitch.tsx";
import type { Point } from "../textures/pixelEdits.ts";
import { BrushSizeField, PaintColorFields } from "../textures/PaintFields.tsx";
import { DraftHistoryButtons } from "../textures/DraftHistoryButtons.tsx";
import {
  useMessagePosition,
  viewControls,
} from "../shell/useMessagePosition.ts";
import { UnstagedOnModel } from "./UnstagedOnModel.tsx";
import { connectModelPainting, type PaintTarget } from "./paintModel.ts";

const modelTools = ["Pencil", "Eraser", "Fill", "Pick"] as const;
type ModelTool = (typeof modelTools)[number];
const isModelTool = (tool: string): tool is ModelTool =>
  modelTools.some((name) => name === tool);

/** Painting needs one model view, and drafts live in the main window. */
export const canPaintModel = (studio: StudioController) =>
  studio.space === 0 &&
  !studio.secondary &&
  ["studio", "animation"].includes(studio.tab.page ?? "");

const path = (points: Point[]) =>
  "M" + points.map((point) => point.join(" ")).join("L") + "Z";

/** Paints textures on the open model. Floats over the viewport. */
export function ModelPaintTools() {
  const studio = useStudio(),
    { textureDrafts } = studio,
    { tools } = textureDrafts;
  const container = useMessagePosition(viewControls);
  const [isStaging, setStaging] = useState(false);
  const [target, setTarget] = useState<PaintTarget | null>(null);
  const draft = textureDrafts.active(),
    unstaged = textureDrafts.unstagedOnModel().map(({ id }) => id);

  useEffect(() => {
    if (!isModelTool(tools.tool)) tools.tool = "Pencil";
    return connectModelPainting(studio, setTarget);
  }, [studio]);

  async function stage() {
    setStaging(true);
    try {
      await textureDrafts.stage(unstaged);
    } finally {
      setStaging(false);
    }
  }
  return (
    <>
      <div
        ref={container}
        className="model-paint-tools"
        role="toolbar"
        aria-label="Paint on this model"
      >
        <div className="paint-status">
          <span className="paint-target">
            {!target
              ? unstaged.length
                ? `${unstaged.length} unstaged on this model`
                : "Point at the model to see which texture you paint"
              : !target.row.hashes?.length
                ? `${target.row.label} · cannot be replaced`
                : target.row.label +
                  (target.texel
                    ? ` · X ${target.texel[0]}  Y ${target.texel[1]}`
                    : "")}
          </span>
          {unstaged.length > 0 && <UnstagedOnModel ids={unstaged} />}
        </div>
        <PaintToolSwitch options={modelTools} />
        {tools.tool !== "Eraser" && <PaintColorFields />}
        {(tools.tool === "Pencil" || tools.tool === "Eraser") && (
          <BrushSizeField />
        )}
        {/* Always present, so Undo stays put under repeated clicks. */}
        <DraftHistoryButtons />
        <Button
          icon="Images"
          aria-label="Open in the editor"
          title={
            draft
              ? `Open ${studio.catalog.get(draft.id).label} in the editor`
              : "Paint a texture to open it in the editor"
          }
          disabled={!draft}
          onClick={() => draft && textureDrafts.openEditor(draft.id)}
        />
        <Button
          icon="Trash2"
          aria-label="Discard edits"
          title={
            unstaged.length > 1
              ? `Discard edits to ${unstaged.length} textures`
              : "Discard edits"
          }
          disabled={isStaging || !unstaged.length}
          onClick={() => textureDrafts.discard(unstaged)}
        />
        <Button
          primary
          title={
            unstaged.length > 1
              ? `Stage edits to ${unstaged.length} textures`
              : undefined
          }
          disabled={
            isStaging || studio.busy || studio.readOnly || !unstaged.length
          }
          onClick={stage}
        >
          Stage edits
        </Button>
      </div>
      {target?.outline && (
        <svg
          className="model-brush-outline"
          aria-hidden="true"
          style={{ left: target.pointer[0], top: target.pointer[1] }}
        >
          <path className="outline-shadow" d={path(target.outline)} />
          <path d={path(target.outline)} />
        </svg>
      )}
    </>
  );
}
