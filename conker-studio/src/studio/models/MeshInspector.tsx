import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import type { Mesh, Part } from "../types.ts";
import { useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { textureId } from "../catalog.ts";
import { MeshImport } from "./MeshImport.tsx";
import { MeshUvMap } from "./MeshUvMap.tsx";

// A negative texture number marks a part colored by its vertices.
const partLabel = (part: Part, index: number) =>
  `Part ${index + 1} · ${part.texture >= 0 ? "Texture " + part.texture : "Vertex colors"}`;

function Rig({ mesh }: { mesh: Mesh }) {
  const [joint, select] = useState(0);
  const bone = mesh.joints[joint];
  if (!bone) return <p>Static geometry. This model has no joint hierarchy.</p>;
  const related = mesh.parts
    .map((p, i) => (p.vertices.some((v) => v[8] === joint) ? i : null))
    .filter((i) => i !== null);
  return (
    <>
      <label>
        Joint
        <select
          aria-label="Joint"
          value={joint}
          onChange={(e) => select(+e.target.value)}
        >
          {mesh.joints.map(([parent], i) => (
            <option value={i} key={i}>
              Joint {i} · {parent === -1 ? "Root" : "Parent " + parent}
            </option>
          ))}
        </select>
      </label>
      <PropertyRow label="Local translation">
        {bone[1].map((n) => n.toFixed(3)).join(", ")}
      </PropertyRow>
      <PropertyRow label="Bind position">
        {bone[2].map((n) => n.toFixed(3)).join(", ")}
      </PropertyRow>
      <div className="control-row">
        {bone[0] >= 0 && (
          <Button onClick={() => select(bone[0])}>Parent {bone[0]}</Button>
        )}
        {mesh.joints.map(
          ([parent], i) =>
            parent === joint && (
              <Button key={i} onClick={() => select(i)}>
                Child {i}
              </Button>
            ),
        )}
      </div>
      <h4>Bound geometry</h4>
      <ExpandableList
        rows={related}
        render={(i) => (
          <AssetLink key={i} id={"model:" + mesh.id} part={i}>
            {partLabel(mesh.parts[i], i)}
          </AssetLink>
        )}
      />
    </>
  );
}

export function MeshInspector() {
  const c = useStudio(),
    r = c.cat.get(c.tab.id);
  const [mode, set] = useState(c.tab.meshTemp ? "GLB" : "Parts"),
    [part, choose] = useState(Math.max(0, c.tab.part || 0));
  const { value: mesh, error } = useResource(
    () => modelViewer().mesh(r.key),
    [r.key],
  );
  if (!mesh) return <p>{error || "Opening mesh…"}</p>;
  const p = mesh.parts[part];
  const routes = c.cat
    .refs(r.id)
    .outgoing.filter((e) => e.role === "Animation")
    .map((e) => c.cat.get(e.to));
  const attached = routes.flatMap((row) =>
    row.events.flatMap((e) =>
      (e.attachments || []).map((item) => ({ row, e, item })),
    ),
  );
  return (
    <>
      <h3>
        {r.label} · {r.key}
      </h3>
      <SegmentedControl
        values={["Parts", "Rig", "Attachments", "GLB"]}
        value={mode}
        onChange={set}
      />
      {mode === "Parts" ? (
        <>
          <select
            aria-label="Mesh part"
            value={part}
            onChange={(e) => choose(+e.target.value)}
          >
            {mesh.parts.map((x, i) => (
              <option key={i} value={i}>
                {partLabel(x, i)}
              </option>
            ))}
          </select>
          <PropertyRow label="Geometry">
            {p.vertices.length} vertices · {p.indices.length / 3} triangles
          </PropertyRow>
          <MeshUvMap part={p} />
          <small>
            UV coordinates · outlined unit tile on the original texture.
            Outlying UVs use material wrapping.
          </small>
          <PropertyRow label="Bound joints">
            {mesh.joints.length
              ? [...new Set(p.vertices.map((v) => v[8]))].join(", ")
              : "Static"}
          </PropertyRow>
          <Button onClick={() => c.navigate({ id: r.id, part })}>
            Isolate part
          </Button>
          {p.image && (
            <Button
              onClick={async () => {
                await c.navigate({ id: r.id, part, history: false });
                await c.go(textureId(p.image));
              }}
            >
              Open texture {p.texture}
            </Button>
          )}
        </>
      ) : mode === "Rig" ? (
        <Rig mesh={mesh} />
      ) : mode === "Attachments" ? (
        <>
          <p>
            Motion actions select bank 09 props or change the parent. The
            updater determines the final runtime attachment.
          </p>
          <ExpandableList
            rows={attached}
            empty="No timed attachments indexed."
            render={({ row, e, item }, i) => (
              <div key={i} className="record-card">
                <AssetLink id={row.id} time={e.time}>
                  Logical {row.logical} · {e.meaning} at {e.time}
                </AssetLink>
                <PropertyRow label={"Action " + e.arg}>
                  Kind {item.kind} · Updater {item.updater}
                </PropertyRow>
                {item.prop && <AssetLink id={item.prop} />}
              </div>
            )}
          />
        </>
      ) : (
        <MeshImport mesh={mesh} />
      )}
    </>
  );
}
