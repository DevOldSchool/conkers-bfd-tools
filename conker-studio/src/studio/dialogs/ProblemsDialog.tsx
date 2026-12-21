import { useStudio } from "../StudioContext.ts";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { coverage } from "../catalog.ts";

export function ProblemsDialog() {
  const c = useStudio();
  return (
    <>
      <p>{coverage}</p>
      {[...c.issues, ...c.cat.issues].map((s, i) => (
        <p className="warning-message" key={i}>
          {s}
        </p>
      ))}
      {!c.issues.length && !c.cat.issues.length && <p>No reported errors</p>}
      <PropertyRow label="Indexed records">{c.cat.list.length}</PropertyRow>
      <PropertyRow label="Project revision">
        {c.revision ?? "Browsing"}
      </PropertyRow>
    </>
  );
}
