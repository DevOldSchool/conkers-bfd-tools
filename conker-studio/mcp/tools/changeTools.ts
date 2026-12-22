import {
  parseCaptions,
  maxCaptionBytes,
} from "../../src/studio/audio/subtitles.ts";
import { compareGlb } from "../../src/studio/models/mesh.ts";
import type { Change } from "../../src/studio/types.ts";

import { z } from "zod";
import { scoped, existing } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import { replacement } from "../../src/studio/pack/pack.ts";
import { audioEdit } from "../../src/studio/audio/audio-edits.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, revision, orientation } from "../toolSchemas.ts";
import { describeRecord } from "../assetDetails.ts";

const change = z.discriminatedUnion("op", [
  z.object({ op: z.literal("mesh"), target: text, file: text }),
  z.object({
    op: z.literal("audio"),
    target: text,
    file: text.optional(),
    subtitles: text.optional(),
    trim: z.tuple([index, index]).optional(),
    loop: z.tuple([index, index]).nullable().optional(),
  }),
  z.object({
    op: z.literal("packs"),
    target: z.literal("packs"),
    order: z.array(text).max(32),
    disabled: z.array(text).max(32).default([]),
  }),
  z.object({
    op: z.literal("replace"),
    target: text,
    file: text,
    orientation,
    hash: text.optional(),
  }),
  z.object({
    op: z.literal("transform"),
    target: text,
    fields: z.record(z.string(), z.array(z.number()).length(3)),
  }),
  z.object({ op: z.literal("remove"), target: text }),
  z.object({
    op: z.literal("profile"),
    target: text,
    version: text,
    inputs: z.array(text),
    dependencies: z.array(text).default([]),
    targetFormat: z.enum(["rtz", "nrm", "scene"]).default("rtz"),
  }),
]);

export function registerChangeTools({
  registerTool,
  options,
  library,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "changes_preview",
      "Validate a batch and hold it in memory until commit or rollback. No file changes.",
      { ...revision, changes: z.array(change).min(1).max(512) },
      "write",
      async (input, catalog, signal) => {
        const project = projects.requireRevision(input);
        await projects.assertFileUnchanged();
        const changes: Change[] = [];
        for (const item of input.changes) {
          signal.throwIfAborted();
          const { op: operation } = item;
          let id = item.target;
          let value = null;
          if (operation === "mesh") {
            const { m: model } = await library.model(id);
            const file = await existing(
              await scoped(options.input, item.file, "glb"),
              64 * 1024 * 1024,
            );
            value = (await compareGlb(model, file)).value;
          } else if (operation === "audio") {
            const row = catalog.audioSource(id);
            requireThat(row?.frames, "Unknown playable entry", "UNSUPPORTED");
            id = row.id;
            const bytes = item.file
              ? await existing(
                  await scoped(options.input, item.file, "wav"),
                  24 * 1024 * 1024,
                )
              : null;
            value = await audioEdit(row, bytes, item.trim, item.loop);
            if (item.subtitles) {
              const ext = /\.srt$/i.test(item.subtitles) ? "srt" : "vtt";
              const file = await existing(
                await scoped(options.input, item.subtitles, ext),
                maxCaptionBytes,
              );
              value.subtitles = parseCaptions(
                new TextDecoder("utf-8", { fatal: true }).decode(file),
                value,
              );
            }
          } else if (operation === "packs") {
            requireThat(
              item.order.every(
                (id) =>
                  project.packs.includes(id) || catalog.layers.local.has(id),
              ),
              "Pack unavailable",
            );
            value = { order: item.order, disabled: item.disabled };
          } else if (operation === "profile") {
            requireThat(
              id.startsWith("config:"),
              "Use config:Name for a profile",
            );
            value = {
              version: item.version,
              dependencies: item.dependencies,
              inputs: item.inputs,
              target: item.targetFormat,
            };
          } else if (operation === "replace") {
            const data = await existing(
              await scoped(options.input, item.file, "png"),
              24 * 1024 * 1024,
            );
            value = await replacement(
              catalog.get(id),
              data,
              item.orientation,
              item.hash,
            );
          } else if (operation === "transform") {
            requireThat(
              ["placement", "trigger", "scenery"].includes(
                catalog.get(id).kind,
              ),
              "Unsupported scene record",
            );
            value = { ...project.edits[id], ...item.fields };
          } else catalog.get(id);
          changes.push({ target: id, value });
        }
        const transaction = await projects.activeSession.preview(
          project.id,
          project.revision,
          changes,
          "Agent · " + changes.length + " changes",
          "Agent",
        );
        signal.throwIfAborted();
        const token = projects.stagePreview(transaction, changes);
        return {
          token,
          expected: project.revision,
          changes: changes.map((change) => ({
            target: change.target,
            value: describeRecord(change.value),
            affected: catalog.refs(change.target).incoming.length,
            removedFrom:
              change.value === null
                ? Object.keys(project.configs).filter((id) =>
                    project.configs[id].inputs.includes(change.target),
                  )
                : [],
          })),
          files: [],
        };
      },
    ),
    registerTool(
      "changes_finish",
      "Commit one preview to session history or discard it before commit",
      { ...revision, token: text, action: z.enum(["commit", "rollback"]) },
      "write",
      async (input, _catalog, signal) => {
        await projects.finishPreview(input, signal);
        return { project: projects.describeProject() };
      },
    ),
  ] as const;
}
