import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import type { IconName } from "../../components/Icon/Icon.tsx";
import {
  hasPaintKeys,
  paintToolKeys,
  type PaintTool,
} from "../controller/textureDrafts.ts";

const toolIcons: Record<PaintTool, IconName> = {
  Pencil: "Pencil",
  Eraser: "Eraser",
  Line: "Slash",
  Rectangle: "Rectangle",
  Fill: "PaintBucket",
  Pick: "Pipette",
  Select: "SquareDashed",
};

/** Chooses a paint tool. Icons replace the names where space is short. */
export function PaintToolSwitch<T extends PaintTool>({
  options,
  hasKeys,
  onChange,
}: {
  options: readonly T[];
  /** Whether the letter of each tool works in this view. */
  hasKeys?: boolean;
  onChange?: () => void;
}) {
  const { tools, refresh } = useStudio().textureDrafts;
  const areKeysOn = hasKeys && hasPaintKeys();
  return (
    <div
      className="segmented-control paint-tools"
      role="group"
      aria-label="Tools"
    >
      {options.map((tool) => (
        <Button
          key={tool}
          icon={toolIcons[tool]}
          active={tools.tool === tool}
          aria-label={tool}
          aria-keyshortcuts={areKeysOn ? paintToolKeys[tool] : undefined}
          title={areKeysOn ? `${tool} · ${paintToolKeys[tool]}` : tool}
          onClick={() => {
            onChange?.();
            tools.tool = tool;
            refresh();
          }}
        >
          <span>{tool}</span>
        </Button>
      ))}
    </div>
  );
}
