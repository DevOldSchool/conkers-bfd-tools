// An agent and a person working in one open Studio. Uses the real MCP server
// over stdio and the built interface. Only the native socket relay is replaced.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { Library } from "../mcp/library.ts";
import { closeStudio, createStudioPage, origin } from "./studioPage.ts";

declare const studio: import("../src/studio/controller/StudioController.ts").StudioController;
declare global {
  interface Window {
    agentReply(id: number, result: string): Promise<void>;
    sendToStudio(id: number, request: string): void;
  }
}

const { TEST_ROM, TEST_PACK } = process.env;
assert(TEST_ROM && TEST_PACK, "Set TEST_ROM and TEST_PACK");
const library = new Library({ rom: TEST_ROM, pack: TEST_PACK });
const folder = await mkdtemp(path.join(tmpdir(), "conker-agent-"));
const socket = path.join(folder, "link");
const browser = await chromium.launch({
  executablePath: process.env.TEST_CHROMIUM,
  headless: true,
});
const client = new Client({ name: "attached-agent", version: "1.0.0" });
const replies = new Map<number, (result: string) => void>();
let requests = 0;
const { page, catalog, errors } = await createStudioPage(browser, library);

// The native side passes one JSON line in and one JSON reply out.
const relay = createServer((connection) => {
  let text = "";
  connection.on("data", async (part) => {
    text += part;
    if (!text.endsWith("\n")) return;
    const id = ++requests;
    const reply = new Promise<string>((resolve) => replies.set(id, resolve));
    await page.evaluate(([id, request]) => window.sendToStudio(id, request), [
      id,
      text,
    ] as const);
    connection.end(await reply);
  });
  // The server closes each connection once it has the reply.
  connection.on("error", () => {});
});

try {
  await new Promise<void>((resolve) => relay.listen(socket, resolve));
  await page.exposeFunction("agentReply", (id: number, result: string) => {
    replies.get(id)?.(result);
    replies.delete(id);
  });
  await page.addInitScript(() => {
    const desktop = window.__TAURI_INTERNALS__ as {
      invoke: (name: string, args: any, options?: any) => Promise<unknown>;
      transformCallback?: (callback: (value: unknown) => void) => number;
      unregisterCallback?: () => void;
    };
    const { invoke } = desktop;
    const callbacks: ((value: unknown) => void)[] = [];
    let channel = 0,
      sent = 0;
    desktop.transformCallback = (callback) => callbacks.push(callback) - 1;
    desktop.unregisterCallback = () => {};
    desktop.invoke = async (name, args, options) => {
      switch (name) {
        case "join_views":
          return "main";
        case "post_view":
          return;
        case "grant_agent":
          channel = args.channel.id;
          sent = 0;
          return args.enabled ? "link" : "";
        case "agent_reply":
          return window.agentReply(args.id, JSON.stringify(args.result));
      }
      return invoke(name, args, options);
    };
    window.sendToStudio = (id, request) =>
      callbacks[channel]({
        message: { id, request: JSON.parse(request) },
        index: sent++,
      });
  });
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const wait = (condition: () => unknown) => page.waitForFunction(condition);
  await page.goto(origin);
  await page.locator(".workspace-rail").waitFor();

  const creating = page.evaluate(() => studio.switchProject("create"));
  const naming = page.getByRole("dialog", { name: "New project" });
  await naming.getByRole("button", { name: "Create" }).click();
  await creating;
  await page.evaluate(() =>
    studio.agentSettings(["inspect", "write", "control", "capture"]),
  );
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        "mcp/server.ts",
        "--rom",
        TEST_ROM,
        "--pack",
        TEST_PACK,
        "--connect",
        socket,
        "--output",
        folder,
        "--write",
        "--export",
        "--control",
        "--capture",
      ],
    }),
  );
  const use = async (name: string, input: object = {}) => {
    const { isError, structuredContent } = await client.callTool({
      name,
      arguments: { ...input },
    });
    return { isError, value: structuredContent as any };
  };
  const call = async (name: string, input?: object) => {
    const { isError, value } = await use(name, input);
    assert(!isError, name + " " + JSON.stringify(value));
    return value;
  };

  const { source } = await call("catalog_open");
  const asset = catalog.list.find(
    (row) => row.kind === "texture" && row.hd && row.hashes.length > 1,
  )!;
  const model = catalog.refs(asset.id).incoming[0].from;
  const context = async () => {
    const { project } = await call("project_open", { source });
    return { source, project: project.id, revision: project.revision };
  };
  const adjust = (hue: number) => [
    { op: "adjust", target: asset.id, layer: "HD", hue, allKeys: true },
  ];
  /** Recolors the texture as an agent and returns what its preview said. */
  const recolor = async (hue: number) => {
    const revision = await context();
    const preview = await call("changes_preview", {
      ...revision,
      changes: adjust(hue),
    });
    await call("changes_finish", {
      ...revision,
      token: preview.token,
      action: "commit",
    });
    return preview;
  };
  const projectVersion = () =>
    page.evaluate((id) => studio.edited[id]?.sha256, asset.id);
  const message = page.getByRole("status");
  const drawing = page.getByLabel("Texture being edited");
  const paint = async () => {
    const box = (await drawing.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, {
      steps: 4,
    });
    await page.mouse.up();
  };

  // With nothing open, an agent's edit is an ordinary project change.
  await page.evaluate((id) => studio.go(id), asset.id);
  assert.deepEqual((await recolor(90)).unstagedTextures, []);
  assert.equal(await page.evaluate(() => studio.message), "");

  // The agent is told what a person is editing.
  await click("Edit");
  await click("Start editing");
  await drawing.waitFor();
  await click("Pencil");
  await paint();
  assert.deepEqual((await call("project_open", { source })).unstagedTextures, [
    asset.id,
  ]);

  // The person hears about the agent's change, and keeps their own edits.
  assert.deepEqual((await recolor(-60)).unstagedTextures, [asset.id]);
  const byAgent = await projectVersion();
  await message
    .getByText(`An agent changed ${asset.label}. Staging replaces its version.`)
    .waitFor();
  assert.equal(
    await page.evaluate(() => studio.textureDrafts.unstaged().length),
    1,
  );

  // Both ways to stage show the two versions first.
  const replacing = page.getByRole("dialog", {
    name: "Replace the agent’s version?",
  });
  await message.getByRole("button", { name: "Compare versions" }).click();
  const pictures = await replacing
    .locator("figure canvas")
    .evaluateAll((canvases) =>
      canvases.map((canvas) => (canvas as HTMLCanvasElement).toDataURL()),
    );
  assert.equal(pictures.length, 2);
  assert.notEqual(pictures[0], pictures[1]);
  // An agent has to wait while the question is open.
  assert.equal(
    (await use("project_open", { source })).value.error.code,
    "BUSY",
  );
  await replacing.getByRole("button", { name: "Keep editing" }).click();
  assert.equal(await projectVersion(), byAgent);
  await click("Stage edits");
  await replacing.getByRole("button", { name: "Stage my version" }).click();
  await message.getByText("Staged " + asset.label).waitFor();
  assert.notEqual(await projectVersion(), byAgent);

  // Unstaging brings the agent's version back, so staging asks again.
  await message.getByRole("button", { name: "Unstage" }).click();
  await wait(() => studio.textureDrafts.unstaged().length === 1);
  assert.equal(await projectVersion(), byAgent);
  await click("Stage edits");
  await replacing.getByRole("button", { name: "Stage my version" }).click();
  await message.getByText("Staged " + asset.label).waitFor();

  // An agent with an older revision is refused.
  const { revision, ...rest } = await context();
  await recolor(150);
  assert.equal(
    (
      await use("changes_preview", {
        ...rest,
        revision,
        changes: adjust(10),
      })
    ).value.error.code,
    "STALE",
  );
  // Its change to a staged texture closes the editor and says why.
  await message
    .getByText(
      `An agent changed ${asset.label} after you staged it, so your edits closed.`,
    )
    .waitFor();
  assert.equal(await page.evaluate(() => studio.tab.layer), "Compare");
  assert.equal(await page.evaluate(() => studio.textureDrafts.drafts.size), 0);

  // An agent's undo counts as its change too.
  await click("Edit");
  await click("Start editing");
  await drawing.waitFor();
  await paint();
  await call("project_history", { ...(await context()), direction: "undo" });
  await message.getByText(`An agent changed ${asset.label}.`).waitFor();

  // Views follow the agent, and captures name what the project lacks.
  const view = { ...(await context()), window: "main", id: model, space: 0 };
  await call("view_focus", view);
  const capture = await call("view_capture", { ...view, file: "view.png" });
  assert.deepEqual(capture.unstagedTextures, [asset.id]);

  // A cutscene shows through its camera, also if someone left that.
  const cutscene = { ...view, id: "script:2:3", space: 4 };
  await call("view_focus", { ...cutscene, time: 270 });
  await page.getByRole("button", { name: "Outside", exact: true }).click();
  await call("view_focus", cutscene);
  const picture = await call("view_capture", {
    ...cutscene,
    file: "cutscene.png",
  });
  assert.deepEqual(
    [picture.space, picture.cutscene, picture.cutsceneTime],
    [4, "script:2:3", 270],
  );
  // It can go as far as the project's own end.
  await page.evaluate(async () => {
    const { events } = await studio.catalog.cutscene("script:2:3"),
      list = structuredClone(events[0]);
    list[2][2] = 2000;
    await studio.edit("Longer", [
      {
        target: "script:2:3",
        value: { kind: "cutscene", events: { 0: list } },
      },
    ]);
  });
  const longer = { ...(await context()), window: "main", space: 4 };
  await call("view_focus", { ...longer, id: "script:2:3", time: 9999 });
  assert.equal(await page.evaluate(() => studio.tab.cutsceneTime), 2000);
  await page.evaluate(() => studio.edit("undo"));

  assert.deepEqual(await page.evaluate(() => studio.issues), []);
  assert.deepEqual(errors, []);
  console.log(
    "An attached agent and a person edited one texture without losing work.",
  );
} finally {
  await client.close();
  relay.close();
  await closeStudio(browser, library);
  await rm(folder, { recursive: true, force: true });
}
