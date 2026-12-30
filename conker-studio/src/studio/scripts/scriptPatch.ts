import type { Asset, CutsceneEdit, Edit, ScriptEdit } from "../types.ts";

/** Copies part of the original script, then adds new bytes after it. */
export interface PatchRun {
  from: number;
  size: number;
  added: Uint8Array;
}
/** What to change in a script of the player's own ROM. */
export interface ScriptPatch {
  oldSize: number;
  oldSum: number;
  newSize: number;
  runs: PatchRun[];
}

/** An event program or a scene script, which a script mod can change. */
export const isScript = ({ kind }: Pick<Asset, "kind">) =>
  kind === "program" || kind === "script";
export const isScriptEdit = (
  edit: Edit | undefined,
): edit is Extract<Edit, ScriptEdit | CutsceneEdit> =>
  edit?.kind === "script" || edit?.kind === "cutscene";

export function join(chunks: Uint8Array[]) {
  const bytes = new Uint8Array(chunks.reduce((n, item) => n + item.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
export const equal = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && left.every((byte, i) => byte === right[i]);
/** The loader computes this over the script it finds before it changes it. */
export const sum = (bytes: Uint8Array) =>
  bytes.reduce((total, byte) => (Math.imul(total, 31) + byte) >>> 0, 0);

/** Does what the loader does in the game. */
export const applyRuns = (original: Uint8Array, runs: PatchRun[]) =>
  join(
    runs.flatMap(({ from, size, added }) => [
      original.subarray(from, from + size),
      added,
    ]),
  );
