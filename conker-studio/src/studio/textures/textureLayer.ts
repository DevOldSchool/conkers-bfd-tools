import type { StudioController } from "../controller/StudioController.ts";
import type { Asset } from "../types.ts";
import { unbase64 } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";

export async function layer(c: StudioController, r: Asset, name: string) {
  if (name === "Temporary" && c.tab.temp)
    return { source: "Temporary", data: unbase64(c.tab.temp.png) };
  const png = c.edited[r.id]?.png;
  if (name === "Project" && png)
    return { source: "Project", data: unbase64(png) };
  if (name !== "Original" && r.hd)
    return {
      source: "HD",
      data: await readViewerBytes(c.cat.layers.resolve("hd/" + r.image)),
    };
  return { source: "Original", data: await readViewerBytes(r.image) };
}
