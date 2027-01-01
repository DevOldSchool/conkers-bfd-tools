import type { Asset, Catalog } from "../types.ts";
import type {
  StudioController,
  PackageBuild,
  RuntimePick,
  PlaytestSettings,
  PlaytestState,
} from "../controller/StudioController.ts";
import { invoke } from "@tauri-apps/api/core";
import { requireThat } from "../catalog.ts";
import { buildPack } from "../pack/desktop-pack.ts";
import { packageType, plan } from "../pack/pack.ts";
import { buildScriptMod, modId } from "../pack/scriptMod.ts";
import { profile } from "../project.ts";
import { isScriptEdit } from "../scripts/scriptPatch.ts";
import { scriptScenes } from "../scripts/scriptScenes.ts";

// A live prop slot need not have the same index as a placement. Only suggest
// records supported by the captured scene, transform and draw material.
export function resolvePick(catalog: Catalog, pick: RuntimePick) {
  const scene = pick.scene == null ? null : "scene:" + pick.scene;
  const model =
    pick.model == null
      ? null
      : "model:01-" + String(pick.model).padStart(4, "0") + "-00";
  const textures = pick.hash
    ? catalog.list.filter(
        (row) => row.kind === "texture" && row.hashes.includes(pick.hash),
      )
    : [];
  const materials = new Set(
    textures.flatMap((row) =>
      catalog.refs(row.id).incoming.map((edge) => edge.from),
    ),
  );
  const matches = [];
  if (scene && pick.kind === "PROP" && pick.position)
    for (const edge of catalog.refs(scene).outgoing) {
      const row = catalog.records.get(edge.to);
      if (
        !row ||
        !["placement", "scenery"].includes(row.kind) ||
        !materials.has("model:" + row.model)
      )
        continue;
      if (
        row.position.every(
          (coordinate, axis) => coordinate === pick.position[axis],
        )
      )
        matches.push(row.id);
    }
  return { scene, model, textures, matches };
}
export async function chooseRuntime(studio: StudioController) {
  const info = await invoke<PlaytestSettings>("choose_runtime");
  if (info) {
    studio.runtime = info;
    studio.test = null;
    studio.testBuild = null;
    studio.testScript = null;
    studio.update();
  }
}

function observe(studio: StudioController, test: PlaytestState) {
  studio.test = test;
  studio.update();
  clearTimeout(studio.testTimer);
  if (test.running)
    studio.testTimer = setTimeout(async () => {
      try {
        const value = await invoke<PlaytestState>("test_state");
        if (studio.test === test) observe(studio, value);
      } catch (error) {
        if (studio.test === test) {
          studio.test = { ...test, running: false, exit: "Disconnected" };
          studio.fail(error);
        }
      }
    }, 650);
}
/** Why this Recomp cannot run a test, or null when it can. */
export function runtimeProblem(runtime: PlaytestSettings, isMod: boolean) {
  if (!runtime.isolated)
    return "This Recomp is too old for playtests. It cannot keep a test separate from your saves. Choose a version newer than v0.1.3-beta.1.";
  if (isMod && !runtime.mods)
    return "This Recomp cannot load code mods. Choose a newer version.";
  if (!isMod && !runtime.textures)
    return "This Recomp cannot load texture packs. Choose a newer version.";
  return null;
}
/** Builds a package and starts the game with it. */
async function launch(
  studio: StudioController,
  {
    isMod,
    skip,
    trace,
    script = null,
    build,
  }: {
    isMod: boolean;
    skip: boolean;
    trace: boolean;
    /** The script that the test was started from. */
    script?: Asset | null;
    build: (signal: AbortSignal) => ReturnType<typeof buildPack>;
  },
) {
  const project = studio.project!,
    { id, revision } = project,
    runtime = studio.runtime;
  requireThat(
    !studio.secondary && runtime && !runtimeProblem(runtime, isMod),
    "Choose a supported runtime in the main window.",
  );
  const controller = new AbortController();
  studio.job = {
    controller,
    label: "Checking playtest package · r" + revision,
  };
  studio.update();
  try {
    const result = await build(controller.signal);
    controller.signal.throwIfAborted();
    studio.session!.assert(id, revision);
    studio.job = { label: "Starting isolated playtest" };
    studio.update();
    if (studio.test?.running) await stopTest(studio);
    const test = await invoke<PlaytestState>("test_start", result.bytes, {
      headers: {
        "x-runtime": runtime.digest,
        "x-skip": skip ? "1" : "0",
        "x-trace": trace ? "1" : "0",
        ...(isMod && { "x-mod": modId(project) }),
      },
    });
    studio.testBuild = { ...result.preview, sha256: result.sha256 };
    studio.testScript = script;
    observe(studio, test);
  } finally {
    studio.job = null;
    studio.update();
  }
}
export async function startTest(
  studio: StudioController,
  build: PackageBuild,
  skip: boolean,
  trace = false,
) {
  if (studio.busy || studio.job || studio.test?.running) return;
  studio.session!.assert(build.project, build.revision);
  const project = studio.project!,
    config = build.configuration;
  await launch(studio, {
    isMod: packageType(project, config) === "nrm",
    skip,
    trace,
    build: async (signal) => {
      const result = await buildPack(studio.catalog, project, config, signal);
      requireThat(
        build.sha256 === result.sha256,
        "Package changed. Verify this revision before launch.",
        "STALE",
      );
      return result;
    },
  });
}

const scriptTest = "Script test";

/** These end at once unless the menu set up a match. */
export const isMultiplayerEvent = ({ kind, native }: Asset) =>
  kind === "program" && native >= 184 && native <= 190;

/** The game opens this event in a scene that does not load its script. */
const BEACH_ESCAPE = 140;

/** The scene of the title menu, which a test starts in. */
const TITLE_SCENE = 29;
/** The game leaves these scenes for another one before the cutscene is over. */
const INTERRUPTED: Record<number, number[]> = {
  24: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22],
  34: [2, 3],
  51: [1],
};

/** Whether a test can go straight to a script. */
export const opensDirectly = (row: Asset) =>
  row.kind === "script"
    ? row.length > 0 &&
      row.scene !== TITLE_SCENE &&
      !INTERRUPTED[row.scene]?.includes(row.native)
    : scriptScenes(row).length > 0 &&
      !isMultiplayerEvent(row) &&
      row.native !== BEACH_ESCAPE;

/** Clicking a button also applies a number that was still being typed. */
function pendingEdit(studio: StudioController) {
  return new Promise<void>((resolve) => {
    if (!studio.busy) return resolve();
    const unsubscribe = studio.subscribe(() => {
      if (studio.busy) return;
      unsubscribe();
      resolve();
    });
  });
}

/**
 * Starts the game with every edited script of the project, at the cutscene or
 * event that `row` belongs to, and replaces a test that is running. The package
 * is temporary, so the project and its build configurations stay as they are.
 */
export const tryScripts = (studio: StudioController, row: Asset) =>
  studio.attempt("playtest", () => testScripts(studio, row));
async function testScripts(studio: StudioController, row: Asset) {
  await pendingEdit(studio);
  if (studio.job) return false;
  if (!studio.runtime || runtimeProblem(studio.runtime, true)) {
    // Recomp cannot be changed under a running test.
    if (studio.test?.running) await stopTest(studio);
    await chooseRuntime(studio);
  }
  const { runtime } = studio;
  if (!runtime) return false;
  const problem = runtimeProblem(runtime, true);
  requireThat(!problem, problem!);
  const project = studio.project!;
  const inputs = Object.keys(project.edits).filter((id) =>
    isScriptEdit(project.edits[id]),
  );
  const preview = plan(
    studio.catalog,
    {
      ...project,
      configs: { [scriptTest]: { ...profile("nrm"), inputs } },
    },
    scriptTest,
  );
  requireThat(!preview.errors.length, preview.errors.join(" • "));
  await launch(studio, {
    isMod: true,
    skip: runtime.skipIntro,
    trace: false,
    script: row,
    build: (signal) =>
      buildScriptMod(
        studio.catalog,
        project,
        preview,
        signal,
        undefined,
        opensDirectly(row) ? row : undefined,
      ),
  });
  return true;
}

/** The scenes that load the scripts of a build. */
export const testScenes = (catalog: Catalog, build: PackageBuild) => [
  ...new Set(
    build.files.flatMap(({ id }) => {
      const script = catalog.records.get(id);
      return script ? scriptScenes(script) : [];
    }),
  ),
];
export async function stopTest(studio: StudioController) {
  observe(studio, await invoke<PlaytestState>("test_stop"));
}
