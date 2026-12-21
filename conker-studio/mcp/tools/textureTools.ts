import { hash, output } from "../files.ts";
import { requireThat } from "../../src/studio/catalog.ts";
import { flip, unbase64, pixels } from "../../src/studio/pack/pack.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import {
  text,
  index,
  asset,
  destination,
  layer,
  orientation,
} from "../toolSchemas.ts";

export function registerTextureTools({
  registerTool,
  options,
  library,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "texture_layers",
      "Compare metadata across the original, enabled packs and project",
      { ...asset },
      "read",
      async (input, catalog) => {
        const texture = catalog.get(input.id);
        requireThat(texture.kind === "texture", "Expected texture");
        const info = async (
          name: string,
          key: string | null,
          raw?: Uint8Array | null,
          pack?: string | null,
          rt64?: string,
        ) => {
          const data = raw || (await library.read(key!)),
            { width, height, alpha } = pixels(data);
          return {
            name,
            width,
            height,
            alpha,
            pack,
            hash: rt64,
            sha256: hash(data),
          };
        };
        const override = projects.current?.edits[texture.id],
          layers = [await info("Original", texture.image)];
        for (const pack of texture.candidates || [])
          layers.push(
            await info(
              pack.name,
              pack.id === catalog.pack
                ? "hd/" + texture.image
                : "layer-" + pack.id + "-" + texture.image,
              null,
              pack.id,
              pack.hash,
            ),
          );
        if (override?.png)
          layers.push(
            await info(
              "Project",
              null,
              unbase64(override.png),
              null,
              override.hash,
            ),
          );
        return {
          layers,
          winner: texture.winner,
          missing: catalog.layers.missing,
          revision: projects.current?.revision,
        };
      },
    ),
    registerTool(
      "texture_export",
      "Write an upright or RT64-oriented PNG and identify the resolved layer",
      {
        ...asset,
        layer,
        orientation,
        ...destination,
        project: text.optional(),
        revision: index.optional(),
      },
      "export",
      async (input, catalog, signal) => {
        const texture = catalog.get(input.id);
        requireThat(texture.kind === "texture", "Expected texture");
        const override =
          input.layer === "Project"
            ? projects.requireRevision(input).edits[texture.id]
            : null;
        const hd = texture.hd && input.layer !== "Original";
        let bytes: Uint8Array = override?.png
          ? unbase64(override.png)
          : await library.read(
              catalog.layers.resolve((hd ? "hd/" : "") + texture.image),
            );
        if (input.orientation === "pack") bytes = flip(bytes);
        const { width, height, alpha } = pixels(bytes);
        return {
          ...(await output(
            options,
            input.file,
            "png",
            bytes,
            input.overwrite,
            signal,
          )),
          width,
          height,
          alpha,
          orientation: input.orientation,
          pack: hd && !override ? texture.winner : undefined,
          missing: catalog.layers.missing,
          resolved: override ? "Project" : hd ? "HD" : "Original",
        };
      },
    ),
  ] as const;
}
