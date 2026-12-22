import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Mesh } from "../types.ts";
import { useRef, useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { compareGlb } from "./mesh.ts";

export function MeshImport({ mesh }: { mesh: Mesh }) {
  const studio = useStudio(),
    tab = studio.tab,
    input = useRef<HTMLInputElement>(null);
  const [result, set] = useState(tab.meshTemp),
    [issue, report] = useState(""),
    [busy, loading] = useState(false);
  async function load(file: File) {
    if (!file) return;
    report("");
    loading(true);
    set(null);
    delete tab.meshTemp;
    modelViewer().draw();
    try {
      if (file.size > 64 * 1024 * 1024)
        throw Error("Choose a GLB up to 64 MiB");
      const data = await compareGlb(
        mesh,
        new Uint8Array(await file.arrayBuffer()),
      );
      if (studio.tab === tab && studio.row?.key === mesh.id) set(data);
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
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
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) studio.run(() => load(file));
          event.target.value = "";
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
                  tab.meshTemp = result;
                  studio.open(null);
                  modelViewer().draw();
                }}
              >
                Preview in Models
              </Button>
              <Button
                disabled={studio.busy || studio.readOnly}
                onClick={async () => {
                  if (
                    await studio.edit("Mesh · " + mesh.id, [
                      { target: "model:" + mesh.id, value: result.value },
                    ])
                  ) {
                    delete tab.meshTemp;
                    studio.open(null);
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
      {tab.meshTemp && (
        <Button
          onClick={() => {
            delete tab.meshTemp;
            set(null);
            studio.update();
            modelViewer().draw();
          }}
        >
          Discard preview
        </Button>
      )}
      {studio.edited["model:" + mesh.id] && (
        <Button
          onClick={() =>
            studio.edit("Remove mesh", [
              { target: "model:" + mesh.id, value: null },
            ])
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
