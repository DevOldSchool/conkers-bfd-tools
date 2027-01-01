import { z } from "zod";
import { request } from "../attach.ts";
import { hash, existing, save } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import { createProject, validateProject } from "../../src/studio/project.ts";
import { plan } from "../../src/studio/pack/pack.ts";
import { isScriptEdit } from "../../src/studio/scripts/scriptPatch.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, revision } from "../toolSchemas.ts";

export function registerProjectTools({
  registerTool,
  options,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "project_create",
      "Create an independent file at the configured unused project path",
      { source: text, name: text },
      "write",
      async (input, catalog, signal) => {
        requireThat(
          !options.connect,
          "Create projects in the main window while attached",
          "DENIED",
        );
        requireThat(!projects.current, "Close the current session first");
        const project = createProject(catalog, input.name);
        projects.openFile(project, await save(options, project, null, signal));
        return { project: projects.describeProject() };
      },
    ),
    registerTool(
      "project_close",
      "Close the server project or detach a view. Explicit discard is required for unsaved headless edits.",
      { ...revision, discard: z.boolean().default(false) },
      "read",
      async (input) => {
        projects.requireRevision(input);
        projects.close(input.discard);
        return { project: null };
      },
    ),
    registerTool(
      "project_open",
      "Read the configured project and join its saved revision. Refuses to lose unsaved changes.",
      { source: text },
      "read",
      async (input, catalog) => {
        if (options.connect) {
          const { windows, unstagedTextures } = await projects.requestDesktop(
            input,
            "session",
          );

          return {
            project: projects.describeProject(),
            windows,
            unstagedTextures,
          };
        }
        requireThat(
          options.project?.endsWith(".cstudio"),
          "Set --project",
          "NO_PROJECT",
        );
        requireThat(!projects.dirty, "Save pending changes first", "DIRTY");
        const data = await existing(options.project),
          project = await validateProject(catalog, JSON.parse(data.toString()));
        projects.openFile(project, hash(data));

        return { project: projects.describeProject() };
      },
    ),
    registerTool(
      "project_validate",
      "Check every project override, review and build configuration without writing. Reports pending IDs, preview-only edits and missing layers.",
      revision,
      "read",
      async (input, catalog, signal) => {
        const project = projects.requireRevision(input);
        await projects.assertFileUnchanged();
        await validateProject(catalog, project, signal);
        const configurations = Object.keys(project.configs).map((key) => {
          const { configuration, version, target, files, errors, resolved } =
            plan(catalog, project, key);
          return {
            configuration,
            version,
            target,
            images: files.length,
            errors,
            resolved,
          };
        });
        const previewOnly = Object.entries(project.edits)
          .filter(([, override]) => !override.png && !isScriptEdit(override))
          .map(([id]) => id);
        signal.throwIfAborted();
        projects.requireRevision(input);
        if (options.connect)
          await request(options.connect, { ...input, action: "check" });
        return {
          revision: project.revision,
          validated: Object.keys(project.edits).length,
          pending: projects.activeSession.pending,
          previewOnly,
          missingPacks: catalog.layers.missing,
          configurations,
        };
      },
    ),
  ] as const;
}
