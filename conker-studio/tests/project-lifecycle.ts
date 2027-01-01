// Project switches must never lose edits that the user has not chosen to drop.
// The native commands are replaced by an in-memory file with the same contract.
import assert from "node:assert/strict";
import { createCatalog } from "../src/studio/catalog.ts";
import {
  createProjectLifecycle,
  type ProjectFileHandle,
} from "../src/studio/controller/projectLifecycle.ts";
import type { StudioController } from "../src/studio/controller/StudioController.ts";
import { Session, createProject } from "../src/studio/project.ts";
import type { Change } from "../src/studio/types.ts";

interface TestFile {
  path: string;
  data: string;
  snapshot?: string;
}
interface CommandArguments {
  action: string;
  handle?: number;
  data?: string;
}
type Answer = string | boolean;

const catalog = createCatalog(
  { sourceId: "test", png: [], problems: [], hashes: {}, items: {} },
  {
    source: "test",
    pictures: [],
    logic: [],
    actors: [],
    motions: {},
    faces: {},
    attachments: {},
    part_motions: {},
    level_faces: {},
    level_decals: {},
    pinned: {},
    scene_alpha: {},
    issues: [],
    textures: [],
    audio: [],
    tables: {},
    scenes: [],
  },
);
const stageConfig: Change[] = [
  {
    target: "config:Extra",
    value: { version: "1.0.0", target: "rtz", dependencies: [], inputs: [] },
  },
];

function openStudio(answers: Answer[]) {
  const files: TestFile[] = [];
  const kept: string[] = [];
  const commands: string[] = [];
  const failures: string[] = [];
  const asked: string[] = [];
  let picked: number | null = null;
  let activationError = "";
  const invoke = async (command: string, args: CommandArguments) => {
    const { action, handle = 0, data } = args;
    if (command === "finish_close") {
      commands.push("finish_close");
      return;
    }

    assert.equal(command, "project_file");
    commands.push(action);
    const file = files[handle];
    switch (action) {
      case "create":
      case "open":
      case "loadRecent": {
        if (action === "create" && picked !== null) {
          files.push({ path: `project-${files.length}.cstudio`, data: data! });
          picked = files.length - 1;
        }

        const index = action === "loadRecent" ? handle : picked;
        return index === null
          ? null
          : { ...files[index], handle: index, expected: "saved" };
      }
      case "activate":
      case "activateSaved": {
        if (activationError) {
          throw activationError;
        }

        if (action === "activateSaved" && file.snapshot) {
          kept.push(file.snapshot);
          delete file.snapshot;
          return { readOnly: false, kept: "kept.cstudio" };
        }

        return { readOnly: false, kept: null };
      }
      case "snapshot":
        file.snapshot = JSON.stringify({
          expected: "saved",
          project: JSON.parse(data!),
        });
        return;
      case "save":
        file.data = data!;
        delete file.snapshot;
        return "saved";
      case "discard":
        delete file.snapshot;
        return;
      case "close":
        return;
    }

    throw Error("Unexpected action " + action);
  };
  Object.assign(globalThis, {
    window: { __TAURI_INTERNALS__: { invoke } },
  });
  const studio = {
    catalog,
    session: null as Session | null,
    disk: null as ProjectFileHandle | null,
    tabs: [[], [], [], [], [], [], []],
    pictures: new Map(),
    message: "",
    messageLink: null as string | null,
    texturePacks: { relinkTexturePacks: async () => {} },
    get project() {
      return this.session?.current;
    },
    get dirty() {
      return !!this.session?.dirty;
    },
    get edited() {
      return this.project?.edits ?? {};
    },
    ask: async (type: string) => {
      asked.push(type);
      assert.ok(answers.length, "Unexpected prompt " + type);
      return answers.shift()!;
    },
    note(message: string, link: string | null = null) {
      this.message = message;
      this.messageLink = link;
    },
    dismissMessage() {
      this.message = "";
      this.messageLink = null;
    },
    fail: (error: unknown) => {
      failures.push(error instanceof Error ? error.message : String(error));
    },
    attempt: async <T>(_action: string, work: () => T | Promise<T>) => work(),
    resolveFailure() {},
    update() {},
    open() {},
    refreshProjectViews() {},
    syncProjectLayer() {},
    textureDrafts: {
      unstaged: () => [] as { id: string }[],
      recovery: { clear: async () => {} },
    },
  };
  return {
    studio,
    files,
    kept,
    commands,
    failures,
    asked,
    projects: createProjectLifecycle(studio as unknown as StudioController),
    pick: (index: number | null) => (picked = index),
    failActivation: (message: string) => (activationError = message),
  };
}

// Leaves one saved project open with a single unsaved edit.
async function openEditedProject(answers: Answer[]) {
  const app = openStudio(["First", ...answers]);
  app.pick(0);
  assert.equal(await app.projects.switchProject("create"), true);
  assert.equal(await app.projects.edit("Stage", stageConfig), true);
  assert.ok(app.studio.dirty && app.files[0].snapshot);
  app.pick(null);
  app.commands.length = 0;
  app.asked.length = 0;
  return app;
}
type EditedApp = Awaited<ReturnType<typeof openEditedProject>>;
function assertEditsSurvive(app: EditedApp) {
  assert.ok(app.studio.dirty);
  assert.equal(app.studio.session!.undo.length, 1);
  assert.ok(app.files[0].snapshot, "The recovery copy is gone");
}

// Discard, then cancel the project name.
{
  const app = await openEditedProject(["discard", false]);
  assert.equal(await app.projects.switchProject("create"), false);
  assert.deepEqual(app.asked, ["unsaved", "name"]);
  assertEditsSurvive(app);
}
// Discard, then cancel the file dialog.
for (const action of ["create", "open"]) {
  const app = await openEditedProject(
    action === "create" ? ["discard", "Second"] : ["discard"],
  );
  assert.equal(await app.projects.switchProject(action), false);
  assertEditsSurvive(app);
}
// Discard, then choose a file that is not a valid project.
{
  const app = await openEditedProject(["discard"]);
  app.files.push({ path: "broken.cstudio", data: "{}" });
  await assert.rejects(app.projects.switchProject("loadRecent", 1));
  assertEditsSurvive(app);
}
// The new project cannot be activated after the old snapshot was dropped.
{
  const app = await openEditedProject(["discard"]);
  app.files.push({ path: "second.cstudio", data: app.files[0].data });
  app.failActivation("File changed. Reopen it.");
  await assert.rejects(async () => {
    try {
      await app.projects.switchProject("loadRecent", 1);
    } catch (error) {
      throw Error(String(error));
    }
  }, /Reopen/);
  assertEditsSurvive(app);
}
// Discard takes effect once another project opens, and on close.
{
  const app = await openEditedProject(["discard"]);
  const second = createProject(catalog, "Second");
  app.files.push({ path: "second.cstudio", data: JSON.stringify(second) });
  assert.equal(await app.projects.switchProject("loadRecent", 1), true);
  assert.equal(app.studio.project!.name, "Second");
  assert.equal(app.files[0].snapshot, undefined);
}
{
  const app = await openEditedProject(["discard"]);
  await app.projects.requestClose();
  assert.deepEqual(app.commands, ["discard", "finish_close"]);
}
// Texture edits outside the project get their own warning before closing.
{
  const app = await openEditedProject([false]);
  app.studio.textureDrafts.unstaged = () => [{ id: "texture:1" }];
  await app.projects.requestClose();
  assert.deepEqual([app.asked, app.commands], [["drafts"], []]);
}
// They can also be staged first. The project then asks to be saved as usual.
{
  const app = await openEditedProject(["stage", "discard"]);
  Object.assign(app.studio.textureDrafts, {
    unstaged: () => [{ id: "texture:1" }],
    stage: () => app.projects.edit("Stage", stageConfig),
  });
  await app.projects.requestClose();
  assert.deepEqual(app.asked, ["drafts", "unsaved"]);
  assert.equal(app.commands.at(-1), "finish_close");
}
// Studio stays open if they could not be staged.
{
  const app = await openEditedProject(["stage"]);
  Object.assign(app.studio.textureDrafts, {
    unstaged: () => [{ id: "texture:1" }],
    stage: async () => false,
  });
  await app.projects.requestClose();
  assert.deepEqual([app.asked, app.commands], [["drafts"], []]);
  assert.equal((app.studio as { closing?: boolean }).closing, false);
}
// Reopening the same project must not offer the discarded edits back.
{
  const app = await openEditedProject(["discard"]);
  assert.equal(await app.projects.switchProject("loadRecent", 0), true);
  assert.deepEqual(app.asked, ["unsaved"]);
  assert.ok(!app.studio.dirty && !app.files[0].snapshot);
}

// An edit made while another operation runs is refused with a message.
{
  const app = await openEditedProject([]);
  Object.assign(app.studio, { busy: true });
  assert.equal(await app.projects.edit("undo"), false);
  assert.match(app.studio.message, /not applied/);
  assert.ok(app.studio.dirty);
}

// Simulates a restart after a crash: the file and its recovery copy remain.
async function reopenAfterCrash(answers: Answer[], damage?: string) {
  const { files } = await openEditedProject([]);
  const app = openStudio(answers);
  app.files.push({ ...files[0], snapshot: damage ?? files[0].snapshot });
  return { app, opened: await app.projects.switchProject("loadRecent", 0) };
}
// Escape and Cancel answer false. Nothing opens and nothing moves.
{
  const { app, opened } = await reopenAfterCrash([false]);
  assert.equal(opened, false);
  assert.equal(app.studio.session, null);
  assert.ok(app.files[0].snapshot);
  assert.deepEqual(app.commands, ["loadRecent"]);
}
// The saved version opens, and later edits cannot replace the kept work.
{
  const { app, opened } = await reopenAfterCrash(["saved"]);
  assert.equal(opened, true);
  assert.ok(!app.studio.dirty);
  assert.match(app.studio.message, /kept\.cstudio/);
  await app.projects.edit("Stage", stageConfig);
  assert.equal(app.kept.length, 1);
  assert.equal(JSON.parse(app.kept[0]).project.revision, 1);
}
{
  const { app, opened } = await reopenAfterCrash(["recover"]);
  assert.equal(opened, true);
  assert.ok(app.studio.dirty && app.files[0].snapshot);
  assert.equal(app.kept.length, 0);
}
// Recovery that cannot be used is reported and kept, without a prompt.
for (const damage of [
  "{broken",
  JSON.stringify({ expected: "another", project: {} }),
]) {
  const { app, opened } = await reopenAfterCrash([], damage);
  assert.equal(opened, true);
  assert.deepEqual(app.kept, [damage]);
  assert.match(app.failures[0], /kept\.cstudio/);
}
// The saved message offers the project's changes, so it goes with the project.
{
  const app = await openEditedProject([]);
  await app.projects.saveProject();
  assert.equal(app.studio.messageLink, "changes");
  assert.equal(await app.projects.switchProject("close"), true);
  assert.equal(app.studio.message, "");
}
console.log("Project switch, discard and recovery passed.");
