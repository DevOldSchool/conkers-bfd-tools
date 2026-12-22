import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import type { Mesh, Part } from "../types.ts";
import { useEffect, useRef, useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { textureId } from "../catalog.ts";
import { compareGlb } from "./mesh.ts";

// A negative texture number marks a part colored by its vertices.
const partLabel = (part: Part, index: number) =>
  `Part ${index + 1} · ${part.texture >= 0 ? "Texture " + part.texture : "Vertex colors"}`;

function UV({ part }: { part: Part }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    let closed = false;
    async function draw() {
      const pic = part.image ? await modelViewer().texture(part.image) : null;
      if (closed) return;
      const UV = part.vertices.map((v) => v.slice(3, 5));
      let x = 0,
        y = 0,
        u = 1,
        v = 1;
      for (const [a, b] of UV) {
        x = Math.min(x, a);
        y = Math.min(y, b);
        u = Math.max(u, a);
        v = Math.max(v, b);
      }
      const w = pic?.w || 128,
        h = pic?.h || 128;
      const scale = Math.min(
        (canvas.width - 42) / ((u - x) * w),
        (canvas.height - 42) / ((v - y) * h),
      );
      const dx = w * scale,
        dy = h * scale,
        ox = (canvas.width - (u + x) * dx) / 2,
        oy = (canvas.height - (v + y) * dy) / 2;
      ctx.fillStyle = "#161920";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (pic) {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d")!.putImageData(
          new ImageData(new Uint8ClampedArray(pic.data), w, h),
          0,
          0,
        );
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(c, ox, oy, dx, dy);
      }
      ctx.strokeStyle = "#94a3ba";
      ctx.strokeRect(ox, oy, dx, dy);
      ctx.beginPath();
      for (let i = 0; i < part.indices.length; i++) {
        const [u, v] = UV[part.indices[i]];
        if (i % 3 === 0) ctx.moveTo(ox + dx * u, oy + dy * v);
        else ctx.lineTo(ox + dx * u, oy + dy * v);
        if (i % 3 === 2) ctx.closePath();
      }
      ctx.strokeStyle = "#171820";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = "#ffad67";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    draw();
    return () => {
      closed = true;
    };
  }, [part]);
  return (
    <canvas
      className="mesh-uv-map"
      aria-label="UV layout"
      width={980}
      height={470}
      ref={ref}
    />
  );
}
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
function Import({ mesh }: { mesh: Mesh }) {
  const c = useStudio(),
    t = c.tab,
    input = useRef<HTMLInputElement>(null);
  const [result, set] = useState(t.meshTemp),
    [issue, report] = useState(""),
    [busy, loading] = useState(false);
  async function load(f: File) {
    if (!f) return;
    report("");
    loading(true);
    set(null);
    delete t.meshTemp;
    modelViewer().draw();
    try {
      if (f.size > 64 * 1024 * 1024) throw Error("Choose a GLB up to 64 MiB");
      const data = await compareGlb(
        mesh,
        new Uint8Array(await f.arrayBuffer()),
      );
      if (c.tab === t && c.row?.key === mesh.id) set(data);
    } catch (e) {
      report(e instanceof Error ? e.message : String(e));
    } finally {
      loading(false);
    }
  }
  return (
    <>
      <p>
        Check an embedded GLB against this model. Only compatible vertex
        positions can be staged. The original materials, attachments, animation
        curves and skeleton remain in use.
      </p>
      <input
        type="file"
        aria-label="Check GLB"
        accept=".glb"
        ref={input}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) c.run(() => load(file));
          e.target.value = "";
        }}
      />
      <Button primary disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Checking…" : "Choose GLB…"}
      </Button>
      {issue && (
        <p role="alert" className="warning-message">
          {issue}
        </p>
      )}
      {result && (
        <>
          <PropertyRow label="Topology">
            {result.parts} parts · {result.triangles} triangles
          </PropertyRow>
          <PropertyRow label="Joint hierarchy">
            {result.joints} joints · Bind transforms match
          </PropertyRow>
          <PropertyRow label="Clip identities">
            {result.clips} verified
          </PropertyRow>
          <PropertyRow label="Vertex positions">
            {result.changed ? "Changed · " + result.changed : "Unchanged"}
          </PropertyRow>
          {result.changed > 0 && (
            <>
              <Button
                onClick={() => {
                  t.meshTemp = result;
                  c.open(null);
                  modelViewer().draw();
                }}
              >
                Preview in Models
              </Button>
              <Button
                disabled={c.busy || c.readOnly}
                onClick={async () => {
                  if (
                    await c.edit("Mesh · " + mesh.id, [
                      { target: "model:" + mesh.id, value: result.value },
                    ])
                  ) {
                    delete t.meshTemp;
                    c.open(null);
                    modelViewer().draw();
                  }
                }}
              >
                Stage positions
              </Button>
            </>
          )}
        </>
      )}
      {t.meshTemp && (
        <Button
          onClick={() => {
            delete t.meshTemp;
            set(null);
            c.update();
            modelViewer().draw();
          }}
        >
          Discard preview
        </Button>
      )}
      {c.edited["model:" + mesh.id] && (
        <Button
          onClick={() =>
            c.edit("Remove mesh", [{ target: "model:" + mesh.id, value: null }])
          }
        >
          Remove project mesh
        </Button>
      )}
      <p>
        Preview and Project GLB export only. A native model replacement loader
        is unavailable.
      </p>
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
          <UV part={p} />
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
        <Import mesh={mesh} />
      )}
    </>
  );
}
