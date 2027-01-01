import type { Change, Project } from "../types.ts";
import { invoke } from "@tauri-apps/api/core";
import {
  builderSpace,
  cutsceneSpace,
  requireThat,
  sceneSpace,
} from "../catalog.ts";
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
  snapshotModified?: number;
}
interface ProjectRevisions {
  saved: Project;
  current: Project;
  // Recovery work that is not being opened and must be kept elsewhere.
  hasUnusedRecovery: boolean;
  problem?: Error;
}
type UnsavedChoice = "cancel" | "continue" | "discard";
const projectFile = <T = void>(action: string, args: object | null = {}) =>
  invoke<T>("project_file", { action, ...args });

interface ActivatedProject {
  readOnly: boolean;
  readOnlyReason?: string | null;
  // File name of recovery work that was set aside.
  kept?: string | null;
}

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
      if (!(await settleTextureDrafts())) return;
      if (
        !studio.dirty &&
        !studio.busy &&
        !studio.job &&
        (studio.grant || studio.test?.running) &&
        !(await studio.ask("leave"))
      )
        return;
      const choice = await confirmUnsavedChanges();
      if (choice === "cancel") return;
      if (studio.grant) await studio.agentSettings(null);
      if (choice === "discard") await projectFile("discard", studio.disk);
      // A copy that cannot be removed is only offered again on the next start.
      await studio.textureDrafts.recovery.clear().catch(() => {});
      await invoke("finish_close");
    } finally {
      studio.closing = false;
    }
  }
  /** Stages or gives up texture edits. Returns false to stay open. */
  async function settleTextureDrafts() {
    const { unstaged, stage } = studio.textureDrafts;
    const textures = unstaged().map(({ id }) => id);
    if (!textures.length) return true;
    const choice = await studio.ask("drafts", { textures });
    if (choice !== "stage") return choice === "discard";
    // Closing refuses edits, and staging is one.
    studio.closing = false;
    if (!(await stage(textures)) || studio.closing) return false;
    studio.closing = true;
    return true;
  }
  // Discarding is left to the caller. The edits must survive if the user then
  // cancels the name prompt or file dialog that follows.
  async function confirmUnsavedChanges(): Promise<UnsavedChoice> {
    if (studio.busy || studio.job) {
      studio.note(
        (studio.job?.label || "Editor busy") +
          " · Wait or cancel before closing.",
      );
      return "cancel";
    }
    if (!studio.dirty) return "continue";
    const choice = await studio.ask("unsaved");
    if (choice === "discard") return "discard";
    if (choice !== "save") return "cancel";
    await saveProject();
    return "continue";
  }
  async function readProjectRevisions(
    selected: OpenedProjectFile,
  ): Promise<ProjectRevisions | null> {
    const saved = await validateProject(
      studio.catalog,
      JSON.parse(selected.data),
    );
    if (!selected.snapshot) {
      return { saved, current: saved, hasUnusedRecovery: false };
    }

    let snapshot: Project;
    try {
      snapshot = await readRecovery(selected, saved);
    } catch (error) {
      const problem = error instanceof Error ? error : Error(String(error));
      return { saved, current: saved, hasUnusedRecovery: true, problem };
    }

    const choice = await studio.ask("recover", {
      snapshot,
      modified: selected.snapshotModified,
    });
    if (choice === "recover") {
      return { saved, current: snapshot, hasUnusedRecovery: false };
    }

    return choice === "saved"
      ? { saved, current: saved, hasUnusedRecovery: true }
      : null;
  }
  async function readRecovery(selected: OpenedProjectFile, saved: Project) {
    const recovery = JSON.parse(selected.snapshot!);
    requireThat(
      !recovery.project || recovery.expected === selected.expected,
      "Recovery refers to a different saved file. Opening saved version.",
    );
    const snapshot = await validateProject(
      studio.catalog,
      recovery.project || recovery,
    );
    requireThat(
      snapshot.id === saved.id && snapshot.revision > saved.revision,
      "Recovery snapshot does not match the saved revision.",
    );
    return snapshot;
  }
  // The native side sets unused recovery work aside while it holds the lock,
  // before any edit here can write a new snapshot over it.
  async function activateProject(
    disk: ProjectFileHandle,
    hasUnusedRecovery: boolean,
    isDiscarding: boolean,
  ) {
    if (isDiscarding) await projectFile("discard", studio.disk);
    try {
      return await projectFile<ActivatedProject>(
        hasUnusedRecovery ? "activateSaved" : "activate",
        disk,
      );
    } catch (error) {
      // The previous project stays open, so its edits need a snapshot again.
      if (isDiscarding) {
        await persistProject("snapshot").catch(studio.fail);
      }

      throw error;
    }
  }
  function reportUnusedRecovery(kept?: string | null, problem?: Error) {
    const location = kept ? `Unsaved changes kept in “${kept}”` : "";
    if (problem) {
      studio.fail(Error([problem.message, location].filter(Boolean).join(" ")));
    } else if (location) {
      studio.note(location);
    }
  }
  async function switchProject(action: string, handle?: number) {
    const isSwitched = await studio.attempt("project", () =>
      openOrCloseProject(action, handle),
    );
    // Save As, or leaving the project, settles an earlier failed save.
    if (isSwitched) studio.resolveFailure("save");
    return isSwitched;
  }
  async function openOrCloseProject(action: string, handle?: number) {
    if (studio.test?.running) {
      studio.open("runtime");
      studio.note("Stop the playtest before switching projects.");
      return false;
    }
    if (studio.secondary) {
      studio.note("Use the main window to switch projects");
      return false;
    }
    const choice =
      action === "copy" ? "continue" : await confirmUnsavedChanges();
    if (choice === "cancel") return false;
    const isDiscarding = choice === "discard";
    if (studio.busy || studio.job) return false;
    if (studio.grant) await studio.agentSettings(null);
    if (action === "close") {
      if (isDiscarding) await projectFile("discard", studio.disk);
      await projectFile("close");
      // Its button opens the changes of the project that just closed.
      if (studio.messageLink === "changes") studio.dismissMessage();
      studio.session = null;
      studio.disk = null;
      studio.readOnly = false;
      studio.refreshProjectViews();
      for (const tab of [
        ...studio.tabs[sceneSpace],
        ...studio.tabs[cutsceneSpace],
      ]) {
        tab.edit = false;
        tab.surface = "Original";
      }
      studio.tabs[1].forEach((tab) => (tab.layer = "Compare"));
      studio.publish?.();
      studio.open(null);
      return true;
    }
    let project;
    if (action === "create") {
      const name = await studio.ask("name");
      if (typeof name !== "string" || !name) return false;
      project = createProject(studio.catalog, name);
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
      // Reopening the same project would offer back the edits just discarded.
      if (isDiscarding && selected.path === studio.path) {
        delete selected.snapshot;
      }

      const revisions = await readProjectRevisions(selected);
      if (!revisions) return false;
      const { saved, hasUnusedRecovery, problem } = revisions;
      const disk = { handle: selected.handle, expected: selected.expected };
      const { readOnly, readOnlyReason, kept } = await activateProject(
        disk,
        hasUnusedRecovery,
        isDiscarding,
      );

      studio.readOnly = readOnly;
      studio.disk = disk;
      studio.path = selected.path;
      const current = readOnly ? saved : revisions.current;
      await studio.texturePacks.relinkTexturePacks(current);
      studio.session = new Session(studio.catalog, current, saved);
      studio.affected = [];
      studio.tabs[3].forEach((tab) => (tab.edit = false));
      studio.tabs[builderSpace].forEach((tab) => (tab.config = "Release"));
      studio.modal = null;
      studio.refreshProjectViews();
      studio.syncProjectLayer();
      if (current !== saved && !readOnly) await persistProject("snapshot");
      studio.publish?.();
      if (readOnly)
        studio.note(
          "Read only • " +
            (readOnlyReason ?? "Another editor owns this project"),
        );
      if (studio.catalog.layers.missing.length)
        studio.note(
          "Project pack unavailable • Preview uses the next available layer",
        );
      reportUnusedRecovery(kept, problem);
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
  function saveProject() {
    return studio.attempt("save", writeProject);
  }
  async function writeProject() {
    if (studio.secondary) return studio.relay("save");
    if (studio.busy) return false;
    if (!studio.session) return switchProject("create");
    requireThat(!studio.readOnly, "Use Save As for read-only projects");
    studio.busy = true;
    studio.update();
    try {
      await persistProject("save").catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        throw Error(`“${studio.project!.name}” wasn’t saved. ${reason}`, {
          cause: error,
        });
      });
      studio.publish?.();
      studio.note("Saved revision " + studio.revision, "changes");
      return true;
    } finally {
      studio.busy = false;
      studio.update();
    }
  }
  function reportSkippedEdit() {
    studio.note("Change not applied. Studio was still working, so try again.");
  }
  function editProject(...args: Parameters<typeof applyProjectEdit>) {
    return studio.attempt("edit", () => applyProjectEdit(...args));
  }
  async function applyProjectEdit(
    label: string,
    changes?: Change[],
    expected = studio.project,
    author = "User",
  ) {
    if (studio.busy || studio.prompt || studio.closing) {
      reportSkippedEdit();
      return false;
    }

    if (!(await ensureWritableProject())) return false;
    // Another edit can start while the first project is being created.
    if (studio.readOnly || studio.busy) {
      reportSkippedEdit();
      return false;
    }

    const project = expected || studio.project!;
    studio.busy = true;
    studio.update();
    try {
      if (studio.secondary) return await studio.relay("edit", label, changes);
      // Do not expose a revision to other windows or agents until its recovery
      // snapshot is durable. A failed write leaves selection and history intact.
      const nextSession = new Session(
        studio.catalog,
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
        Object.values(studio.edited).some((edit) => edit.kind === "mesh")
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
    edit: editProject,
    showRecentProjects,
  };
}
