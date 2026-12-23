import { Fragment } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ColorSwatches } from "./ColorSwatches.tsx";
import {
  neutralAdjustments,
  type Adjustments,
  type Rgba,
} from "./pixelEdits.ts";
import { colorToHex, hexToColor } from "./colorText.ts";

const sliders = [
  ["hue", "Hue", -180, 180, "°"],
  ["saturation", "Saturation", -100, 100, "%"],
  ["brightness", "Brightness", -100, 100, "%"],
  ["contrast", "Contrast", -100, 100, "%"],
  ["tintAmount", "Tint amount", 0, 100, "%"],
  ["alphaThreshold", "Alpha cutoff", 0, 255, ""],
] as const;

export function AdjustmentFields({
  value,
  disabled,
  replacedColor = [0, 0, 0],
  swatches = [],
  imagePicker,
  onChange,
}: {
  value: Adjustments;
  disabled?: boolean;
  /** The color to replace until another is chosen. */
  replacedColor?: readonly number[];
  /** Colors to offer as the one to replace. */
  swatches?: Rgba[];
  /** Chooses the color to replace by clicking the image. */
  imagePicker?: { isOn: boolean; onChange: (isOn: boolean) => void };
  onChange: (value: Adjustments) => void;
}) {
  const { replaceColor } = value;
  return (
    <>
      <Checkbox
        checked={!!replaceColor}
        disabled={disabled}
        onChange={(isOn) => {
          const [red, green, blue] = replacedColor;
          onChange({
            ...value,
            replaceColor: isOn
              ? {
                  from: [red, green, blue],
                  to: [red, green, blue],
                  tolerance: 0,
                }
              : null,
          });
        }}
      >
        Replace a color
      </Checkbox>
      {replaceColor && (
        <>
          {(
            [
              ["from", "Replace"],
              ["to", "With"],
            ] as const
          ).map(([key, label]) => (
            <Fragment key={key}>
              <label>
                {label}
                <input
                  type="color"
                  disabled={disabled}
                  value={colorToHex(replaceColor[key])}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      replaceColor: {
                        ...replaceColor,
                        [key]: hexToColor(event.target.value),
                      },
                    })
                  }
                />
              </label>
              {key === "from" && imagePicker && (
                <Button
                  icon="Pipette"
                  active={imagePicker.isOn}
                  disabled={disabled}
                  onClick={() => imagePicker.onChange(!imagePicker.isOn)}
                >
                  Pick from the image
                </Button>
              )}
              {key === "from" && swatches.length > 0 && (
                <ColorSwatches
                  label="Colors to replace"
                  verb="Replace"
                  colors={swatches}
                  disabled={disabled}
                  isChosen={(color) =>
                    color.slice(0, 3).join() === replaceColor.from.join()
                  }
                  onChoose={([red, green, blue]) =>
                    onChange({
                      ...value,
                      replaceColor: {
                        ...replaceColor,
                        from: [red, green, blue],
                      },
                    })
                  }
                />
              )}
            </Fragment>
          ))}
          <label className="adjustment-field">
            Tolerance
            <input
              type="range"
              min={0}
              max={255}
              disabled={disabled}
              value={replaceColor.tolerance}
              onChange={(event) =>
                onChange({
                  ...value,
                  replaceColor: {
                    ...replaceColor,
                    tolerance: event.target.valueAsNumber,
                  },
                })
              }
            />
            <output>{replaceColor.tolerance}</output>
          </label>
        </>
      )}
      {sliders.map(([key, label, min, max, unit]) => (
        <label className="adjustment-field" key={key}>
          {label}
          <input
            type="range"
            min={min}
            max={max}
            disabled={disabled}
            value={value[key]}
            onChange={(event) =>
              onChange({ ...value, [key]: event.target.valueAsNumber })
            }
          />
          <output>
            {key === "alphaThreshold" && !value[key]
              ? "Off"
              : value[key] + unit}
          </output>
        </label>
      ))}
      <label>
        Tint color
        <input
          type="color"
          disabled={disabled}
          value={colorToHex(value.tint)}
          onChange={(event) =>
            onChange({ ...value, tint: hexToColor(event.target.value) })
          }
        />
      </label>
      <Button
        disabled={disabled || value === neutralAdjustments}
        onClick={() => onChange(neutralAdjustments)}
      >
        Reset colors
      </Button>
    </>
  );
}
