import type { Asset, Catalog, ScriptEdit } from "../types.ts";
import { sceneName } from "../catalog.ts";
import {
  withValues,
  type StoredProgram,
  type ValuePlace,
} from "./eventProgram.ts";
import type { StoredRow } from "./decompileEvents.ts";
import {
  readableProgram,
  referenceClass,
  valueTitle,
  type CodePart,
} from "./pseudocode.ts";
import { referenceNames } from "./referenceNames.ts";

export interface ScriptChange extends ValuePlace {
  title: string;
  before: string;
  after: string;
}
const placeKey = ({ offset, operand }: ValuePlace) => offset + ":" + operand;

/** Describes each edited number the way the pseudocode shows it. */
export function scriptChanges(
  catalog: Pick<Catalog, "records" | "actors">,
  script: Asset,
  program: StoredProgram,
  edit: Pick<ScriptEdit, "values">,
): ScriptChange[] {
  const names = referenceNames(catalog, script);
  function shownValues(rows: StoredRow[]) {
    const parts = new Map<string, CodePart>();
    for (const { lines } of readableProgram(
      rows,
      program.strings,
      script.entrypoints,
      names,
    ))
      for (const part of lines.flatMap((line) => line.parts))
        if (part.edit) parts.set(placeKey(part.edit), part);
    return parts;
  }
  function describe({ text, edit }: CodePart) {
    if (edit?.form === "scene") return sceneName(edit.value);
    if (edit?.form !== "reference") return text;
    const name = names(
      referenceClass(edit.value),
      edit.value & 0xfff,
      edit.spawning,
    )
      .map((item) => item.text)
      .join(" or ");
    return name ? text + " " + name : text;
  }
  const original = shownValues(program.rows),
    current = shownValues(withValues(program.rows, edit));
  return edit.values.map(([offset, operand, value]) => {
    const place = { offset, operand },
      before = original.get(placeKey(place)),
      after = current.get(placeKey(place));
    if (before && after)
      return {
        ...place,
        title: valueTitle(after.edit!),
        before: describe(before),
        after: describe(after),
      };
    // An agent can change numbers that the pseudocode leaves out.
    const stored = program.rows.find((row) => row[0] === offset);
    return {
      ...place,
      title: `Command 0x${offset.toString(16).toUpperCase()}`,
      before: String(stored?.[3][operand]?.[1] ?? "?"),
      after: String(value),
    };
  });
}
