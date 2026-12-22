import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { StudioController } from "../controller/StudioController.ts";
import type { Tab, Asset } from "../types.ts";
import { sceneFields } from "../project.ts";
import { previewPlacement, selection, locked } from "./placements.ts";
import { requireThat } from "../catalog.ts";

export function transformChanges(
  c: StudioController,
  t: Tab,
  key: "position" | "rotation" | "scale" | "dimensions",
  next: number[],
  axis: number | null = null,
) {
  const ids = selection(t);
  const changes = [];
  for (const id of ids) {
    const r = c.cat.records.get(id);
    if (!r || locked(t, id) || !sceneFields(r).includes(key)) continue;
    const edits = c.edited[id] || {},
      vector = edits[key] || r[key];
    const after = next.map((n, i) =>
      axis === null || i === axis ? n : vector[i],
    );
    if (after.every((n, i) => n === vector[i])) continue;
    const value = { ...edits, [key]: after };
    if (r.kind !== "draft" && after.every((n, i) => n === r[key][i]))
      delete value[key];
    changes.push({
      target: r.id,
      value: Object.keys(value).length ? value : null,
    });
  }
  return changes;
}

export function sceneAction(c: StudioController, action: string) {
  const t = c.tab;
  const rows = selection(t).map((id) => c.cat.get(id));
  if (action === "copy" || action === "duplicate") {
    const filtered = rows.filter((r) => !locked(t, r.id));
    requireThat(
      filtered.length === rows.length,
      "Unlock selected records before copying",
    );
    if (action === "duplicate") return previewPlacement(c, rows, true);
    requireThat(
      rows.every((r) =>
        ["placement", "scenery", "draft", "initial"].includes(r.kind),
      ),
      "Only model placements can be copied",
    );
    c.clipboard = rows.map((r) => r.id);
    c.note("Copied " + rows.length + " placement(s)");
    return;
  }
  if (action === "paste") {
    requireThat(c.clipboard?.length, "Copy a supported placement first");
    return previewPlacement(
      c,
      c.clipboard.map((id) => c.cat.get(id)),
    );
  }
  if (action === "place") {
    requireThat(
      t.edit && !locked(t, t.id),
      "Enter Edit and unlock the target first",
    );
    c.open("placeAsset");
  }
}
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
                  <input
                    type="number"
                    disabled={!enabled}
                    step={key === "scale" ? 0.1 : 1}
                    key={c.revision}
                    defaultValue={n}
                    onBlur={(e) => {
                      const field = e.target,
                        val = field.valueAsNumber;
                      if (n !== val)
                        c.run(async () => {
                          try {
                            await editMember(i, key, j, val);
                          } finally {
                            field.value = String(n);
                          }
                        });
                    }}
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
export function SelectionTools() {
  const c = useStudio(),
    t = c.tab;
  const list = selection(t),
    frozen = locked(t, t.id);
  return (
    <>
      <div className="control-row">
        {t.edit && (
          <Button
            icon="Lock"
            onClick={() =>
              c.set({
                locks: frozen
                  ? t.locks?.filter((k) => k !== t.id)
                  : [...(t.locks || []), t.id],
              })
            }
          >
            {frozen ? "Unlock" : "Lock"}
          </Button>
        )}
        {list.length > 1 && (
          <Button onClick={() => c.set({ selection: [] })}>
            Clear selection · {list.length}
          </Button>
        )}
      </div>
      {list.length > 1 && (
        <p>
          Only compatible unlocked records receive the edited field. Use
          Shift-click to adjust the selection.
        </p>
      )}
      {t.edit && (
        <div className="control-row">
          {["Copy", "Paste", "Duplicate", "Place"].map((a) => (
            <Button
              key={a}
              disabled={
                c.readOnly || frozen || (a === "Paste" && !c.clipboard?.length)
              }
              onClick={() => sceneAction(c, a.toLowerCase())}
            >
              {a}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
