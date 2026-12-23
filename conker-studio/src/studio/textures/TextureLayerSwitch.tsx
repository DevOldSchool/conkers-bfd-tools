import { useStudio } from "../StudioContext.ts";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";

export function TextureLayerSwitch() {
  const studio = useStudio(),
    tab = studio.tab,
    row = studio.row;
  if (!row) return null;
  const canCompare = !!(row.hd || tab.temp || studio.edited[row.id]);
  const layers = [
    "Original",
    ...(row.hd ? ["Pack"] : []),
    ...(studio.session ? ["Project"] : []),
    ...(tab.temp ? ["Temporary"] : []),
    ...(canCompare ? ["Compare"] : []),
    ...(studio.secondary ? [] : ["Edit"]),
  ];
  function selectedLayer() {
    if (tab.layer === "Compare" && !canCompare) return "Original";
    if (tab.layer === "HD") return row!.hd ? "Pack" : "Original";
    return tab.layer;
  }
  return (
    <>
      {row.hashes.length > 0 && layers.length > 1 && (
        <SegmentedControl
          values={layers}
          value={selectedLayer()}
          onChange={(layer) =>
            studio.set({
              layer: layer === "Pack" ? "HD" : layer,
              compare: null,
            })
          }
        />
      )}
      {!row.hd && (
        <small
          title={
            row.hashes.length
              ? "No enabled pack matches this image"
              : "No verified RT64 key for this source image"
          }
        >
          Original · {row.hashes.length ? "No pack match" : "No pack key"}
        </small>
      )}
    </>
  );
}
