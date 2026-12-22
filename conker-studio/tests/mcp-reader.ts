// Reader framing, failures and restarts. Uses a stand-in process, not a ROM.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Library } from "../mcp/library.ts";
import { createToolRegistry } from "../mcp/toolRegistry.ts";
import { registerCatalogTools } from "../mcp/tools/catalogTools.ts";

const fake = {
  command: process.execPath,
  args: [fileURLToPath(new URL("fake-reader.ts", import.meta.url))],
};
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-reader-"));
const rom = path.join(dir, "rom");
const libraries: Library[] = [];
async function library(mode: string) {
  await fs.writeFile(rom, mode);
  const created = new Library({ rom }, fake);
  libraries.push(created);
  return created;
}
const exists = (file: string) =>
  fs.access(file).then(
    () => true,
    () => false,
  );
async function until(condition: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 1000; i++) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("Timed out");
}
function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

try {
  const firstLibrary = await library("first");
  const text = async (key: string) =>
    new TextDecoder().decode(await firstLibrary.read(key));
  await assert.rejects(firstLibrary.read("early"), /Open a catalogue first/);
  const seen: number[] = [];
  const catalog = await firstLibrary.open(undefined, (percent) =>
    seen.push(percent),
  );
  assert.equal(catalog.source, "first");
  assert.deepEqual(seen, [50, 100]);

  // Concurrent requests keep their own replies, however the pipe splits them.
  assert.deepEqual(
    await Promise.all([text("a"), text("pieces"), text("hd/b.png")]),
    ["asset a", "in pieces", "asset hd/b.png"],
  );
  await assert.rejects(firstLibrary.read("../outside"), /Invalid asset key/);
  const started = await text("pid");
  await assert.rejects(firstLibrary.read("missing"), { code: "NOT_FOUND" });
  assert.equal(await text("pid"), started);
  console.log("Reader framing and missing asset reply passed");

  // A crash fails only the request that caused it, including while others wait.
  const [crashed, waiting] = await Promise.allSettled([
    firstLibrary.read("crash"),
    text("pid"),
  ]);
  assert(crashed.status === "rejected" && waiting.status === "fulfilled");
  assert.equal(crashed.reason.code, "IMPORT_FAILED");
  assert.notEqual(waiting.value, started);
  // The catalogue and any project that uses it survive the restart.
  assert.equal(await firstLibrary.open(), catalog);

  await assert.rejects(firstLibrary.read("oversized"), {
    code: "IMPORT_FAILED",
  });
  const restarted = Number(await text("pid"));
  assert.notEqual(restarted, Number(waiting.value));

  process.kill(restarted, "SIGKILL");
  await until(() => !isRunning(restarted));
  // The exit event can trail the exit itself. Either way the next read recovers.
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await text("after"), "asset after");

  await fs.writeFile(rom, "second");
  await assert.rejects(firstLibrary.read("crash"), { code: "IMPORT_FAILED" });
  await assert.rejects(firstLibrary.read("a"), { code: "SOURCE_MISMATCH" });
  assert.equal(await firstLibrary.open(), catalog);
  await fs.writeFile(rom, "first");
  const last = Number(await text("pid"));
  firstLibrary.close();
  await until(() => !isRunning(last));
  await assert.rejects(firstLibrary.read("a"));
  console.log("Reader crash, restart and changed source passed");

  const failing = await library("fail");
  const server = new McpServer({ name: "reader-test", version: "1" });
  const registry = createToolRegistry(server, { rom }, failing);
  registerCatalogTools(registry);
  const client = new Client({ name: "reader-test", version: "1" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const open = () => client.callTool({ name: "catalog_open", arguments: {} });
  const failed = await open();
  assert.equal(failed.isError, true);
  assert.partialDeepStrictEqual(failed.structuredContent, {
    error: {
      code: "IMPORT_FAILED",
      message: "Reader stopped: Unsupported ROM",
    },
  });
  await fs.writeFile(rom, "first");
  assert(!(await open()).isError);
  registry.close();
  await client.close();

  // A cancelled import is asked to leave, so it can clean up after itself.
  const hanging = await library("hang");
  const abort = new AbortController();
  await assert.rejects(
    hanging.open(abort.signal, () => abort.abort()),
    { code: "IMPORT_FAILED" },
  );
  await until(async () => !(await exists(rom + ".tmp")));
  await fs.writeFile(rom, "first");
  assert.equal((await hanging.open()).source, "first");
  console.log("Import error reporting and cancelled import passed");
} finally {
  for (const library of libraries) library.close();
  await fs.rm(dir, { recursive: true, force: true });
}
