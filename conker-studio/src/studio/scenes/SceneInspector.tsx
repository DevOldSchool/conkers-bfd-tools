import { pickupRadius } from "./collision.ts";
import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { volumeBounds } from "./volumes.ts";
import { DraftTools, SelectionTools, transformChanges } from "./scene-edit.tsx";
import { selection, locked } from "./placements.ts";
import { sceneFields } from "../project.ts";

export function SceneInspector() {
  const c = useStudio(),
    t = c.tab,
    r = c.cat.get(c.tab.id),
    edits = c.edited[r.id] || {},
    fields = sceneFields(r),
    enabled = t.edit && !t.original && !locked(t, t.id) && !c.readOnly;
  function apply(
    key: "position" | "rotation" | "scale" | "dimensions",
    i: number,
    x: number,
  ) {
    const next = (edits[key] || r[key]).slice();
    if (key !== "scale" && t.snap) x = Math.round(x / t.snap) * t.snap;
    next[i] = x;
    const changes = transformChanges(c, t, key, next, i);
    if (changes.length)
      return c.edit(
        "Scenes · " + key + " · " + changes.length + " records",
        changes,
      );
  }
  if (t.previewModel)
    return (
      <>
        <h4>Scene preview</h4>
        <h2>{c.cat.get("model:" + t.previewModel).label}</h2>
        <p>
          Temporary bind pose. This view is independent of the placement list.
        </p>
        <AssetLink id={"model:" + t.previewModel}>Inspect in Models</AssetLink>
      </>
    );
  const bounds = volumeBounds({ ...r, ...(t.original ? {} : edits) });
  return (
    <>
      <h4>
        {r.kind} · {r.id}
      </h4>
      <h2>{r.label}</h2>
      <PropertyRow label="Mode">
        {enabled ? "Edit" : "Inspect · Locked"}
      </PropertyRow>
      {r.drawEnabled === false && (
        <p>
          Hidden by the original draw flags. Shown as a wireframe when selected
          or when Hidden placements is enabled.
        </p>
      )}
      {pickupRadius(r) !== null && (
        <>
          <PropertyRow label="Pickup cylinder">
            Radius {pickupRadius(r)} · Y ±{pickupRadius(r)}
          </PropertyRow>
          <p>
            Requires horizontal distance below the radius and vertical overlap
            with the actor.{" "}
            {pickupRadius(r) === 80
              ? "The center bobs 0–20 units above this position during play."
              : "Player scale and a 1.4× modifier can change this range."}{" "}
            Gameplay conditions still apply.
          </p>
        </>
      )}
      {r.kind === "sphere" && (
        <p>
          Stored scene bound. Its radius does not establish a gameplay hit test.
        </p>
      )}
      {r.collisionIncluded !== undefined && (
        <PropertyRow label="Collision input">
          {r.collisionIncluded ? "Included" : "Excluded"}
        </PropertyRow>
      )}
      <SelectionTools />
      {r.kind === "draft" && <DraftTools row={r} enabled={!!enabled} />}
      {r.bank && (
        <PropertyRow label="Source">
          Bank {r.bank.toString(16).toUpperCase()} · +{r.offset}
        </PropertyRow>
      )}
      {r.model && (
        <AssetLink id={"model:" + r.model}>Model · {r.model}</AssetLink>
      )}
      {enabled && fields.length > 0 && (
        <label>
          Grid / angle snap
          <input
            aria-label="Snap"
            type="number"
            min={0}
            max={1000}
            value={t.snap || 0}
            onChange={(e) =>
              c.set({
                snap: Math.min(1000, Math.max(0, Math.round(+e.target.value))),
              })
            }
          />
        </label>
      )}
      {(["position", "rotation", "scale", "dimensions", "angles"] as const)
        .filter((k) => r[k])
        .map((key) => (
          <div key={key}>
            <h4>
              {key} {key === "rotation" || key === "angles" ? "· degrees" : ""}
            </h4>
            {selection(t).length > 1 && (
              <small>
                {
                  selection(t).filter(
                    (id) =>
                      !locked(t, id) &&
                      key !== "angles" &&
                      sceneFields(c.cat.get(id)).includes(key),
                  ).length
                }{" "}
                compatible ·{" "}
                {selection(t).some(
                  (id) =>
                    JSON.stringify(
                      (key !== "angles" && c.edited[id]?.[key]) ||
                        c.cat.get(id)[key],
                    ) !==
                    JSON.stringify(
                      (key !== "angles" ? edits[key] : undefined) || r[key],
                    ),
                )
                  ? "Mixed values"
                  : "Shared value"}
              </small>
            )}
            {(t.original
              ? r[key]
              : (key !== "angles" ? edits[key] : undefined) || r[key]
            ).map((n, i) => {
              const label =
                key === "dimensions"
                  ? ["Width", "Height", "Depth"][i]
                  : key[0].toUpperCase() + key.slice(1) + " " + "XYZ"[i];
              return (
                <div className="property-row" key={label}>
                  <span>
                    {label}
                    {(key !== "angles" ? edits[key] : undefined) &&
                    n !== r[key][i]
                      ? " · " + r[key][i] + " →"
                      : ""}
                  </span>
                  {enabled && key !== "angles" && fields.includes(key) ? (
                    <input
                      key={c.revision}
                      aria-label={label}
                      type="number"
                      step={key === "scale" ? 0.1 : t.snap || 1}
                      defaultValue={n}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const field = e.target,
                          x = field.valueAsNumber;
                        c.run(async () => {
                          try {
                            await apply(key, i, x);
                          } finally {
                            field.value = String(n);
                          }
                        });
                      }}
                    />
                  ) : (
                    <b title={String(n)}>{Number(n.toFixed(4))}</b>
                  )}
                </div>
              );
            })}
          </div>
        ))}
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
        .filter((k) => r[k] != null)
        .map((k) => (
          <PropertyRow key={k} label={k}>
            {String(r[k])}
          </PropertyRow>
        ))}
      {bounds && (
        <>
          <h4>Preview bounds</h4>
          <PropertyRow label="Minimum">
            {bounds.min.map((n) => Number(n.toFixed(2))).join(", ")}
          </PropertyRow>
          <PropertyRow label="Maximum">
            {bounds.max.map((n) => Number(n.toFixed(2))).join(", ")}
          </PropertyRow>
          <small>{bounds.basis}</small>
        </>
      )}
      {r.kind === "group" && (
        <p>
          Raw member type / index ·{" "}
          {r.members
            .map((v) => (Array.isArray(v) ? v.join("/") : v.id))
            .join(", ")}
        </p>
      )}
      {r.kind === "trigger" && (
        <p>
          Wireframe uses stored dimensions and angles. Shape semantics and
          collision response remain unverified.
        </p>
      )}
      {r.kind === "scene" && (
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
      {c.edited[r.id] && (
        <Button onClick={() => c.open("changes")}>Compare original</Button>
      )}
    </>
  );
}
