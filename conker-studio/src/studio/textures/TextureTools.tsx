import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRef, useState } from "react";
import { isFocusLost } from "../../components/useRestoredFocus.ts";
import { pixels, replacement, flip } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { layer } from "./textureLayer.ts";

export function TextureTools() {
  const c = useStudio(),
    r = c.cat.get(c.tab.id),
    t = c.tab,
    upload = useRef<HTMLInputElement>(null),
    importTools = useRef<HTMLDivElement>(null);
  const [orientation, setOrientation] = useState("preview"),
    [hash, setHash] = useState(r.hd || r.hashes[0]),
    [out, setOut] = useState("Original"),
    [pack, setPack] = useState(false);
  const edges = c.cat.refs(r.id),
    consumers = edges.incoming.filter((e) => e.part != null),
    override = c.edited[r.id];
  const original = useResource(
    async () => pixels(await readViewerBytes(r.image)).alpha,
    [r],
  );
  const layers = [
    "Original",
    ...(r.hd ? ["HD"] : []),
    ...(c.project && r.hashes.length ? ["Project"] : []),
  ];
  async function importFile(file: File) {
    if (!file) return;
    if (file.size > 24 * 1024 * 1024) throw Error("Choose a PNG up to 24 MiB");
    const temp = await replacement(
      r,
      new Uint8Array(await file.arrayBuffer()),
      orientation,
      hash,
    );
    if (c.tab === t && r === c.row)
      c.set({
        temp,
        layer: "Compare",
        compare: [override ? "Project" : "Original", "Temporary"],
      });
  }
  async function stage() {
    const temp = t.temp;
    if (
      temp &&
      (await c.edit("Textures · " + r.label, [
        { target: r.id, value: temp },
      ])) &&
      t.temp === temp
    ) {
      c.set({ temp: null, layer: "Project", compare: null }, t);
      focusImport();
    }
  }
  // The preview's own buttons disappear with it.
  function focusImport() {
    requestAnimationFrame(() => {
      if (isFocusLost()) {
        importTools.current
          ?.querySelector<HTMLButtonElement>("button:enabled")
          ?.focus();
      }
    });
  }
  function chooseKey(next: string) {
    setHash(next);
    if (t.temp) c.set({ temp: { ...t.temp, hash: next } });
  }
  async function save() {
    const { source, data } = await layer(c, r, out);
    await window.nativeViewer.saveExport(
      (r.hashes.length ? "texture-" + r.native : r.image.slice(0, -4)) +
        "-" +
        out +
        (source !== out ? "-from-" + source : "") +
        "-" +
        (pack ? "pack" : "preview") +
        ".png",
      pack ? flip(data) : data,
    );
  }
  return (
    <>
      <h4>{r.category}</h4>
      <h2>{r.label}</h2>
      <PropertyRow label="Format">
        {r.format} · {r.w} × {r.h}
      </PropertyRow>
      {r.hashes.length > 0 ? (
        <>
          <PropertyRow label="HD pack">
            {r.hd ? "Matched" : "Original fallback"}
          </PropertyRow>
          {c.cat.layers.missing.length > 0 && (
            <p className="warning-message">
              Missing pack · showing available fallback
            </p>
          )}
          {r.candidates?.map((p, i) => (
            <PropertyRow label={i ? "Shadowed" : "Winner"} key={p.id}>
              {p.name} · {p.hash}
            </PropertyRow>
          ))}
          <label>
            RT64 v5 key
            <select value={hash} onChange={(e) => chooseKey(e.target.value)}>
              {r.hashes.map((h) => (
                <option key={h}>{h}</option>
              ))}
            </select>
          </label>
          {r.hashes.length > 1 && (
            <p>
              Multiple verified keys. Select the intended replacement target.
            </p>
          )}
        </>
      ) : (
        <>
          <PropertyRow label="Family">{r.family}</PropertyRow>
          <PropertyRow label="Storage">
            {r.bottom ? "Bottom left" : "Top left"}
          </PropertyRow>
          <p>
            Source preview only. This plane has no verified RT64 replacement
            key.{" "}
            {r.family === "font" &&
              "The source glyph has no verified link to a pack texture or atlas region."}
          </p>
          {r.frames && (
            <p>
              The frame order is stored. Playback speed is illustrative. Listing
              a sprite does not establish its use in a draw.
            </p>
          )}
        </>
      )}
      {r.hashes.length > 0 && (
        <>
          <h4>Replacement</h4>
          <PropertyRow label="Override">
            {override
              ? override.width +
                " × " +
                override.height +
                " · " +
                (c.session?.saved.edits[r.id]?.sha256 === override.sha256
                  ? "Saved"
                  : "Pending")
              : "No override"}
          </PropertyRow>
          <label>
            PNG input
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value)}
            >
              <option value="preview">Preview · upright</option>
              <option value="pack">RT64 pack · flip vertically</option>
            </select>
          </label>
          <input
            type="file"
            hidden
            accept="image/png"
            ref={upload}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file)
                c.run(() => c.attempt("import", () => importFile(file)));
              e.target.value = "";
            }}
          />
          <div className="control-row" ref={importTools}>
            <Button
              primary={!t.temp}
              icon="FileImage"
              disabled={!hash}
              onClick={() => upload.current?.click()}
            >
              Import PNG…
            </Button>
            <Button
              disabled={c.readOnly || c.busy}
              onClick={async () => {
                if (await c.projects.ensureWritableProject()) c.open("batch");
              }}
            >
              Batch import…
            </Button>
          </div>
          {!hash && <p>No verified RT64 hash</p>}
          {t.temp && (
            <>
              <PropertyRow label="Temporary">
                {t.temp.width} × {t.temp.height} · {t.temp.hash}
              </PropertyRow>
              {original.value !== undefined &&
                original.value !== t.temp.alpha && (
                  <p className="warning-message">
                    Transparency changes · {t.temp.alpha ? "adds" : "removes"}{" "}
                    alpha
                  </p>
                )}
              <Button primary disabled={c.busy || c.readOnly} onClick={stage}>
                Stage preview
              </Button>
              <Button
                onClick={() => {
                  c.set({ temp: null, layer: "Compare", compare: null });
                  focusImport();
                }}
              >
                Discard preview
              </Button>
            </>
          )}
          {override && (
            <Button
              onClick={() =>
                c.edit("Textures · Remove " + r.native, [
                  { target: r.id, value: null },
                ])
              }
            >
              Remove override
            </Button>
          )}
          <p>
            Temporary previews stay in this tab. The ROM and source pack stay
            read-only.
          </p>
        </>
      )}
      <div className="control-row">
        <select
          aria-label="Export layer"
          value={out}
          onChange={(e) => setOut(e.target.value)}
        >
          {layers.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <Checkbox checked={pack} onChange={setPack}>
          {" "}
          Flip for pack
        </Checkbox>
      </div>
      <Button icon="Download" onClick={save} disabled={!layers.includes(out)}>
        Export PNG…
      </Button>
      {edges.outgoing.length > 0 && (
        <>
          <h4>Linked images</h4>
          {edges.outgoing.map((e) => (
            <AssetLink key={e.to} id={e.to} />
          ))}
        </>
      )}
      {r.hashes.length > 0 && (
        <>
          <h4>Known consumers · {consumers.length}</h4>
          <ExpandableList
            rows={consumers}
            empty="No model material indexed. Coverage is partial."
            render={(edge) => {
              const instances = c.cat
                .refs(edge.from)
                .incoming.filter(
                  (e) =>
                    c.cat.records.get(e.from)?.space === 3 &&
                    c.cat.records.get(e.from)?.position,
                );
              return (
                <div key={edge.from + edge.part}>
                  <AssetLink id={edge.from} part={edge.part}>
                    {c.cat.get(edge.from).label} · {edge.role}
                  </AssetLink>
                  {instances.length ? (
                    <details>
                      <summary>{instances.length} placements</summary>
                      <ExpandableList
                        rows={instances}
                        render={(e, i) => (
                          <AssetLink key={i} id={e.from}>
                            {e.from}
                          </AssetLink>
                        )}
                      />
                    </details>
                  ) : (
                    <Button
                      icon="Map"
                      onClick={() =>
                        c.navigation.previewModel(c.cat.get(edge.from).key)
                      }
                    >
                      Preview in Scenes
                    </Button>
                  )}
                </div>
              );
            }}
          />
        </>
      )}
    </>
  );
}
