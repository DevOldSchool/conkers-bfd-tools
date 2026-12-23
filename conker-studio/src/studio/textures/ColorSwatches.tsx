import { colorToHex } from "./colorText.ts";
import type { Rgba } from "./pixelEdits.ts";

const cssColor = ([red, green, blue, alpha]: Rgba) =>
  `rgb(${red} ${green} ${blue} / ${alpha / 255})`;

function describe([red, green, blue, alpha]: Rgba) {
  const hex = colorToHex([red, green, blue]);
  return alpha === 255 ? hex : `${hex}, alpha ${alpha}`;
}

/** A row of colors to choose from. */
export function ColorSwatches({
  label,
  verb = "Use",
  colors,
  disabled,
  isChosen,
  onChoose,
}: {
  label: string;
  /** What choosing a color does, for its accessible name. */
  verb?: string;
  colors: Rgba[];
  disabled?: boolean;
  isChosen: (color: Rgba) => boolean;
  onChoose: (color: Rgba) => void;
}) {
  return (
    <div className="color-swatches" role="group" aria-label={label}>
      {colors.map((color) => (
        <button
          key={color.join()}
          type="button"
          disabled={disabled}
          aria-label={`${verb} ${describe(color)}`}
          aria-pressed={isChosen(color)}
          title={describe(color)}
          onClick={() => onChoose(color)}
        >
          <span style={{ background: cssColor(color) }} />
        </button>
      ))}
    </div>
  );
}
