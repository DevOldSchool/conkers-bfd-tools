import { updates } from "./updates.ts";
import type { Options, Permission, Progress } from "./options.ts";
import type { Catalog, Project } from "../src/studio/types.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { z } from "zod";
import type { Library } from "./library.ts";
import { requireThat } from "../src/studio/catalog.ts";
import { ProjectSession } from "./projectSession.ts";

function changedAssetIds(
  before: Project | undefined,
  after: Project | undefined,
) {
  const ids = new Set([
    ...Object.keys(before?.edits || {}),
    ...Object.keys(after?.edits || {}),
    ...Object.keys(before?.reviews || {}),
    ...Object.keys(after?.reviews || {}),
  ]);
  return [...ids].filter(
    (id) =>
      before?.edits[id] !== after?.edits[id] ||
      before?.reviews?.[id] !== after?.reviews?.[id],
  );
}

export function createToolRegistry(
  server: McpServer,
  options: Options,
  library: Library,
) {
  const projects = new ProjectSession(options, library);
  let writeInProgress = false;
  function requirePermission(scope: Permission) {
    requireThat(
      options[scope],
      "Restart with --" + scope + " and a scoped destination",
      "DENIED",
    );
  }
  const notifications = updates(server, options, () => ({
    source: library.catalog?.source,
    project: projects.describeProject(),
  }));
  function registerTool<
    const N extends string,
    S extends z.ZodRawShape,
    R extends object,
  >(
    name: N,
    description: string,
    inputSchema: S,
    scope: Permission | "read",
    handler: (
      args: z.output<z.ZodObject<S>>,
      catalog: Catalog,
      signal: AbortSignal,
      progress: Progress,
    ) => R,
  ) {
    const readOnly = scope === "read";
    server.registerTool(
      name,
      {
        description:
          description +
          " Returns JSON with source, revision where applicable and diagnostics. Scope: " +
          scope +
          ".",
        inputSchema: inputSchema as z.ZodRawShape,
        annotations: {
          readOnlyHint: readOnly && name !== "project_close",
          destructiveHint: !readOnly,
          idempotentHint: readOnly,
          openWorldHint: false,
        },
      },
      async (args, extra) => {
        const input = args as z.output<z.ZodObject<S>> & {
          source?: string;
          id?: string;
          file?: string;
        };
        const signal = extra.signal,
          token = extra._meta?.progressToken;
        const progress: Progress = (progress, total) => {
          if (token != null)
            extra
              .sendNotification({
                method: "notifications/progress",
                params: { progressToken: token, progress, total },
              })
              .catch(() => {});
        };
        const reportsProgress = [
          "catalog_open",
          "build_package",
          "build_verify",
          "model_export",
          "audio_export",
          "texture_export",
        ].includes(name);
        let ownsWriteLock = false;
        try {
          if (!readOnly) requirePermission(scope);
          if (
            scope === "write" ||
            ["project_open", "project_close"].includes(name)
          ) {
            requireThat(
              !writeInProgress,
              "Another operation is writing",
              "BUSY",
            );
            writeInProgress = true;
            ownsWriteLock = true;
          }
          if (reportsProgress)
            notifications.job({
              name,
              revision: projects.current?.revision,
            });
          const catalog =
            name === "studio_status"
              ? library.catalog
              : await library.open(signal, progress);
          if (input.source)
            requireThat(
              input.source === catalog?.source,
              "Refresh the source context",
              "SOURCE_MISMATCH",
            );
          signal.throwIfAborted();
          const before = projects.current;
          const result = await handler(input, catalog!, signal, progress);
          if (catalog && projects.current !== before) {
            catalog.syncDrafts(projects.current);
            catalog.layers.apply(projects.current);
            if ("project" in result && result.project)
              result.project = projects.describeProject();
            notifications.project(changedAssetIds(before, projects.current));
          }
          const structuredContent = {
            source: catalog?.source ?? null,
            ...result,
          };
          return {
            structuredContent,
            content: [
              { type: "text", text: JSON.stringify(structuredContent) },
            ],
          };
        } catch (cause) {
          const failure = (
            cause instanceof Error ? cause : Error(String(cause))
          ) as Error & {
            code?: string;
            revision?: number;
            field?: string;
            path?: string;
          };
          const error = {
            currentRevision: failure.revision,
            code: signal.aborted
              ? "CANCELLED"
              : failure.code || "INVALID_INPUT",
            field: failure.field || input.id || input.file || null,
            message: signal.aborted
              ? "Cancelled before publication"
              : failure.path
                ? "Check the configured file and permissions"
                : failure.message,
            project: projects.describeProject(),
          };
          return {
            isError: true,
            structuredContent: { error },
            content: [{ type: "text", text: JSON.stringify(error) }],
          };
        } finally {
          if (ownsWriteLock) writeInProgress = false;
          if (reportsProgress) notifications.job(null);
        }
      },
    );
    return { name, handler };
  }
  return {
    registerTool,
    requirePermission,
    options,
    library,
    projects,
    close: notifications.close,
  };
}
export type ToolRegistry = ReturnType<typeof createToolRegistry>;
