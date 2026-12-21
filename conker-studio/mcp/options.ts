import { parseArgs } from "node:util";

export const permissions = [
  "write",
  "export",
  "build",
  "control",
  "capture",
] as const;
export type Permission = (typeof permissions)[number];
export function parseOptions() {
  return parseArgs({
    options: {
      layer: { type: "string", multiple: true },
      rom: { type: "string" },
      pack: { type: "string" },
      project: { type: "string" },
      input: { type: "string" },
      output: { type: "string" },
      connect: { type: "string" },
      write: { type: "boolean" },
      export: { type: "boolean" },
      build: { type: "boolean" },
      control: { type: "boolean" },
      capture: { type: "boolean" },
    },
  }).values;
}
export type Options = ReturnType<typeof parseOptions>;
export type Progress = (progress: number, total: number) => void;
