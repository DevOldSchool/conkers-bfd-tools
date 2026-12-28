import { scoped, existing, output } from "../files.ts";
import { buildPack, verifyPack } from "../pack.ts";
import { packageType, plan } from "../../src/studio/pack/pack.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, revision, destination } from "../toolSchemas.ts";

export function registerBuildTools({
  registerTool,
  options,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "build_preview",
      "Resolve a revision-bound configuration and report blockers",
      { ...revision, configuration: text },
      "read",
      (input, catalog) => ({
        preview: plan(
          catalog,
          projects.requireRevision(input),
          input.configuration,
        ),
      }),
    ),
    registerTool(
      "build_verify",
      "Verify a Studio RTZ or NRM in the input directory against the exact revision and configuration without writing or installing",
      { ...revision, configuration: text, file: text },
      "read",
      async (input, catalog, signal, progress) => {
        const project = projects.requireRevision(input);
        const data = await existing(
          await scoped(
            options.input,
            input.file,
            packageType(project, input.configuration),
          ),
          192 * 1024 * 1024,
        );
        const result = await verifyPack(
          catalog,
          project,
          input.configuration,
          data,
          signal,
          progress,
        );
        projects.requireRevision(input);
        return result;
      },
    ),
    registerTool(
      "build_package",
      "Build and verify the named package: an RTZ of textures, or an NRM mod of script edits. Does not install or save the project.",
      { ...revision, configuration: text, ...destination },
      "build",
      async (input, catalog, signal, progress) => {
        const project = projects.requireRevision(input);
        await projects.assertFileUnchanged();
        const result = await buildPack(
          catalog,
          project,
          input.configuration,
          signal,
          progress,
        );
        projects.requireRevision(input);
        await projects.assertFileUnchanged();
        if (options.connect) await projects.requestDesktop(input, "check");
        return {
          ...(await output(
            options,
            input.file,
            packageType(project, input.configuration),
            result.bytes,
            input.overwrite,
            signal,
          )),
          manifest: result.preview,
        };
      },
    ),
  ] as const;
}
