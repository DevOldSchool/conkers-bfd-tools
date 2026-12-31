import {
  parseCaptions,
  maxCaptionBytes,
} from "../../src/studio/audio/subtitles.ts";
import { compareGlb } from "../../src/studio/models/mesh.ts";
import { editValue, maxValues } from "../../src/studio/scripts/eventProgram.ts";
import type {
  Asset,
  Change,
  CutsceneEdit,
  ScriptEdit,
} from "../../src/studio/types.ts";

import { z } from "zod";
import { request } from "../attach.ts";
import { scoped, existing } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import { replacement } from "../../src/studio/pack/pack.ts";
import { adjustedReplacement } from "../../src/studio/textures/adjustTexture.ts";
import {
  freeKeys,
  overrideKeys,
} from "../../src/studio/textures/textureKeys.ts";
import { neutralAdjustments } from "../../src/studio/textures/pixelEdits.ts";
import { audioEdit } from "../../src/studio/audio/audio-edits.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { text, index, revision, layer, orientation } from "../toolSchemas.ts";
import { describeRecord } from "../assetDetails.ts";
import {
  changeCutscene,
  cutsceneSteps,
  describeCutsceneEdit,
  openCutscene,
} from "../cutsceneChanges.ts";

const percentage = z.number().min(-100).max(100).default(0),
  channel = z.number().int().min(0).max(255),
  color = z.tuple([channel, channel, channel]);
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
    allKeys: z.boolean().default(false),
  }),
  z.object({
    op: z.literal("adjust"),
    target: text,
    layer,
    scale: z.union([z.literal(1), z.literal(2), z.literal(4)]).default(1),
    hash: text.optional(),
    allKeys: z.boolean().default(false),
    region: z
      .object({
        x: index,
        y: index,
        width: index.min(1),
        height: index.min(1),
      })
      .optional(),
    hue: z.number().min(-180).max(180).default(0),
    saturation: percentage,
    brightness: percentage,
    contrast: percentage,
    tint: color.default([...neutralAdjustments.tint]),
    tintAmount: z.number().min(0).max(100).default(0),
    alphaThreshold: channel.default(0),
    replaceColor: z
      .object({ from: color, to: color, tolerance: channel.default(0) })
      .nullable()
      .default(null),
  }),
  z.object({
    op: z.literal("transform"),
    target: text,
    fields: z.record(z.string(), z.array(z.number()).length(3)),
  }),
  z.object({
    op: z.literal("script"),
    target: text,
    values: z
      .array(
        z.object({
          offset: index,
          operand: z.number().int().min(0).max(2),
          value: z.number().int(),
        }),
      )
      .min(1)
      .max(maxValues),
  }),
  z.object({ op: z.literal("cutscene"), target: text, steps: cutsceneSteps }),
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
        const changes: Change[] = [],
          /** What to say of a change in place of what it stores. */
          described = new Map<string, object>();
        // Duplicate textures share keys, and each key can have one replacement.
        const taken = new Set<string>();
        function chooseKeys(
          row: Asset,
          { hash, allKeys }: { hash?: string; allKeys: boolean },
        ) {
          requireThat(
            !hash || !allKeys,
            "Choose hash or allKeys",
            "INVALID_INPUT",
            "allKeys",
          );
          if (hash) return [hash];
          const usual = [row.hd || row.hashes[0]];
          if (!allKeys) return usual;
          const free = freeKeys(row, project.edits, taken);
          for (const key of free) taken.add(key);
          return free.length ? free : usual;
        }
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
              chooseKeys(catalog.get(id), item),
            );
          } else if (operation === "adjust") {
            const row = catalog.get(id);
            requireThat(row.kind === "texture", "Expected texture");
            const override = project.edits[id];
            const { bytes } = await library.textureLayer(
              row,
              item.layer,
              override,
            );
            const keepsKeys = override?.hash && !item.hash && !item.allKeys;
            value = await adjustedReplacement(row, bytes, {
              settings: item,
              scale: item.scale,
              region: item.region,
              hashes: keepsKeys
                ? overrideKeys(override)
                : chooseKeys(row, item),
            });
          } else if (operation === "script") {
            const { rows } = await catalog.program(id);
            let edit: ScriptEdit | null =
              (project.edits[id] as ScriptEdit | undefined) ?? null;
            for (const { value, ...place } of item.values)
              edit = editValue(rows, edit ?? undefined, place, value);
            value = edit;
          } else if (operation === "cutscene") {
            const cutscene = await openCutscene(catalog, id, project.edits),
              edit = changeCutscene(
                cutscene,
                project.edits[id] as CutsceneEdit | undefined,
                item.steps,
              );
            if (edit) described.set(id, describeCutsceneEdit(cutscene, edit));
            value = edit;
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
        // Studio keeps showing the user's version of these, and asks before it
        // replaces the agent's.
        const { unstagedTextures: open = [] } = options.connect
          ? await request(options.connect, {
              source: input.source,
              action: "observe",
            })
          : {};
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
            value: described.get(change.target) ?? describeRecord(change.value),
            affected: catalog.refs(change.target).incoming.length,
            removedFrom:
              change.value === null
                ? Object.keys(project.configs).filter((id) =>
                    project.configs[id].inputs.includes(change.target),
                  )
                : [],
          })),
          files: [],
          ...(options.connect && {
            unstagedTextures: open.filter((id) =>
              changes.some(({ target }) => target === id),
            ),
          }),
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
