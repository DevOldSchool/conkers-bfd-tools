import type { SpawnFields } from "../types.ts";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";

export function RecordDetails({
  record: { spawn = {}, ...record },
}: {
  record: object & { spawn?: SpawnFields | object };
}) {
  // A character keeps its other stored fields together, under its own ID.
  const stored = Object.entries(spawn).map(
    ([key, value]) => ["spawn." + key, value] as const,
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
