import type { StudioController } from "../controller/StudioController.ts";
import type { ValuePlace } from "./eventProgram.ts";

/**
 * Value editing in the pseudocode. It stays on between scripts and ends with
 * the project it was started in.
 */
export interface ValueEditing {
  project: string;
  /** The number whose editor is open. */
  open: (ValuePlace & { script: string }) | null;
}

export const isEditingValues = (studio: StudioController) =>
  !!studio.project &&
  !studio.readOnly &&
  studio.valueEditing?.project === studio.project.id;

export function setEditingValues(studio: StudioController, isOn: boolean) {
  studio.valueEditing =
    isOn && studio.project ? { project: studio.project.id, open: null } : null;
  studio.update();
}

export function openValue(
  studio: StudioController,
  open: ValueEditing["open"],
) {
  if (!studio.project) return;
  studio.valueEditing = { project: studio.project.id, open };
  studio.update();
}
