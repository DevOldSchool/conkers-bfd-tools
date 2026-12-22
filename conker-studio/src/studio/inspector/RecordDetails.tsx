import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";

export function RecordDetails({ record }: { record: object }) {
  return (
    <div>
      {Object.entries(record)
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
