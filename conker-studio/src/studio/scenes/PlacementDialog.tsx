import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useState } from "react";
import { transformMember, validateDraft } from "./placements.ts";

export function PlacementDialog() {
  const c = useStudio(),
    t = c.tab,
    { target, value, expected, tab } = c.place;
  const [draft, update] = useState(value);
  let error = "";
  try {
    validateDraft(c.cat, target, draft);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const snap = t.snap || 1;
  return (
    <>
      <h4>
        Scene {draft.scene} · {draft.members.length} / 8 members
      </h4>
      <small>{target}</small>
      <p>
        Project draft only. Members use the existing meshes. Native callbacks,
        group slots and runtime behavior are not copied.
      </p>
      {(["position", "rotation"] as const).map((k) => (
        <div key={k}>
          <h4>Parent {k} · World</h4>
          {draft[k].map((v, i) => (
            <label key={i}>
              {"XYZ"[i]}
              <input
                aria-label={"Parent " + k + " " + "XYZ"[i]}
                type="number"
                step={snap}
                defaultValue={v}
                onChange={(e) => {
                  const next = draft[k].slice();
                  next[i] = Math.round(e.target.valueAsNumber / snap) * snap;
                  update({ ...draft, [k]: next });
                }}
              />
            </label>
          ))}
          <small>Snapped · {draft[k].join(" / ")}</small>
        </div>
      ))}
      {draft.members.map((m) => {
        const world = transformMember(draft, m);
        return (
          <div key={m.id} className="record-card">
            <strong>{m.model}</strong>
            <small>{m.id}</small>
            <PropertyRow label="Local position">
              {m.position.join(", ")}
            </PropertyRow>
            <PropertyRow label="World position">
              {world.position.join(", ")}
            </PropertyRow>
            <PropertyRow label="World rotation">
              {world.rotation.join(", ")}
            </PropertyRow>
          </div>
        );
      })}
      {error && <p className="warning-message">{error}</p>}
      <Button
        primary
        disabled={!!error || c.busy || !t.edit || tab !== t || c.readOnly}
        onClick={async () => {
          if (
            await c.edit(
              "Place " + draft.members.length + " models",
              [{ target, value: draft }],
              expected,
            )
          ) {
            await c.navigate({ id: target, tab: t });
            c.set({ inspector: "Properties", selection: [] }, t);
          }
        }}
      >
        Place group
      </Button>
    </>
  );
}
