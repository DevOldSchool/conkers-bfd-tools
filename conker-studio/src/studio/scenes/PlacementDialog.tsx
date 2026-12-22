import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useState } from "react";
import { transformMember, validateDraft } from "./placements.ts";

export function PlacementDialog() {
  const studio = useStudio(),
    currentTab = studio.tab,
    { target, value, expected, tab } = studio.place;
  const [draft, update] = useState(value);
  let error = "";
  try {
    validateDraft(studio.catalog, target, draft);
  } catch (thrown) {
    error = thrown instanceof Error ? thrown.message : String(thrown);
  }
  const snap = currentTab.snap || 1;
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
      {(["position", "rotation"] as const).map((field) => (
        <div key={field}>
          <h4>Parent {field} · World</h4>
          {draft[field].map((value, axis) => (
            <label key={axis}>
              {"XYZ"[axis]}
              <input
                aria-label={"Parent " + field + " " + "XYZ"[axis]}
                type="number"
                step={snap}
                defaultValue={value}
                onChange={(event) => {
                  const next = draft[field].slice();
                  next[axis] =
                    Math.round(event.target.valueAsNumber / snap) * snap;
                  update({ ...draft, [field]: next });
                }}
              />
            </label>
          ))}
          <small>Snapped · {draft[field].join(" / ")}</small>
        </div>
      ))}
      {draft.members.map((member) => {
        const world = transformMember(draft, member);
        return (
          <div key={member.id} className="record-card">
            <strong>{member.model}</strong>
            <small>{member.id}</small>
            <PropertyRow label="Local position">
              {member.position.join(", ")}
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
        disabled={
          !!error ||
          studio.busy ||
          !currentTab.edit ||
          tab !== currentTab ||
          studio.readOnly
        }
        onClick={async () => {
          if (
            await studio.edit(
              "Place " + draft.members.length + " models",
              [{ target, value: draft }],
              expected,
            )
          ) {
            await studio.navigate({ id: target, tab: currentTab });
            studio.set({ inspector: "Properties", selection: [] }, currentTab);
          }
        }}
      >
        Place group
      </Button>
    </>
  );
}
