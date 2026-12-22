import { randomUUID } from "node:crypto";
import type { Change, Transaction, Project } from "../src/studio/types.ts";
import { request, type DesktopReply } from "./attach.ts";
import { Library } from "./library.ts";
import { hash, existing, save } from "./files.ts";
import { requireThat } from "../src/studio/catalog.ts";
import { Session } from "../src/studio/project.ts";
import type { Options } from "./options.ts";

export class ProjectSession {
  private readonly options: Options;
  private readonly library: Library;
  private session: Session | null = null;
  private savedFileHash: string | null = null;
  private desktopHistory: Pick<DesktopReply, "undo" | "redo"> = {};
  private pendingPreview: {
    token: string;
    transaction: Transaction;
    changes: Change[];
  } | null = null;

  constructor(options: Options, library: Library) {
    this.options = options;
    this.library = library;
  }

  get current() {
    return this.session?.current;
  }
  get dirty() {
    return this.session?.dirty;
  }
  get activeSession() {
    requireThat(this.session, "Open a project first", "NO_PROJECT");
    return this.session;
  }
  openFile(project: Project, savedFileHash: string) {
    this.session = new Session(this.library.catalog!, project);
    this.savedFileHash = savedFileHash;
    this.pendingPreview = null;
  }
  close(discard: boolean) {
    requireThat(
      this.options.connect || !this.activeSession.dirty || discard,
      "Save pending changes first",
      "DIRTY",
    );
    requireThat(
      !this.pendingPreview,
      "Finish the open transaction first",
      "BUSY",
    );
    this.savedFileHash = null;
    this.session = null;
  }
  async saveFile(project: Project, signal: AbortSignal) {
    this.savedFileHash = await save(
      this.options,
      project,
      this.savedFileHash,
      signal,
    );
    this.activeSession.saved = project;
  }
  stagePreview(transaction: Transaction, changes: Change[]) {
    const token = randomUUID();
    this.pendingPreview = { token, transaction, changes };
    return token;
  }
  async finishPreview(
    input: {
      source: string;
      project: string;
      revision: number;
      token: string;
      action: "commit" | "rollback";
    },
    signal: AbortSignal,
  ) {
    this.requireRevision(input);
    const preview = this.pendingPreview;
    requireThat(
      preview?.token === input.token,
      "Preview expired. Preview again.",
      "STALE",
    );
    // Discarding a preview must still work after the file changes on disk.
    if (input.action === "commit") {
      await this.assertFileUnchanged();
      signal.throwIfAborted();
      if (this.options.connect)
        await this.requestDesktop(input, "edit", { changes: preview.changes });
      else this.activeSession.commit(preview.transaction);
    }
    this.pendingPreview = null;
  }
  describeProject() {
    if (!this.session) return null;
    const project = this.session.current;
    return {
      id: project.id,
      name: project.name,
      source: project.source,
      revision: project.revision,
      dirty: this.session.dirty,
      pending: this.session.pending,
      edits: Object.keys(project.edits),
      reviews: Object.keys(project.reviews || {}),
      configs: project.configs,
      packs: project.packs,
      disabledPacks: project.disabledPacks,
      missingPacks: this.library.catalog!.layers.missing,
      undo: this.options.connect
        ? this.desktopHistory.undo
        : this.session.undo.at(-1)?.label,
      redo: this.options.connect
        ? this.desktopHistory.redo
        : this.session.redo.at(-1)?.label,
    };
  }
  async requestDesktop(
    input: { source: string; project?: string; revision?: number },
    action: string,
    params = {},
  ) {
    const value = await request(this.options.connect, {
      source: input.source,
      project: input.project,
      revision: input.revision,
      action,
      ...params,
    });
    if (action === "session") {
      this.pendingPreview = null;
      if (!value.current) this.session = null;
    }
    if (value.current) {
      this.session = new Session(
        this.library.catalog!,
        value.current,
        value.saved,
      );
      this.desktopHistory = { undo: value.undo, redo: value.redo };
    }
    this.library.catalog!.syncDrafts(this.session?.current);
    this.library.catalog!.layers.apply(this.session?.current);
    return value;
  }
  requireRevision(input: { project?: string; revision?: number }) {
    requireThat(
      input.project && input.revision != null,
      "Specify the project revision",
      "STALE",
    );
    requireThat(this.session, "Open a project first", "NO_PROJECT");
    this.session.assert(input.project, input.revision);
    return this.session.current;
  }
  async assertFileUnchanged() {
    if (!this.savedFileHash) return;
    const file = await existing(this.options.project);
    if (hash(file) === this.savedFileHash) return;
    let revision;
    try {
      const current = JSON.parse(file.toString());
      if (
        current.id === this.session?.current.id &&
        Number.isSafeInteger(current.revision)
      )
        revision = current.revision;
    } catch {
      /* Report a stale file without trusting its content. */
    }
    throw Object.assign(
      Error("Saved project changed. Reopen before editing."),
      {
        code: "STALE",
        revision,
      },
    );
  }
}
