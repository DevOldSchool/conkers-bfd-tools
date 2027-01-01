import type { Page, CDPSession } from "playwright";
declare const studio: import("../src/studio/controller/StudioController.ts").StudioController;
// Virtual monitor test. Chromium owns two real headless windows. This
// adapter replaces native IPC and forwards geometry to the same Rust
// routine used when the main Tauri window recovers a detached inspector.
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Library } from "../mcp/library.ts";
import path from "node:path";
import { chromium } from "playwright";
const {
    TEST_ROM: rom,
    TEST_PACK: pack,
    TEST_CHROMIUM: executablePath,
  } = process.env,
  origin = "https://studio.test";
const library = new Library({ rom, pack });
const browser = await chromium.launch({ executablePath, headless: true });
const ctx = await browser.newContext({
  viewport: null,
  serviceWorkers: "block",
});
const scratch = await mkdtemp(path.join(tmpdir(), "studio-display-"));
const helper = path.join(
  scratch,
  process.platform === "win32" ? "fit.exe" : "fit",
);
const errors: string[] = [],
  pages: Record<string, Page> = {},
  control: Record<string, CDPSession> = {};
const check = (page: Page) => {
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(11500);
};
try {
  execFileSync("rustc", [
    "--edition=2021",
    fileURLToPath(new URL("./fit-display.rs", import.meta.url)),
    "-o",
    helper,
  ]);
  const catalog = await library.open(undefined, () => {});
  const data = Buffer.from(JSON.stringify(catalog.data));
  await ctx.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    const key = decodeURIComponent(url.pathname.slice(1)) || "index.html";
    if (key === "catalog") return route.fulfill({ body: data });
    if (key.startsWith("asset/"))
      return route.fulfill({
        body: Buffer.from(await library.read(key.slice(6))),
      });
    assert.match(key, /^(?:assets\/)?[a-zA-Z0-9_.-]+$/);
    return route.fulfill({
      path: fileURLToPath(new URL("../dist/" + key, import.meta.url)),
    });
  });
  await ctx.addInitScript(() => {
    const label =
      new URLSearchParams(location.search).get("secondary") || "main";
    let port = 0;
    window.__TAURI_INTERNALS__ = {
      transformCallback() {
        return ++port;
      },
      unregisterCallback() {},
      async invoke(name, args) {
        if (name === "sources") return { rom: "fixture.z64", original: true };
        if (name === "report") return 0;
        if (name === "set_title") return;
        if (name === "catalog" || name === "asset")
          return (
            await fetch(name === "asset" ? "/asset/" + args.key : "/catalog")
          ).arrayBuffer();
        if (name === "join_views") {
          window.testChannel = args.channel;
          return label;
        }
        if (name === "open_view") return window.adapter(name, args);
        if (name === "post_view") {
          await window.adapter(name, { ...args, from: label });
          return;
        }
        if (name === "recover_views") return window.adapter(name, {});
        throw Error(name);
      },
    };
  });
  const panel = "view-0";
  let invocations = 0;
  await ctx.exposeBinding("adapter", async (_, kind, args) => {
    if (kind === "post_view") {
      const { target, message, from } = args;
      await pages[target].evaluate(
        (data) => {
          window.testChannel.onmessage(data);
        },
        { from, message },
      );
    }
    if (kind === "open_view") {
      assert(args.panel);
      return panel;
    }
    if (kind === "recover_views") {
      const { screenInfos } = await control.main.send(
        "Emulation.getScreenInfos",
      );
      assert.equal(screenInfos.length, 1);
      const work = screenInfos[0],
        session = control[panel];
      const { bounds, windowId } = await session.send(
        "Browser.getWindowForTarget",
      );
      const [left, width, top, height] = execFileSync(
        helper,
        [
          work.availLeft,
          work.availTop,
          work.availWidth,
          work.availHeight,
          bounds.width,
          bounds.height,
        ].map(String),
        { encoding: "utf8" },
      )
        .trim()
        .split(/\s+/)
        .map(Number);
      await session.send("Browser.setWindowBounds", {
        windowId,
        bounds: { left, top, width, height },
      });
      invocations++;
    }
  });
  // Chromium keeps tabbed windows at least 500 px wide. Popups can be as narrow
  // as the detached inspector, which has no tabs either.
  async function openPopup() {
    const popup = pages.main.waitForEvent("popup");
    await pages.main.evaluate(() => {
      window.open("about:blank", "_blank", "popup");
    });
    return popup;
  }
  async function windowAt(
    label: string,
    bounds: { left: number; top: number; width: number; height: number },
  ) {
    const page = (pages[label] =
      label === "main" ? await ctx.newPage() : await openPopup());
    check(page);
    const session = (control[label] = await ctx.newCDPSession(page));
    const { windowId } = await session.send("Browser.getWindowForTarget");
    await session.send("Browser.setWindowBounds", { windowId, bounds });
    await page.goto(origin + (label === "main" ? "" : "/?secondary=" + label));
    return page;
  }
  const page = await windowAt("main", {
    left: 0,
    top: 0,
    width: 800,
    height: 600,
  });
  const click = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.locator(".workspace-rail").waitFor();
  const main = control.main;
  const { screenInfo } = await main.send("Emulation.addScreen", {
    left: 800,
    top: 0,
    width: 1680,
    height: 960,
    label: "Auxiliary",
  });
  assert.equal(
    (await main.send("Emulation.getScreenInfos")).screenInfos.length,
    2,
  );
  for (const i of [2, 3, 4, 5, 6, 7, 1, 4]) {
    await page.keyboard.press("Control+" + i);
    await page.waitForFunction((i) => studio.space === i - 1, i);
  }
  const splitter = page.getByRole("separator", { name: "left panel width" });
  await splitter.focus();
  const width = () => page.evaluate(() => studio.layout.left),
    start = await width();
  await splitter.press("ArrowRight");
  assert.equal(await width(), start + 16);
  await page.keyboard.press("Control+Comma");
  await page.getByLabel("Layout name").fill("Return to laptop");
  await click("Save preset");
  await click("Save layout");
  await splitter.focus();
  await splitter.press("ArrowLeft");
  assert.equal(await width(), start);
  await page.evaluate(() => studio.navigate({ id: "placement:1:0" }));
  await click("Pin");
  await click("Detach");
  await page.waitForFunction(() => studio.views.has("view-0"));
  const inspector = await windowAt(panel, {
    left: 1050,
    top: 64,
    width: 410,
    height: 730,
  });
  await inspector.locator(".studio-ui.detached-inspector").waitFor();
  assert.equal(await inspector.evaluate(() => studio.pin), "placement:1:0");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("studio-menu", { detail: "theme" })),
    );
    for (const view of [page, inspector])
      await view.waitForFunction(
        (theme) => document.documentElement.dataset.theme === theme,
        theme,
      );
  }
  const coords = async () => {
    const { windowId, bounds } = await control[panel].send(
      "Browser.getWindowForTarget",
    );
    console.log(
      "Inspector",
      windowId,
      bounds.left,
      bounds.top,
      bounds.width,
      bounds.height,
      await inspector.evaluate(() => [
        screenX,
        screenY,
        innerWidth,
        innerHeight,
      ]),
    );
    assert(
      bounds.left != null &&
        bounds.top != null &&
        bounds.width != null &&
        bounds.height != null,
    );
    return [bounds.left, bounds.top, bounds.width, bounds.height];
  };
  const before = await coords();
  assert(before[0] > 800);
  assert.deepEqual(before.slice(2), [410, 730]);
  console.log(
    "7 workspaces and keyboard splitter, saved layout and detached inspector",
    before,
  );
  await main.send("Emulation.removeScreen", { screenId: screenInfo.id });
  assert.equal(
    (await main.send("Emulation.getScreenInfos")).screenInfos.length,
    1,
  );
  const lost = await coords();
  assert(lost[0] > 800);
  await page.keyboard.press("Control+Comma");
  await click("Return to laptop");
  await page.waitForFunction(() => !studio.modal);
  assert.equal(await width(), start + 16);
  assert.equal(invocations, 1);
  const restored = await coords();
  console.log("External screen removed, restored inspector", restored);
  assert(
    restored[0] >= 0 &&
      restored[1] >= 0 &&
      restored[0] + restored[2] <= 800 &&
      restored[1] + restored[3] <= 600,
  );
  await inspector.waitForFunction(
    () => innerWidth <= 410 && innerHeight <= 600,
  );
  let checked = 0;
  for (const tab of [
    "Properties",
    "References",
    "Events",
    "Changes",
    "Metadata",
    "Validation",
  ]) {
    await inspector
      .locator(".inspector-tabs")
      .getByRole("button", { name: tab, exact: true })
      .click();
    const controls = inspector.locator(
      ".studio-ui.detached-inspector button:visible:not([disabled])",
    );
    const count = await controls.count();
    assert(count > 0);
    checked += count;
    for (const control of await controls.all()) {
      await control.focus();
      await control.scrollIntoViewIfNeeded();
      assert(
        await control.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return (
            x >= -1 &&
            y >= -1 &&
            x + width <= innerWidth + 1 &&
            y + height <= innerHeight + 1 &&
            document.activeElement === element
          );
        }),
      );
    }
    assert.equal(await inspector.evaluate(() => studio.pin), "placement:1:0");
  }
  assert.deepEqual(errors, []);
  console.log(
    checked,
    "enabled controls reachable after external screen removal and named layout restore",
  );
} finally {
  await browser.close();
  library.close();
  await rm(scratch, { recursive: true, force: true });
}
