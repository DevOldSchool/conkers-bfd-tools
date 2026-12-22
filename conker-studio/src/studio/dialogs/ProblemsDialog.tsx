import { useStudio } from "../StudioContext.ts";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { coverage } from "../catalog.ts";

export function ProblemsDialog() {
  const studio = useStudio();
  return (
    <>
      <p>{coverage}</p>
      {[...studio.issues, ...studio.catalog.issues].map((issue, i) => (
        <p className="warning-message" key={i}>
          {issue}
        </p>
      ))}
      {!studio.issues.length && !studio.catalog.issues.length && (
        <p>No reported errors</p>
      )}
      <PropertyRow label="Indexed records">
        {studio.catalog.list.length}
      </PropertyRow>
      <PropertyRow label="Project revision">
        {studio.revision ?? "No project"}
      </PropertyRow>
    </>
  );
}
