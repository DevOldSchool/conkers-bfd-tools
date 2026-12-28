import { builderSpace } from "../catalog.ts";
import { pixels, unbase64 } from "../pack/pack.ts";
import type { StudioController, ProjectPicture } from "./StudioController.ts";
import { modelViewer } from "../desktopViewer.ts";

export function refreshProjectViews(studio: StudioController) {
  studio.stopCues?.();
  studio.audition = null;
  studio.advanceCues = null;
  studio.catalog.syncDrafts(studio.project);
  for (const tab of studio.tabs[builderSpace])
    if (!studio.project?.configs[tab.config]) tab.config = "Release";
  if (!studio.project)
    for (const tab of studio.tabs[1])
      if (tab.layer === "Project") tab.layer = "Compare";
  for (const tab of studio.tabs[3])
    tab.selection = tab.selection?.filter((id) =>
      studio.catalog.records.has(id),
    );
  for (const tab of studio.tabs[3])
    if (!studio.catalog.records.has(tab.id)) {
      tab.id = "scene:" + tab.id.split(":")[1];
      tab.selection = [];
      tab.edit = false;
    }

  const stamp = JSON.stringify([
    studio.project?.packs,
    studio.project?.disabledPacks,
  ]);
  if (stamp !== studio.layerStamp) {
    const changed = studio.catalog.layers.apply(studio.project);
    studio.layerStamp = stamp;
    if (changed.size) studio.run(() => modelViewer().refreshLayers(changed));
  }

  const pictures = new Map<string, ProjectPicture>();
  for (const [id, edit] of Object.entries(studio.edited)) {
    if (!edit.png) continue;
    const image = studio.catalog.get(id).image,
      previousPicture = studio.pictures.get(image);
    if (previousPicture?.sha256 === edit.sha256) {
      pictures.set(image, previousPicture);
      continue;
    }
    const raw = unbase64(edit.png),
      decoded = pixels(raw);
    pictures.set(image, {
      sha256: edit.sha256,
      raw,
      w: decoded.width,
      h: decoded.height,
      data: new Uint8ClampedArray(decoded.data.buffer),
    });
  }
  if (
    pictures.size !== studio.pictures.size ||
    Array.from(pictures).some(
      ([key, edit]) => edit !== studio.pictures.get(key),
    )
  )
    studio.pictures = pictures;
  studio.textureDrafts.syncStaged();
  if (
    !studio.previewPictures.size &&
    !Object.values(studio.edited).some((edit) => edit.kind === "mesh")
  )
    studio.projectLayer = false;
  modelViewer().draw();
}
