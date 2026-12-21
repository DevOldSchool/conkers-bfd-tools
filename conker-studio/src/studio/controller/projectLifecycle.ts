import type { Change } from "../types.ts";
import { invoke } from "@tauri-apps/api/core";
import { requireThat } from "../catalog.ts";
import {
  Session,
  createProject,
  copyProject,
  validateProject,
} from "../project.ts";
import type { StudioController } from "./StudioController.ts";

export interface ProjectFileHandle {
  handle: number;
  expected: string;
}
interface OpenedProjectFile extends ProjectFileHandle {
  path: string;
  data: string;
  snapshot?: string;
}
const projectFile = <T = void>(action: string, args: object | null = {}) =>
  invoke<T>("project_file", { action, ...args });

export function createProjectLifecycle(studio: StudioController) {
  async function ensureWritableProject() {
    if (studio.secondary && !studio.project) {
      studio.note("Open a project in the main window first");
      return false;
    }
    if (studio.project) {
      requireThat(!studio.readOnly, "Read-only project. Use Save As.");
      return true;
    }
    const choice = await studio.ask("first");
    if (typeof choice !== "string" || !choice) return false;
    return switchProject(choice);
  }
  async function requestClose() {
    if (studio.closing || studio.prompt || studio.secondary) return;
    studio.closing = true;
    try {
      if (
        !studio.dirty &&
        !studio.busy &&
        !studio.job &&
        (studio.grant || studio.test?.running) &&
        !(await studio.ask("leave"))
      )
        return;
      if (!(await confirmUnsavedChanges())) return;
      if (studio.grant) await studio.agentSettings(null);
      await invoke("finish_close");
    } finally {
      studio.closing = false;
    }
  }
  async function confirmUnsavedChanges() {
    if (studio.busy || studio.job) {
      studio.note(
        (studio.job?.label || "Editor busy") +
          " · Wait or cancel before closing.",
      );
      return false;
    }
    if (!studio.dirty) return true;
    const choice = await studio.ask("unsaved");
    if (typeof choice !== "string" || !choice) return false;
    if (choice === "save") await saveProject();
    if (choice === "discard") {
      await projectFile("discard", studio.disk);
      studio.session = new Session(studio.cat, studio.session!.saved);
      studio.refreshProjectViews();
      studio.publish?.();
      studio.update();
    }
    return true;
  }
  async function readProjectRevisions(selected: OpenedProjectFile) {
    const saved = await validateProject(studio.cat, JSON.parse(selected.data));
    let current = saved;
    if (selected.snapshot) {
      try {
        const recovery = JSON.parse(selected.snapshot);
        requireThat(
          !recovery.project || recovery.expected === selected.expected,
          "Recovery refers to a different saved file. Opening saved version.",
        );
        const snapshot = await validateProject(
          studio.cat,
          recovery.project || recovery,
        );
        requireThat(
          snapshot.id === saved.id && snapshot.revision > saved.revision,
          "Recovery snapshot does not match the saved revision",
        );
        if (await studio.ask("recover", { snapshot })) current = snapshot;
      } catch (e) {
        studio.fail(e);
      }
    }
    return { saved, recovered: current };
  }
  async function switchProject(action: string, handle?: number) {
    if (studio.test?.running) {
      studio.open("runtime");
      studio.note("Stop the playtest before switching projects.");
      return false;
    }
    if (studio.secondary) {
      studio.note("Use the main window to switch projects");
      return false;
    }
    if (action !== "copy" && !(await confirmUnsavedChanges())) return false;
    if (studio.busy || studio.job) return false;
    if (studio.grant) await studio.agentSettings(null);
    if (action === "close") {
      await projectFile("close");
      studio.session = null;
      studio.disk = null;
      studio.readOnly = false;
      studio.refreshProjectViews();
      studio.tabs[3].forEach((tab) => {
        tab.edit = false;
        tab.surface = "Original";
      });
      studio.tabs[1].forEach((tab) => (tab.layer = "Compare"));
      studio.publish?.();
      studio.open(null);
      return true;
    }
    let project;
    if (action === "create") {
      const name = await studio.ask("name");
      if (typeof name !== "string" || !name) return false;
      project = createProject(studio.cat, name);
    } else if (action === "copy") project = copyProject(studio.project!);
    studio.busy = true;
    studio.update();
    try {
      const selected = await projectFile<OpenedProjectFile | null>(
        project ? "create" : action,
        {
          handle,
          data: project ? JSON.stringify(project) : undefined,
        },
      );
      if (!selected) return false;
      const { saved, recovered } = await readProjectRevisions(selected);
      const disk = { handle: selected.handle, expected: selected.expected };
      const { readOnly } = await projectFile<{ readOnly: boolean }>(
        "activate",
        disk,
      );

      studio.readOnly = readOnly;
      studio.disk = disk;
      studio.path = selected.path;
      const current = readOnly ? saved : recovered;
      await studio.texturePacks.relinkTexturePacks(current);
      studio.session = new Session(studio.cat, current, saved);
      studio.affected = [];
      studio.tabs[3].forEach((tab) => (tab.edit = false));
      studio.tabs[4].forEach((tab) => (tab.config = "Release"));
      studio.modal = null;
      studio.refreshProjectViews();
      studio.projectLayer =
        studio.pictures.size > 0 ||
        Object.values(studio.edited).some((v) => v.kind === "mesh");
      if (current !== saved && !readOnly) await persistProject("snapshot");
      studio.publish?.();
      if (readOnly) studio.note("Read only • Another editor owns this project");
      if (studio.cat.layers.missing.length)
        studio.note(
          "Project pack unavailable • Preview uses the next available layer",
        );
      return true;
    } finally {
      studio.busy = false;
      studio.update();
    }
  }
  async function persistProject(
    action: "snapshot" | "discard" | "save",
    project = studio.project,
  ) {
    const result = await projectFile<string>(action, {
      ...studio.disk,
      data: action === "discard" ? undefined : JSON.stringify(project),
    });
    if (action === "save") {
      studio.disk!.expected = result;
      studio.session!.saved = studio.project!;
    }
  }
  async function saveProject() {
    if (studio.secondary) return studio.relay("save");
    if (studio.busy) return;
    if (!studio.session) return switchProject("create");
    requireThat(!studio.readOnly, "Use Save As for read-only projects");
    studio.busy = true;
    studio.update();
    try {
      await persistProject("save");
      studio.publish?.();
      studio.note("Saved revision " + studio.revision);
    } finally {
      studio.busy = false;
      studio.update();
    }
  }
  async function applyProjectEdit(
    label: string,
    changes?: Change[],
    expected = studio.project,
    author = "User",
  ) {
    if (studio.busy || studio.prompt || studio.closing || studio.readOnly)
      return false;
    if (!(await ensureWritableProject()) || studio.readOnly || studio.busy)
      return false;
    const project = expected || studio.project!;
    studio.busy = true;
    studio.update();
    try {
      if (studio.secondary) return await studio.relay("edit", label, changes);
      // Do not expose a revision to other windows or agents until its recovery
      // snapshot is durable. A failed write leaves selection and history intact.
      const nextSession = new Session(
        studio.cat,
        studio.project!,
        studio.session!.saved,
      );
      nextSession.undo = [...studio.session!.undo];
      nextSession.redo = [...studio.session!.redo];
      if (changes)
        nextSession.commit(
          await nextSession.preview(
            project.id,
            project.revision,
            changes,
            label,
            author,
          ),
        );
      else
        nextSession.step(
          label as "undo" | "redo",
          project.id,
          project.revision,
        );
      await persistProject(
        nextSession.dirty ? "snapshot" : "discard",
        nextSession.current,
      );
      studio.affected =
        (label === "undo" ? nextSession.redo : nextSession.undo).at(-1)
          ?.targets || [];
      studio.session = nextSession;
      studio.refreshProjectViews();
      if (
        studio.pictures.size ||
        Object.values(studio.edited).some((v) => v.kind === "mesh")
      )
        studio.projectLayer = true;
      studio.publish?.();

      return true;
    } finally {
      studio.busy = false;
      studio.update();
    }
  }
  async function showRecentProjects() {
    if (studio.secondary) {
      studio.note("Manage projects in the main window");
      return;
    }
    studio.recentPaths = await projectFile<string[]>("recent");
    studio.open("project");
  }

  return {
    ensureWritableProject,
    requestClose,
    switchProject,
    saveProject,
    edit: applyProjectEdit,
    showRecentProjects,
  };
}
