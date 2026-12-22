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
    .map((part, i) =>
      part.vertices.some((vertex) => vertex[8] === joint) ? i : null,
    )
    .filter((i) => i !== null);
  return (
    <>
      <label>
        Joint
        <select
          aria-label="Joint"
          value={joint}
          onChange={(event) => select(+event.target.value)}
        >
          {mesh.joints.map(([parent], i) => (
            <option value={i} key={i}>
              Joint {i} · {parent === -1 ? "Root" : "Parent " + parent}
            </option>
          ))}
        </select>
      </label>
      <PropertyRow label="Local translation">
        {bone[1].map((value) => value.toFixed(3)).join(", ")}
      </PropertyRow>
      <PropertyRow label="Bind position">
        {bone[2].map((value) => value.toFixed(3)).join(", ")}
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
  const studio = useStudio(),
    asset = studio.catalog.get(studio.tab.id);
  const [mode, set] = useState(studio.tab.meshTemp ? "GLB" : "Parts"),
    [part, choose] = useState(Math.max(0, studio.tab.part || 0));
  const { value: mesh, error } = useResource(
    () => modelViewer().mesh(asset.key),
    [asset.key],
  );
  if (!mesh) return <p>{error || "Opening mesh…"}</p>;
  const meshPart = mesh.parts[part];
  const routes = studio.catalog
    .refs(asset.id)
    .outgoing.filter((edge) => edge.role === "Animation")
    .map((edge) => studio.catalog.get(edge.to));
  const attached = routes.flatMap((row) =>
    row.events.flatMap((event) =>
      (event.attachments || []).map((item) => ({ row, event, item })),
    ),
  );
  return (
    <>
      <h3>
        {asset.label} · {asset.key}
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
            onChange={(event) => choose(+event.target.value)}
          >
            {mesh.parts.map((part, i) => (
              <option key={i} value={i}>
                {partLabel(part, i)}
              </option>
            ))}
          </select>
          <PropertyRow label="Geometry">
            {meshPart.vertices.length} vertices · {meshPart.indices.length / 3}{" "}
            triangles
          </PropertyRow>
          <MeshUvMap part={meshPart} />
          <small>
            UV coordinates · outlined unit tile on the original texture.
            Outlying UVs use material wrapping.
          </small>
          <PropertyRow label="Bound joints">
            {mesh.joints.length
              ? [...new Set(meshPart.vertices.map((vertex) => vertex[8]))].join(
                  ", ",
                )
              : "Static"}
          </PropertyRow>
          <Button onClick={() => studio.navigate({ id: asset.id, part })}>
            Isolate part
          </Button>
          {meshPart.image && (
            <Button
              onClick={async () => {
                await studio.navigate({ id: asset.id, part, history: false });
                await studio.go(textureId(meshPart.image));
              }}
            >
              Open texture {meshPart.texture}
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
            render={({ row, event, item }, i) => (
              <div key={i} className="record-card">
                <AssetLink id={row.id} time={event.time}>
                  Logical {row.logical} · {event.meaning} at {event.time}
                </AssetLink>
                <PropertyRow label={"Action " + event.arg}>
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
