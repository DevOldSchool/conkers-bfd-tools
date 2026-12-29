import { pickupRadius } from "./collision.ts";
import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { triggerKindName } from "./triggerKinds.ts";
import { triggerShape, volumeBounds } from "./volumes.ts";
import { CharacterDetails } from "./CharacterDetails.tsx";
import { NodeDetails } from "./NodeDetails.tsx";
import { DraftTools } from "./DraftTools.tsx";
import { SelectionTools } from "./SelectionTools.tsx";
import { transformChanges } from "./sceneEdit.ts";
import { selection, locked } from "./placements.ts";
import { offAtStart } from "./sceneRecords.ts";
import { sceneFields, transformProblem } from "../project.ts";

export function SceneInspector() {
  const studio = useStudio(),
    tab = studio.tab,
    row = studio.catalog.get(studio.tab.id),
    edits = studio.edited[row.id] || {},
    fields = sceneFields(row),
    enabled =
      tab.edit && !tab.original && !locked(tab, tab.id) && !studio.readOnly;
  const snapped = (key: string, value: number) =>
    key !== "scale" && tab.snap
      ? Math.round(value / tab.snap) * tab.snap
      : value;
  function apply(
    key: "position" | "rotation" | "scale" | "dimensions",
    axis: number,
    x: number,
  ) {
    const next = (edits[key] || row[key]).slice();
    next[axis] = snapped(key, x);
    const changes = transformChanges(studio, tab, key, next, axis);
    if (changes.length)
      return studio.edit(
        `Scenes · ${key} · ${changes.length} ${changes.length === 1 ? "record" : "records"}`,
        changes,
      );
  }
  if (tab.previewModel)
    return (
      <>
        <h4>Scene preview</h4>
        <h2>{studio.catalog.get("model:" + tab.previewModel).label}</h2>
        <p>
          Temporary bind pose. This view is independent of the placement list.
        </p>
        <AssetLink id={"model:" + tab.previewModel}>
          Inspect in Models
        </AssetLink>
      </>
    );
  const viewOnly = !!row.spawn || !!row.node;
  const bounds = volumeBounds({ ...row, ...(tab.original ? {} : edits) });
  return (
    <>
      <h4>
        {row.kind} · {row.id}
      </h4>
      <h2>{row.label}</h2>
      <PropertyRow label="Mode">
        {viewOnly ? "View only" : enabled ? "Edit" : "Inspect · Locked"}
      </PropertyRow>
      {row.drawEnabled === false && (
        <p>
          Hidden by the original draw flags. Shown as a wireframe when selected
          or when Hidden placements is enabled.
        </p>
      )}
      {row.drawEnabled && offAtStart(row) && (
        <p>
          Not drawn when the scene starts. The game has to change its state
          first.
        </p>
      )}
      {pickupRadius(row) !== null && (
        <>
          <PropertyRow label="Pickup cylinder">
            Radius {pickupRadius(row)} · Y ±{pickupRadius(row)}
          </PropertyRow>
          <p>
            Requires horizontal distance below the radius and vertical overlap
            with the actor.{" "}
            {pickupRadius(row) === 80
              ? "The center bobs 0–20 units above this position during play."
              : "Player scale and a 1.4× modifier can change this range."}{" "}
            Gameplay conditions still apply.
          </p>
        </>
      )}
      {row.kind === "sphere" && (
        <p>
          A character within this radius can turn its head towards a point 50
          units above the centre. The nearest one ahead wins.
        </p>
      )}
      {row.collisionIncluded !== undefined && (
        <PropertyRow label="Collision input">
          {row.collisionIncluded ? "Included" : "Excluded"}
        </PropertyRow>
      )}
      {!viewOnly && <SelectionTools />}
      {row.node && <NodeDetails key={row.id} row={row} />}
      {row.spawn && <CharacterDetails row={row} />}
      {row.kind === "draft" && <DraftTools row={row} enabled={!!enabled} />}
      {row.bank && (
        <PropertyRow label="Source">
          Bank {row.bank.toString(16).toUpperCase()} · +{row.offset}
        </PropertyRow>
      )}
      {row.model && (
        <AssetLink id={"model:" + row.model}>Model · {row.model}</AssetLink>
      )}
      {enabled && fields.length > 0 && (
        <label>
          Grid / angle snap
          <input
            aria-label="Snap"
            type="number"
            min={0}
            max={1000}
            value={tab.snap || 0}
            onChange={(event) =>
              studio.set({
                snap: Math.min(
                  1000,
                  Math.max(0, Math.round(+event.target.value)),
                ),
              })
            }
          />
        </label>
      )}
      {(["position", "rotation", "scale", "dimensions", "angles"] as const)
        .filter((field) => row[field])
        .map((key) => (
          <div key={key}>
            <h4>
              {key} {key === "rotation" || key === "angles" ? "· degrees" : ""}
            </h4>
            {selection(tab).length > 1 && !viewOnly && (
              <small>
                {
                  selection(tab).filter(
                    (id) =>
                      !locked(tab, id) &&
                      key !== "angles" &&
                      sceneFields(studio.catalog.get(id)).includes(key),
                  ).length
                }{" "}
                compatible ·{" "}
                {selection(tab).some(
                  (id) =>
                    JSON.stringify(
                      (key !== "angles" && studio.edited[id]?.[key]) ||
                        studio.catalog.get(id)[key],
                    ) !==
                    JSON.stringify(
                      (key !== "angles" ? edits[key] : undefined) || row[key],
                    ),
                )
                  ? "Mixed values"
                  : "Shared value"}
              </small>
            )}
            {(tab.original
              ? row[key]
              : (key !== "angles" ? edits[key] : undefined) || row[key]
            ).map((current, axis) => {
              const label =
                key === "dimensions"
                  ? triggerShape(row).dimensions[axis]
                  : key[0].toUpperCase() + key.slice(1) + " " + "XYZ"[axis];
              return (
                <div className="property-row" key={label}>
                  <span>
                    {label}
                    {(key !== "angles" ? edits[key] : undefined) &&
                    current !== row[key][axis]
                      ? " · " + row[key][axis] + " →"
                      : ""}
                  </span>
                  {enabled && key !== "angles" && fields.includes(key) ? (
                    <NumberField
                      key={row.id}
                      label={label}
                      step={key === "scale" ? 0.1 : tab.snap || 1}
                      value={current}
                      problem={(value) =>
                        transformProblem(key, snapped(key, value))
                      }
                      onCommit={(value) => apply(key, axis, value)}
                    />
                  ) : (
                    <b title={String(current)}>{Number(current.toFixed(4))}</b>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      {row.kind === "trigger" && (
        <PropertyRow label="Kind">{triggerKindName(row.type)}</PropertyRow>
      )}
      {(
        [
          "radius",
          "activation",
          "shape",
          "flags",
          "disabled",
          "initialState",
          "heading",
          "selector",
          "handler",
        ] as const
      )
        .filter((field) => row[field] != null)
        .map((field) => (
          <PropertyRow key={field} label={field}>
            {String(row[field])}
          </PropertyRow>
        ))}
      {bounds && (
        <>
          <h4>Preview bounds</h4>
          <PropertyRow label="Minimum">
            {bounds.min
              .map((coordinate) => Number(coordinate.toFixed(2)))
              .join(", ")}
          </PropertyRow>
          <PropertyRow label="Maximum">
            {bounds.max
              .map((coordinate) => Number(coordinate.toFixed(2)))
              .join(", ")}
          </PropertyRow>
          <small>{bounds.basis}</small>
        </>
      )}
      {row.kind === "group" && (
        <p>
          Raw member type / index ·{" "}
          {row.members
            .map((member) =>
              Array.isArray(member) ? member.join("/") : member.id,
            )
            .join(", ")}
        </p>
      )}
      {row.kind === "trigger" && (
        <p>
          {triggerShape(row).name}. The wireframe matches the game&apos;s test
          of a character&apos;s position. Some checks widen it by the
          character&apos;s radius.
          {row.shape === 3 &&
            " Fires when a character crosses from the local −Z side."}
          {offAtStart(row) &&
            " Off when the scene starts, until the game enables it."}
        </p>
      )}
      {row.kind === "scene" && (
        <p>
          Select an object from the list or click the viewport. Hold the right
          mouse button to look around while moving. Scroll while holding it to
          adjust speed. Click the speed multiplier to reset. Left-drag to orbit,
          middle-drag or Option-drag to pan, scroll to zoom and press F to
          frame. Use WASD to move, Q to descend and E to climb. Hold Shift to
          move faster.
        </p>
      )}
      <p>
        Unknown fields stay locked. Project edits leave native bytes intact.
      </p>
      {studio.edited[row.id] && (
        <Button onClick={() => studio.open("changes")}>Compare original</Button>
      )}
    </>
  );
}
