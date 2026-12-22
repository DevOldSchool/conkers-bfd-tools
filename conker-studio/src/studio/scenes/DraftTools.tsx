import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { transformProblem } from "../project.ts";

export function DraftTools({ row, enabled }: { row: Asset; enabled: boolean }) {
  const c = useStudio();
  function editMember(
    index: number,
    key: "position" | "rotation" | "scale",
    axis: number,
    n: number,
  ) {
    const draft = structuredClone(c.edited[row.id]);
    if (!draft.members) throw Error("Missing draft members");
    draft.members[index][key][axis] = n;
    return c.edit("Change member " + (index + 1) + " " + key, [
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
      {row.members.map((m, i) => (
        <details key={m.id}>
          <summary>
            Member {i + 1} · {m.model}
          </summary>
          <small>{m.id}</small>
          <AssetLink id={"model:" + m.model} />
          {(["position", "rotation", "scale"] as const).map((key) => (
            <div key={key}>
              <PropertyRow label={"World " + key}>
                {row.world[i][key].join(", ")}
              </PropertyRow>
              {m[key].map((n, j) => (
                <label key={j}>
                  Local {key} {"XYZ"[j]}
                  <NumberField
                    label={`Local ${key} ${"XYZ"[j]}`}
                    disabled={!enabled}
                    step={key === "scale" ? 0.1 : 1}
                    value={n}
                    problem={(value) => transformProblem(key, value)}
                    onCommit={(value) =>
                      value === n ? undefined : editMember(i, key, j, value)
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
            c.edit("Remove draft", [{ target: row.id, value: null }])
          }
        >
          Remove draft
        </Button>
      )}
    </>
  );
}
