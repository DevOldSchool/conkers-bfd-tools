import type { PosedGeometry, ViewerCanvas } from "../src/viewer/viewerTypes.ts";
import { pickupRadius } from "../src/studio/scenes/collision.ts";
import { triggerOrientation } from "../src/studio/scenes/volumes.ts";
import { PerspectiveCamera, Vector3 } from "three";
declare const studio: import("../src/studio/controller/StudioController.ts").StudioController;
/** Each sound that started, once a test listens for them. */
declare const heard: {
  offset: number;
  frames: number;
  rate: number;
  loop: boolean;
  stops: number;
}[];
declare const usualFace: import("../src/studio/types.ts").FaceModel;
declare const usualEyes: import("../src/studio/types.ts").AttachedPart[];
import { displayText } from "../src/studio/audio/dialogue.ts";
// Release-webview integration test. Chromium intercepts all requests locally.
// Use the actual native reader and application, with memory-only file dialogs.

import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { encode } from "fast-png";
import { Library } from "../mcp/library.ts";
import {
  buildPack,
  flip,
  pixels,
  verifyPack,
} from "../src/studio/pack/pack.ts";

import type { TextureEdit } from "../src/studio/types.ts";
import { behaviorTable } from "../src/studio/scripts/behaviorNames.ts";
import { overrideKeys } from "../src/studio/textures/textureKeys.ts";
import { chromium, type Locator } from "playwright";
import { closeStudio, createStudioPage, origin } from "./studioPage.ts";
const library = new Library({
  rom: process.env.TEST_ROM,
  pack: process.env.TEST_PACK,
});
const browser = await chromium.launch({
  executablePath: process.env.TEST_CHROMIUM,
  headless: true,
});
try {
  const { page, catalog, errors, counts } = await createStudioPage(
    browser,
    library,
  );
  const click = (name: string | RegExp) =>
    page
      .getByRole("button", { name, exact: typeof name === "string" })
      .first()
      .click();
  const wait = (condition: () => unknown) => page.waitForFunction(condition);
  const showLayers = async () => {
    const isShown = await page
      .getByLabel("Collision", { exact: true })
      .isVisible();
    if (!isShown) {
      await page.getByText(/^Viewport layers/).click();
    }
  };
  const waitForScene = async () =>
    page.evaluate(async () => {
      await studio.sceneReady;
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const { id, center, distance, angle, tilt, query, layers } = studio.tab;
      return { id, center, distance, angle, tilt, query, layers };
    });
  const sceneFrame = async () => {
    const frame = await waitForScene();
    const { center, distance } = frame;
    assert(center && distance != null, "Missing scene camera");
    return { ...frame, center, distance };
  };
  // The behaviors an actor accepts come from the same table as its motions.
  const routes = catalog.list.filter(
    (row) =>
      row.kind === "route" && row.model.startsWith("01-") && row.table != null,
  );
  assert(routes.length > 1000);
  for (const { id, model, table } of routes)
    assert.equal(behaviorTable(Number(model.slice(3, 7))), table, id);
  await page.goto(origin);
  await page.locator(".workspace-rail").waitFor();
  assert.equal(
    await page.evaluate(() => studio.catalog.list.length),
    catalog.list.length,
  );
  assert.equal(await page.evaluate(() => studio.project), undefined);
  const selectedBack = (mode: string) =>
    page.locator(`[data-do="back:${mode}"][aria-pressed=true]`).waitFor();
  await selectedBack("auto");
  await page.keyboard.press("b");
  await selectedBack("show");
  await page.locator('[data-do="resetStyle"]').click();
  await selectedBack("auto");
  assert.deepEqual(
    await page.evaluate(async () => {
      const mixed = await window.modelDesk.mesh("04-0024-02");
      const chocolate = await window.modelDesk.mesh("03-0003-00");
      const conker = await window.modelDesk.mesh("01-0000-00");
      return [
        mixed.parts.some((part) => part.cullBack === true),
        mixed.parts.some((part) => part.cullBack === false),
        chocolate.parts.every((part) => part.cullBack === true),
        conker.parts.every((part) => part.cullBack === false),
      ];
    }),
    [true, true, true, true],
  );
  // Check visible pixels and software picking on the same back-facing faces.
  const visibility = await page.evaluate(() => {
    const camera = {
      center: [0, 0, 0],
      yaw: 0,
      pitch: 0,
      zoom: 1,
      x: 0,
      y: 0,
      extent: [120, 40],
      perspectiveExtent: [120, 40],
      radius: 60,
      distance: 120,
    };
    const projection = window.modelDesk.cameraProjection(camera, 120, 40, {
      margin: 1,
    });
    const points = [-40, 0, 40].flatMap((x) =>
      [
        [x - 14, -14],
        [x, 14],
        [x + 14, -14],
      ].map(([x, y]) => [x, y, 0, 0, 0, 255, 255, 255]),
    );
    const geometry: PosedGeometry = {
      skinMatrices: [],
      min: [-54, -14, 0],
      max: [54, 14, 0],
      center: [0, 0, 0],
      span: [108, 28, 0],
      groups: [
        {
          part: {
            image: "",
            texture: 0,
            n: 0,
            wrap: [],
            vertices: points,
            index: 0,
            indices: points.map((_, i) => i),
            cullBack: "BD?",
          },
          points,
        },
      ],
    };
    let canvas = document.createElement("canvas");
    canvas.dataset.n = "3";
    const cpu: ViewerCanvas = document.createElement("canvas");
    cpu.width = 120;
    cpu.height = 40;
    return ["auto", "show", "hide", "tint"].map((back) => {
      const options = { proj: projection, back, untextured: true };
      canvas = window.nativeViewer.draw(canvas, geometry, options);
      const gl = canvas.getContext("webgl2");
      if (!gl) throw Error("Missing WebGL2");
      window.modelDesk.drawSoftwareMesh(cpu, geometry, camera, options);
      return [20, 60, 100].map((x) => {
        const pixel = new Uint8Array(4);
        gl.readPixels(x, 20, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return [Number(pixel[3] > 0), cpu._buf!.ids[20 * 120 + x]];
      });
    });
  });
  assert.deepEqual(
    visibility,
    [
      [0, 1, 1],
      [1, 1, 1],
      [0, 0, 0],
      [1, 1, 1],
    ].map((row) => row.map((value) => [value, value])),
  );
  const nativeMenu = (detail: string) =>
    page.evaluate(
      (detail) =>
        window.dispatchEvent(new CustomEvent("studio-menu", { detail })),
      detail,
    );
  await nativeMenu("credits");
  const credits = page.getByRole("dialog", { name: "Credits & Licenses" });
  await credits.waitFor();
  assert.match(
    await credits.getByLabel("Studio and mpg123 source code").inputValue(),
    /releases\/download\/v([0-9.]+)\/Conker-Studio-\1-source\.tar\.gz$/,
  );
  assert.match(
    await credits.getByLabel("Third-party notices").inputValue(),
    /GNU LESSER GENERAL PUBLIC LICENSE/,
  );
  await page.keyboard.press("Escape");
  await credits.waitFor({ state: "hidden" });
  // One bar holds the four model pages and their actions. It must fit without
  // scrolling at the desktop minimum width.
  const viewBar = page.locator(".view-bar");
  const modes = viewBar.locator(".segmented-control button");
  assert.deepEqual(await modes.allTextContents(), [
    "Gallery",
    "Model",
    "Animation",
    "Compare",
  ]);
  for (const width of [1500, 760]) {
    await page.setViewportSize({ width, height: 960 });
    assert(
      await viewBar.evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth &&
          (element as HTMLElement).offsetHeight === 44,
      ),
    );
  }
  await page.setViewportSize({ width: 1500, height: 960 });
  await modes.first().focus();
  await page.keyboard.press("Tab");
  assert(
    await modes
      .nth(1)
      .evaluate((element) => element === document.activeElement),
  );
  // A lone view needs no tabs, and an untroubled session no status.
  assert.equal(await page.locator(".workspace-tabs").count(), 0);
  assert.equal(await page.locator(".workspace-rail > button").count(), 0);
  assert.equal(await page.title(), "Conker Studio");
  const related = page.getByRole("button", { name: "Related", exact: true });
  await related.click();
  assert.equal(await related.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  assert.equal(await related.getAttribute("aria-expanded"), "false");
  assert(
    await related.evaluate((element) => element === document.activeElement),
  );
  for (const workspace of ["Textures", "Audio", "Cutscenes"]) {
    await click(workspace);
    const selected = page.locator(
      '.asset-library .asset-row[aria-pressed="true"]',
    );
    await selected.waitFor();
    assert(
      await selected.isVisible(),
      workspace + " should open on an asset shown in its library",
    );
    console.log(workspace, await page.evaluate(() => studio.row?.label));
  }
  // Scripts have their own place in the rail, with a list to browse.
  await click("Scripts");
  await page.locator(".event-pseudocode ol").first().waitFor();
  const scriptRows = page.locator(".asset-library .asset-row");
  await page.getByLabel("Script type").selectOption("program");
  await page.getByLabel("Filter scripts").fill("program:30");
  await scriptRows.filter({ hasText: "Event program 30" }).first().click();
  await page
    .locator(".code-link", { hasText: "Been to the cabin" })
    .first()
    .click();
  await wait(() => studio.row?.id === "program:41");
  assert.equal(await page.evaluate(() => studio.tab.query), "program:30");
  await click("Back");
  await wait(() => studio.row?.id === "program:30");
  await page
    .getByRole("button", { name: "Show the stored command at 0xA2" })
    .click();
  await page.getByText("Push argument · Operation 24").first().waitFor();
  await page.getByLabel("Filter scripts").fill("");
  await page.getByLabel("Script scene").selectOption("6");
  assert(
    await page.evaluate(() =>
      studio.catalog.get("program:30").scenes.includes(6),
    ),
  );
  await scriptRows.filter({ hasText: "Event program 30" }).first().waitFor();
  await click("Audio");
  // The first sound in the US ROM has no sample, so Audio skips it.
  await page.getByRole("button", { name: "Play range" }).waitFor();
  await click("Models");
  await wait(() => studio.space === 0 && !studio.restoring);
  await nativeMenu("settings");
  const preferences = page.getByRole("dialog", { name: "Settings & layout" });
  await preferences.waitFor();
  await nativeMenu("workspace-4");
  assert.equal(await page.evaluate(() => studio.space), 0);
  await page.keyboard.press("Escape");
  await preferences.waitFor({ state: "hidden" });
  await page.keyboard.press("Meta+Comma");
  await preferences.waitFor();
  await page.keyboard.press("Escape");
  await preferences.waitFor({ state: "hidden" });
  await nativeMenu("commands");
  const commandSearch = page.getByRole("searchbox", {
    name: "Search commands",
  });
  await commandSearch.waitFor();
  assert(
    await commandSearch.evaluate(
      (element) => element === document.activeElement,
    ),
  );
  await commandSearch.fill("Close view");
  await commandSearch.press("Enter");
  assert(await page.getByRole("dialog", { name: "Commands" }).isVisible());
  await commandSearch.fill("Assets");
  await commandSearch.press("Enter");
  const assetSearch = page.getByRole("searchbox", {
    name: "Search all assets",
  });
  await assetSearch.waitFor();
  assert(
    await assetSearch.evaluate((element) => element === document.activeElement),
  );
  await page.keyboard.press("Escape");
  await assetSearch.waitFor({ state: "hidden" });
  await click("Search");
  await page
    .getByLabel("Search all assets")
    .fill("route:01-0000-00:bank02_entry_0000_pair_0277_anim_0312");
  await page.keyboard.press("Enter");
  await related.click();
  await click(/^Events ·/);
  await click("Open sound 1598");
  await wait(() => studio.row?.id === "sound:1598");
  await click("Play range");
  await click("Stop");
  await click("Back");
  await wait(() => studio.selected?.logical === 312 && !studio.restoring);
  await nativeMenu("workspace-4");
  await wait(() => studio.space === 3);
  await page.evaluate(() => studio.go("scene:1"));
  const saved = await sceneFrame();
  await page.evaluate(() => {
    const x = 4375.9 - 47,
      y = 4877.5 - 1101.5,
      z = 6158.3 + 2197.5;
    studio.set({
      center: [47, 1101.5, -2197.5],
      angle: Math.atan2(x, z),
      tilt: Math.atan2(y, Math.hypot(x, z)),
      distance: Math.hypot(x, y, z),
      layers: { initial: true },
      grid: false,
    });
  });
  const barn = await sceneFrame();
  const faces = page.getByLabel("Level faces");
  const scenePixels = () =>
    page
      .getByLabel("Scene viewport")
      .evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  assert.equal(await faces.inputValue(), "Auto");
  const autoImage = await scenePixels();
  await faces.selectOption("Solid");
  assert.deepEqual(await sceneFrame(), barn);
  const solidImage = await scenePixels();
  assert(
    autoImage !== solidImage,
    "Barn walls should differ between Auto and Solid",
  );
  if (process.env.TEST_SCENE_DIR) {
    const { writeFile } = await import("node:fs/promises");
    for (const [mode, png] of Object.entries({
      auto: autoImage,
      solid: solidImage,
    }))
      await writeFile(
        process.env.TEST_SCENE_DIR + "/" + mode + ".png",
        Buffer.from(png.split(",")[1], "base64"),
      );
  }
  await faces.selectOption("Auto");
  assert.deepEqual(await sceneFrame(), barn);
  assert(
    (await scenePixels()) === autoImage,
    "Switching back should restore the same view",
  );
  await page.evaluate(
    ({ center, angle, tilt, distance, layers }) =>
      studio.set({ center, angle, tilt, distance, layers, grid: true }),
    saved,
  );
  {
    // Windy's rock overlays use ZMODE_DEC. The opaque terrain and
    // moving water in the same view must keep normal depth testing.
    const cliff = catalog.levelDecals["04-0006-01"];
    assert.equal(cliff.length, 66);
    assert(cliff.every(Boolean));
    assert.equal(catalog.levelDecals["04-0006-00"], undefined);
    assert.equal(catalog.levelDecals["04-0006-07"], undefined);
    const records = [...catalog.records.values()];
    for (const [radius, count] of [
      [80, 163],
      [100, 149],
    ]) {
      const matches = records.filter((row) => pickupRadius(row) === radius);
      assert.equal(matches.length, count);
      console.log(
        "Radius",
        radius,
        "placements",
        matches.length,
        "scenes",
        new Set(matches.map((row) => row.scene)).size,
      );
    }
    const inputs = records.filter(
      (row) => row.collisionIncluded && catalog.data.items[row.model],
    );
    console.log(
      "Collision inputs",
      inputs.length,
      "scenes",
      new Set(inputs.map((row) => row.scene)).size,
    );
    assert.equal(catalog.get("initial:6:3").collisionIncluded, true);
    assert.equal(catalog.get("initial:6:1").collisionIncluded, false);
    for (let i = 0; i < 3; i++) {
      const pickup = catalog.get("placement:6:" + (13 + i));
      const bound = catalog.get("sphere:6:" + (7 + i));
      assert.equal(pickupRadius(pickup), 80);
      assert.equal(bound.radius, 300);
      assert.deepEqual(pickup.position, bound.position);
    }
    const wall = catalog.get("placement:6:17");
    assert.equal(wall.model, "03-0051-00");
    assert.equal(wall.drawEnabled, false);
    assert.equal(wall.collisionIncluded, true);
    assert.equal(catalog.get("placement:1:0").drawEnabled, true);
    for (let i = 30; i <= 34; i++)
      assert.equal(catalog.get("scenery:2:" + i).drawEnabled, false);
    assert(catalog.sceneAlpha["04-0002-09"][10].every((value) => value === 0));
    for (const id of ["04-0004-05", "04-0004-06"]) {
      for (const alpha of Object.values(catalog.sceneAlpha[id])) {
        assert.equal(Math.min(...alpha), 0);
        assert.equal(Math.max(...alpha), 128);
      }
    }
    const { writeFile } = await import("node:fs/promises");
    assert.deepEqual(catalog.get("scenery:2:9").tileScroll, {
      texture: 4141,
      s: 0,
      t: -8,
    });
    assert.equal(catalog.get("scenery:6:3").spinRate, 64);
    assert.deepEqual(catalog.get("scenery:7:1").tileOrbit, {
      s: 83,
      t: 83,
      rate: 10,
    });
    assert.deepEqual(
      catalog.get("scenery:23:4").textureSequence.frames,
      [255, 256, 257],
    );
    assert.deepEqual(
      catalog.get("scenery:23:6").textureSequence.frames,
      [258, 259, 260],
    );
    for (const [sceneId, center, distance, angle, tilt, label = sceneId] of [
      [2, [8750, -420, 0], 1840, -1.98, 0.12, "snot"],
      [6, [2763, -18, -678], 4200, -0.4, 0.12, "windmill"],
      [7, [-700, -1692, 1700], 2450, 0, 1.4, "orbit"],
      [23, [-2850, -2180, -2820], 1480, 0.3, 0.14, "sequence"],
      [2, [3300, -500, 0], 13400, -0.38, 0.54],
      [4, [-300, -850, 9400], 13300, -0.08, 0.63],
      [6, [-1300, -1600, 0], 9800, 1.25, 0.65],
    ] satisfies [number, number[], number, number, number, string?][]) {
      await page.evaluate(async (nextScene) => {
        await studio.go("scene:" + nextScene);
        studio.set({ grid: true, paused: false });
      }, sceneId);
      await sceneFrame();
      await page.evaluate(
        ({ center, distance, angle, tilt, label }) =>
          studio.set({
            center,
            distance,
            angle,
            tilt,
            grid: false,
            layers: {
              initial: label !== "sequence" && label !== "orbit",
              placement: true,
              scenery: true,
            },
          }),
        { center, distance, angle, tilt, label },
      );
      await sceneFrame();
      const first = await scenePixels();
      const waitForMotion = (previous: string) =>
        page.waitForFunction(
          (image) =>
            document
              .querySelector<HTMLCanvasElement>(
                'canvas[aria-label="Scene viewport"]',
              )!
              .toDataURL() !== image,
          previous,
          { polling: 100 },
        );
      await waitForMotion(first);
      await page.getByText("Pause animations", { exact: true }).click();
      await sceneFrame();
      const rendered = await scenePixels();
      await page.waitForTimeout(180);
      assert(
        (await scenePixels()) === rendered,
        "Paused scene " + sceneId + " stays still",
      );
      if (process.env.TEST_SCENE_DIR)
        await writeFile(
          process.env.TEST_SCENE_DIR + "/start" + label + ".png",
          Buffer.from(first.split(",")[1], "base64"),
        );
      if (process.env.TEST_SCENE_DIR)
        await writeFile(
          process.env.TEST_SCENE_DIR + "/scene" + label + ".png",
          Buffer.from(rendered.split(",")[1], "base64"),
        );
      if (label === 6) {
        await page.evaluate(() =>
          studio.set({
            center: [2818, -2416, -4451],
            distance: 820,
            angle: 0.5,
            tilt: 0.35,
            layers: { placement: true },
          }),
        );
        await sceneFrame();
        const plain = await scenePixels();
        const toggle = async (name: string, checked: boolean) => {
          await page.getByLabel(name, { exact: true }).setChecked(checked);
          await sceneFrame();
          return scenePixels();
        };
        await showLayers();
        const pickup = await toggle("Collision", true);
        assert(pickup !== plain);
        const both = await toggle("Look-at points", true);
        assert(both !== pickup);
        const stored = await toggle("Collision", false);
        assert(stored !== both && stored !== plain);
        assert((await toggle("Look-at points", false)) === plain);
        assert((await toggle("Collision triangles", true)) !== plain);
        assert((await toggle("Collision triangles", false)) === plain);
        if (process.env.TEST_SCENE_DIR) {
          for (const [name, pixels] of Object.entries({
            pickup,
            both,
            stored,
          })) {
            await writeFile(
              process.env.TEST_SCENE_DIR + "/" + name + ".png",
              Buffer.from(pixels.split(",")[1], "base64"),
            );
          }
        }
        await page.evaluate(
          ({ center, distance, angle, tilt }) =>
            studio.set({
              center,
              distance,
              angle,
              tilt,
              layers: { initial: true, placement: true, scenery: true },
            }),
          { center, distance, angle, tilt },
        );
        await sceneFrame();
        const hidden = page.getByLabel("Hidden placements", { exact: true });
        assert.equal(await hidden.isChecked(), false);
        await hidden.check();
        await sceneFrame();
        assert(
          (await scenePixels()) !== rendered,
          "Hidden collision geometry can be inspected",
        );
        await hidden.uncheck();
        await sceneFrame();
        assert(
          (await scenePixels()) === rendered,
          "Hidden placements stay out of the normal view",
        );
      }
      await page.getByText("Play animations", { exact: true }).click();
      await waitForMotion(rendered);
      await page.evaluate(() =>
        studio.set({ layers: { initial: true, placement: true } }),
      );
      await sceneFrame();
      const staticView = await scenePixels();
      await page.waitForTimeout(180);
      assert(
        (await scenePixels()) === staticView,
        "No motion outside scenery " + sceneId,
      );
    }
    await page.evaluate(
      ({ layers }) => studio.set({ layers, grid: true }),
      saved,
    );
  }
  const showsTriggers = () => page.evaluate(() => !!studio.tab.layers.trigger);
  assert.equal(await showsTriggers(), false, "Triggers start hidden");
  await page.evaluate(() => studio.go("trigger:1:0"));
  assert(await showsTriggers(), "Opening a trigger shows its layer");
  await page
    .locator("details", { hasText: "Viewport layers" })
    .evaluate((details) => details.setAttribute("open", ""));
  const kinds = page.getByLabel("Trigger kind");
  await kinds.selectOption("8");
  assert.equal(await page.evaluate(() => studio.tab.triggerKind), 8);
  await kinds.selectOption("");
  assert.equal(await page.evaluate(() => studio.tab.triggerKind), null);
  const angle = page
    .locator(".workspace-inspector .property-row")
    .filter({ hasText: "Angles Y" })
    .locator("b");
  assert.equal(await angle.innerText(), "359.4");
  assert.equal(
    Number(await angle.getAttribute("title")),
    await page.evaluate(() => studio.row?.angles[1]),
  );
  // Characters that the game adds later show until they are hidden, and a
  // selected one always shows.
  await page.evaluate(() => studio.go("character:1:5"));
  await click("Fit all");
  await sceneFrame();
  const everyone = await scenePixels();
  const later = page.getByLabel("Characters added later", { exact: true });
  assert(await later.isChecked());
  await click("Hide characters added later · 21");
  await sceneFrame();
  assert(!(await later.isChecked()));
  const selectedOnly = await scenePixels();
  assert.notEqual(selectedOnly, everyone);
  await click("Show characters added later · 21");
  await sceneFrame();
  assert.equal(await scenePixels(), everyone);
  await later.uncheck();
  await sceneFrame();
  const sceneLayers = await page.evaluate(() => studio.tab.layers);
  // Choosing one from the list moves the camera to it.
  const wholeScene = await sceneFrame();
  await page.getByRole("button", { name: /character:1:6/ }).click();
  const near = await sceneFrame();
  assert.equal(near.id, "character:1:6");
  assert(near.distance < wholeScene.distance / 2);
  await page.evaluate(() => studio.go("character:1:5"));
  await click("Fit all");
  await sceneFrame();
  // Its path shows with it, and everyone's with the layer.
  await sceneFrame();
  await page.evaluate(() =>
    studio.set({ layers: { character: true, laterCharacters: true } }),
  );
  await sceneFrame();
  const paths = page.locator(".workspace-inspector");
  await paths.getByText("Path · 4", { exact: true }).waitFor();
  assert.equal(
    await paths.locator(".path-points tbody tr").first().innerText(),
    "0\t-1114, 0, -1425\t80",
  );
  const withPath = await scenePixels();
  const allPaths = page.getByLabel("Character paths", { exact: true });
  await allPaths.check();
  await sceneFrame();
  assert.notEqual(await scenePixels(), withPath);
  await allPaths.uncheck();
  const unframed = await sceneFrame();
  await page.getByRole("button", { name: "Frame path" }).click();
  assert((await sceneFrame()).distance < unframed.distance / 2);
  // With every layer off, all that a selection can add is its path.
  const bare = async (id: string) => {
    await page.evaluate((id) => {
      studio.go(id);
      studio.set({ layers: {} });
    }, id);
    await sceneFrame();
    return scenePixels();
  };
  assert.notEqual(await bare("character:1:5"), await bare("scene:1"));
  // A node turns its layer on, and its links lead to its neighbors.
  await page.evaluate(() => studio.go("node:26:0"));
  await sceneFrame();
  const graph = page.getByLabel("Navigation graph", { exact: true });
  assert(await graph.isChecked());
  const withGraph = await scenePixels();
  const inspector = page.locator(".workspace-inspector");
  await inspector.getByText("Computer player route · 0").waitFor();
  const neighbor = await page.evaluate(() => {
    const { neighbors } = studio.catalog.get("node:26:0").node!;
    return studio.catalog.get("node:26:" + neighbors.find((i) => i !== 255));
  });
  await inspector
    .getByRole("button", { name: neighbor.label, exact: true })
    .click();
  assert.equal(await page.evaluate(() => studio.tab.id), neighbor.id);
  await sceneFrame();
  assert.notEqual(await scenePixels(), withGraph);
  await page.evaluate(() => studio.go("node:38:0"));
  await inspector.getByText(/5 stored links to point 253/).waitFor();
  await page.evaluate(() => studio.go("scene:5"));
  await page
    .getByText("This scene has no character paths and no navigation graph.")
    .waitFor();
  // A cutscene plays through its own camera until the view leaves it.
  await page.evaluate((layers) => {
    studio.go("scene:33");
    studio.set({ layers });
  }, sceneLayers);
  await sceneFrame();
  await page.locator("summary", { hasText: "Cutscenes · 1" }).click();
  const cutsceneRow = page.locator(".cutscene-row");
  await cutsceneRow.click();
  assert.equal(await page.evaluate(() => studio.tab.id), "script:33:1");
  const cutscenes = page.locator(".asset-library"),
    slider = page.getByLabel("Cutscene time"),
    timeline = page.locator(".cutscene-timeline");
  await slider.waitFor();
  const editorView = await sceneFrame();
  await page.waitForTimeout(200);
  const firstShot = await scenePixels();
  await timeline.getByRole("button", { name: "Shot 4", exact: true }).click();
  await timeline.getByText("Shot 4 of 6").waitFor();
  await page.waitForTimeout(200);
  assert.notEqual(await scenePixels(), firstShot);
  await page.getByLabel("Scene viewport").hover();
  await page.mouse.wheel(0, 400);
  assert.deepEqual(await sceneFrame(), editorView);
  const paused = +(await slider.inputValue());
  await slider.press("Home");
  assert.equal(await slider.inputValue(), "0");
  await timeline.getByRole("button", { name: "Next shot" }).click();
  await timeline.getByText("Shot 2 of 6").waitFor();
  await page.evaluate((time) => studio.set({ cutsceneTime: time }), paused);
  await timeline.getByText("Shot 4 of 6").waitFor();
  await timeline.getByRole("button", { name: "Play", exact: true }).click();
  await page.waitForTimeout(400);
  await timeline.getByRole("button", { name: "Pause" }).click();
  const played = +(await slider.inputValue());
  assert(played > paused && played < paused + 200, `${paused} to ${played}`);
  await inspector.getByText("Events not shown · 27").click();
  // Its speech plays along, from the right place and until it is paused.
  await page.evaluate(() => {
    Object.assign(globalThis, { heard: [] });
    const { start, stop } = AudioBufferSourceNode.prototype,
      sounds = new Map<AudioBufferSourceNode, (typeof heard)[number]>();
    AudioBufferSourceNode.prototype.start = function (...args) {
      const sound = {
        offset: args[1]!,
        frames: this.buffer!.length,
        rate: this.playbackRate.value,
        loop: this.loop,
        stops: 0,
      };
      sounds.set(this, sound);
      heard.push(sound);
      start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      // The others are the ends that a sound effect has by itself.
      if (!args[0]) sounds.get(this)!.stops++;
      stop.apply(this, args);
    };
    studio.set({ cutsceneTime: 122.5 });
  });
  await timeline.getByRole("button", { name: "Play", exact: true }).click();
  const speechFrames = await page.evaluate(
      () => studio.catalog.get("stream:116").frames,
    ),
    hears = (frames: number) =>
      page
        .waitForFunction(
          (frames) => heard.find((sound) => sound.frames === frames),
          frames,
        )
        .then((sound) => sound.jsonValue());
  const spoken = (await hears(speechFrames))!;
  assert(spoken.offset >= 1 && spoken.offset < 1.3);
  // Its music is over at 1662 of 1700, and has a second more to fade.
  const music = (await hears(Math.ceil((1723 / 60) * 22050)))!;
  assert(music.offset >= 2 && music.offset < 2.4, `Music ${music.offset}`);
  await page.waitForTimeout(400);
  await timeline.getByRole("button", { name: "Pause" }).click();
  const sounds = await page.evaluate(() => heard);
  // A slow frame can restart the sound, but nothing may play on.
  assert(sounds.every(({ stops }) => stops === 1));
  // Slow speakers get the sound early, without losing the start of a word.
  await page.evaluate(() => {
    Object.defineProperty(AudioContext.prototype, "outputLatency", {
      configurable: true,
      get: () => 0.2,
    });
    heard.length = 0;
    studio.set({ cutsceneTime: 62 });
  });
  await timeline.getByRole("button", { name: "Play", exact: true }).click();
  const early = {
    offset: (await hears(speechFrames))!.offset,
    time: await page.evaluate(() => studio.tab.cutsceneTime!),
  };
  await timeline.getByRole("button", { name: "Pause" }).click();
  assert(early.offset < 0.1, `Starts ${early.offset} s into the speech`);
  assert(early.time < 70, `The picture is at ${early.time}`);
  await page.evaluate(
    () =>
      delete (AudioContext.prototype as { outputLatency?: number })
        .outputLatency,
  );
  await click("Outside");
  assert.notDeepEqual(await sceneFrame(), editorView);
  const outside = await scenePixels();
  await timeline.getByRole("button", { name: "Previous shot" }).click();
  await timeline.getByRole("button", { name: "Previous shot" }).click();
  await page.waitForTimeout(200);
  assert.notEqual(await scenePixels(), outside);
  // Its characters move, and leave with the character layer.
  await click("Camera");
  const characterLayer = (character: boolean) =>
    page.evaluate(
      (character) =>
        studio.set({ layers: { ...studio.tab.layers, character } }),
      character,
    );
  const acting = async (cutsceneTime: number) => {
    await page.evaluate(
      (time) => studio.set({ cutsceneTime: time }),
      cutsceneTime,
    );
    await page.waitForTimeout(200);
    return scenePixels();
  };
  // The camera of the last shot stands still.
  const cutscenePose = await acting(1500);
  await characterLayer(false);
  const empty = await acting(1500);
  assert.notEqual(empty, cutscenePose);
  await characterLayer(true);
  assert.equal(await acting(1500), cutscenePose);
  // Framing something leaves the camera. Back leaves the cutscene for its
  // scene, and Forward returns to the same place.
  await page.getByLabel("Scene viewport").press("f");
  assert.equal(await page.evaluate(() => studio.tab.cutsceneView), "Outside");
  await click("Back");
  await timeline.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => studio.tab.id), "scene:33");
  assert(await cutsceneRow.isVisible());
  await click("Forward");
  await slider.waitFor();
  assert.equal(await slider.inputValue(), "1500");
  assert.equal(await page.evaluate(() => studio.tab.cutsceneView), "Outside");
  const openCutscene = async (script: string) => {
    await page.evaluate((id) => studio.go(id), script);
    await page.getByRole("button", { name: "Open in Cutscenes" }).click();
    await slider.waitFor();
    await page.waitForFunction((id) => studio.stagedCutscene === id, script);
  };
  // A mouth, eyes and a jaw move. Without each one the picture is different.
  const looks = await page.evaluate(() => {
    const { faces } = studio.catalog,
      [eye1, eyes] = faces[0].slots[34],
      [eye2] = faces[0].slots[35];
    return [eye1, eye2, eyes[26], faces[58].jaw];
  });
  assert.deepEqual(looks, [0, 1, "flat-1939-0.png", 10]);
  for (const [script, time, body, without] of [
    ["script:6:2", 786, 0, { shapes: undefined }],
    ["script:10:9", 535, 0, { slots: {} }],
    ["script:2:2", 790, 22, { jaw: undefined }],
  ] as const) {
    const watch = async () => {
      await openCutscene(script);
      return acting(time);
    };
    const complete = await watch();
    assert((await watch()) === complete, `${script} varies`);
    await page.evaluate(
      ([body, without]) => {
        const { faces } = studio.catalog;
        Object.assign(globalThis, { usualFace: faces[body] });
        faces[body] = { ...faces[body], ...without };
      },
      [body, without] as const,
    );
    assert((await watch()) !== complete, `${script} stays the same`);
    await page.evaluate((body) => {
      studio.catalog.faces[body] = usualFace;
    }, body);
  }
  // An expression makes eyes pop out here, and an earlier event broke the wall.
  const watchTunnel = async (time: number) => {
    await openCutscene("script:2:3");
    return acting(time);
  };
  const eyesOut = await watchTunnel(270);
  const openTunnel = await watchTunnel(120);
  await page.evaluate(() => {
    const { attachments, records } = studio.catalog;
    Object.assign(globalThis, { usualEyes: attachments[5] });
    attachments[5] = [];
    records.get("program:88")!.needs = [];
  });
  assert.notEqual(await watchTunnel(270), eyesOut);
  assert.notEqual(await watchTunnel(120), openTunnel);
  await page.evaluate(() => {
    const { attachments, records } = studio.catalog;
    attachments[5] = usualEyes;
    records.get("program:88")!.needs = [87];
  });
  // A row and the picture pick out the same thing.
  const sceneView = page.getByLabel("Scene viewport"),
    rowNamed = (name: RegExp) => timeline.getByRole("button", { name }),
    chosenRow = () => page.evaluate(() => studio.tab.timelineRow),
    conker = rowNamed(/^Player/);
  const clickPicture = async (across: number, down: number) => {
    const { width, height } = (await sceneView.boundingBox())!,
      picture = Math.min(width, (height * 4) / 3);
    await sceneView.click({
      position: {
        x: (width - picture) / 2 + picture * across,
        y: height * down,
      },
    });
  };
  // The sky is behind the camera's picture, until the cutscene hides it. Each
  // place is a part of the picture that has nothing in front of the sky.
  const skyColor = (across: number, down: number) =>
    sceneView.evaluate(
      (canvas, [across, down]) => {
        const { width, height } = canvas as HTMLCanvasElement,
          copy = new OffscreenCanvas(width, height).getContext("2d")!,
          picture = Math.min(width, (height * 4) / 3);
        copy.drawImage(canvas as HTMLCanvasElement, 0, 0);
        return [
          ...copy.getImageData(
            (width - picture) / 2 + picture * across,
            height * down,
            1,
            1,
          ).data,
        ].slice(0, 3);
      },
      [across, down],
    );
  await openCutscene("script:43:1");
  await acting(60);
  const beachSky = await skyColor(0.5, 0.2);
  assert(beachSky[2] > 100 && beachSky[0] < 40, `Not blue: ${beachSky}`);
  // It fades in from black, but not where someone works on it from outside.
  const isBlack = timeline.getByText("faded to black");
  assert.equal(await isBlack.count(), 0);
  await acting(12);
  const halfway = await skyColor(0.5, 0.2);
  assert(
    Math.abs(halfway[2] - (beachSky[2] * 12) / 25) < 12,
    `Not half faded: ${halfway} of ${beachSky}`,
  );
  await acting(0);
  assert.deepEqual(await skyColor(0.5, 0.2), [0, 0, 0]);
  assert.deepEqual(await skyColor(0.5, 0.9), [0, 0, 0]);
  await isBlack.waitFor();
  await click("Outside");
  await page.waitForTimeout(200);
  assert.notDeepEqual(await skyColor(0.5, 0.9), [0, 0, 0]);
  await click("Camera");
  await openCutscene("script:4:1");
  await acting(0);
  let clouds: number[] = [];
  for (let tries = 0; tries < 20 && !(clouds[2] > 20); tries++) {
    await page.waitForTimeout(100);
    clouds = await skyColor(0.4, 0.45);
  }
  assert(clouds[2] > 20, `No clouds: ${clouds}`);
  assert.notDeepEqual(clouds, [0x22, 0x28, 0x31]);
  await openCutscene("script:2:3");
  const unmarked = await acting(270);
  await clickPicture(0.35, 0.65);
  assert.equal(await chosenRow(), "track:1");
  assert.equal(await conker.getAttribute("aria-pressed"), "true");
  assert.notEqual(await acting(270), unmarked);
  await inspector.getByText("Keys and events · 69").waitFor();
  await clickPicture(0.6, 0.95);
  assert.equal(await chosenRow(), null);
  assert.equal(await acting(270), unmarked);
  await conker.click();
  assert.notEqual(await acting(270), unmarked);
  // From outside it can be framed, and then clicked in the middle.
  await click("Outside");
  await click("Frame");
  await conker.click();
  assert.equal(await chosenRow(), null);
  const { width, height } = (await sceneView.boundingBox())!;
  await sceneFrame();
  await sceneView.click({ position: { x: width / 2, y: height / 2 } });
  assert.equal(await chosenRow(), "track:1");
  // The keyboard reaches every row, and the keys and events on it.
  await click("Camera");
  await acting(270);
  await rowNamed(/^Camera 0/).press("ArrowRight");
  assert.equal(await slider.inputValue(), "350");
  await timeline.getByText("Key: yaw, place on its path").waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await chosenRow(), "track:2");
  await page.keyboard.press("Escape");
  assert.equal(await chosenRow(), null);
  // The place in the list stays.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await chosenRow(), "track:3");
  // A row chosen from elsewhere comes into view, below the shots.
  const rowsBox = timeline.locator(".timeline-tracks"),
    isRowInView = async (row: Locator) => {
      const box = (await rowsBox.boundingBox())!,
        head = (await timeline.locator(".timeline-head").boundingBox())!,
        { y, height } = (await row.boundingBox())!;
      return (
        y >= head.y + head.height - 1 && y + height <= box.y + box.height + 1
      );
    };
  await page.keyboard.press("End");
  assert(!(await isRowInView(rowNamed(/^Camera 0/))));
  await page.evaluate(() => studio.set({ timelineRow: "track:0" }));
  assert(await isRowInView(rowNamed(/^Camera 0/)));
  // Closing another group leaves the list where it is.
  const effects = timeline.locator('[data-row="group:Sound effects"]');
  await effects.press("Enter");
  assert(await isRowInView(effects));
  await effects.press("Enter");
  assert(await isRowInView(effects));
  // So does going to the slider, and opening the group of the chosen row.
  const scrolled = () => rowsBox.evaluate((box) => box.scrollTop);
  await page.keyboard.press("End");
  const atEnd = await scrolled();
  await slider.focus();
  assert.equal(await scrolled(), atEnd);
  await page.evaluate(() => studio.set({ timelineRow: "sound:231" }));
  await effects.press("Enter");
  await effects.press("Enter");
  assert(await isRowInView(effects));
  // A mark takes the arrow keys to its own row.
  const cameraMark = timeline
    .locator(".timeline-row")
    .filter({ has: page.locator('[data-row="track:0"]') })
    .locator(".timeline-mark")
    .last();
  await cameraMark.click();
  await conker.focus();
  await cameraMark.click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await chosenRow(), "track:2");
  await inspector
    .getByRole("button", { name: "Choose nothing" })
    .press("Enter");
  assert.equal(await chosenRow(), null);
  assert(
    await page.evaluate(() =>
      document.activeElement!.textContent.startsWith("Choose a row"),
    ),
  );
  await rowNamed(/^Camera 0/).focus();
  // A closed group opens for the row that is chosen in it.
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await rowNamed(/^Camera 0/).waitFor({ state: "detached" });
  await page.evaluate(() => studio.set({ timelineRow: "track:0" }));
  await rowNamed(/^Camera 0/).waitFor();
  // Zooming keeps the time in view, and playing scrolls along with it.
  const zoomIn = timeline.getByRole("button", { name: "Zoom in on timeline" }),
    playheadInView = async () => {
      const box = (await rowsBox.boundingBox())!,
        { x } = (await timeline
          .locator(".timeline-playhead > div")
          .boundingBox())!;
      return x > box.x && x <= box.x + box.width;
    };
  await acting(800);
  for (let i = 0; i < 6; i++) await zoomIn.click();
  assert(
    await rowsBox.evaluate((box) => box.scrollWidth > 5 * box.clientWidth),
  );
  assert(await playheadInView());
  await rowsBox.evaluate((box) => (box.scrollLeft = 0));
  assert(!(await playheadInView()));
  await timeline.getByRole("button", { name: "Next shot" }).click();
  assert(await playheadInView());
  await click("Fit");
  assert(await rowsBox.evaluate((box) => box.scrollWidth <= box.clientWidth));
  // It all works in a narrow window, without scrolling the page sideways.
  const size = page.viewportSize()!;
  // This is the smallest window that Studio allows.
  await page.setViewportSize({ width: 760, height: 540 });
  await click("Camera");
  await page.evaluate(() => studio.set({ timelineRow: null }));
  await page.evaluate(() => studio.set({ timelineRow: "sound:231" }));
  const chosenBox = (await timeline
      .locator('[data-row="sound:231"]')
      .boundingBox())!,
    shown = (await page.locator(".cutscene-workspace").boundingBox())!;
  assert(chosenBox.y + chosenBox.height <= shown.y + shown.height + 1);
  await click("Outside");
  for (const control of [zoomIn, slider, conker]) await control.click();
  assert(await isRowInView(conker));
  assert(
    await page
      .locator(".cutscene-workspace")
      .evaluate((box) => box.scrollWidth <= box.clientWidth),
  );
  await page.setViewportSize(size);
  // Its links go to a time, to what starts it and back.
  await inspector
    .getByRole("button", { name: "Go to 0:04.1, Sound effect 88" })
    .click();
  assert.equal(await slider.inputValue(), "250");
  await inspector.getByRole("button", { name: /Enter Bronto cavern/ }).click();
  await page
    .getByText("Cutscenes it can play in the original game · 1")
    .waitFor();
  assert.equal(await page.evaluate(() => studio.tab.id), "program:88");
  await page.getByRole("button", { name: /Script 3 · "hey, maestro/ }).click();
  await slider.waitFor();
  assert.deepEqual(await page.evaluate(() => [studio.space, studio.tab.id]), [
    4,
    "script:2:3",
  ]);
  // A subtitle has its bubble in the picture, or else its text below it.
  await openCutscene("script:6:8");
  await click("Outside");
  const subtitle = timeline.getByLabel("Subtitle", { exact: true });
  await acting(1259);
  assert.equal(await subtitle.innerText(), "");
  await acting(1300);
  assert.equal(await subtitle.innerText(), "EAT LEAD, MUTHER BUZZER!");
  await click("Camera");
  await page.waitForTimeout(500);
  // Its white box is in the top left corner, over the grass.
  const bubbleColor = await page
    .getByLabel("Scene viewport")
    .evaluate((canvas) => {
      const { width, height } = canvas as HTMLCanvasElement,
        picture = document.createElement("canvas"),
        ctx = picture.getContext("2d")!;
      Object.assign(picture, { width, height });
      ctx.drawImage(canvas as HTMLCanvasElement, 0, 0);
      const left = (width - (height * 4) / 3) / 2;
      return [
        ...ctx.getImageData(left + height * 0.36, height * 0.05, 1, 1).data,
      ];
    });
  assert(
    bubbleColor.every((value) => value > 200),
    `${bubbleColor}`,
  );
  // The bees in this one talk in sound effects, which play slower than stored.
  await openCutscene("script:1:13");
  const [firstWord, buzz] = await page.evaluate(() =>
    ["bank:0:115", "bank:0:571"].map((id) => studio.catalog.get(id).frames),
  );
  const talk = async () => {
    await page.evaluate(() => {
      heard.length = 0;
      studio.set({ cutsceneTime: 26 });
    });
    await timeline.getByRole("button", { name: "Play", exact: true }).click();
  };
  // The first time, the sounds may still be loading.
  await talk();
  await hears(firstWord);
  await hears(buzz);
  await timeline.getByRole("button", { name: "Pause" }).click();
  await talk();
  const word = (await hears(firstWord))!;
  assert(word.offset < 0.05 && Math.abs(word.rate - 0.7236) < 1e-3);
  const { rate, loop } = (await hears(buzz))!;
  assert.deepEqual([rate, loop], [1, true]);
  // Another window can take the sound over, at any time in a frame.
  await page.evaluate(
    () =>
      new Promise((done) => setTimeout(() => done(studio.stopAudio!()), 30)),
  );
  await page.waitForTimeout(200);
  assert(await page.evaluate(() => heard.every(({ stops }) => stops === 1)));
  await timeline.getByRole("button", { name: "Play", exact: true }).waitFor();
  await page.evaluate(() => studio.go("scene:5"));
  await timeline.waitFor({ state: "detached" });
  // Going back to one that was left Outside keeps the view as it was.
  await openCutscene("script:2:3");
  await click("Outside");
  await page.getByLabel("Scene viewport").hover();
  await page.mouse.wheel(0, -400);
  await page.getByLabel("Find a cutscene").fill("2:2");
  const left = await sceneFrame();
  await cutscenes
    .getByRole("button", { name: /Cutscene 2 / })
    .first()
    .click();
  await wait(() => studio.stagedCutscene === "script:2:2");
  await click("Back");
  await wait(() => studio.stagedCutscene === "script:2:3");
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => studio.tab.cutsceneView), "Outside");
  assert.deepEqual(await sceneFrame(), left);
  // Enter asks for a project, and does not also answer the question.
  const cutsceneLength = page.getByLabel("Length in seconds", { exact: true });
  await cutsceneLength.fill("30");
  await cutsceneLength.press("Enter");
  await page.getByRole("button", { name: "Create project" }).waitFor();
  await click("Cancel");
  assert.equal(await cutsceneLength.inputValue(), "26.75");
  // Words are more to type again, so they stay until they are saved.
  await page.evaluate(() => studio.set({ timelineRow: "subtitle:11:0" }));
  const newWords = page.getByLabel("Text of page 1", { exact: true });
  await newWords.fill("hello");
  await newWords.blur();
  await page.getByRole("button", { name: "Create project" }).waitFor();
  await click("Cancel");
  await page.getByText("Not saved. Leave the field again").waitFor();
  assert.equal(await newWords.inputValue(), "hello");
  await page.evaluate(() => studio.set({ timelineRow: null }));
  // The edge of the timeline shares out the room, and always leaves a picture.
  const timelineEdge = page.getByRole("separator", { name: "Timeline height" }),
    heights = async () =>
      Promise.all(
        [page.locator("canvas.scene-viewport"), timeline].map(
          async (part) => (await part.boundingBox())!.height,
        ),
      ),
    [pictureRoom, timelineRoom] = await heights();
  await timelineEdge.press("ArrowDown");
  const [morePicture, lessTimeline] = await heights();
  assert(Math.abs(morePicture - pictureRoom - 16) < 1);
  assert(Math.abs(timelineRoom - lessTimeline - 16) < 1);
  const grip = (await timelineEdge.boundingBox())!;
  await page.mouse.move(grip.x + 100, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 100, 0, { steps: 3 });
  await page.mouse.up();
  assert.equal((await heights())[0], 140);
  await timelineEdge.dblclick();
  assert.deepEqual(await heights(), [pictureRoom, timelineRoom]);
  // Another cutscene of the scene starts with everything back in its place.
  await openCutscene("script:2:2");
  const alone = await acting(790);
  await openCutscene("script:2:3");
  await page.getByLabel("Find a cutscene").fill("scene 2 cutscene 2");
  await cutscenes
    .getByRole("button", { name: /Cutscene 2 / })
    .first()
    .click();
  await wait(() => studio.stagedCutscene === "script:2:2");
  assert.equal(await acting(790), alone);
  // The list has every scene, with the one that is open, and finds words.
  await openCutscene("script:6:35");
  const activeRow = cutscenes.locator('[aria-pressed="true"]'),
    { y } = (await activeRow.boundingBox())!;
  assert(y > 0 && y < page.viewportSize()!.height, `Row at ${y}`);
  await page.getByLabel("Find a cutscene").fill("scene 2 maestro");
  await cutscenes.getByRole("button", { name: /hey, maestro/ }).waitFor();
  await cutscenes.getByText("1 results").waitFor();
  await page.evaluate(() => studio.go("scene:6"));
  const filter = page.getByLabel("Find scene or placement");
  await filter.fill("mr. squirrel");
  await cutsceneRow.filter({ hasText: "squirrel" }).first().waitFor();
  await filter.fill("");
  await page.evaluate((layers) => {
    studio.go("character:1:5");
    studio.set({ layers });
  }, sceneLayers);
  await click("Fit all");
  await sceneFrame();
  await showLayers();
  const cast = page.getByLabel("Characters", { exact: true });
  await cast.uncheck();
  await sceneFrame();
  assert.notEqual(await scenePixels(), selectedOnly);
  await cast.check();
  await page.evaluate(() => studio.set({ edit: true }));
  const details = page.locator(".workspace-inspector");
  await details.getByText("View only", { exact: true }).waitFor();
  assert.equal(await details.locator("input").count(), 0);
  await page.evaluate(() =>
    studio.set({
      edit: false,
      selection: ["character:1:5", "character:1:6"],
    }),
  );
  await details.locator(".character-fields thead").waitFor();
  assert.equal(
    await details.locator(".character-fields tbody tr").first().innerText(),
    "Actor number\t5\t6",
  );
  await details.getByRole("button", { name: "Clear selection · 2" }).click();
  await details.getByText(/^Shift-click another character/).waitFor();
  // Its other fields stay in reach where only raw values are listed.
  await click("Metadata");
  await details.getByText("spawn.sightRange", { exact: true }).waitFor();
  await click("Properties");
  // The queen's archive holds one animation. Mr. Barrel's start is a still pose.
  assert.deepEqual(
    await page.evaluate(async () => {
      const moved = async (key: string, file: string) => {
        const model = await window.modelDesk.mesh(key);
        const points = (groups: { points: number[][] }[]) =>
          JSON.stringify(groups.map((group) => group.points));
        return (
          points(await window.modelDesk.startPose(model, file)) !==
          points(window.modelDesk.bind(model))
        );
      };
      return [
        await moved("01-0035-00", "pose-35-5.json"),
        await moved("01-0007-00", "pose-7-0.json"),
        await moved("01-0127-00", "pose-127-1.json"),
      ];
    }),
    [true, true, true],
  );
  // The scene draws that pose, so without it the picture changes. Other layers
  // are off because the water moves.
  const layers = await page.evaluate(() => studio.tab.layers);
  const hive = async () => {
    // Another scene in between makes the page build this one again.
    await page.evaluate(() => studio.go("scene:1"));
    await waitForScene();
    await page.evaluate(() => studio.go("character:6:11"));
    await waitForScene();
    await page.evaluate(async () => {
      studio.set({ layers: { character: true } });
      await studio.sceneReady;
      await studio.frameScene!();
    });
    await sceneFrame();
    return scenePixels();
  };
  const posed = await hive();
  assert.equal(await hive(), posed);
  await page.evaluate(() => {
    const desk = window.modelDesk as typeof window.modelDesk & {
      realPose?: typeof window.modelDesk.startPose;
    };
    desk.realPose = desk.startPose;
    desk.startPose = async (model) => desk.bind(model);
  });
  assert.notEqual(await hive(), posed);
  await page.evaluate(() => {
    const desk = window.modelDesk as typeof window.modelDesk & {
      realPose?: typeof window.modelDesk.startPose;
    };
    desk.startPose = desk.realPose!;
  });
  await page.evaluate((layers) => studio.set({ layers }), layers);
  await page.evaluate(() => studio.set({ selection: [] }));
  await page.evaluate(() => studio.go("placement:1:0"));
  let stationary = await sceneFrame();
  const viewport = page.getByLabel("Scene viewport");
  await viewport.focus();
  const box = await viewport.boundingBox();
  assert(box);
  const centerX = Math.round(box.x + box.width / 2),
    centerY = Math.round(box.y + box.height / 2);
  function eye({
    center,
    distance,
    angle,
    tilt,
  }: {
    center: number[];
    distance: number;
    angle: number;
    tilt: number;
  }) {
    const horizontal = distance * Math.cos(tilt);
    return [
      center[0] + horizontal * Math.sin(angle),
      center[1] + distance * Math.sin(tilt),
      center[2] + horizontal * Math.cos(angle),
    ];
  }
  await page.mouse.move(centerX, centerY);
  await page.mouse.down({ button: "right" });
  await sceneFrame();
  const locked = await page.evaluate(() => !!document.pointerLockElement);
  const speedButton = page.getByRole("button", { name: /^Speed · / });
  assert.match(await speedButton.innerText(), /1×/);
  await page.mouse.wheel(0, -200);
  await wait(() => studio.sceneSpeed > 1);
  assert.match(await speedButton.innerText(), /1.49×/);
  assert.deepEqual(await sceneFrame(), stationary);
  await page.mouse.wheel(0, 200);
  await wait(() => Math.abs(studio.sceneSpeed - 1) < 1e-6);
  await page.mouse.wheel(0, 200);
  await wait(() => studio.sceneSpeed < 1);
  assert.deepEqual(await sceneFrame(), stationary);
  await page.mouse.move(centerX + 55, centerY - 34, { steps: 4 });
  const turned = await sceneFrame();
  console.log("Free look", {
    locked,
    yaw: turned.angle - stationary.angle,
    pitch: turned.tilt - stationary.tilt,
  });
  assert(turned.angle < stationary.angle && turned.tilt < stationary.tilt);
  assert.equal(turned.id, stationary.id);
  assert(
    eye(turned).every(
      (coordinate, axis) => Math.abs(coordinate - eye(stationary)[axis]) < 1e-6,
    ),
  );
  await page.keyboard.down("w");
  await page.mouse.move(centerX + 75, centerY - 20, { steps: 3 });
  const walking = await sceneFrame();
  assert(walking.angle < turned.angle);
  await sceneFrame();
  await page.keyboard.up("w");
  const walked = await sceneFrame();
  const delta = walked.center.map(
    (coordinate, axis) => coordinate - walking.center[axis],
  );
  assert(Math.hypot(...delta) > 0);
  assert(
    delta.every(
      (coordinate, i) =>
        Math.abs(
          coordinate / Math.hypot(...delta) -
            (walking.center[i] - eye(walking)[i]) / walking.distance,
        ) < 1e-6,
    ),
  );
  await page.mouse.up({ button: "right" });
  await wait(() => !document.pointerLockElement);
  await page.mouse.move(centerX, centerY);
  assert.deepEqual(await sceneFrame(), walked);
  await page.mouse.wheel(0, 100);
  await page.waitForFunction(
    (distance) => studio.tab.distance! > distance,
    walked.distance,
  );
  assert(await page.evaluate(() => studio.sceneSpeed < 1));
  await speedButton.click();
  assert.equal(await page.evaluate(() => studio.sceneSpeed), 1);
  await page.mouse.move(centerX, centerY);
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(
    (distance) => Math.abs(studio.tab.distance! - distance) < 1e-5,
    walked.distance,
  );
  walked.distance = (await sceneFrame()).distance;
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(centerX + 15, centerY);
  await page.mouse.up({ button: "middle" });
  const panned = await sceneFrame();
  assert.notDeepEqual(panned.center, walked.center);
  assert.deepEqual({ ...panned, center: walked.center }, walked);
  // Headless Chromium may deny pointer lock. Exercise relative motion
  // independently of the host permission and check focus loss releases it.
  await viewport.evaluate((canvas) => {
    let target: Element | null = null;
    Object.defineProperty(document, "pointerLockElement", {
      configurable: true,
      get: () => target,
    });
    const change = (element: Element | null) => {
      target = element;
      document.dispatchEvent(new Event("pointerlockchange"));
    };
    canvas.requestPointerLock = async () => change(canvas);
    document.exitPointerLock = () => change(null);
  });
  await page.mouse.down({ button: "right" });
  await viewport.evaluate((canvas) =>
    canvas.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        movementX: -30,
        movementY: 10,
      }),
    ),
  );
  const relative = await sceneFrame();
  assert(Math.abs(relative.angle - panned.angle - 0.12) < 1e-6);
  assert(Math.abs(relative.tilt - panned.tilt - 0.04) < 1e-6);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert(await page.evaluate(() => !document.pointerLockElement));
  await page.mouse.move(centerX, centerY);
  await page.mouse.up({ button: "right" });
  assert.deepEqual(await sceneFrame(), relative);
  await viewport.evaluate((canvas) => {
    Reflect.deleteProperty(canvas, "requestPointerLock");
    Reflect.deleteProperty(document, "pointerLockElement");
    Reflect.deleteProperty(document, "exitPointerLock");
  });
  stationary = relative;
  await page.keyboard.down("w");
  await page.waitForFunction(
    (center) =>
      studio.tab.center!.some(
        (coordinate, axis) => coordinate !== center[axis],
      ),
    stationary.center,
  );
  await page.keyboard.up("w");
  const moved = await sceneFrame();
  assert.deepEqual({ ...moved, center: stationary.center }, stationary);
  assert.deepEqual(await sceneFrame(), moved);
  await page.keyboard.down("d");
  await page.waitForFunction(
    (previousX) => studio.tab.center![0] > previousX,
    moved.center[0],
  );
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  const strafe = await sceneFrame();
  assert.equal(strafe.center[1], moved.center[1]);
  assert.deepEqual(await sceneFrame(), strafe);
  await page.keyboard.up("d");
  await page.keyboard.down("Shift");
  await page.keyboard.down("e");
  await page.waitForFunction((y) => studio.tab.center![1] > y, moved.center[1]);
  await page.keyboard.up("Shift");
  const search = page.getByLabel("Find scene or placement");
  await search.focus();
  const frozen = await sceneFrame();
  await page.keyboard.up("e");
  await page.keyboard.down("a");
  assert.deepEqual(await sceneFrame(), { ...frozen, query: "a" });
  await page.keyboard.up("a");
  await search.fill("");
  await click("Frame");
  await click("Orbit");
  await showLayers();
  await page.getByLabel("Collision", { exact: true }).uncheck();
  await page.getByLabel("Find scene or placement").fill("03-0003");
  await page.keyboard.press("Tab");
  const before = await sceneFrame();
  await click("Pin");
  await page.evaluate(() => studio.go("placement:1:1"));
  assert.equal(await page.evaluate(() => studio.pin), "placement:1:0");
  await click("Back");
  await click("Unpin");
  for (let i = 0; i < 2; i++) {
    await click("Model · 03-0003-00");
    await wait(() => !studio.restoring && studio.row?.key === "03-0003-00");
    await related.click();
    await click("Texture");
    await wait(() => studio.space === 1);
    assert.equal(
      await page.evaluate(() => studio.row?.image),
      catalog.data.items["03-0003-00"].materials[0],
    );
    await click("Back");
    await wait(() => studio.space === 0 && !studio.restoring);
    await click("Back");
    await wait(() => studio.space === 3);
    assert.deepEqual(await sceneFrame(), before);
  }
  const asset = catalog.list.find(
    (row) => row.kind === "texture" && row.hashes.length && row.native === 1693,
  );
  assert(asset);
  const decoded = pixels(await library.read(asset.image));
  decoded.data[0] ^= 255;
  const png = encode(decoded);
  await page.evaluate((id) => studio.go(id), asset.id);
  await page.locator(".workspace-inspector input[type=file]").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(png),
  });
  await click("Stage preview");
  await click("Cancel");
  assert.equal(await page.evaluate(() => studio.project), undefined);
  await click("Stage preview");
  await click("Create project");
  await click("Create");
  await wait(() => studio.revision === 1 && !studio.busy);
  for (const [name, title, text] of [
    ["batch", "Batch PNG import", "Select PNGs…"],
    ["audioBatch", "Batch audio import", "Select WAVs…"],
    ["packs", "Texture packs", "Add or locate pack…"],
    ["mcp", "Agent access", "Optional desktop attachment"],
    ["promote", "Promote personal details", "Choose which local model"],
    ["issues", "Problems & output", "Indexed records"],
  ] as const) {
    await page.evaluate((dialog) => studio.open(dialog), name);
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await dialog.getByText(text).first().waitFor();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  assert.equal(await page.evaluate(() => studio.revision), 1);
  await click("Scenes");
  await click("Edit");
  await page.getByLabel("Position X", { exact: true }).fill("310");
  await page.keyboard.press("Tab");
  await wait(() => studio.revision === 2 && !studio.busy);
  await wait(() => document.title.endsWith(" · Edited"));
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  assert.equal(await focused(), "Position Y");
  const positionY = page.getByLabel("Position Y", { exact: true });
  await positionY.fill("99999");
  await page.keyboard.press("Tab");
  await page
    .getByText("Enter a whole number from -32,768 to 32,767.")
    .waitFor();
  assert.equal(await positionY.inputValue(), "99999");
  assert.equal(await page.evaluate(() => studio.revision), 2);
  await positionY.press("Escape");
  await click("Inspect");
  await click("Mod Builder");
  assert(await page.getByRole("button", { name: "Scene patch" }).isDisabled());
  await nativeMenu("undo");
  await wait(() => studio.revision === 3 && !studio.busy);
  assert.equal(
    await page.evaluate(() => !!studio.edited["placement:1:0"]),
    false,
  );
  await nativeMenu("redo");
  await wait(() => studio.revision === 4 && !studio.busy);
  assert.equal(
    await page.evaluate(() => studio.edited["placement:1:0"].position![0]),
    310,
  );
  await page.evaluate(() => {
    window.rejectSnapshot = true;
    return studio.run(() => studio.edit("undo"));
  });
  assert.equal(
    await page.evaluate(() => studio.issues.shift()),
    "Test storage full",
  );
  assert.equal(await page.evaluate(() => studio.revision), 4);
  await page.evaluate(() => {
    window.rejectSnapshot = false;
    return studio.save();
  });
  assert.doesNotMatch(await page.title(), /Edited/);
  await click("View project changes");
  await page.getByRole("dialog", { name: "Project changes" }).waitFor();
  await page.keyboard.press("Escape");
  await click("Build package…");
  await wait(() => window.artifact && !studio.job);
  const artifact = await page.evaluate(() => window.artifact);
  assert.match(artifact.filename, /^zz-.+\.rtz$/);
  const installSteps = page.getByRole("region", { name: "Put it in the game" });
  await installSteps
    .getByText("/recomp/conker-recomp-data/texture_packs")
    .waitFor();
  await click("Recomp playtest…");
  await click("Choose Recomp…");
  await page.getByText(/This Recomp is too old for playtests/).waitFor();
  assert(
    await page
      .getByRole("button", { name: "Launch isolated test" })
      .isDisabled(),
  );
  await page.keyboard.press("Escape");
  const entries = unzipSync(Uint8Array.from(artifact.bytes)),
    manifest = JSON.parse(new TextDecoder().decode(entries["manifest.json"]));
  assert.equal(manifest.revision, 4);
  // An imported image replaces every key of its texture.
  assert.equal(manifest.files.length, asset.hashes.length);
  for (const { path } of manifest.files)
    assert.deepEqual(pixels(flip(entries[path])).data, decoded.data);
  await page.evaluate(async () => {
    await studio.switchProject("close");
    await studio.switchProject("loadRecent", 0);
  });
  assert.equal(
    await page.evaluate(() => studio.edited["placement:1:0"].position![0]),
    310,
  );
  assert.equal(await page.evaluate(() => studio.dirty), false);
  // Fail one lazy thumbnail without blocking selection of the asset.
  await page.evaluate(() => {
    const readTexture = window.modelDesk.texture;
    window.modelDesk.texture = async (key) => {
      // Visible rows load in any order. The open texture is not under test.
      if (key === studio.selected?.image) return readTexture(key);
      window.modelDesk.texture = readTexture;
      throw Error("Unavailable thumbnail for " + key);
    };
  });
  await click("Textures");
  const fallbackRow = page
    .locator(".asset-library .asset-row:not(.open-asset)")
    .filter({
      has: page.locator(".asset-thumbnail .studio-icon"),
    })
    .first();
  await fallbackRow.click();
  assert.equal(await fallbackRow.getAttribute("aria-pressed"), "true");
  await page.locator(".asset-library .asset-thumbnail img").first().waitFor();
  await page.getByLabel("Texture category").selectOption("Materials");

  const originalTab = await page.evaluate(() => studio.tab.uid);
  await nativeMenu("new-view");
  const activeTab = page.locator('.workspace-tabs [aria-pressed="true"]');
  assert.notEqual(await page.evaluate(() => studio.tab.uid), originalTab);
  await activeTab.press("Alt+Shift+ArrowLeft");
  assert.equal(
    await page.evaluate(() => studio.tabs[studio.space][0] === studio.tab),
    true,
  );
  await activeTab.press("Alt+Shift+ArrowRight");
  assert.equal(
    await page.evaluate(() => studio.tabs[studio.space].at(-1) === studio.tab),
    true,
  );
  await click("Close view");
  assert.equal(await page.evaluate(() => studio.tab.uid), originalTab);
  assert.equal(await page.locator(".workspace-tabs").count(), 0);
  const zoom = () => page.evaluate(() => studio.tab.zoom);
  const initialZoom = await zoom();
  await page
    .locator(".workspace-content")
    .getByRole("button", { name: "Zoom in" })
    .click();
  assert.equal(await zoom(), initialZoom + 0.25);
  await page
    .locator(".workspace-content")
    .getByRole("button", { name: "Zoom out" })
    .click();
  assert.equal(await zoom(), initialZoom);
  const list = page.locator(".asset-library");
  async function checkLibrary() {
    await click(/^Show more/);
    const rows = list.locator(".asset-row:not(.open-asset)");
    await rows
      .nth(112)
      .evaluate((element) => element.scrollIntoView({ block: "center" }));
    const top = await list.evaluate((element) => element.scrollTop);
    assert(top > 1000);
    for (const i of [112, 113, 111]) {
      await rows.nth(i).click();
      const space = await page.evaluate(() => studio.space);
      if (space === 1)
        await page.locator(".texture-preview canvas").first().waitFor();
      if (space === 2) await page.getByLabel("Seek sample").waitFor();
      if (space === 3) await waitForScene();
      await page.waitForTimeout(180);
      assert.equal(await list.evaluate((element) => element.scrollTop), top);
      assert.equal(await rows.nth(i).getAttribute("aria-pressed"), "true");
    }
    return top;
  }
  for (const filter of ["", "HD"]) {
    if (filter && !process.env.TEST_PACK) continue;
    await page.getByLabel("Replacement status").selectOption(filter);
    await checkLibrary();
  }
  const material = catalog.list.find(
    (row) => row.category === "Materials" && row.native === 332,
  );
  assert(material);
  if (material.hd === "6f6d15eb665ecee7") {
    await page.evaluate((id) => studio.go(id), material.id);
    for (const mode of ["Pack", "Compare"]) {
      await click(mode);
      const canvas = page.getByLabel("HD texture", { exact: true });
      await canvas.waitFor();
      // Compare retains the HD canvas while the original decodes separately.
      if (mode === "Compare") {
        await page.getByLabel("Original texture", { exact: true }).waitFor();
      }

      await wait(
        () =>
          document.querySelector<HTMLCanvasElement>(
            'canvas[aria-label="HD texture"]',
          )?.width === 256,
      );
      assert.equal(
        await page.locator(".texture-preview canvas").count(),
        mode === "Pack" ? 1 : 2,
      );
      const expected = pixels(await library.read("hd/" + material.image));
      const rendered = await canvas.evaluate((element) =>
        (element as HTMLCanvasElement).toDataURL(),
      );
      const actual = pixels(Buffer.from(rendered.split(",")[1], "base64"));
      assert.equal(actual.height, 256);
      for (let i = 0; i < actual.data.length; i += 4) {
        assert.equal(actual.data[i + 3], expected.data[i + 3]);
        if (actual.data[i + 3] === 255)
          for (let j = 0; j < 3; j++)
            assert.equal(actual.data[i + j], expected.data[i + j]);
      }
    }
  }
  await page.getByLabel("Replacement status").selectOption("");
  await page.getByLabel("Texture category").selectOption("Fonts");
  await list.locator(".asset-row:not(.open-asset)").first().click();
  await page
    .getByText(/No pack key/)
    .first()
    .waitFor();
  await page.getByLabel("Original texture", { exact: true }).waitFor();
  assert.equal(await page.locator(".texture-preview canvas").count(), 1);
  await page.evaluate(() => studio.go("sequence:0"));
  await page.getByText(/No playable notes/).waitFor();
  await page.evaluate(() => studio.go("sequence:8"));
  await page.getByText(/instrument mix is silent/).waitFor();
  await page.evaluate(() => studio.go("sequence:1"));
  await click("Play range");
  await wait(() => studio.tab.time > 0);
  await click("Stop");
  const cold = Date.now();
  await page.evaluate(() => studio.go("sequence:66"));
  const seek = page.getByLabel("Seek sample");
  await seek.waitFor();
  const coldMs = Date.now() - cold;
  assert.equal(counts.sequenceReads, 1);
  assert(counts.workers > 0);
  const max = Number(await seek.getAttribute("max"));
  assert(Math.abs(max / 22050 - 282.093) < 0.01);
  const modeButton = (name: string) =>
    page.getByRole("button", { name, exact: true });
  assert.equal(
    await modeButton("Full mix").getAttribute("aria-pressed"),
    "true",
  );
  const picker = page.getByLabel("Jump to vocal");
  assert.equal(await picker.locator("option").count(), 9);
  const lyrics = page.locator(".audio-subtitle");
  const first = displayText(
    catalog.get("script:53:0").texts[0].split("\xbd")[0],
  );
  assert.equal(await lyrics.innerText(), "");
  await picker.selectOption({ index: 3 });
  await lyrics
    .getByText(
      displayText(catalog.get("script:53:1").texts[0].split("\xbd")[3]),
      {
        exact: true,
      },
    )
    .waitFor();
  await picker.selectOption({ index: 1 });
  await lyrics.getByText(first, { exact: true }).waitFor();
  const cueTime = await page.evaluate(() => studio.tab.time);
  assert(Math.abs(cueTime / 22050 - 29.35) < 0.001);
  await click("Vocals");
  assert.equal(await lyrics.innerText(), first);
  assert.equal(await page.evaluate(() => studio.tab.time), cueTime);
  await click("Play range");
  await page.waitForFunction((time) => studio.tab.time > time, cueTime);
  await click("Instrumental");
  await lyrics.waitFor({ state: "hidden" });
  const changed = await page.evaluate(() => studio.tab.time);
  assert(changed > cueTime);
  await page.waitForFunction((time) => studio.tab.time > time, changed);
  await click("Full mix");
  await lyrics.getByText(first, { exact: true }).waitFor();
  await click("Stop");
  async function checkPlayhead(fraction: number) {
    const { left, knob, line, width } = await page
      .locator(".audio-timeline")
      .evaluate((element) => ({
        left: element.getBoundingClientRect().left,
        width: element.getBoundingClientRect().width,
        knob: parseFloat(getComputedStyle(element, "::after").left),
        line: parseFloat(getComputedStyle(element, "::before").left),
      }));
    assert.equal(knob, line);
    assert(
      Math.abs(line - width * fraction) < 1,
      "Seek coordinate " + (left + line),
    );
  }
  await seek.press("Home");
  await checkPlayhead(0);
  await seek.press("End");
  await checkPlayhead(1);
  const sample = Math.round(42.747 * 22050);
  await page.evaluate((frame) => studio.seekAudio!(frame), sample);
  await page.waitForFunction(
    (frame) =>
      Number(
        document.querySelector<HTMLInputElement>('[aria-label="Seek sample"]')!
          .value,
      ) === frame,
    sample,
  );
  await checkPlayhead(sample / max);
  // Check the actual rendered pixels as well as the stylesheet positions.
  const shot = pixels(await page.locator(".audio-timeline").screenshot());
  function markerCenter(y: number) {
    const positions = [];
    for (let x = 0; x < shot.width; x++) {
      const i = 4 * (y * shot.width + x);
      if (
        shot.data[i] > 200 &&
        shot.data[i + 1] > 200 &&
        shot.data[i + 2] > 200
      )
        positions.push(x);
    }
    assert(positions.length > 0 && positions.length <= 18);
    return (positions[0] + positions.at(-1)!) / 2;
  }
  assert(Math.abs(markerCenter(6) - markerCenter(shot.height - 13)) <= 1);
  const wave = await page.getByLabel("Audio waveform").boundingBox(),
    bar = await seek.boundingBox();
  assert(wave && bar);
  await page.mouse.click(wave.x + wave.width * 0.75, bar.y + bar.height / 2);
  await checkPlayhead(0.75);
  await click("Play range");
  await wait(
    () =>
      studio.tab.time >
      Number(
        document.querySelector<HTMLInputElement>('[aria-label="Seek sample"]')!
          .max,
      ) *
        0.75,
  );
  await click("Stop");
  await page.evaluate(() => studio.go("stream:19"));
  await page.getByLabel(/Native subtitles/).waitFor();
  await click("Play range");
  await wait(() => studio.tab.time > 0);
  await click("Stop");
  await page.getByText(/Transcript · Seek/).click();
  const lines = catalog.get("stream:19").playbacks![0].lines;
  await page
    .locator(".workspace-inspector details button")
    .filter({ hasText: lines[1].text })
    .first()
    .click();
  assert.equal(await page.evaluate(() => studio.tab.time), lines[1].start);
  await click("Scene 1 · Script 3");
  await page
    .getByText(/Native text ·/)
    .first()
    .waitFor();
  assert.deepEqual(
    await page.evaluate(() => [studio.space, studio.row?.id, studio.modal]),
    [5, "script:1:3", null],
  );
  await click("MP3 stream 19");
  await wait(() => studio.row?.id === "stream:19" && !studio.modal);
  await page.getByLabel("Audio type").selectOption("stream");
  const audioTop = await checkLibrary();
  await click("Scenes");
  await page.getByLabel("Scene", { exact: true }).selectOption("1");
  const sceneTop = await checkLibrary();
  // Only the mounted workspace should handle playback and camera commands.
  await wait(
    () => !!studio.frameScene && !studio.stopAudio && !studio.seekAudio,
  );
  await click("Audio");
  await wait(
    () =>
      !!studio.stopAudio &&
      !!studio.seekAudio &&
      !studio.frameScene &&
      !studio.sceneReady,
  );
  assert.equal(await list.evaluate((element) => element.scrollTop), audioTop);
  await click("Scenes");
  assert.equal(await list.evaluate((element) => element.scrollTop), sceneTop);
  await click("Models");
  await page.evaluate(() => studio.go("model:01-0000-00"));
  // The export dialog must be styled even when startup skips the source picker.
  await page.evaluate(() => window.modelDesk.export());
  const exportDialog = page.locator("dialog.exportDialog[open]");
  await exportDialog.waitFor();
  assert.equal(
    await exportDialog
      .locator(".clipModes")
      .evaluate((element) => getComputedStyle(element).display),
    "grid",
  );
  await exportDialog.getByText("Choose…", { exact: true }).click();
  await exportDialog.locator("#clipOptions").waitFor();
  await page.keyboard.press("Escape");
  await exportDialog.waitFor({ state: "hidden" });
  await page.evaluate(() => window.modelDesk.show("animation"));
  async function checkRail(selector: string, button: string, index: number) {
    const rail = page.locator("#desk " + selector),
      rows = rail.locator(button);
    await rows
      .nth(index)
      .evaluate((element) => element.scrollIntoView({ block: "center" }));
    const top = await rail.evaluate((element) => element.scrollTop);
    assert(top > 0, selector);
    for (const i of [index, index + 1]) {
      await rows.nth(i).click();
      await page.waitForTimeout(300);
      assert.equal(
        await rows.nth(i).getAttribute("aria-pressed"),
        "true",
        selector,
      );
      assert.equal(
        await rail.evaluate((element) => element.scrollTop),
        top,
        selector,
      );
    }
  }
  await checkRail(".animationClipList", ".animationResult", 35);
  await checkRail(".jointList", ".jointRow", 20);
  await click("Model");
  await checkRail(".catalog .results", ".row", 35);
  assert.equal(counts.loads, 1);
  const warm = Date.now();
  await page.evaluate(() => studio.go("sequence:66"));
  await seek.waitFor();
  const warmMs = Date.now() - warm;
  assert.equal(counts.sequenceReads, 1);
  await nativeMenu("settings");
  await preferences.getByLabel("Movement speed").press("ArrowLeft");
  await preferences.getByLabel("Mouse sensitivity").press("ArrowRight");
  await page.keyboard.press("Escape");
  const theme = () =>
    page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await theme(), "dark");
  await nativeMenu("theme");
  await page.reload();
  await page.locator(".workspace-rail").waitFor();
  assert.equal(await theme(), "light", "The theme survives a restart");
  await nativeMenu("theme");
  assert.equal(await theme(), "dark");
  assert.deepEqual(
    await page.evaluate(() => [
      studio.sceneDefault,
      studio.sceneSpeed,
      studio.lookSensitivity,
    ]),
    [0.9, 0.9, 1.1],
  );
  await nativeMenu("settings");
  await click("Reset camera settings");
  assert.deepEqual(
    await page.evaluate(() => [
      studio.sceneDefault,
      studio.sceneSpeed,
      studio.lookSensitivity,
    ]),
    [1, 1, 1],
  );
  await page.keyboard.press("Escape");
  // Drag each resize handle and read back the stored numbers it changed.
  async function dragHandle(id: string, axis: number) {
    await page.evaluate((id) => studio.go(id), id);
    await waitForScene();
    await page.evaluate(() => {
      const row = studio.row!;
      studio.set({
        edit: true,
        tool: "scale",
        layers: { [row.kind]: true },
        center: [...row.position],
        distance: 1500,
        angle: 0.7,
        tilt: 0.5,
        // Toggling the grid redraws the view with the new camera.
        grid: !studio.tab.grid,
      });
    });
    await waitForScene();
    const row = catalog.get(id),
      box = await page.getByLabel("Scene viewport").boundingBox();
    assert(box);
    const pivot = new Vector3(...row.position),
      camera = new PerspectiveCamera(45, box.width / box.height, 1, 120000);
    camera.position
      .setFromSphericalCoords(1500, Math.PI / 2 - 0.5, 0.7)
      .add(pivot);
    camera.lookAt(pivot);
    camera.updateMatrixWorld();
    const direction = new Vector3().setComponent(axis, 1);
    if (row.kind === "trigger") direction.applyEuler(triggerOrientation(row));
    // TransformControls keeps its handles one size on screen.
    const size = (1500 * 1.9 * Math.tan(Math.PI / 8) * 0.72) / 4;
    const screen = (reach: number) => {
      const point = direction
        .clone()
        .multiplyScalar(size * reach)
        .add(pivot)
        .project(camera);
      return [
        box.x + ((point.x + 1) / 2) * box.width,
        box.y + ((1 - point.y) / 2) * box.height,
      ] as const;
    };
    const revision = await page.evaluate(() => studio.revision);
    await page.mouse.move(...screen(0.45));
    await page.mouse.down();
    await page.mouse.move(...screen(0.7), { steps: 6 });
    await page.mouse.up();
    await waitForScene();
    await wait(() => !studio.busy);
    const { edited, after } = await page.evaluate((id) => {
      const { dimensions, scale } = studio.edited[id] || {};
      return { edited: dimensions || scale, after: studio.revision };
    }, id);
    if (after !== revision) {
      await page.evaluate(() => studio.run(() => studio.edit("undo")));
      await wait(() => !studio.busy);
    }
    return edited;
  }
  await page.evaluate(() => studio.go("scene:1"));
  await click("Edit");
  await click("Create project");
  await click("Create");
  await wait(() => !!studio.project && !studio.busy);
  // Which stored dimensions the X, Y and Z handles change for each shape.
  const resized = [
    [[0], [1], [0]],
    [[0], [0], [0]],
    [[0], [1], [2]],
    [[0], [1], []],
  ];
  for (const [shape, axes] of resized.entries()) {
    const row = catalog.list.find(
      (row) =>
        row.kind === "trigger" &&
        row.scene === 1 &&
        row.shape === shape &&
        !row.disabled,
    );
    assert(row);
    for (const [axis, expected] of axes.entries()) {
      const next: number[] = (await dragHandle(row.id, axis)) || row.dimensions;
      assert.deepEqual(
        [0, 1, 2].filter((index) => next[index] > row.dimensions[index]),
        expected,
        `${row.id} ${"XYZ"[axis]} handle: ${row.dimensions} to ${next}`,
      );
      assert(next.every((value, index) => value >= row.dimensions[index]));
    }
  }
  // The game uses only the X scale of this pickup, so any handle resizes it all.
  const pickup = await dragHandle("placement:26:0", 1);
  assert(pickup && pickup[0] > 1.9);
  assert(pickup.every((value) => value === pickup[0]));
  // Paint a texture, check the previews and stage it.
  await page.evaluate(async (id) => {
    await studio.edit("Remove", [{ target: id, value: null }]).catch(() => {});
    studio.dismissMessage();
    studio.issues.length = 0;
    await studio.go(id);
  }, asset.id);
  const revision = () => page.evaluate(() => studio.revision!);
  let startRevision = await revision();
  await click("Edit");
  await page.getByLabel("Start from").selectOption("Original");
  await page.getByLabel("Size").selectOption("2");
  await click("Start editing");
  const surface = page.locator(".draft-surface");
  const drawing = page.getByLabel("Texture being edited");
  await drawing.waitFor();
  const original = pixels(await library.read(asset.image));
  const draftPixel = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => {
        const draft = studio.textureDrafts.active()!;
        const i = (y * draft.width + x) * 4;
        return [...draft.data.subarray(i, i + 4)];
      },
      [x, y],
    );
  assert.deepEqual(
    await page.evaluate(() => {
      const { width, height } = studio.textureDrafts.active()!;
      return [width, height];
    }),
    [original.width * 2, original.height * 2],
  );
  const drag = async (...points: number[][]) => {
    const box = (await surface.boundingBox())!;
    const scale = box.width / (original.width * 2);
    for (const [i, [x, y]] of points.entries()) {
      await page.mouse.move(
        box.x + (x + 0.5) * scale,
        box.y + (y + 0.5) * scale,
        { steps: i ? 3 : 1 },
      );
      if (!i) await page.mouse.down();
    }
    await page.mouse.up();
  };
  await page.getByLabel("Color", { exact: true }).fill("#12c84a");
  await page.getByLabel("Brush size").fill("3");
  await page.keyboard.press("Tab");
  await drag([4, 4], [20, 12], [30, 4]);
  const green = [0x12, 0xc8, 0x4a, 255];
  assert.deepEqual(await draftPixel(4, 4), green);
  assert.deepEqual(await draftPixel(20, 12), green);
  assert.deepEqual(await draftPixel(30, 4), green);
  // Strokes have their own undo and leave the project alone.
  await page.keyboard.press("ControlOrMeta+z");
  assert.notDeepEqual(await draftPixel(20, 12), green);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.deepEqual(await draftPixel(20, 12), green);
  assert.equal(await revision(), startRevision);
  // The last undo leaves keyboard focus on its button.
  const undoButton = page.getByRole("button", { name: "Undo edit" });
  await undoButton.focus();
  await page.keyboard.press("Enter");
  assert.equal(await undoButton.getAttribute("aria-disabled"), "true");
  await page.keyboard.press("Enter");
  assert(
    await undoButton.evaluate((button) => button === document.activeElement),
  );
  await page.getByRole("button", { name: "Redo edit" }).click();
  assert.deepEqual(await draftPixel(20, 12), green);
  await page.keyboard.press("m");
  await drag([2, 2], [11, 9]);
  await page.getByLabel("Brightness").fill("35");
  await click("Cancel");
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  await drag([5, 5], [35, 25]);
  await click("Apply");
  assert.deepEqual(await draftPixel(34, 24), green);
  // Shapes, mirrored paint and Shift-click lines.
  await page.keyboard.press("ControlOrMeta+a");
  await click("Deselect");
  await page.keyboard.press("b");
  await page.getByLabel("Brush size").fill("1");
  await page.keyboard.press("Tab");
  const orange = [0xff, 0x88, 0x00, 255];
  await page.getByLabel("Color", { exact: true }).fill("#ff8800");
  await page.keyboard.press("l");
  await page.getByLabel("Mirror").selectOption("Left and right");
  await page.getByLabel("Mirror").blur();
  await drag([2, 30], [12, 30]);
  const lastColumn = original.width * 2 - 1;
  for (const x of [2, 7, 12, lastColumn - 2, lastColumn - 12])
    assert.deepEqual(await draftPixel(x, 30), orange);
  await page.getByLabel("Mirror").selectOption("Off");
  await page.getByLabel("Mirror").blur();
  await page.keyboard.press("r");
  await drag([4, 34], [10, 40]);
  assert.deepEqual(await draftPixel(10, 37), orange);
  assert.notDeepEqual(await draftPixel(7, 37), orange);
  await page.keyboard.press("b");
  await drag([4, 44]);
  await page.keyboard.down("Shift");
  await drag([24, 44]);
  await page.keyboard.up("Shift");
  assert.deepEqual(await draftPixel(15, 44), orange);
  // Two clicks draw a line without dragging, and Escape gives one up.
  await page.keyboard.press("l");
  await drag([2, 50]);
  await drag([12, 50]);
  assert.deepEqual(await draftPixel(7, 50), orange);
  await drag([2, 52]);
  await page.keyboard.press("Escape");
  assert.notDeepEqual(await draftPixel(2, 52), orange);
  assert.equal(
    await page.evaluate(() => studio.textureDrafts.active()!.isPainting),
    false,
  );
  // The keyboard moves the same pointer and uses the same tools.
  const drawnImage = page.locator(".draft-surface");
  await page.keyboard.press("b");
  await page.getByRole("button", { name: "Grid", exact: true }).focus();
  await page.mouse.move(1, 1);
  await page.keyboard.press("Shift+Tab");
  while (
    !(await drawnImage.evaluate(
      (element) => element === document.activeElement,
    ))
  )
    await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  assert.deepEqual(
    await draftPixel(original.width + 10, original.height - 1),
    orange,
  );
  // Option picks a color without changing the tool.
  await page.keyboard.down("Alt");
  await drag([20, 12]);
  await page.keyboard.up("Alt");
  const chosen = await page.evaluate(() => studio.textureDrafts.tools);
  assert.equal(chosen.tool, "Pencil");
  assert.deepEqual([...chosen.color], await draftPixel(20, 12));
  await page
    .getByRole("group", { name: "Recent colors" })
    .getByRole("button", { name: "Use #ff8800" })
    .click();
  // The wheel zooms around the pointer, and Space drags the view.
  const underPointer = async (x: number, y: number) => {
    const box = (await surface.boundingBox())!;
    return [(x - box.x) / box.width, (y - box.y) / box.height];
  };
  const area = (await page.locator(".texture-scroll-area").boundingBox())!;
  const pointer = [
    area.x + area.width * 0.4,
    area.y + area.height * 0.6,
  ] as const;
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(...pointer);
    await page.mouse.wheel(0, -200);
  }
  await wait(() => (studio.tab.zoom ?? 1) > 8);
  const anchored = await underPointer(...pointer);
  await page.mouse.wheel(0, -200);
  await wait(() => (studio.tab.zoom ?? 1) > 13);
  const zoomed = await underPointer(...pointer);
  for (const axis of [0, 1])
    assert(
      Math.abs(anchored[axis] - zoomed[axis]) < 0.004,
      `Zoom moved ${anchored} to ${zoomed}`,
    );
  const beforePan = await page.evaluate(
    () => studio.textureDrafts.active()!.version,
  );
  await page.keyboard.down(" ");
  await page.mouse.down();
  await page.mouse.move(pointer[0] - 60, pointer[1] - 40, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up(" ");
  const drawn = (await surface.boundingBox())!;
  const pannedTo = await underPointer(pointer[0] - 60, pointer[1] - 40);
  for (const axis of [0, 1])
    assert(
      Math.abs(pannedTo[axis] - zoomed[axis]) <
        2 / Math.min(drawn.width, drawn.height),
      `Panning moved ${zoomed} to ${pannedTo}`,
    );
  assert.equal(
    await page.evaluate(() => studio.textureDrafts.active()!.version),
    beforePan,
  );
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  // Turning a selection is one step that can be cancelled.
  const beforeTurn = await page.evaluate(() => [
    ...studio.textureDrafts.active()!.data,
  ]);
  await page.keyboard.press("m");
  await drag([4, 34], [10, 40]);
  // Arrow keys and typed positions move the pixels without dragging.
  const selection = () =>
    page.evaluate(() => studio.textureDrafts.active()!.selection);
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowUp");
  assert.deepEqual(await selection(), { x: 14, y: 33, width: 7, height: 7 });
  // The options stay in one row, so Apply and Cancel are never cut off.
  assert(
    await page
      .locator(".paint-options")
      .evaluate((row) => row.scrollHeight <= row.clientHeight),
  );
  // Every control fits without scrolling, and the hint is under the image.
  assert(
    await page
      .locator(".paint-options")
      .evaluate((row) => row.scrollWidth <= row.clientWidth),
  );
  await page
    .locator(".pixel-readout")
    .getByText("Drag the pixels or use the arrow keys")
    .waitFor();
  await page.getByLabel("Selection X").fill("4");
  await page.getByLabel("Selection X").press("Tab");
  await page.getByLabel("Selection Y").fill("34");
  await page.getByLabel("Selection Y").press("Tab");
  assert.deepEqual(await selection(), { x: 4, y: 34, width: 7, height: 7 });
  await click("Rotate right");
  await click("Flip horizontally");
  await click("Cancel");
  assert.deepEqual(
    await page.evaluate(() => [...studio.textureDrafts.active()!.data]),
    beforeTurn,
  );
  // Pictures from other apps can be pasted. Studio's own copy stays exact.
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3, 2),
      context = canvas.getContext("2d")!;
    context.fillStyle = "#0040ff";
    context.fillRect(0, 0, 3, 2);
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([await canvas.convertToBlob()], "copied.png", {
        type: "image/png",
      }),
    );
    document.body.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await click("Apply");
  assert.deepEqual(await draftPixel(6, 35), [0, 0x40, 0xff, 255]);
  assert.deepEqual(
    await page.evaluate(() => studio.textureDrafts.active()!.selection),
    { x: 4, y: 34, width: 3, height: 2 },
  );
  await click("Deselect");
  await page.getByLabel("Replace a color").check();
  // The color comes from the image. Until it changes nothing is pending.
  assert.equal(
    await page.evaluate(() => !!studio.textureDrafts.active()!.pending),
    false,
  );
  await drag([6, 35]);
  assert.equal(
    await page.getByLabel("Replace", { exact: true }).inputValue(),
    "#0040ff",
  );
  await page.getByLabel("With", { exact: true }).fill("#ff00ff");
  await click("Apply");
  assert.deepEqual(await draftPixel(6, 35), [255, 0, 255, 255]);
  await page.getByLabel("UV outline").selectOption({ index: 1 });
  await page.locator(".uv-outline").waitFor({ state: "attached" });
  // The draft survives navigation and appears on the model, not in exports.
  const [consumer] = catalog.refs(asset.id).incoming;
  const other = catalog.list.find(
    (row) => row.kind === "texture" && row.hashes.length && row !== asset,
  )!;
  await page.evaluate((id) => studio.go(id), other.id);
  assert.equal(await page.evaluate(() => studio.tab.layer), "Compare");
  const drawModel = async () => {
    await page.evaluate((id) => studio.go(id), consumer.from);
    await wait(() => studio.space === 0 && !studio.restoring);
    return page.evaluate(() => window.modelDesk.capture());
  };
  const withDraft = await drawModel();
  assert.deepEqual(
    await page.evaluate(async (image) => {
      const { previewPictures, pictures } = studio;
      return [previewPictures.has(image), pictures.has(image)];
    }, asset.image),
    [true, false],
  );
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("studio-close")),
  );
  const closeDialog = page.getByRole("dialog", {
    name: "Close with unstaged edits?",
  });
  await closeDialog.getByText(asset.label).first().waitFor();
  await closeDialog.getByRole("button", { name: "Keep editing" }).click();
  // Every workspace says that edits are not staged yet.
  await click("1 unstaged texture edit");
  const unstagedDialog = page.getByRole("dialog", {
    name: "Unstaged texture edits",
  });
  await unstagedDialog.getByText(asset.label).first().waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate((id) => studio.go(id), asset.id);
  await click("Edit");
  await drawing.waitFor();
  const expectedPixels = await page.evaluate(() => [
    ...studio.textureDrafts.active()!.data,
  ]);
  await click("Stage edits");
  await wait(() => studio.message.startsWith("Staged "));
  assert.equal(await revision(), startRevision + 1);
  // The message can undo it, and the edits come back unstaged.
  const status = page.getByRole("status");
  await status.getByRole("button", { name: "Unstage" }).click();
  await wait(() => studio.textureDrafts.unstaged().length === 1);
  assert.equal(
    await page.evaluate((id) => !!studio.edited[id], asset.id),
    false,
  );
  await click("Stage edits");
  await wait(() => studio.message.startsWith("Staged "));
  startRevision = await revision();
  assert.deepEqual(
    [
      ...pixels(
        Buffer.from(
          await page.evaluate((id) => studio.edited[id].png!, asset.id),
          "base64",
        ),
      ).data,
    ],
    expectedPixels,
  );
  // The editor stays open with nothing left to stage.
  assert.deepEqual(
    await page.evaluate(() => [
      studio.tab.layer,
      studio.textureDrafts.drafts.size,
      studio.textureDrafts.unstaged().length,
    ]),
    ["Edit", 1, 0],
  );
  // The package holds the painted pixels in pack orientation.
  const paintedProject = await page.evaluate(() => studio.project!);
  const paintedPack = await buildPack(catalog, paintedProject, "Release");
  await verifyPack(catalog, paintedProject, "Release", paintedPack.bytes);
  // Every key of the texture gets the same picture.
  const packed = unzipSync(paintedPack.bytes),
    paintedKeys = overrideKeys(paintedProject.edits[asset.id] as TextureEdit);
  assert.deepEqual(paintedKeys.toSorted(), asset.hashes.toSorted());
  for (const key of paintedKeys)
    assert.deepEqual(
      [...pixels(flip(packed[key + ".png"])).data],
      expectedPixels,
    );
  // Discarding asks first, then leaves the project alone.
  await click("Close editor");
  await click("Edit");
  await click("Start editing");
  await drawing.waitFor();
  await page.keyboard.press("b");
  await drag([4, 4], [8, 8]);
  const discardDialog = page.getByRole("dialog", {
    name: "Discard texture edits?",
  });
  await click("Discard edits");
  await discardDialog.getByRole("button", { name: "Keep editing" }).click();
  assert.equal(await page.evaluate(() => studio.textureDrafts.drafts.size), 1);
  await click("Discard edits");
  await discardDialog.getByRole("button", { name: "Discard edits" }).click();
  await wait(() => !studio.textureDrafts.drafts.size);
  assert.equal(await revision(), startRevision);
  // Staging keeps the same picture. Undoing it restores the original.
  assert.equal(await drawModel(), withDraft);
  await page.evaluate(() => studio.edit("undo"));
  assert.notEqual(await drawModel(), withDraft);
  // Paint on the model itself.
  await page.evaluate((id) => studio.go(id), consumer.from);
  await wait(() => studio.space === 0 && !studio.restoring);
  await click("Paint");
  const paintBar = page.getByRole("toolbar", { name: "Paint on this model" });
  await paintBar.waitFor();
  // Paint would not show on the Original surface, so a stroke changes it.
  await click("Original");
  const stageCanvas = page.locator("#desk .scene canvas").first();
  // Find a visible point on the asset's own texture.
  const target = await stageCanvas.evaluate(
    async (canvas: ViewerCanvas, image) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const { width, height } = canvas.getBoundingClientRect();
      const points = [];
      for (let y = 20; y < height; y += 4)
        for (let x = 20; x < width; x += 4)
          if (canvas.surfaceAt?.(x, y, () => undefined)?.image === image)
            points.push([x, y]);
      return points[Math.floor(points.length / 2)];
    },
    asset.image,
  );
  assert(target, "The texture is not visible on its model");
  await paintBar.getByLabel("Color", { exact: true }).fill("#ff00ff");
  await paintBar.getByLabel("Brush size").fill("4");
  await page.keyboard.press("Tab");
  const stageBox = (await stageCanvas.boundingBox())!;
  const beforePaint = await page.evaluate(() => window.modelDesk.capture());
  const camera = () => page.evaluate(() => window.modelDesk.snapshot()!.cam);
  const cameraBefore = await camera();
  await page.mouse.move(stageBox.x + target[0], stageBox.y + target[1]);
  // The bar names the texture under the pointer and shows the brush on it.
  await paintBar.getByText(asset.label + " · X ").waitFor();
  await page.locator(".model-brush-outline").waitFor({ state: "attached" });
  await page.mouse.down();
  await page.mouse.move(
    stageBox.x + target[0] + 6,
    stageBox.y + target[1] + 6,
    { steps: 3 },
  );
  await page.mouse.up();
  await wait(() => studio.textureDrafts.unstagedOnModel().length === 1);
  await page.getByText("Switched to HD to show your paint").waitFor();
  assert.equal(
    await page.evaluate(() => window.modelDesk.snapshot()!.hd),
    true,
  );
  assert.deepEqual(await camera(), cameraBefore);
  assert.notEqual(
    await page.evaluate(() => window.modelDesk.capture()),
    beforePaint,
  );
  // The painted texel is the one under the pointer.
  assert.deepEqual(
    await stageCanvas.evaluate((canvas: ViewerCanvas, [x, y]) => {
      const draft = studio.textureDrafts.active()!;
      const { u, v } = canvas.surfaceAt!(x, y, () => undefined)!;
      const i =
        (Math.floor(v * draft.height) * draft.width +
          Math.floor(u * draft.width)) *
        4;
      return [...draft.data.subarray(i, i + 4)];
    }, target),
    [255, 0, 255, 255],
  );
  // Dragging beside the model still turns it, and the wheel still zooms.
  await page.mouse.move(stageBox.x + 60, stageBox.y + 160);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + 100, stageBox.y + 170, { steps: 3 });
  await page.mouse.up();
  const cameraTurned = await camera();
  assert.notEqual(cameraTurned.yaw, cameraBefore.yaw);
  await page.mouse.wheel(0, -200);
  await wait(() => window.modelDesk.snapshot()!.cam.zoom > 1);
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(
    await page.evaluate(() => studio.textureDrafts.unstagedOnModel().length),
    0,
  );
  await page.keyboard.press("ControlOrMeta+Shift+z");
  const savedDrafts = () =>
    page.evaluate(async () => {
      await studio.textureDrafts.recovery.flush();
      return Object.keys(JSON.parse(localStorage.getItem("test-drafts")!))
        .length;
    });
  assert.equal(await savedDrafts(), 1);
  // Strokes on several textures of a model share one history.
  const elsewhere = await stageCanvas.evaluate(
    async (canvas: ViewerCanvas, image) => {
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      const replaceable = new Set(
        studio.catalog.list
          .filter((row) => row.kind === "texture" && row.hashes?.length)
          .map((row) => row.image),
      );
      const { width, height } = canvas.getBoundingClientRect();
      const points: Record<string, number[][]> = {};
      for (let y = 20; y < height; y += 4)
        for (let x = 20; x < width; x += 4) {
          const other = canvas.surfaceAt?.(x, y, () => undefined)?.image;
          if (other && other !== image && replaceable.has(other))
            (points[other] ??= []).push([x, y]);
        }
      const largest = Object.values(points).sort(
        (a, b) => b.length - a.length,
      )[0];
      return largest?.[Math.floor(largest.length / 2)];
    },
    asset.image,
  );
  assert(elsewhere, "The model shows no second texture to paint");
  const changedOnModel = () =>
    page.evaluate(() => studio.textureDrafts.unstagedOnModel().length);
  await page.mouse.click(stageBox.x + elsewhere[0], stageBox.y + elsewhere[1]);
  await wait(() => studio.textureDrafts.unstagedOnModel().length === 2);
  // Undo stays under the pointer until nothing is left to undo.
  const undoBox = (await paintBar
    .getByRole("button", { name: "Undo edit" })
    .boundingBox())!;
  const undoAt = [
    undoBox.x + undoBox.width / 2,
    undoBox.y + undoBox.height / 2,
  ];
  for (const left of [1, 0]) {
    await page.mouse.click(undoAt[0], undoAt[1]);
    assert.equal(await changedOnModel(), left);
  }
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await paintBar.getByRole("button", { name: "Redo edit" }).click();
  assert.equal(await changedOnModel(), 2);
  // The bar lists what it would stage, and leaves other models alone.
  const listed = paintBar.getByRole("group", {
    name: "Unstaged on this model",
  });
  assert.equal(await listed.getByRole("button").count(), 2);
  const listedOn = await page.evaluate(() => studio.tab.id);
  await listed.getByRole("button").first().click();
  await wait(() => studio.space === 1 && studio.tab.layer === "Edit");
  assert(
    await page.evaluate(() =>
      studio.textureDrafts.unstaged().some(({ id }) => id === studio.tab.id),
    ),
  );
  await page.evaluate((id) => studio.navigate({ id }), listedOn);
  await listed.waitFor();
  const stageOnModel = paintBar.getByRole("button", { name: "Stage edits" });
  const unrelated = await page.evaluate(() => {
    const painted = studio.textureDrafts.unstaged().map(({ id }) => id);
    return studio.catalog.list.find(
      (row) =>
        row.kind === "model" &&
        !studio.catalog
          .refs(row.id)
          .outgoing.some((edge) => painted.includes(edge.to)),
    )!.id;
  });
  const paintedModel = await page.evaluate(() => studio.tab.id);
  await page.evaluate((id) => studio.navigate({ id }), unrelated);
  await wait(() => studio.space === 0 && !studio.restoring);
  await listed.waitFor({ state: "detached" });
  assert(await stageOnModel.isDisabled());
  assert(
    await paintBar.getByRole("button", { name: "Undo edit" }).isDisabled(),
  );
  assert.equal(await changedOnModel(), 0);
  await page.evaluate((id) => studio.navigate({ id }), paintedModel);
  await wait(() => studio.textureDrafts.unstagedOnModel().length === 2);
  const modelRevision = await revision();
  await stageOnModel.click();
  await wait(
    () => !studio.textureDrafts.unstagedOnModel().length && !studio.busy,
  );
  assert.equal(await revision(), modelRevision + 1);
  assert.equal(await savedDrafts(), 0);
  // Staging keeps the strokes undoable, and leaves the project as it is.
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(await changedOnModel(), 1);
  assert.equal(await revision(), modelRevision + 1);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.equal(await changedOnModel(), 0);
  await page.evaluate(() => studio.edit("undo"));
  await click("Paint");
  await paintBar.waitFor({ state: "hidden" });
  await wait(() => !studio.textureDrafts.drafts.size);
  // A draft also appears on scene placements until it is discarded.
  const placed = catalog.list
    .filter((row) => row.kind === "placement" && row.scene === 1)
    .flatMap((placement) =>
      catalog
        .refs("model:" + placement.model)
        .outgoing.filter((edge) => edge.part != null)
        .map((edge) => ({ placement, texture: catalog.get(edge.to) })),
    )
    .find(({ texture }) => texture.kind === "texture" && texture.hashes.length);
  assert(placed);
  const sceneTexture = async () => {
    await page.evaluate((id) => studio.go(id), placed.placement.id);
    await page.getByLabel("Scene surface").selectOption("Project");
    await waitForScene();
    await page.evaluate(() => studio.frameScene!());
    await waitForScene();
    // A message over the canvas would be part of the picture.
    await page.evaluate(() => studio.dismissMessage());
    return (
      await page.locator(".workspace-content canvas").first().screenshot()
    ).toString("base64");
  };
  const sceneBefore = await sceneTexture();
  assert.equal(await sceneTexture(), sceneBefore);
  await page.evaluate(async (id) => {
    await studio.go(id);
    await studio.textureDrafts.start(id, "Original", 1);
    const draft = studio.textureDrafts.drafts.get(id)!;
    draft.startStroke();
    for (let y = 0; y < draft.height; y += 32)
      draft.stroke([0, y], [draft.width, y], {
        size: 64,
        color: [255, 0, 255, 255],
      });
    draft.endStroke("Pencil");
    studio.textureDrafts.refresh();
  }, placed.texture.id);
  assert.notEqual(await sceneTexture(), sceneBefore);
  const discarding = page.evaluate(
    (id) => studio.textureDrafts.discard([id]),
    placed.texture.id,
  );
  await discardDialog.getByRole("button", { name: "Discard edits" }).click();
  await discarding;
  assert.equal(await sceneTexture(), sceneBefore);
  // A number shared by several textures offers each of them with a picture.
  const byNumber = Map.groupBy(
    catalog.list.filter((row) => row.kind === "texture" && row.hashes.length),
    (row) => row.native,
  );
  const shared = [...byNumber.values()].find(
    (rows) =>
      rows.length > 1 &&
      rows.every((row) => row.w * rows[0].h === row.h * rows[0].w),
  );
  const numbered = shared ?? [asset];
  await page.evaluate(() => studio.open("batch"));
  const importDialog = page.getByRole("dialog", { name: "Batch PNG import" });
  const { w, h, native } = numbered[0];
  await importDialog.locator('input[type="file"]').setInputFiles({
    name: native + ".png",
    mimeType: "image/png",
    buffer: Buffer.from(
      encode({
        width: w,
        height: h,
        channels: 4,
        data: new Uint8Array(w * h * 4).fill(180),
      }),
    ),
  });
  if (shared) {
    const choices = importDialog.getByRole("button", {
      name: "Replace Texture " + native,
    });
    await choices.first().waitFor();
    assert.equal(await choices.count(), shared.length);
    await choices.first().click();
  }
  await importDialog.getByText("New", { exact: true }).waitFor();
  assert.equal(await importDialog.locator("figure canvas").count(), 2);
  await page.keyboard.press("Escape");
  // One batch adjustment is one change.
  await page.evaluate((id) => studio.go(id), asset.id);
  await click("Batch adjust…");
  const adjustDialog = page.getByRole("dialog", {
    name: "Batch color adjustment",
  });
  await adjustDialog.getByLabel("Hue").fill("90");
  await adjustDialog.getByLabel("Find textures").fill(String(other.native));
  await adjustDialog
    .getByLabel(other.label + " · " + other.w + " × " + other.h)
    .first()
    .check();
  // Each texture shows how it will look.
  const previews = adjustDialog
    .getByRole("group", { name: "Preview" })
    .getByRole("figure");
  await previews.nth(1).locator("canvas").nth(1).waitFor();
  assert.equal(await previews.count(), 2);
  assert.notEqual(
    ...((await previews
      .first()
      .locator("canvas")
      .evaluateAll((canvases) =>
        canvases.map((canvas) => (canvas as HTMLCanvasElement).toDataURL()),
      )) as [string, string]),
  );
  await adjustDialog.getByRole("button", { name: "Stage 2 adjusted" }).click();
  await adjustDialog.waitFor({ state: "hidden" });
  assert.deepEqual(
    await page.evaluate(
      (ids) => ids.map((id) => !!studio.edited[id]?.png),
      [asset.id, other.id],
    ),
    [true, true],
  );
  await page.evaluate(() => studio.edit("undo"));
  assert.deepEqual(
    await page.evaluate(
      (ids) => ids.map((id) => !!studio.edited[id]),
      [asset.id, other.id],
    ),
    [false, false],
  );
  // A number in a script opens its editor below the line. The edit goes into a
  // script mod, never into the texture pack.
  await page.evaluate(() => studio.go("program:0"));
  const drunkLine = page
    .locator(".event-pseudocode li", { hasText: "setDrunk(" })
    .first();
  await drunkLine.waitFor();
  assert.equal(await page.locator(".code-value").count(), 0);
  await click("Edit values");
  const drunkButton = drunkLine.locator(".code-value").last();
  await drunkButton.click();
  const amount = page.getByRole("spinbutton", { name: "setDrunk value" });
  const hasFocus = (locator: typeof amount) =>
    locator.evaluate((element) => element === document.activeElement);
  // A number with named choices starts on their list.
  const amounts = page.locator(".value-editor select");
  assert(await hasFocus(amounts));
  assert.deepEqual(await amounts.locator("option").allTextContents(), [
    "0 · sober",
    "1 · drunk",
    "2 · hung over",
  ]);
  await amount.fill("3000000000");
  await amount.press("Enter");
  await page.getByText("Enter a whole number from").waitFor();
  await amount.fill("0");
  await amount.press("Enter");
  await wait(() => !studio.busy && studio.edited["program:0"]?.values);
  assert.deepEqual(
    await page.evaluate(() => studio.edited["program:0"].values),
    [[62, 0, 0]],
  );
  assert.match(
    (await drunkLine.textContent())!,
    /setDrunk\(0 \/\* sober \*\/\)/,
  );
  await page.getByText("Original: 2 · hung over").waitFor();
  // The keyboard stays on the number, and Escape goes back to the code.
  await wait(() => document.activeElement?.matches(".value-editor input"));
  await page.keyboard.press("Escape");
  await wait(() => document.activeElement?.matches(".code-value"));
  assert.equal(await page.locator(".value-editor").count(), 0);
  assert(await hasFocus(drunkButton));
  await page.keyboard.press("ArrowDown");
  assert(
    await hasFocus(
      page
        .locator(".event-pseudocode li", { hasText: "disableJump(" })
        .first()
        .locator(".code-value")
        .first(),
    ),
  );
  // Editing stays on in the next script. Changes leads back to the number.
  await page.evaluate(() => studio.go("program:1"));
  await page.locator(".code-value").first().waitFor();
  await click("Changes");
  await page
    .locator(".script-edits")
    .getByRole("button", { name: "setDrunk value 2 hung over → 0 sober" })
    .click();
  await wait(
    () =>
      studio.tab.id === "program:0" &&
      document.activeElement?.matches(".value-editor select"),
  );
  await click("Properties");
  // Records are picked by name, from the scenes that load the script.
  const spawnLine = page
    .locator(".event-pseudocode li", { hasText: "Birdy" })
    .first();
  await spawnLine.locator(".code-value").first().click();
  const names = page.locator(".value-editor select");
  const choice = (await names.locator("option").allTextContents()).findIndex(
    (text) => text.includes("Skeleton hand"),
  );
  await names.selectOption({ index: choice });
  await wait(
    () => !studio.busy && studio.edited["program:0"].values!.length === 2,
  );
  await click("Restore original");
  await wait(
    () => !studio.busy && studio.edited["program:0"].values!.length === 1,
  );
  // Only the behaviors an actor has are offered. Another one stops the game.
  await page.evaluate(() => studio.go("program:3"));
  const behaviorLine = page
    .locator(".event-pseudocode li", { hasText: "runBehavior(1 /* awake */)" })
    .first();
  await behaviorLine.locator(".code-value").last().click();
  assert.deepEqual(await amounts.locator("option").allTextContents(), [
    "1 · awake",
    "2 · asleep",
  ]);
  const behaviorNumber = page.getByRole("spinbutton", {
    name: "runBehavior value",
  });
  await behaviorNumber.fill("5");
  await behaviorNumber.press("Enter");
  await page
    .getByText("Birdy has no behavior 5. The game would freeze")
    .waitFor();
  assert(!(await page.evaluate(() => studio.edited["program:3"])));
  await behaviorNumber.press("Escape");
  await click("Close");
  await page.evaluate(() => studio.go("program:0"));
  await click("Build a mod…");
  await page.getByText("Ready to build").waitFor();
  assert.equal(await page.evaluate(() => studio.tab.config), "Scripts");
  await page.getByText("mod_binary.bin").waitFor();
  assert(
    !(await page.evaluate(() =>
      studio.project!.configs.Release.inputs.includes("program:0"),
    )),
  );
  const scriptMod = await page.evaluate(() => studio.packages.buildPackage());
  assert.equal(scriptMod, true);
  await page.getByText("Then: put it in the game").waitFor();
  await click("Recomp playtest…");
  await page.getByText("Hungover · Scene 41").last().waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate(() => studio.go("program:0"));
  // One button builds a temporary mod and starts it. The project stays as it is.
  const beforeTest = await page.evaluate(() => [
    JSON.stringify(studio.project),
    studio.packages.buildHistory.length,
  ]);
  const started = (count: number) =>
    page.waitForFunction(
      (count) =>
        window.playtest!.starts.length === count &&
        studio.test?.running &&
        !studio.job,
      count,
    );
  // A Recomp that cannot run it is named, and the next try asks again.
  await click("Try it in the game");
  await wait(() => studio.isError && studio.message.includes("too old"));
  await page.evaluate(() => {
    studio.issues = [];
    window.playtest = { starts: [], state: null };
  });
  await click("Try it in the game");
  await started(1);
  assert.equal(await page.evaluate(() => studio.isError), false);
  await page.getByText("The game is running with your changes.").waitFor();
  await page
    .getByText("It goes straight to this script in Hungover · Scene 41")
    .waitFor();
  // Some events cannot be opened, and then the way to their script is shown.
  const directions = (id: string) =>
    page.evaluate((id) => {
      studio.testScript = studio.catalog.get(id);
      studio.update();
    }, id);
  await directions("program:184");
  await page.getByText("belongs to a multiplayer match").waitFor();
  await directions("program:140");
  await page.getByText("Set SCENE to 4 and choose GO.").waitFor();
  await directions("program:78");
  await page.getByText("The game opens at its menu").waitFor();
  await directions("program:0");
  // The keyboard stays on the button, which now stops the game.
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent),
    "Stop playtest",
  );
  assert.deepEqual(
    await page.evaluate(() => [
      JSON.stringify(studio.project),
      studio.packages.buildHistory.length,
    ]),
    beforeTest,
  );
  // The dialog describes this test, whatever configuration Builder shows.
  await click("Playtest");
  await page.getByText("Script test · r").first().waitFor();
  await page.keyboard.press("Escape");
  // A number still being typed is applied first, and the old test makes way.
  if (await page.getByRole("button", { name: "Edit values" }).count())
    await click("Edit values");
  await drunkButton.click();
  await amount.fill("1");
  await amount.press("Enter");
  await page.getByText("The game still has the earlier version.").waitFor();
  await amount.fill("3");
  await click("Restart with changes");
  await started(2);
  assert.deepEqual(
    await page.evaluate(() => studio.edited["program:0"].values),
    [[62, 0, 3]],
  );
  const runs = await page.evaluate(() => window.playtest!.starts);
  assert.match(runs[1].mod, /^studio_/);
  assert.notDeepEqual(runs[0].bytes, runs[1].bytes);
  // A game that stops by itself says so beside the script.
  await page.evaluate(() => {
    window.playtest!.state!.running = false;
    window.playtest!.state!.exit = "Runtime exited with an error";
  });
  await page.getByText("The game stopped with an error.").waitFor();
  await click("Restore original script");
  await wait(() => !studio.busy && !studio.edited["program:0"]);
  // A changed cutscene has the same buttons and opens by itself.
  await openCutscene("script:2:3");
  await click("Properties");
  const undoLabel = () =>
      page.evaluate(() => studio.session!.undo.at(-1)!.label),
    thirdShot = page.getByLabel("Start of shot 3 in seconds", { exact: true });
  // It cannot pass the cuts beside it, and nothing changes until it fits.
  await thirdShot.fill("13.33");
  await thirdShot.press("Enter");
  await page.getByText("Enter 3.85 to 13.32 seconds, between").waitFor();
  assert(!(await page.evaluate(() => studio.edited["script:2:3"])));
  await thirdShot.fill("7");
  await thirdShot.press("Enter");
  await wait(() => !studio.busy && !!studio.edited["script:2:3"]);
  assert.equal(await undoLabel(), "Cutscene 3 · Cut to camera 0 at 0:07.0");
  // The preview has it at once, on the same stage.
  await page.evaluate(() => studio.seekCutscene!(400));
  await timeline.getByText("Shot 2 of 6").waitFor();
  assert.equal(await page.evaluate(() => studio.stagedCutscene), "script:2:3");
  // Its handle drags it. Escape puts it back.
  const cutHandle = timeline.locator(".timeline-cut").nth(1);
  async function dragCut(by: number) {
    const box = (await cutHandle.boundingBox())!,
      x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y);
    await page.mouse.move(x + by, y);
  }
  await dragCut(30);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await wait(() => !studio.busy);
  assert.equal(await undoLabel(), "Cutscene 3 · Cut to camera 0 at 0:07.0");
  await timeline.getByText("0:07.0 /").waitFor();
  // A click that slips a little goes to the shot, as anywhere else on it.
  await page.evaluate(() => studio.seekCutscene!(0));
  await dragCut(2);
  await page.mouse.up();
  await timeline.getByText("Shot 3 of 6").waitFor();
  assert.equal(await undoLabel(), "Cutscene 3 · Cut to camera 0 at 0:07.0");
  await dragCut(30);
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(
        '[aria-label="Start of shot 3 in seconds"]',
      )!.valueAsNumber > 7.5,
  );
  // Going back also clears a number that was refused, and keeps the focus.
  await thirdShot.fill("99");
  await thirdShot.press("Enter");
  await page
    .getByRole("button", { name: "Start of shot 3 in seconds: back to" })
    .click();
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(
        '[aria-label="Start of shot 3 in seconds"]',
      )!.value === "5.83",
  );
  assert.equal(
    await page.evaluate(() => document.activeElement!.ariaLabel),
    "Start of shot 3 in seconds",
  );
  // A cut comes at the time of the picture, changes its camera and goes.
  const shotTools = page.getByRole("region", { name: "Shot in the picture" }),
    shotCamera = shotTools.getByLabel("Camera of this shot", { exact: true }),
    cameraAt = (time: number) =>
      page.evaluate((time) => studio.seekCutscene!(time), time),
    focusedName = () => page.evaluate(() => document.activeElement!.ariaLabel);
  await cameraAt(0);
  await shotTools.getByText("Shot 1 of 6").waitFor();
  assert(
    await shotTools
      .getByRole("button", { name: "Remove this cut" })
      .isDisabled(),
  );
  await cameraAt(420);
  await shotTools.getByLabel("Camera after the new cut").selectOption("8");
  await shotTools.getByRole("button", { name: "Cut at 0:07.0" }).click();
  await timeline.getByText("Shot 4 of 7 · Camera 8").waitFor();
  await wait(() => !studio.busy);
  assert.equal(await undoLabel(), "Cutscene 3 · New cut to camera 8 at 0:07.0");
  assert.equal(await focusedName(), "Camera of this shot");
  assert(
    await shotTools.getByRole("button", { name: "Cut at 0:07.0" }).isDisabled(),
  );
  await shotTools.getByText("Camera 8 has no keys in this shot").waitFor();
  await shotCamera.selectOption("9");
  await timeline.getByText("Shot 4 of 7 · Camera 9").waitFor();
  await wait(() => !studio.busy);
  assert.equal(await focusedName(), "Camera of this shot");
  await cameraAt(820);
  await shotTools.getByRole("button", { name: "Remove this cut" }).click();
  await timeline.getByText("Shot 4 of 6 · Camera 9").waitFor();
  await click("Changes");
  await page.locator(".script-edits button").first().waitFor();
  assert.deepEqual(
    await page.locator(".script-edits button").allTextContents(),
    ["Cut to camera 9None → 7 s", "Cut to camera 313.33 s → Removed"],
  );
  await click("Properties");
  await page
    .getByRole("button", { name: "Put back the cut to camera 3" })
    .click();
  await timeline.getByText("Shot 5 of 7 · Camera 3").waitFor();
  await cameraAt(420);
  await shotTools.getByRole("button", { name: "Remove this cut" }).click();
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  // Another camera has a way back, which leaves nothing.
  await shotCamera.selectOption("2");
  await wait(() => !studio.busy && !!studio.edited["script:2:3"]);
  await shotTools
    .getByRole("button", { name: "Camera of this shot: back to the original" })
    .click();
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  assert.equal(await focusedName(), "Camera of this shot");
  // The button turns off with the second shot, so the focus goes on.
  await cameraAt(300);
  await shotTools.getByRole("button", { name: "Remove this cut" }).click();
  await timeline.getByText("Shot 1 of 5").waitFor();
  await wait(() => !studio.busy);
  assert.equal(await focusedName(), "Camera of this shot");
  await page.keyboard.press("ControlOrMeta+z");
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  // Shots of one camera without a cut to another change together.
  await cameraAt(900);
  await shotCamera.selectOption("0");
  await timeline.getByText("Shot 4 of 6 · Camera 0").waitFor();
  await timeline
    .getByRole("group", { name: "Cameras", exact: true })
    .locator(".timeline-row:not(.timeline-group) .timeline-name")
    .getByText("Camera 0", { exact: true })
    .click();
  await page.getByRole("button", { name: "Shots 3 and 4" }).waitFor();
  await page.keyboard.press("ControlOrMeta+z");
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  // In the harbor, the sea and the wind get louder or quieter with the camera.
  await openCutscene("script:19:4");
  const seaLevel = async () => {
    await page.evaluate(() => {
      const { start } = AudioBufferSourceNode.prototype;
      Object.assign(globalThis, { sea: undefined });
      AudioBufferSourceNode.prototype.start = function (...args) {
        const { buffer } = this;
        // Its music lasts all 501 ticks, and a second more to fade.
        if (buffer!.length === Math.ceil((561 / 60) * buffer!.sampleRate)) {
          const total = buffer!
            .getChannelData(0)
            .reduce((sum, value) => sum + value ** 2, 0);
          Object.assign(globalThis, { sea: total });
          AudioBufferSourceNode.prototype.start = start;
        }
        start.apply(this, args);
      };
      studio.set({ cutsceneTime: 100 });
    });
    await timeline.getByRole("button", { name: "Play", exact: true }).click();
    const total = await page.waitForFunction(
      () => (globalThis as { sea?: number }).sea,
    );
    await timeline.getByRole("button", { name: "Pause" }).click();
    return (await total.jsonValue())!;
  };
  const storedSea = await seaLevel();
  await page.evaluate(async () => {
    const { paths } = await studio.catalog.cutscene("script:19:4");
    await studio.edit("Cameras", [
      {
        target: "script:19:4",
        value: {
          kind: "cutscene",
          // Its only shot is from camera 0.
          paths: {
            0: paths[0].map(([x, y, z, w]) => [x, y - 1000, z + 2500, w]),
          },
        },
      },
    ]);
  });
  const lowerSea = await seaLevel();
  assert(
    Math.abs(lowerSea / storedSea - 1) > 0.05,
    `The sea stays at ${storedSea}`,
  );
  // A change leads to its camera, at the time of its first shot.
  assert.notEqual(await slider.inputValue(), "0");
  await click("Changes");
  await page.getByRole("button", { name: /^Camera 0 · point 1/ }).click();
  assert.deepEqual(
    await page.evaluate(() => [studio.tab.id, studio.tab.timelineRow]),
    ["script:19:4", "track:0"],
  );
  assert.equal(await slider.inputValue(), "0");
  await click("Properties");
  await page.keyboard.press("ControlOrMeta+z");
  await wait(() => !studio.busy && !studio.edited["script:19:4"]);
  assert.equal(await seaLevel(), storedSea);
  await openCutscene("script:2:3");
  // A new cut after a shorter end is listed, and can go.
  await cameraAt(1500);
  await shotTools.getByRole("button", { name: "Cut at 0:25.0" }).click();
  await timeline.getByText("Shot 7 of 7").waitFor();
  await wait(() => !studio.busy);
  await page.getByLabel("Length in seconds", { exact: true }).fill("24");
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "at 25 seconds" })
    .and(page.getByRole("button", { name: "Remove the cut" }))
    .click();
  await wait(() => !studio.busy);
  assert.equal(await undoLabel(), "Cutscene 3 · Cut at 0:25.0 removed");
  await page
    .getByRole("button", { name: "Length in seconds: back to" })
    .click();
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  // A subtitle has its words, and a page that the game cannot show stays out.
  const lane = (title: string, index: number) =>
      timeline
        .getByRole("group", { name: title, exact: true })
        .locator(".timeline-row:not(.timeline-group)")
        .nth(index),
    firstPage = page.getByLabel("Text of page 1", { exact: true }),
    editedRows = () =>
      timeline
        .locator(".timeline-row:has(.timeline-edited) .timeline-name")
        .allTextContents(),
    yeah = lane("Subtitles", 1);
  await yeah.locator(".timeline-name").click();
  // It can be read at once, and its field stays where it is after an edit.
  await timeline.getByText("0:25.4 /").waitFor();
  const fieldAt = (await firstPage.boundingBox())!.y;
  await firstPage.fill("yeah*");
  await firstPage.blur();
  await page.getByText("The game has no letter “*”.").waitFor();
  assert(!(await page.evaluate(() => studio.edited["script:2:3"])));
  await firstPage.press("Escape");
  assert.match(await firstPage.inputValue(), /that's better\.$/);
  await firstPage.fill("oh {red}yes");
  // Pressing a bar leaves the field like anything else, and moves nothing.
  await lane("Subtitles", 0).locator(".timeline-bar").first().click();
  await wait(() => !studio.busy && !!studio.edited["script:2:3"]);
  assert.equal(await undoLabel(), "Cutscene 3 · Subtitle text 1");
  await yeah.getByText("oh yes").waitFor();
  assert.deepEqual(await editedRows(), ["oh yes"]);
  await cutscenes.getByText("Cutscene 3 · 0:26.7 · Edited").waitFor();
  await page.getByLabel("Which cutscenes").selectOption("Edited");
  await cutscenes.getByText("1 results").waitFor();
  await page.getByLabel("Which cutscenes").selectOption("");
  await yeah.locator(".timeline-name").click();
  await page.getByRole("button", { name: "Try it in the game" }).waitFor();
  assert.equal((await firstPage.boundingBox())!.y, fieldAt);
  // The buttons stay in view and cover no field that gets the focus.
  await page.getByLabel("Start of shot 6 in seconds").focus();
  const covers = await page.evaluate(() => {
    const field = document.activeElement!.getBoundingClientRect(),
      buttons = document
        .querySelector(".cutscene-try")!
        .getBoundingClientRect();
    return field.bottom > buttons.top;
  });
  assert(!covers);
  // Only the words of a page go to its time.
  await page.evaluate(() => studio.seekCutscene!(0));
  await page.getByLabel("Page 1, in seconds", { exact: true }).focus();
  assert.equal(await slider.inputValue(), "0");
  await firstPage.focus();
  await timeline.getByText("0:25.4 /").waitFor();
  assert.equal(await page.evaluate(() => studio.stagedCutscene), "script:2:3");
  // Its bar moves all of it, and Escape puts it back.
  async function dragBar(row: typeof yeah, by: number) {
    const box = (await row.locator(".timeline-bar").first().boundingBox())!,
      x = box.x + box.width / 2,
      // Between the marks and the edge.
      y = box.y + 3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y);
    await page.mouse.move(x + by, y);
  }
  const whole = page.getByLabel("Whole subtitle, in seconds", { exact: true });
  await dragBar(yeah, -12);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await undoLabel(), "Cutscene 3 · Subtitle text 1");
  await dragBar(yeah, -12);
  await page.mouse.up();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>(
        '[aria-label="Whole subtitle, in seconds"]',
      )!.valueAsNumber < 24.9,
  );
  // The time stays where it was dropped.
  assert.equal(
    Math.round(+(await slider.inputValue()) / 0.6) / 100,
    +(await whole.inputValue()),
  );
  await page
    .getByRole("button", { name: "Whole subtitle, in seconds: back to" })
    .click();
  await wait(() => !studio.edited["script:2:3"]?.events && !studio.busy);
  // Speech takes its subtitles along, unless it goes alone.
  const [maestro, itsWords] = [lane("Speech", 0), lane("Subtitles", 0)],
    plays = page.getByLabel("Plays at, in seconds", { exact: true }),
    placeOf = (row: typeof yeah) =>
      row.locator(".timeline-bar").first().getAttribute("style"),
    // The timeline follows a moment after the project.
    leaves = async (row: typeof yeah, place: string | null) => {
      const end = Date.now() + 5000;
      while ((await placeOf(row)) === place) {
        assert(Date.now() < end, `Still at ${place}`);
        await page.waitForTimeout(20);
      }
    },
    wordsAt = await placeOf(itsWords),
    speechAt = await placeOf(maestro);
  await maestro.locator(".timeline-name").click();
  await page.getByText("Move its subtitles and mouth too").click();
  await plays.fill("16.5");
  await plays.press("Enter");
  await wait(() => !!studio.edited["script:2:3"]?.events && !studio.busy);
  assert.equal(await undoLabel(), "Cutscene 3 · Speech 253 at 0:16.5");
  await leaves(maestro, speechAt);
  assert.equal(await placeOf(itsWords), wordsAt);
  await page.getByText("Move its subtitles and mouth too").click();
  await plays.fill("16.75");
  await plays.press("Enter");
  await page.waitForFunction(
    () => studio.session!.undo.at(-1)!.label.endsWith("0:16.7") && !studio.busy,
  );
  await leaves(itsWords, wordsAt);
  await click("Changes");
  await page.getByText("16.25 s → 16.75 s").waitFor();
  await page.getByText(/^yeah ! that's better\. → oh \{red\}yes$/).waitFor();
  await click("Properties");
  for (let i = 0; i < 5; i++) await page.evaluate(() => studio.edit("undo"));
  await wait(() => !studio.edited["script:2:3"]);
  // A camera's points have numbers that choose them, and fields and handles.
  await (async () => {
    await lane("Cameras", 0).locator(".timeline-name").click();
    await click("Camera");
    await click("Show the path");
    await wait(() => studio.tab.cutsceneView === "Outside");
    await page.getByRole("button", { name: "Point 5", exact: true }).click();
    await timeline.getByText("0:13.3 /").waitFor();
    const pointFields = page.getByLabel(/^Point \d [XYZ]$/),
      place = async () =>
        Promise.all(
          [0, 1, 2].map(async (i) => +(await pointFields.nth(i).inputValue())),
        ),
      placed = () =>
        page.evaluate(() => studio.edited["script:2:3"]?.paths?.[0][4]),
      /** Where the arrow up from a point is on screen. */
      onScreen = async (point: number[], up = 0) => {
        const area = (await page
            .locator("canvas.scene-viewport")
            .boundingBox())!,
          view = await page.evaluate(() => ({ ...studio.tab })),
          camera = new PerspectiveCamera(
            45,
            area.width / area.height,
            1,
            120000,
          ),
          pivot = new Vector3(...view.center!),
          at = new Vector3(point[0], point[1], point[2]);
        camera.position
          .setFromSphericalCoords(
            view.distance!,
            Math.PI / 2 - view.tilt,
            view.angle,
          )
          .add(pivot);
        camera.lookAt(pivot);
        camera.updateMatrixWorld();
        at.y += camera.position.distanceTo(at) * 0.14 * up;
        at.project(camera);
        return [
          area.x + ((at.x + 1) / 2) * area.width,
          area.y + ((1 - at.y) / 2) * area.height,
        ] as const;
      },
      pull = async () => {
        const [x, y] = await onScreen((await placed())!, 0.4);
        await page.mouse.move(x, y - 1);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 30, { steps: 4 });
      };
    const inRom = await place();
    await pointFields.nth(0).fill("17000");
    await pointFields.nth(0).press("Enter");
    await page.getByText("Enter a whole number from -16,000 to").waitFor();
    assert.equal(await placed(), undefined);
    await pointFields.nth(0).fill(String(inRom[0] + 60));
    await pointFields.nth(0).press("Enter");
    await wait(() => !studio.busy && !!studio.edited["script:2:3"]?.keys);
    assert.equal(await undoLabel(), "Cutscene 3 · Camera 0 · point 5");
    assert.equal(
      await page.evaluate(() => studio.stagedCutscene),
      "script:2:3",
    );
    // The inspector follows a moment after the project.
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLInputElement>('[aria-label="Point 5 X"]')!
          .value === "3516",
    );
    const typed = await place();
    // Escape puts the point back, and the row stays chosen.
    await page.locator("canvas.scene-viewport").focus();
    await page.keyboard.press("f");
    await page.waitForTimeout(300);
    await pull();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.deepEqual(await place(), typed);
    await pull();
    await page.mouse.up();
    await wait(
      () => !studio.busy && studio.edited["script:2:3"]!.paths![0][4][1] > -350,
    );
    const [x, y, z] = (await placed())!;
    assert.deepEqual([x, z], [typed[0], typed[2]]);
    assert(y > typed[1]);
    // Escape before any movement leaves the arrows, so the next drag works. An
    // edit from elsewhere ends a drag without a change.
    const before = (await placed())!.slice(0, 3),
      [atX, atY] = await onScreen(before, 0.4);
    await page.mouse.move(atX, atY - 1);
    await page.mouse.move(atX, atY);
    await page.mouse.down();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await pull();
    await page.evaluate(() =>
      studio.edit("Elsewhere", [
        { target: "placement:1:0", value: { position: [1, 2, 3] } },
      ]),
    );
    await page.mouse.up();
    await wait(() => !studio.busy);
    assert.deepEqual((await placed())!.slice(0, 3), before);
    assert.equal(await undoLabel(), "Elsewhere");
    await page.evaluate(() => studio.edit("undo"));
    await wait(() => !studio.busy);
    await pull();
    await page.mouse.up();
    await page.waitForFunction(
      (last) => studio.edited["script:2:3"]!.paths![0][4][1] !== last,
      before[1],
    );
    await wait(() => !studio.busy);
    await page.evaluate(() => studio.edit("undo"));
    await wait(() => !studio.busy);
    // A number in the view chooses its point.
    await page.mouse.click(
      ...(await onScreen(
        await page.evaluate(() =>
          studio.edited["script:2:3"]!.paths![0][3].slice(0, 3),
        ),
      )),
    );
    await wait(() => studio.tab.cameraPoint === 3);
    await click("Changes");
    await page.getByText(`3456, -350, 54 → ${x}, ${y}, ${z}`).click();
    await wait(() => studio.tab.timelineRow === "track:0");
    await click("Properties");
    // The buttons above the picture name the change that they take back.
    const history = page.locator(".view-bar .history-buttons"),
      undo = history.getByRole("button", { name: /^Undo/ }),
      redo = history.getByRole("button", { name: /^Redo/ }),
      moved = (await placed())!;
    assert(await redo.isEnabled());
    await undo.click();
    await wait(() => !studio.busy);
    assert.notDeepEqual(await placed(), moved);
    assert.match(
      (await redo.getAttribute("title"))!,
      /^Redo Cutscene 3 · Camera 0 · point 5 · /,
    );
    await redo.click();
    await wait(() => !studio.busy);
    assert.deepEqual(await placed(), moved);
    // A point goes back by itself, and its fields stay where they are.
    await page.getByRole("button", { name: /^Point 5$/ }).click();
    const back = page.getByRole("button", {
      name: "Point 5: back to the original",
    });
    // A click would scroll to it.
    await back.scrollIntoViewIfNeeded();
    const fieldsAt = (await pointFields.nth(0).boundingBox())!.y;
    await back.click();
    await wait(() => !studio.busy && !studio.edited["script:2:3"]);
    await back.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement!.ariaLabel),
      "Point 5",
    );
    assert.deepEqual(await place(), inRom);
    assert.equal((await pointFields.nth(0).boundingBox())!.y, fieldsAt);
    // Its direction, roll and zoom are those at the time of the picture.
    const value = (name: string) => page.getByLabel(name + " in degrees"),
      setValue = async (name: string, to: number) => {
        await value(name).fill(String(to));
        await value(name).press("Enter");
      },
      rollsAt = () =>
        page.evaluate(() =>
          studio.edited["script:2:3"]?.keys?.[0].filter(([, id]) => id === 6),
        );
    await setValue("Field of view", 120);
    await page.getByText("Enter 30 to 90 degrees.").waitFor();
    await value("Field of view").press("Escape");
    assert.equal(await value("Field of view").inputValue(), "50");
    // A typed number is for the picture at which it was typed, also if a click
    // on the timeline is what ends the typing.
    const typedAt = await page.evaluate(() => studio.tab.cutsceneTime!),
      turnedTo = +(await value("Turn").inputValue()) + 30,
      ruler = (await slider.boundingBox())!;
    await value("Turn").fill(String(turnedTo));
    await page.mouse.click(
      ruler.x + (ruler.width * 6.5) / 26.75,
      ruler.y + ruler.height / 2,
    );
    await wait(() => !studio.busy && !!studio.edited["script:2:3"]);
    assert.notEqual(
      await page.evaluate(() => studio.tab.cutsceneTime),
      typedAt,
    );
    await page.evaluate((time) => studio.seekCutscene!(time), typedAt);
    await page.waitForFunction(
      (to) =>
        +document.querySelector<HTMLInputElement>(
          '[aria-label="Turn in degrees"]',
        )!.value === to,
      Math.round(turnedTo * 10) / 10,
    );
    await page.evaluate(() => studio.edit("undo"));
    await wait(() => !studio.busy && !studio.edited["script:2:3"]);
    await setValue("Roll", 20);
    await page.getByText("Roll · 0").waitFor();
    assert.equal(await undoLabel(), "Cutscene 3 · Camera 0 · roll");
    assert.equal((await rollsAt())!.length, 1);
    await click("This moment");
    const { time } = await page.evaluate(() => ({
      time: Math.floor(studio.tab.cutsceneTime!),
    }));
    await page.getByRole("button", { name: "Roll: key at this time" }).click();
    await page
      .locator('[aria-label="Roll: key at this time"][aria-pressed="true"]')
      .waitFor();
    assert((await rollsAt())!.some(([at]) => at === time));
    // The numbers follow the picture, also to where another camera is live.
    await page.evaluate(() => studio.seekCutscene!(0));
    await click("Go to its shot");
    await value("Roll").waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement!.ariaLabel),
      "Direction and zoom of the camera",
    );
    await click("Changes");
    await page.getByText("0° → 20°").waitFor();
    await click("Properties");
    await page
      .getByRole("button", { name: "Roll: back to the original" })
      .click();
    await wait(() => !studio.busy && !studio.edited["script:2:3"]);
    await page.keyboard.press("ControlOrMeta+z");
    await page.getByRole("button", { name: "Put this camera back" }).click();
    await wait(() => !studio.edited["script:2:3"]);
    await click("This shot");
    await click("Camera");
  })();
  // A character plays others at other times, and all of it goes back.
  await (async () => {
    await page.evaluate(() => {
      studio.set({ timelineRow: "track:1" });
      studio.seekCutscene!(200);
    });
    const playing = page.getByRole("group", {
        name: "At the time of the picture",
      }),
      which = playing.getByLabel("Animation in the picture", { exact: true }),
      how = playing.getByLabel("How it plays", { exact: true }),
      speed = playing.getByLabel("Times normal speed", { exact: true }),
      /** The inspector follows a moment after the project. */
      reads = (label: string, value: string) =>
        page.waitForFunction(
          ([label, value]) =>
            document.querySelector<HTMLSelectElement>(
              `.animation-playing [aria-label="${label}"]`,
            )?.value === value,
          [label, value],
        ),
      settled = () => wait(() => !studio.busy),
      isOriginal = () =>
        wait(() => !studio.busy && !studio.edited["script:2:3"]);
    const inRom = await which.inputValue();
    await which.selectOption("116");
    await wait(() => !!studio.edited["script:2:3"]?.events);
    await reads("Animation in the picture", "116");
    await settled();
    const undoSays = (end: string) =>
      page.waitForFunction(
        (end) =>
          !studio.busy && studio.session!.undo.at(-1)!.label.endsWith(end),
        end,
      );
    await how.selectOption("still");
    await undoSays("holds its first pose");
    await reads("How it plays", "still");
    await how.selectOption("repeat");
    await undoSays("repeats at 1×");
    await reads("Times normal speed", "1");
    await speed.fill("2");
    await speed.press("Enter");
    await undoSays("repeats at 2×");
    await reads("Times normal speed", "2");
    await speed.fill("0.001");
    await speed.press("Enter");
    await page.getByText(/^Enter .* A run cannot take longer/).waitFor();
    await speed.press("Escape");
    // It is in Changes, which goes back to it.
    await click("Changes");
    await page
      .getByRole("button", { name: /Animation/ })
      .filter({ hasText: "116" })
      .first()
      .click();
    await wait(() => studio.tab.timelineRow === "track:1");
    await click("Properties");
    await page.evaluate(() => studio.seekCutscene!(200));
    await playing
      .getByRole("button", { name: "How it plays: back to the original" })
      .click();
    await settled();
    await playing
      .getByRole("button", {
        name: "Animation in the picture: back to the original",
      })
      .click();
    await isOriginal();
    await reads("Animation in the picture", inRom);
    // A new one, and then none at all for a while.
    await page.evaluate(() => studio.seekCutscene!(400));
    await playing.getByRole("button", { name: /^Start at/ }).click();
    await wait(() => !studio.busy && !!studio.edited["script:2:3"]?.events);
    await page.getByText(/ · new$/).waitFor();
    const remove = playing.getByRole("button", { name: "Remove animation" });
    await remove.click();
    await isOriginal();
    await remove.click();
    await wait(() => !studio.busy && !!studio.edited["script:2:3"]);
    await page.getByRole("button", { name: /^Put back animation/ }).click();
    await isOriginal();
    // Its bar moves the start, and the one before gives way.
    const bars = lane("Characters", 0).locator(".timeline-bar"),
      box = async (index: number) => (await bars.nth(index).boundingBox())!,
      bar = await box(2),
      earlier = await box(1);
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width / 2 + 12, bar.y + 2, { steps: 3 });
    await page.mouse.up();
    await wait(() => !studio.busy && !!studio.edited["script:2:3"]?.events);
    await page.waitForTimeout(100);
    const moved = await box(2);
    assert(moved.x > bar.x + 6 && moved.width < bar.width - 6);
    assert((await box(1)).width > earlier.width + 6);
    await page.evaluate(() => studio.edit("undo"));
    await isOriginal();
  })();
  await page.evaluate(() => studio.set({ timelineRow: null }));
  // A shorter one says what it leaves out, everywhere it has a length.
  await cutsceneLength.fill("15");
  await cutsceneLength.press("Enter");
  await page.getByText(/^\d+ events after the end$/).waitFor();
  await cutscenes.getByText("Cutscene 3 · 0:15.0").waitFor();
  assert.equal(await slider.getAttribute("max"), "900");
  await click("Changes");
  await page.getByText("26.75 s → 15 s").click();
  await timeline.getByText("0:15.0 / 0:15.0").waitFor();
  await page.evaluate(() => studio.go("script:2:3"));
  await page.getByText("The project changes this script.").waitFor();
  await click("Try it in the game");
  await started(3);
  await page.getByText(/straight to this cutscene in .* · Scene 2\b/).waitFor();
  await directions("script:29:1");
  await page.getByText("Set SCENE to 29 and choose GO.").waitFor();
  await directions("script:24:5");
  await page.getByText("Set SCENE to 24 and choose GO.").waitFor();
  await directions("script:2:3");
  await click("Stop playtest");
  await wait(() => !studio.job && !studio.test?.running);
  await click("Restore original script");
  await wait(() => !studio.busy && !studio.edited["script:2:3"]);
  const restored = Date.now();
  await page.evaluate(() => studio.go("sequence:66"));
  await modeButton("Full mix").waitFor();
  assert.equal(counts.sequenceReads, 1);
  console.log("Sequence 66 ready (ms)", {
    coldMs,
    warmMs,
    reloadMs: Date.now() - restored,
  });
  assert.deepEqual(await page.evaluate(() => studio.issues), []);
  // A crash keeps unstaged edits. The next start offers them.
  const beforeCrash = await page.evaluate(async (id) => {
    await studio.textureDrafts.start(id, "Original", 1);
    const draft = studio.textureDrafts.drafts.get(id)!;
    draft.fill([0, 0], [1, 2, 3, 255], 255);
    studio.textureDrafts.refresh();
    await studio.textureDrafts.recovery.flush();
    return [...draft.data];
  }, asset.id);
  const recoverDialog = page.getByRole("dialog", {
    name: "Recover texture edits?",
  });
  await page.reload();
  await recoverDialog.waitFor();
  await recoverDialog.getByText(asset.label).first().waitFor();
  await recoverDialog.getByRole("button", { name: "Decide later" }).click();
  await page.reload();
  // It shows the edits, and asks before it deletes them.
  const recoveredPicture = await recoverDialog
    .locator("canvas")
    .evaluate((canvas) => [
      ...(canvas as HTMLCanvasElement)
        .getContext("2d")!
        .getImageData(0, 0, 1, 1).data,
    ]);
  assert.deepEqual(recoveredPicture, [1, 2, 3, 255]);
  await recoverDialog.getByRole("button", { name: "Discard edits" }).click();
  await discardDialog.getByRole("button", { name: "Go back" }).click();
  await recoverDialog.getByRole("button", { name: "Recover edits" }).click();
  await wait(() => studio.message.startsWith("Recovered 1 texture edit"));
  await click("Textures");
  await page.getByLabel("Replacement status").selectOption("Editing");
  await page.getByText("1 results · Indexed images").waitFor();
  assert.deepEqual(
    await page.evaluate(
      (id) => [...studio.textureDrafts.drafts.get(id)!.data],
      asset.id,
    ),
    beforeCrash,
  );
  assert.deepEqual(
    await page.evaluate(() => [
      localStorage.getItem("test-stopped"),
      Object.keys(JSON.parse(localStorage.getItem("test-drafts")!)).length,
    ]),
    ["{}", 1],
  );
  // Giving the edits up by closing removes their copy too.
  assert.equal(
    await page.evaluate(async () => {
      await studio.textureDrafts.recovery.clear();
      return localStorage.getItem("test-drafts");
    }),
    "{}",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Seven workspaces, event links, exact Back, undo, recovery, offline RTZ read-back and reopen passed with one import.",
  );
} finally {
  await closeStudio(browser, library);
}
