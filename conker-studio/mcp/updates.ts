import type { Options } from "./options.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { DesktopReply } from "./attach.ts";
import {
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { requireThat } from "../src/studio/catalog.ts";
import { request } from "./attach.ts";

// MCP resource notifications invalidate a snapshot. They are not an edit log.
// Always read the latest revision after an interruption. Observing the GUI
// must never advance the local transaction's expected revision.
export function updates(
  server: McpServer,
  options: Options,
  status: () => { source?: string; project: unknown },
) {
  const uri = "conker://studio/session";
  let subscribed = false,
    sequence = 0,
    task: { name: string; revision?: number } | null = null,
    desktop: DesktopReply | null = null,
    timer: NodeJS.Timeout | undefined,
    checking = false,
    affected: string[] = [];
  function changed() {
    sequence++;
    if (subscribed) server.server.sendResourceUpdated({ uri }).catch(() => {});
  }
  async function refresh() {
    const local = status();
    if (!options.connect || !local.source || checking) return;
    checking = true;
    try {
      const value = await request(options.connect, {
        source: local.source,
        action: "observe",
      });
      if (JSON.stringify(value) !== JSON.stringify(desktop)) {
        desktop = value;
        changed();
      }
    } catch (error) {
      if (
        !desktop?.unavailable &&
        !(error instanceof Error && "code" in error && error.code === "BUSY")
      ) {
        desktop = { unavailable: true };
        changed();
      }
    } finally {
      checking = false;
    }
  }
  server.registerResource(
    "Studio session",
    uri,
    {
      description:
        "Ordered project revision, selection and current job. Refresh after reconnecting.",
      mimeType: "application/json",
    },
    async () => {
      await refresh();
      const data = { sequence, ...status(), affected, task, desktop };
      return {
        contents: [
          { uri, mimeType: "application/json", text: JSON.stringify(data) },
        ],
      };
    },
  );
  server.server.registerCapabilities({ resources: { subscribe: true } });
  const close = () => {
    subscribed = false;
    clearInterval(timer);
  };
  server.server.setRequestHandler(SubscribeRequestSchema, async (req) => {
    requireThat(req.params.uri === uri, "Unknown resource", "NOT_FOUND");
    close();
    subscribed = true;
    if (options.connect) {
      timer = setInterval(refresh, 800);
      timer.unref();
    }
    return {};
  });
  server.server.setRequestHandler(UnsubscribeRequestSchema, async (req) => {
    requireThat(req.params.uri === uri, "Unknown resource", "NOT_FOUND");
    close();
    return {};
  });
  return {
    close,
    project(ids: string[] = []) {
      affected = ids;
      changed();
    },
    job(job: typeof task) {
      task = job;
      changed();
    },
  };
}
