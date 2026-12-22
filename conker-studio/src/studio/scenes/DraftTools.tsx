import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { transformProblem } from "../project.ts";

export function DraftTools({ row, enabled }: { row: Asset; enabled: boolean }) {
  const studio = useStudio();
  function editMember(
    index: number,
    key: "position" | "rotation" | "scale",
    axis: number,
    value: number,
  ) {
    const draft = structuredClone(studio.edited[row.id]);
    if (!draft.members) throw Error("Missing draft members");
    draft.members[index][key][axis] = value;
    return studio.edit("Change member " + (index + 1) + " " + key, [
      { target: row.id, value: draft },
    ]);
  }
  return (
    <>
      <h4>Project group · {row.members.length} / 8</h4>
      <p>
        Preview only. Parent transforms use world space. Member transforms use
        local space.
      </p>
      {row.members.map((member, i) => (
        <details key={member.id}>
          <summary>
            Member {i + 1} · {member.model}
          </summary>
          <small>{member.id}</small>
          <AssetLink id={"model:" + member.model} />
          {(["position", "rotation", "scale"] as const).map((key) => (
            <div key={key}>
              <PropertyRow label={"World " + key}>
                {row.world[i][key].join(", ")}
              </PropertyRow>
              {member[key].map((current, axis) => (
                <label key={axis}>
                  Local {key} {"XYZ"[axis]}
                  <NumberField
                    label={`Local ${key} ${"XYZ"[axis]}`}
                    disabled={!enabled}
                    step={key === "scale" ? 0.1 : 1}
                    value={current}
                    problem={(value) => transformProblem(key, value)}
                    onCommit={(value) =>
                      value === current
                        ? undefined
                        : editMember(i, key, axis, value)
                    }
                  />
                </label>
              ))}
            </div>
          ))}
        </details>
      ))}
      {enabled && (
        <Button
          onClick={() =>
            studio.edit("Remove draft", [{ target: row.id, value: null }])
          }
        >
          Remove draft
        </Button>
      )}
    </>
  );
}
