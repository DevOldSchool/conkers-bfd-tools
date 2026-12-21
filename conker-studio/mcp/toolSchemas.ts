import { z } from "zod";

export const text = z.string().min(1).max(300),
  index = z.number().int().nonnegative();
export const asset = { source: text, id: text },
  paged = {
    offset: index.default(0),
    limit: z.number().int().min(1).max(100).default(40),
  };
export const revision = { source: text, project: text, revision: index },
  destination = { file: text, overwrite: z.boolean().default(false) };
export const layer = z.enum(["Original", "HD", "Project"]),
  orientation = z.enum(["preview", "pack"]);
