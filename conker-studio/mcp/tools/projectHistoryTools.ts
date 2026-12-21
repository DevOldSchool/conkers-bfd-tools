import { z } from "zod";

import type { ToolRegistry } from "../toolRegistry.ts";
import { revision } from "../toolSchemas.ts";

export function registerProjectHistoryTools({
  registerTool,
  options,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "project_history",
      "Undo or redo one accepted group without saving",
      { ...revision, direction: z.enum(["undo", "redo"]) },
      "write",
      async (input, _catalog, signal) => {
        projects.requireRevision(input);
        await projects.assertFileUnchanged();
        signal.throwIfAborted();
        if (options.connect)
          await projects.requestDesktop(input, input.direction);
        else
          projects.activeSession.step(
            input.direction,
            input.project,
            input.revision,
          );
        return { project: projects.describeProject() };
      },
    ),
    registerTool(
      "project_save",
      "Atomically save without clearing history or building",
      revision,
      "write",
      async (input, _catalog, signal) => {
        const project = projects.requireRevision(input);
        if (options.connect) {
          await projects.requestDesktop(input, "save");
          return { project: projects.describeProject() };
        }
        await projects.saveFile(project, signal);
        return { project: projects.describeProject() };
      },
    ),
  ] as const;
}
