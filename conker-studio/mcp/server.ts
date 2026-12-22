import { parseOptions } from "./options.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Library } from "./library.ts";
import { createToolRegistry } from "./toolRegistry.ts";
import { registerCatalogTools } from "./tools/catalogTools.ts";
import { registerSceneTools } from "./tools/sceneTools.ts";
import { registerModelTools } from "./tools/modelTools.ts";
import { registerTextureTools } from "./tools/textureTools.ts";
import { registerAudioTools } from "./tools/audioTools.ts";
import { registerProjectTools } from "./tools/projectTools.ts";
import { registerChangeTools } from "./tools/changeTools.ts";
import { registerProjectHistoryTools } from "./tools/projectHistoryTools.ts";
import { registerBuildTools } from "./tools/buildTools.ts";
import { registerWindowTools } from "./tools/windowTools.ts";

// Offline MCP over stdio. Input paths and privileges belong to the launcher,
// never to a tool call or a saved project. No GUI selection is implicit.
const options = parseOptions();
const library = new Library(options);
const server = new McpServer({ name: "conker-studio", version: "0.2.0" });
const registry = createToolRegistry(server, options, library);
const registeredTools = [
  ...registerCatalogTools(registry),
  ...registerSceneTools(registry),
  ...registerModelTools(registry),
  ...registerTextureTools(registry),
  ...registerAudioTools(registry),
  ...registerProjectTools(registry),
  ...registerChangeTools(registry),
  ...registerProjectHistoryTools(registry),
  ...registerBuildTools(registry),
  ...registerWindowTools(registry),
] as const;
const close = () => {
  registry.close();
  library.close();
};
server.server.onclose = close;
process.stdin.on("end", close);
await server.connect(new StdioServerTransport());

type Registered = (typeof registeredTools)[number];
export type ToolResults = {
  [T in Registered as T["name"]]: Awaited<ReturnType<T["handler"]>> & {
    source: string;
  };
};
