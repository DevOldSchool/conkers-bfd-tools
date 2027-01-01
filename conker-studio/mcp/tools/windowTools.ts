import { z } from "zod";
import { request } from "../attach.ts";
import { output } from "../files.ts";
import { unbase64 } from "../../src/studio/pack/pack.ts";
import {
  cutsceneSpace,
  sceneSpace,
  scriptSpace,
} from "../../src/studio/catalog.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, revision, destination } from "../toolSchemas.ts";

const view = { ...revision, window: text };

export function registerWindowTools({
  registerTool,
  options,
  requirePermission,
}: ToolRegistry) {
  return [
    registerTool(
      "view_selection",
      "Read the explicit attached window selection and camera",
      view,
      "read",
      async (input) =>
        request(options.connect, { ...input, action: "selection" }),
    ),
    registerTool(
      "view_focus",
      "Select and frame an asset in one attached workspace. Workspace 4 shows the scene script of a cutscene through its camera, and time is then its tick",
      {
        ...view,
        id: text,
        space: z.number().int().min(0).max(scriptSpace),
        time: index.optional(),
      },
      "control",
      async (input) => request(options.connect, { ...input, action: "focus" }),
    ),
    registerTool(
      "view_capture",
      "Export one selected model, scene or cutscene viewport as PNG with its camera and layer",
      {
        ...view,
        id: text,
        space: z.union([
          z.literal(0),
          z.literal(sceneSpace),
          z.literal(cutsceneSpace),
        ]),
        ...destination,
      },
      "capture",
      async (input, _catalog, signal) => {
        requirePermission("export");
        const { file, overwrite, ...query } = input;
        const { png, ...metadata } = await request(options.connect, {
          ...query,
          action: "capture",
        });
        return {
          ...metadata,
          ...(await output(
            options,
            input.file,
            "png",
            unbase64(png!),
            input.overwrite,
            signal,
          )),
        };
      },
    ),
  ] as const;
}
