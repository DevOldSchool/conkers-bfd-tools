import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";

export function RecordDetails({ record }: { record: object }) {
  return (
    <div>
      {Object.entries(record)
        .filter(
          ([k, v]) =>
            (![
              "book",
              "search",
              "png",
              "wav",
              "events",
              "details",
              "source",
            ].includes(k) &&
              v != null &&
              typeof v !== "object") ||
            (Array.isArray(v) &&
              v.length < 12 &&
              v.every((n) => typeof n !== "object")),
        )
        .map(([k, v]) => (
          <PropertyRow key={k} label={k}>
            {String(v)}
          </PropertyRow>
        ))}
    </div>
  );
}
