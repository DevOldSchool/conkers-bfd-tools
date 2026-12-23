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
import { TextureDraftTools } from "./TextureDraftTools.tsx";
import { TextureKeySelect } from "./TextureKeySelect.tsx";
import { defaultKeys, overrideKeys } from "./textureKeys.ts";
import { layer } from "./textureLayer.ts";

export function TextureTools() {
  const studio = useStudio(),
    row = studio.catalog.get(studio.tab.id),
    tab = studio.tab,
    upload = useRef<HTMLInputElement>(null),
    importTools = useRef<HTMLDivElement>(null);
  const [orientation, setOrientation] = useState("preview"),
    [hashes, setHashes] = useState(() =>
      row.hashes.length ? defaultKeys(row, studio.edited) : [],
    ),
    [out, setOut] = useState("Original"),
    [pack, setPack] = useState(false);
  const edges = studio.catalog.refs(row.id),
    consumers = edges.incoming.filter((edge) => edge.part != null),
    override = studio.edited[row.id],
    draft = studio.textureDrafts.active();
  const original = useResource(
    async () => pixels(await readViewerBytes(row.image)).alpha,
    [row],
  );
  const layers = [
    "Original",
    ...(row.hd ? ["HD"] : []),
    ...(studio.project && row.hashes.length ? ["Project"] : []),
  ];
  async function importFile(file: File) {
    if (!file) return;
    if (file.size > 24 * 1024 * 1024) throw Error("Choose a PNG up to 24 MiB");
    const temp = await replacement(
      row,
      new Uint8Array(await file.arrayBuffer()),
      orientation,
      hashes,
    );
    if (studio.tab === tab && row === studio.row)
      studio.set({
        temp,
        layer: "Compare",
        compare: [override ? "Project" : "Original", "Temporary"],
      });
  }
  async function stage() {
    const temp = tab.temp;
    if (
      temp &&
      (await studio.edit("Textures · " + row.label, [
        { target: row.id, value: temp },
      ])) &&
      tab.temp === temp
    ) {
      studio.set({ temp: null, layer: "Project", compare: null }, tab);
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
  function chooseKeys(keys: string[]) {
    setHashes(keys);
    if (!tab.temp) return;
    const { otherHashes: _, ...temp } = tab.temp;
    const [hash, ...otherHashes] = keys;
    studio.set({
      temp: { ...temp, hash, ...(otherHashes.length ? { otherHashes } : {}) },
    });
  }
  async function save() {
    const { source, data } = await layer(studio, row, out);
    await window.nativeViewer.saveExport(
      (row.hashes.length ? "texture-" + row.native : row.image.slice(0, -4)) +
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
      <h4>{row.category}</h4>
      <h2>{row.label}</h2>
      <PropertyRow label="Format">
        {row.format} · {row.w} × {row.h}
      </PropertyRow>
      {row.hashes.length > 0 ? (
        <>
          <PropertyRow label="HD pack">
            {row.hd ? "Matched" : "Original fallback"}
          </PropertyRow>
          {studio.catalog.layers.missing.length > 0 && (
            <p className="warning-message">
              Missing pack · showing available fallback
            </p>
          )}
          {row.candidates?.map((pack, i) => (
            <PropertyRow label={i ? "Shadowed" : "Winner"} key={pack.id}>
              {pack.name} · {pack.hash}
            </PropertyRow>
          ))}
          {!draft && (
            <TextureKeySelect row={row} value={hashes} onChange={chooseKeys} />
          )}
          {!draft && hashes.length < row.hashes.length && (
            <p>
              A replacement covers {hashes.length} of {row.hashes.length}{" "}
              verified keys. The original may still appear elsewhere.
            </p>
          )}
        </>
      ) : (
        <>
          <PropertyRow label="Family">{row.family}</PropertyRow>
          <PropertyRow label="Storage">
            {row.bottom ? "Bottom left" : "Top left"}
          </PropertyRow>
          <p>
            Source preview only. This plane has no verified RT64 replacement
            key.{" "}
            {row.family === "font" &&
              "The source glyph has no verified link to a pack texture or atlas region."}
          </p>
          {row.frames && (
            <p>
              The frame order is stored. Playback speed is illustrative. Listing
              a sprite does not establish its use in a draw.
            </p>
          )}
        </>
      )}
      {draft && <TextureDraftTools draft={draft} consumers={consumers} />}
      {!draft && row.hashes.length > 0 && (
        <>
          <h4>Replacement</h4>
          <PropertyRow label="Override">
            {override
              ? override.width +
                " × " +
                override.height +
                " · " +
                (studio.session?.saved.edits[row.id]?.sha256 === override.sha256
                  ? "Saved"
                  : "Pending")
              : "No override"}
          </PropertyRow>
          <label>
            PNG input
            <select
              value={orientation}
              onChange={(event) => setOrientation(event.target.value)}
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
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file)
                studio.run(() =>
                  studio.attempt("import", () => importFile(file)),
                );
              event.target.value = "";
            }}
          />
          <div className="control-row" ref={importTools}>
            <Button
              primary={!tab.temp && tab.layer !== "Edit"}
              icon="FileImage"
              disabled={!hashes.length}
              onClick={() => upload.current?.click()}
            >
              Import PNG…
            </Button>
            <Button
              disabled={studio.readOnly || studio.busy}
              onClick={async () => {
                if (await studio.projects.ensureWritableProject())
                  studio.open("batch");
              }}
            >
              Batch import…
            </Button>
            <Button
              disabled={studio.readOnly || studio.busy}
              onClick={async () => {
                if (await studio.projects.ensureWritableProject())
                  studio.open("adjust");
              }}
            >
              Batch adjust…
            </Button>
          </div>
          {!hashes.length && <p>No verified RT64 hash</p>}
          {tab.temp && (
            <>
              <PropertyRow label="Temporary">
                {tab.temp.width} × {tab.temp.height} ·{" "}
                {overrideKeys(tab.temp).join(", ")}
              </PropertyRow>
              {original.value !== undefined &&
                original.value !== tab.temp.alpha && (
                  <p className="warning-message">
                    Transparency changes · {tab.temp.alpha ? "adds" : "removes"}{" "}
                    alpha
                  </p>
                )}
              <Button
                primary
                disabled={studio.busy || studio.readOnly}
                onClick={stage}
              >
                Stage preview
              </Button>
              <Button
                onClick={() => {
                  studio.set({ temp: null, layer: "Compare", compare: null });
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
                studio.edit("Textures · Remove " + row.native, [
                  { target: row.id, value: null },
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
          onChange={(event) => setOut(event.target.value)}
        >
          {layers.map((layer) => (
            <option key={layer}>{layer}</option>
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
          {edges.outgoing.map((edge) => (
            <AssetLink key={edge.to} id={edge.to} />
          ))}
        </>
      )}
      {row.hashes.length > 0 && (
        <>
          <h4>Known consumers · {consumers.length}</h4>
          <ExpandableList
            rows={consumers}
            empty="No model material indexed. Coverage is partial."
            render={(edge) => {
              const instances = studio.catalog
                .refs(edge.from)
                .incoming.filter(
                  (edge) =>
                    studio.catalog.records.get(edge.from)?.space === 3 &&
                    studio.catalog.records.get(edge.from)?.position,
                );
              return (
                <div key={edge.from + edge.part}>
                  <AssetLink id={edge.from} part={edge.part}>
                    {studio.catalog.get(edge.from).label} · {edge.role}
                  </AssetLink>
                  {instances.length ? (
                    <details>
                      <summary>{instances.length} placements</summary>
                      <ExpandableList
                        rows={instances}
                        render={(edge, i) => (
                          <AssetLink key={i} id={edge.from}>
                            {edge.from}
                          </AssetLink>
                        )}
                      />
                    </details>
                  ) : (
                    <Button
                      icon="Map"
                      onClick={() =>
                        studio.navigation.previewModel(
                          studio.catalog.get(edge.from).key,
                        )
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
