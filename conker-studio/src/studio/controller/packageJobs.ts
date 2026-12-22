import { requireThat } from "../catalog.ts";
import { packageName } from "../pack/pack.ts";
import { buildPack, verifyPack } from "../pack/desktop-pack.ts";
import type { StudioController, PackageBuild } from "./StudioController.ts";

export function createPackageJobs(studio: StudioController) {
  const buildHistory: PackageBuild[] = [];
  async function verifyPackage(file: File) {
    if (!file || studio.job || studio.busy) return false;
    requireThat(
      file.size <= 192 * 1024 * 1024,
      "Choose a Studio package under 192 MiB",
    );
    const project = studio.project!,
      config = studio.tab.config,
      controller = new AbortController();
    studio.job = { controller, label: "Reading archive" };
    studio.update();
    try {
      const result = await verifyPack(
        studio.catalog,
        project,
        config,
        new Uint8Array(await file.arrayBuffer()),
        controller.signal,
        (completed, total) => {
          studio.job!.label =
            "Checking " + completed + " / " + total + " · r" + project.revision;
          studio.update();
        },
      );
      studio.session!.assert(project.id, project.revision);
      buildHistory.unshift({
        ...result.manifest,
        sha256: result.sha256,
        checked: true,
      });
      studio.note("Archive matches " + config + " • r" + project.revision);
      return true;
    } finally {
      studio.job = null;
      studio.update();
    }
  }
  async function buildPackage() {
    if (studio.job || studio.busy) return false;
    const controller = new AbortController(),
      project = studio.project!,
      config = studio.tab.config;
    studio.job = {
      controller,
      label: "Preparing " + config + " · r" + project.revision,
    };
    studio.update();
    try {
      const result = await buildPack(
        studio.catalog,
        project,
        config,
        controller.signal,
        (completed, total) => {
          studio.job!.label =
            "Packing " + completed + " / " + total + " · r" + project.revision;
          studio.update();
        },
      );
      controller.signal.throwIfAborted();
      studio.session!.assert(project.id, project.revision);
      studio.job = { label: "Choose a new archive name" };
      studio.update();
      const isSaved = await window.nativeViewer.saveExport(
        packageName(project, config),
        result.bytes,
      );
      if (isSaved) {
        buildHistory.unshift({ ...result.preview, sha256: result.sha256 });
        studio.note(
          "Archive verified • " + result.preview.entries.length + " files",
        );
      }
      return isSaved;
    } finally {
      studio.job = null;
      studio.update();
    }
  }

  return {
    buildHistory,
    buildPackage: () => studio.attempt("package", buildPackage),
    verifyPackage: (file: File) =>
      studio.attempt("package", () => verifyPackage(file)),
  };
}
