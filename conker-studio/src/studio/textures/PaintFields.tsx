import { useStudio } from "../StudioContext.ts";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { colorToHex, hexToColor } from "./colorText.ts";
import { maxBrushSize } from "./pixelEdits.ts";

export const between = (min: number, max: number) => (value: number) =>
  Number.isInteger(value) && value >= min && value <= max
    ? null
    : `Enter a whole number from ${min} to ${max}.`;

/** The color and alpha that every paint tool writes. */
export function PaintColorFields() {
  const { tools, refresh } = useStudio().textureDrafts;
  const { color } = tools;
  return (
    <>
      <label>
        Color
        <input
          type="color"
          value={colorToHex(color)}
          onChange={(event) => {
            tools.color = [...hexToColor(event.target.value), color[3]];
            refresh();
          }}
        />
      </label>
      <label>
        Alpha
        <NumberField
          label="Alpha"
          value={color[3]}
          problem={between(0, 255)}
          onCommit={(alpha) => {
            tools.color = [color[0], color[1], color[2], alpha];
            refresh();
          }}
        />
      </label>
    </>
  );
}

/** The brush size in texture pixels. */
export function BrushSizeField() {
  const { tools, refresh } = useStudio().textureDrafts;
  return (
    <label>
      Size
      <NumberField
        label="Brush size"
        value={tools.size}
        problem={between(1, maxBrushSize)}
        onCommit={(size) => {
          tools.size = size;
          refresh();
        }}
      />
    </label>
  );
}
