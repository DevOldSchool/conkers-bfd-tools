// The built interface in Chromium with the actual native reader. Requests stay
// local, and the desktop commands and file dialogs are held in memory.

import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { Library } from "../mcp/library.ts";

export const origin = "https://studio.test";

/** Opens a page that is ready for `goto(origin)`. */
export async function createStudioPage(browser: Browser, library: Library) {
  const catalog = await library.open(undefined, () => {});
  const dataset = Buffer.from(JSON.stringify(catalog.data));
  const page = await browser.newPage({
    viewport: { width: 1500, height: 960 },
    serviceWorkers: "block",
  });
  const errors: string[] = [];
  const counts = { loads: 0, sequenceReads: 0, workers: 0 };
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(12500);
  page.on("worker", () => counts.workers++);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin);
    const key = decodeURIComponent(url.pathname.slice(1)) || "index.html";
    if (key === "catalog") {
      counts.loads++;
      return route.fulfill({ body: dataset });
    }
    if (key === "asset/sequence-66") counts.sequenceReads++;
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
    // Copies saved before a reload belong to a Studio that stopped.
    const readDrafts = (key: string): Record<string, string> =>
      JSON.parse(localStorage.getItem(key) ?? "{}");
    const writeDrafts = (key: string, drafts: Record<string, string>) =>
      localStorage.setItem(key, JSON.stringify(drafts));
    writeDrafts("test-stopped", {
      ...readDrafts("test-stopped"),
      ...readDrafts("test-drafts"),
    });
    writeDrafts("test-drafts", {});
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
          case "save_texture_draft": {
            const name = options.headers["x-draft"];
            // The native side refuses anything else.
            if (!/^[\w-]{1,128}$/.test(name))
              throw Error("Invalid name " + name);
            let text = "";
            for (const byte of Array.from(args))
              text += String.fromCharCode(byte);
            writeDrafts("test-drafts", {
              ...readDrafts("test-drafts"),
              [name]: btoa(text),
            });
            return;
          }
          case "texture_draft": {
            const { action, name } = args;
            const stopped = readDrafts("test-stopped");
            switch (action) {
              case "list":
                return Object.keys(stopped).map((name) => ({
                  session: "session-test",
                  name,
                  modified: Date.now(),
                }));
              case "read":
                return Uint8Array.from(atob(stopped[name]), (character) =>
                  character.charCodeAt(0),
                ).buffer;
              case "forget":
                delete stopped[name];
                return writeDrafts("test-stopped", stopped);
              case "remove": {
                const drafts = readDrafts("test-drafts");
                delete drafts[name];
                return writeDrafts("test-drafts", drafts);
              }
            }
            break;
          }
          case "package_folder":
            return "/recomp/conker-recomp-data/texture_packs";
          case "choose_runtime":
            return {
              path: "/recomp/ConkersBadFurDayRecompiled",
              digest: "0".repeat(64),
              isolated: !!window.playtest,
              textures: true,
              mods: true,
              inspect: false,
              skipIntro: false,
              trace: false,
            };
          // A test sets this to stand in for a Recomp that can run playtests.
          case "test_start":
            window.playtest!.starts.push({
              mod: options.headers["x-mod"],
              bytes: Array.from(args),
            });
            return (window.playtest!.state = {
              running: true,
              exit: null,
              report: {
                accepted: true,
                trace_enabled: false,
                branches: [],
                picks: [],
              },
            });
          case "test_state":
            return { ...window.playtest!.state };
          case "test_stop":
            return (window.playtest!.state = {
              ...window.playtest!.state!,
              running: false,
              exit: "Stopped",
            });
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
  return { page, catalog, errors, counts };
}

/** Finishes pending requests before the shared reader closes. */
export async function closeStudio(browser: Browser, library: Library) {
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
