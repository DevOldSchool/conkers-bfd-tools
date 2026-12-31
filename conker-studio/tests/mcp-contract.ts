import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { ToolResults } from "../mcp/server.ts";
import type { Permission } from "../mcp/options.ts";

// Exercise discovery through the public stdio transport without a ROM or a project.
const expectedScopes = {
  studio_status: "read",
  catalog_open: "read",
  asset_search: "read",
  asset_inspect: "read",
  asset_references: "read",
  reference_walk: "read",
  event_commands: "read",
  scene_records: "read",
  cutscene_tracks: "read",
  cutscene_times: "read",
  model_pose: "read",
  model_compare: "read",
  model_export: "export",
  texture_layers: "read",
  texture_export: "export",
  audio_export: "export",
  project_create: "write",
  project_close: "read",
  project_open: "read",
  project_validate: "read",
  changes_preview: "write",
  changes_finish: "write",
  project_history: "write",
  project_save: "write",
  build_preview: "read",
  build_verify: "read",
  build_package: "build",
  view_selection: "read",
  view_focus: "control",
  view_capture: "capture",
} satisfies Record<keyof ToolResults, Permission | "read">;

const client = new Client({ name: "studio-contract-test", version: "1" });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["mcp/server.ts"],
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    Object.keys(expectedScopes).sort(),
  );
  for (const [name, scope] of Object.entries(expectedScopes)) {
    const tool = tools.find((tool) => tool.name === name)!;
    assert(tool.description?.endsWith("Scope: " + scope + "."), name);
    assert.equal(
      tool.annotations?.readOnlyHint,
      scope === "read" && name !== "project_close",
      name,
    );
    assert.equal(tool.annotations?.destructiveHint, scope !== "read", name);
    assert.equal(tool.annotations?.openWorldHint, false, name);
  }
  const status = await client.callTool({
    name: "studio_status",
    arguments: {},
  });
  assert(!status.isError);
  assert.partialDeepStrictEqual(status.structuredContent, {
    configured: false,
    permissions: [],
    project: null,
  });
  const denied = await client.callTool({
    name: "project_create",
    arguments: { source: "unconfigured", name: "Denied" },
  });
  assert.equal(denied.isError, true);
  assert.deepEqual(denied.structuredContent, {
    error: {
      code: "DENIED",
      field: null,
      message: "Restart with --write and a scoped destination",
      project: null,
    },
  });
  console.log("MCP tool discovery, scopes and default write denial passed");
} finally {
  await client.close();
}
