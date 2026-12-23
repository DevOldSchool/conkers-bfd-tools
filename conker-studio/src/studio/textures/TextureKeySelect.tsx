import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { freeKeys } from "./textureKeys.ts";

/** Chooses which of a texture's RT64 keys a replacement covers. */
export function TextureKeySelect({
  row,
  value,
  disabled,
  onChange,
}: {
  row: Asset;
  value: string[];
  disabled?: boolean;
  onChange: (keys: string[]) => void;
}) {
  const studio = useStudio();
  const several = value.length > 1 ? value : freeKeys(row, studio.edited);
  return (
    <label>
      RT64 v5 key
      <select
        disabled={disabled}
        value={value.length > 1 ? "several" : value[0]}
        onChange={(event) =>
          onChange(
            event.target.value === "several" ? several : [event.target.value],
          )
        }
      >
        {several.length > 1 && (
          <option value="several">
            {several.length === row.hashes.length
              ? `All ${several.length} keys`
              : `${several.length} of ${row.hashes.length} keys`}
          </option>
        )}
        {row.hashes.map((hash) => (
          <option key={hash}>{hash}</option>
        ))}
      </select>
    </label>
  );
}
