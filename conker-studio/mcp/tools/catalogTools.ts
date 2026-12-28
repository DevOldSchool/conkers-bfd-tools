import { commands, page, walk } from "../../src/studio/scenes/logic.ts";
import { permissions } from "../options.ts";
import { z } from "zod";
import { coverage, spaces } from "../../src/studio/catalog.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, asset, paged } from "../toolSchemas.ts";
import { summarizeAsset, describeRecord } from "../assetDetails.ts";

export function registerCatalogTools({
  registerTool,
  options,
  library,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "studio_status",
      "Discover capabilities and configured permissions without opening a ROM",
      {},
      "read",
      () => ({
        workspaces: spaces,
        configured: !!options.rom,
        permissions: permissions.filter((permission) => options[permission]),
        project: projects.describeProject(),
        attached: !!options.connect,
        unsupported: [
          "Runtime installation",
          "Scene patch loader",
          "Sequence synthesis",
        ],
        coverage,
      }),
    ),
    registerTool(
      "catalog_open",
      "Verify configured ROM and import the shared catalogue. May populate the local decoder cache.",
      {},
      "read",
      (_, catalog) => ({
        records: catalog.list.length,
        models: Object.keys(catalog.data.items).length,
        pack: catalog.pack,
        packs: [...catalog.layers.local].map(([id, pack]) => ({
          id,
          name: pack.name,
          images: Object.keys(pack.selected).length,
        })),
        categories: catalog.categories,
        warnings: [...library.warnings, ...catalog.issues],
        coverage,
      }),
    ),
    registerTool(
      "asset_search",
      "Page through stable IDs in catalogue order",
      {
        source: text,
        query: z.string().max(250).default(""),
        kind: text.optional(),
        ...paged,
      },
      "read",
      (input, catalog) => {
        const { results, total } = catalog.search(input);
        return {
          total,
          offset: input.offset,
          results: results.map(summarizeAsset),
          coverage,
        };
      },
    ),
    registerTool(
      "asset_inspect",
      "Inspect native properties, animation event times and current override",
      asset,
      "read",
      (input, catalog) => ({
        record: describeRecord(catalog.get(input.id))!,
        override: describeRecord(projects.current?.edits[input.id]),
        revision: projects.current?.revision,
        coverage,
      }),
    ),
    registerTool(
      "asset_references",
      "Follow direct dependencies or callers. Timed edges use stored animation units.",
      { ...asset, direction: z.enum(["incoming", "outgoing"]), ...paged },
      "read",
      (input, catalog) => {
        catalog.get(input.id);
        const list = catalog.refs(input.id)[input.direction];
        return {
          total: list.length,
          edges: list.slice(input.offset, input.offset + input.limit),
          coverage,
        };
      },
    ),
    registerTool(
      "reference_walk",
      "Traverse bounded references with stable order, repeated links, evidence and continuation",
      {
        ...asset,
        direction: z.enum(["incoming", "outgoing"]),
        depth: z.number().int().min(1).max(5).default(1),
        query: z.string().max(200).default(""),
        ...paged,
      },
      "read",
      (input, catalog) => ({ ...walk(catalog, input.id, input), coverage }),
    ),
    registerTool(
      "event_commands",
      "Read scene commands, actor programs, native calls or route-specific event markers. Index is zero based. Event programs show the open project's values at their original offsets.",
      { ...asset, ...paged },
      "read",
      async (input, catalog) => {
        const record = catalog.get(input.id);
        const rows = await commands(
          record,
          library.read,
          projects.current?.edits[record.id],
        );
        return {
          ...page(rows, input.offset, input.limit),
          asset: record.id,
          kind: record.kind,
          coverage:
            record.eventStatus ??
            (record.file || record.handler || record.kind === "trigger"
              ? "stored"
              : "unsupported"),
          units:
            record.kind === "route"
              ? "Native animation time"
              : record.kind === "script"
                ? "Native time delta"
                : undefined,
          table: record.table,
          logical: record.logical,
          pair: record.pair,
        };
      },
    ),
  ] as const;
}
