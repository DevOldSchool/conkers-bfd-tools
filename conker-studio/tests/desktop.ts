import type { PosedGeometry, ViewerCanvas } from "../src/viewer/viewerTypes.ts";
import { pickupRadius } from "../src/studio/scenes/collision.ts";
import { triggerOrientation } from "../src/studio/scenes/volumes.ts";
import { PerspectiveCamera, Vector3 } from "three";
declare const studio: import("../src/studio/controller/StudioController.ts").StudioController;
import { displayText } from "../src/studio/audio/dialogue.ts";
// Release-webview integration test. Chromium intercepts all requests locally.
// Use the actual native reader and application, with memory-only file dialogs.

import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import { encode } from "fast-png";
import { Library } from "../mcp/library.ts";
import { flip, pixels } from "../src/studio/pack/pack.ts";

import { chromium } from "playwright";
const library = new Library({
  rom: process.env.TEST_ROM,
  pack: process.env.TEST_PACK,
});
const origin = "https://studio.test";
const errors: string[] = [];
const browser = await chromium.launch({
  executablePath: process.env.TEST_CHROMIUM,
  headless: true,
});
try {
  const catalog = await library.open(undefined, () => {});
  const dataset = Buffer.from(JSON.stringify(catalog.data));
  const page = await browser.newPage({
    viewport: { width: 1500, height: 960 },
    serviceWorkers: "block",
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(12500);
  let loads = 0,
    sequenceReads = 0,
    workers = 0;
  page.on("worker", () => workers++);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    const key = decodeURIComponent(url.pathname.slice(1)) || "index.html";
    if (key === "catalog") {
      loads++;
      return route.fulfill({ body: dataset });
    }
    if (key === "asset/sequence-66") sequenceReads++;
    if (key.startsWith("asset/"))
      return route.fulfill({
        body: Buffer.from(await library.read(key.slice(6))),
      });
    assert.match(key, /^(?:assets\/)?[a-zA-Z0-9_.-]+$/);
    return route.fulfill({
      path: fileURLToPath(new URL("../dist/" + key, import.meta.url)),
    });
  });
  await page.addInitScript(() => {
    const files: { path: string; data: string; snapshot?: string }[] = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (name, args, options) => {
        switch (name) {
          case "report":
            return 0;
          case "set_title":
            return;
          case "sources":
            return { rom: "fixture.z64", original: true };
          case "catalog":
            return (await fetch("/catalog")).arrayBuffer();
          case "asset":
            return (await fetch("/asset/" + args.key)).arrayBuffer();
          case "save_export":
            window.artifact = {
              filename: options.headers["x-filename"],
              bytes: Array.from(args),
            };
            return true;
          case "texture_pack_folder":
            return "/recomp/conker-recomp-data/texture_packs";
          case "choose_runtime":
            return {
              path: "/recomp/ConkersBadFurDayRecompiled",
              digest: "0".repeat(64),
              isolated: false,
              textures: true,
              inspect: false,
              skipIntro: false,
              trace: false,
            };
          case "project_file": {
            const { action, data, handle = 0 } = args;
            const file = files[handle];
            switch (action) {
              case "recent":
                return files.map((file) => file.path);
              case "create": {
                const entry = {
                  handle: files.length,
                  path: "test.cstudio",
                  expected: "new",
                  data,
                };
                files.push(entry);
                return { ...entry };
              }
              case "open":
              case "loadRecent":
                return { ...file };
              case "activate":
                return { readOnly: false };
              case "close":
                return;
              case "snapshot":
                if (window.rejectSnapshot) throw Error("Test storage full");
                file.snapshot = data;
                return;
              case "discard":
                delete file.snapshot;
                return;
              case "save":
                file.data = data;
                delete file.snapshot;
                return "saved";
            }
          }
        }
        throw Error("Unexpected desktop operation " + name);
      },
    };
  });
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
  for (const workspace of ["Textures", "Audio"]) {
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
  assert(await page.getByRole("button", { name: "Recomp code" }).isDisabled());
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
  assert.equal(manifest.files.length, 1);
  assert.deepEqual(
    pixels(flip(entries[manifest.files[0].path])).data,
    decoded.data,
  );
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
  assert.equal(sequenceReads, 1);
  assert(workers > 0);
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
  assert.equal(loads, 1);
  const warm = Date.now();
  await page.evaluate(() => studio.go("sequence:66"));
  await seek.waitFor();
  const warmMs = Date.now() - warm;
  assert.equal(sequenceReads, 1);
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
  const restored = Date.now();
  await page.evaluate(() => studio.go("sequence:66"));
  await modeButton("Full mix").waitFor();
  assert.equal(sequenceReads, 1);
  console.log("Sequence 66 ready (ms)", {
    coldMs,
    warmMs,
    reloadMs: Date.now() - restored,
  });
  assert.deepEqual(await page.evaluate(() => studio.issues), []);
  assert.deepEqual(errors, []);
  console.log(
    "Five workspaces, event links, exact Back, undo, recovery, offline RTZ read-back and reopen passed with one import.",
  );
} finally {
  // Drain pending asset requests before terminating the shared reader.
  try {
    await Promise.all(
      browser
        .contexts()
        .flatMap((context) =>
          context.pages().map((page) => page.unrouteAll({ behavior: "wait" })),
        ),
    );
  } finally {
    library.close();
    await browser.close();
  }
}
