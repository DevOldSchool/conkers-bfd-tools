import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import type { StudioController } from "../controller/StudioController.ts";

/** Names the open project and its state in the title bar of the main window. */
export function useWindowTitle(studio: StudioController) {
  const { project, readOnly, dirty, secondary } = studio;
  const state = dirty ? " · Edited" : readOnly ? " · Read only" : "";
  const title = project ? project.name + state : "Conker Studio";
  useEffect(() => {
    // Rust names the secondary windows when it opens them.
    if (secondary) return;
    document.title = title;
    invoke("set_title", { title }).catch(studio.fail);
  }, [title, secondary]);
}
