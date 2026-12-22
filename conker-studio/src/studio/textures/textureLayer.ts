import type { StudioController } from "../controller/StudioController.ts";
import type { Asset } from "../types.ts";
import { unbase64 } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";

export async function layer(
  studio: StudioController,
  row: Asset,
  name: string,
) {
  if (name === "Temporary" && studio.tab.temp)
    return { source: "Temporary", data: unbase64(studio.tab.temp.png) };
  const png = studio.edited[row.id]?.png;
  if (name === "Project" && png)
    return { source: "Project", data: unbase64(png) };
  if (name !== "Original" && row.hd)
    return {
      source: "HD",
      data: await readViewerBytes(
        studio.catalog.layers.resolve("hd/" + row.image),
      ),
    };
  return { source: "Original", data: await readViewerBytes(row.image) };
}
