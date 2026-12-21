import { volumeBounds } from "../../src/studio/scenes/volumes.ts";
import { page } from "../../src/studio/scenes/logic.ts";
import { z } from "zod";
import { coverage } from "../../src/studio/catalog.ts";
import { sceneFields } from "../../src/studio/project.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, paged } from "../toolSchemas.ts";
import { summarizeAsset } from "../assetDetails.ts";

const xyz = z.tuple([z.number(), z.number(), z.number()]);

export function registerSceneTools({ registerTool, projects }: ToolRegistry) {
  return [
    registerTool(
      "scene_records",
      "List placements and volumes by scene, kind and inclusive world position. Pass a project revision to include pending edits.",
      {
        source: text,
        scene: index.max(68),
        kind: text.optional(),
        min: xyz.optional(),
        max: xyz.optional(),
        project: text.optional(),
        revision: index.optional(),
        ...paged,
      },
      "read",
      (input, catalog) => {
        const project = input.project ? projects.requireRevision(input) : null;
        const records = catalog
          .refs("scene:" + input.scene)
          .outgoing.filter(
            (e) =>
              e.role === "Contains" ||
              e.role === "Initial slot" ||
              e.role === "Draft group",
          )
          .map((e) => catalog.get(e.to))
          .filter((record) => !input.kind || record.kind === input.kind)
          .map((record) => ({
            ...summarizeAsset(record),
            scene: record.scene,
            model: record.model,
            world: record.world,
            position: project?.edits[record.id]?.position || record.position,
            rotation: project?.edits[record.id]?.rotation || record.rotation,
            scale: project?.edits[record.id]?.scale || record.scale,
            dimensions:
              project?.edits[record.id]?.dimensions || record.dimensions,
            angles: record.angles,
            shape: record.shape,
            radius: record.radius,
            bounds: volumeBounds({ ...record, ...project?.edits[record.id] }),
            modified: !!project?.edits[record.id],
            editable: sceneFields(record),
          }))
          .filter(
            (record) =>
              (!input.min ||
                record.position?.every((n, i) => n >= input.min![i])) &&
              (!input.max ||
                record.position?.every((n, i) => n <= input.max![i])),
          );
        return {
          ...page(records, input.offset, input.limit),
          revision: project?.revision,
          units: "World XYZ, Y up. Bounds test uses record origins.",
          limits: {
            position: [-32768, 32767],
            rotation: [-32768, 32767],
            dimensions: [1, 32767],
            scale: "positive floats up to 1000",
          },
          coverage,
        };
      },
    ),
  ] as const;
}
