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

// A live prop slot need not have the same index as a placement. Only suggest
// records supported by the captured scene, transform and draw material.
export function resolvePick(cat: Catalog, pick: RuntimePick) {
  const scene = pick.scene == null ? null : "scene:" + pick.scene;
  const model =
    pick.model == null
      ? null
      : "model:01-" + String(pick.model).padStart(4, "0") + "-00";
  const textures = pick.hash
    ? cat.list.filter(
        (r) => r.kind === "texture" && r.hashes.includes(pick.hash),
      )
    : [];
  const materials = new Set(
    textures.flatMap((t) => cat.refs(t.id).incoming.map((e) => e.from)),
  );
  const matches = [];
  if (scene && pick.kind === "PROP" && pick.position)
    for (const e of cat.refs(scene).outgoing) {
      const row = cat.records.get(e.to);
      if (
        !row ||
        !["placement", "scenery"].includes(row.kind) ||
        !materials.has("model:" + row.model)
      )
        continue;
      if (row.position.every((v, i) => v === pick.position[i]))
        matches.push(row.id);
    }
  return { scene, model, textures, matches };
}
export async function chooseRuntime(c: StudioController) {
  const info = await invoke<PlaytestSettings>("choose_runtime");
  if (info) {
    c.runtime = info;
    c.test = null;
    c.testBuild = null;
    c.update();
  }
}

function observe(c: StudioController, test: PlaytestState) {
  c.test = test;
  c.update();
  clearTimeout(c.testTimer);
  if (test.running)
    c.testTimer = setTimeout(async () => {
      try {
        const value = await invoke<PlaytestState>("test_state");
        if (c.test === test) observe(c, value);
      } catch (e) {
        if (c.test === test) {
          c.test = { ...test, running: false, exit: "Disconnected" };
          c.fail(e);
        }
      }
    }, 650);
}
export async function startTest(
  c: StudioController,
  build: PackageBuild,
  skip: boolean,
  trace = false,
) {
  if (c.busy || c.job || c.test?.running) return;
  const p = c.project!,
    config = build.configuration,
    runtime = c.runtime;
  requireThat(
    !c.secondary && runtime?.isolated && runtime.textures,
    "Choose a supported runtime in the main window.",
  );
  c.session!.assert(build.project, build.revision);
  const controller = new AbortController();
  c.job = { controller, label: "Checking playtest package · r" + p.revision };
  c.update();
  try {
    const result = await buildPack(c.cat, p, config, controller.signal);
    controller.signal.throwIfAborted();
    requireThat(
      build.sha256 === result.sha256,
      "Package changed. Verify this revision before launch.",
      "STALE",
    );
    c.session!.assert(build.project, build.revision);
    c.job = { label: "Starting isolated playtest" };
    c.update();
    const test = await invoke<PlaytestState>("test_start", result.bytes, {
      headers: {
        "x-runtime": runtime.digest,
        "x-skip": skip ? "1" : "0",
        "x-trace": trace ? "1" : "0",
      },
    });
    c.testBuild = build;
    observe(c, test);
  } finally {
    c.job = null;
    c.update();
  }
}
export async function stopTest(c: StudioController) {
  observe(c, await invoke<PlaytestState>("test_stop"));
}
