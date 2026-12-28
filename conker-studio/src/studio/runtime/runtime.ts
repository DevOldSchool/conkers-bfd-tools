import type { Catalog } from "../types.ts";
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
import { packageType } from "../pack/pack.ts";
import { modId } from "../pack/scriptMod.ts";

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
export async function startTest(
  studio: StudioController,
  build: PackageBuild,
  skip: boolean,
  trace = false,
) {
  if (studio.busy || studio.job || studio.test?.running) return;
  const project = studio.project!,
    config = build.configuration,
    runtime = studio.runtime;
  const isMod = packageType(project, config) === "nrm";
  requireThat(
    !studio.secondary &&
      runtime?.isolated &&
      (isMod ? runtime.mods : runtime.textures),
    "Choose a supported runtime in the main window.",
  );
  studio.session!.assert(build.project, build.revision);
  const controller = new AbortController();
  studio.job = {
    controller,
    label: "Checking playtest package · r" + project.revision,
  };
  studio.update();
  try {
    const result = await buildPack(
      studio.catalog,
      project,
      config,
      controller.signal,
    );
    controller.signal.throwIfAborted();
    requireThat(
      build.sha256 === result.sha256,
      "Package changed. Verify this revision before launch.",
      "STALE",
    );
    studio.session!.assert(build.project, build.revision);
    studio.job = { label: "Starting isolated playtest" };
    studio.update();
    const test = await invoke<PlaytestState>("test_start", result.bytes, {
      headers: {
        "x-runtime": runtime.digest,
        "x-skip": skip ? "1" : "0",
        "x-trace": trace ? "1" : "0",
        ...(isMod && { "x-mod": modId(project) }),
      },
    });
    studio.testBuild = build;
    observe(studio, test);
  } finally {
    studio.job = null;
    studio.update();
  }
}
export async function stopTest(studio: StudioController) {
  observe(studio, await invoke<PlaytestState>("test_stop"));
}
