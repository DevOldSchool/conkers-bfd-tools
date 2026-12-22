import type { Layer, Project } from "../types.ts";
import { invoke } from "@tauri-apps/api/core";
import type { StudioController } from "./StudioController.ts";

export function createTexturePacks(studio: StudioController) {
  async function relinkTexturePacks(project: Project) {
    for (const id of project.packs) {
      if (id === studio.catalog.pack) continue;
      try {
        const layer = await invoke<Layer>("attach_pack", { id });
        studio.catalog.layers.add(layer);
      } catch {
        studio.catalog.layers.local.delete(id);
        studio.issues.unshift(
          "Missing or changed pack " +
            id.slice(0, 12) +
            " • Use Texture packs to locate it",
        );
      }
    }
    studio.layerStamp = null;
  }
  async function attachTexturePack() {
    if (studio.secondary || studio.busy || studio.job) return false;
    studio.job = { label: "Checking texture pack" };
    studio.update();
    let pack;
    try {
      pack = await invoke<Layer>("attach_pack", { id: null });
    } finally {
      studio.job = null;
      studio.update();
    }
    if (!pack) return false;
    studio.catalog.layers.add(pack);
    studio.layerStamp = null;
    if (studio.project?.packs.includes(pack.id)) {
      studio.refreshProjectViews();
      studio.publish?.();
      studio.note("Texture pack linked");
      return true;
    }
    return setPackOrder(
      [pack.id, ...studio.catalog.layers.order.filter((id) => id !== pack.id)],
      studio.catalog.layers.disabled,
    );
  }
  async function setPackOrder(order: string[], disabled: string[]) {
    return studio.edit("Texture pack order", [
      { target: "packs", value: { order, disabled } },
    ]);
  }

  return {
    relinkTexturePacks,
    attachTexturePack: () => studio.attempt("packs", attachTexturePack),
    setPackOrder,
  };
}
