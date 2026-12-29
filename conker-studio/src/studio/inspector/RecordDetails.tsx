import type { NodeFields, SpawnFields } from "../types.ts";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";

export function RecordDetails({
  record: { spawn = {}, node = {}, ...record },
}: {
  record: object & {
    spawn?: SpawnFields | object;
    node?: NodeFields | object;
  };
}) {
  // These keep their other stored fields together, under an ID of their own.
  const stored = Object.entries({ spawn, node }).flatMap(([group, fields]) =>
    Object.entries(fields).map(([key, value]): [string, unknown] => [
      group + "." + key,
      value,
    ]),
  );
  return (
    <div>
      {[...Object.entries(record), ...stored]
        .filter(
          ([key, value]) =>
            (![
              "book",
              "search",
              "png",
              "wav",
              "events",
              "details",
              "source",
            ].includes(key) &&
              value != null &&
              typeof value !== "object") ||
            (Array.isArray(value) &&
              value.length < 12 &&
              value.every((item) => typeof item !== "object")),
        )
        .map(([key, value]) => (
          <PropertyRow key={key} label={key}>
            {String(value)}
          </PropertyRow>
        ))}
    </div>
  );
}
