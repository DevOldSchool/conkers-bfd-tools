import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { scriptScenes } from "./scriptScenes.ts";

export function ScriptInspector() {
  const { row } = useStudio();
  if (!row) return null;
  const scenes = scriptScenes(row);
  return (
    <>
      <h4>
        {row.kind} · {row.id}
      </h4>
      <h2>{row.label}</h2>
      <PropertyRow label="Stored commands">{row.count}</PropertyRow>
      <h4>Scenes · {scenes.length}</h4>
      {scenes.map((scene) => (
        <AssetLink key={scene} id={"scene:" + scene} />
      ))}
      {scenes.length === 0 && (
        <p>
          {row.kind === "behavior"
            ? "Actors share this table across scenes."
            : "No scene lists this script."}
        </p>
      )}
    </>
  );
}
