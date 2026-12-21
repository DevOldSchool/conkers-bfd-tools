import { compareGlb } from "../../src/studio/models/mesh.ts";
import { z } from "zod";
import { scoped, existing, output } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, asset, destination, layer } from "../toolSchemas.ts";

export function registerModelTools({
  registerTool,
  options,
  library,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "model_pose",
      "Inspect bind joints and optionally sample an exact route at a zero-based frame (30 fps)",
      { ...asset, route: text.optional(), frame: index.default(0) },
      "read",
      async (input) => {
        const { m: model, getClip, bones } = await library.model(input.id);
        const clip = input.route ? await getClip(input.route) : null;
        requireThat(
          input.frame < (clip?.frames ?? 1),
          "Frame outside animation",
        );
        return {
          joints: model.joints,
          frame: input.frame,
          frames: clip?.frames ?? 1,
          skinMatrices: bones(model, clip, input.frame),
          units: "Model units, row-major 3 × 4",
          parts: model.parts.map((part, i) => ({
            index: i,
            texture: part.texture,
            image: part.image,
            triangles: part.indices.length / 3,
          })),
        };
      },
    ),
    registerTool(
      "model_compare",
      "Check mesh positions, joint bindings and material compatibility of a local GLB",
      { ...asset, file: text },
      "read",
      async (input) => {
        const bytes = await existing(
          await scoped(options.input, input.file, "glb"),
          64 * 1024 * 1024,
        );
        const { m: model } = await library.model(input.id);
        const { value, ...result } = await compareGlb(model, bytes);
        return {
          ...result,
          sha256: value.sha256,
          scope: "Position edits only. No runtime mesh loader.",
        };
      },
    ),
    registerTool(
      "model_export",
      "Write a GLB containing only the requested routes. An empty list exports bind pose.",
      {
        ...asset,
        routes: z.array(text).max(900),
        layer,
        ...destination,
        project: text.optional(),
        revision: index.optional(),
      },
      "export",
      async (input, _catalog, signal, progress) => {
        const project =
          input.layer === "Project"
            ? projects.requireRevision(input)
            : undefined;
        const data = await library.exportModel(
          input.id,
          input.routes,
          input.layer,
          project,
          signal,
          progress,
        );
        return {
          ...(await output(
            options,
            input.file,
            "glb",
            data,
            input.overwrite,
            signal,
          )),
          routes: input.routes,
          layer: input.layer,
          revision: project?.revision,
        };
      },
    ),
  ] as const;
}
