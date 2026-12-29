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
      "List placements, characters and volumes by scene, kind and inclusive world position. A row of kind character has its stored spawn record in spawn, and its index is the number a script passes to actor(). Characters with spawn.inactive 1 are added after the scene loads, usually by a script or cutscene. Pass a project revision to include pending edits.",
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
            (edge) =>
              edge.role === "Contains" ||
              edge.role === "Initial slot" ||
              edge.role === "Draft group",
          )
          .map((edge) => catalog.get(edge.to))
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
            spawn: record.spawn,
            startAnimation: record.startAnimation,
            startPair: record.startPair,
            bounds: volumeBounds({ ...record, ...project?.edits[record.id] }),
            modified: !!project?.edits[record.id],
            editable: sceneFields(record),
          }))
          .filter(
            (record) =>
              (!input.min ||
                record.position?.every(
                  (coordinate, axis) => coordinate >= input.min![axis],
                )) &&
              (!input.max ||
                record.position?.every(
                  (coordinate, axis) => coordinate <= input.max![axis],
                )),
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
