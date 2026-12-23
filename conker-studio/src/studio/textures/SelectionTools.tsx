import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import type { IconName } from "../../components/Icon/Icon.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { between } from "./PaintFields.tsx";
import type { ClipTransform, Rect } from "./pixelEdits.ts";
import type { TextureDraft } from "./textureDraft.ts";

const changes: [ClipTransform, string, IconName][] = [
  ["flipHorizontal", "Flip horizontally", "FlipHorizontal2"],
  ["flipVertical", "Flip vertically", "FlipVertical2"],
  ["rotateLeft", "Rotate left", "RotateCcw"],
  ["rotateRight", "Rotate right", "RotateCw"],
];

/** Turns the selected or moving pixels. */
export function SelectionChanges({ draft }: { draft: TextureDraft }) {
  const { refresh } = useStudio().textureDrafts;
  return changes.map(([change, label, icon]) => (
    <Button
      key={change}
      icon={icon}
      aria-label={label}
      title={label}
      onClick={() => {
        draft.transformSelection(change);
        refresh();
      }}
    />
  ));
}

/** Places the selection, or the pixels being moved, without dragging. */
export function SelectionFields({ draft }: { draft: TextureDraft }) {
  const { refresh } = useStudio().textureDrafts;
  const { selection } = draft;
  if (!selection) return null;
  const isMoving = draft.pending?.kind === "move",
    { x, y, width, height } = selection;
  // Moving pixels can hang over an edge. A selection stays inside.
  const limits = {
    x: isMoving
      ? between(1 - width, draft.width - 1)
      : between(0, draft.width - width),
    y: isMoving
      ? between(1 - height, draft.height - 1)
      : between(0, draft.height - height),
    width: between(1, draft.width - x),
    height: between(1, draft.height - y),
  };
  return (
    [
      ["x", "X", "Selection X"],
      ["y", "Y", "Selection Y"],
      ["width", "W", "Selection width"],
      ["height", "H", "Selection height"],
    ] as const
  ).map(([side, text, label]) => (
    <label className="selection-field" key={side}>
      {text}
      <NumberField
        label={label}
        value={selection[side]}
        disabled={isMoving && (side === "width" || side === "height")}
        problem={limits[side]}
        onCommit={(value) => {
          const next: Rect = { ...selection, [side]: value };
          if (isMoving) draft.moveTo(next);
          else draft.select(next);
          refresh();
        }}
      />
    </label>
  ));
}
