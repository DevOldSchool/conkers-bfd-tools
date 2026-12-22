import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import type { StudioController } from "../controller/StudioController.ts";
import type { Asset } from "../types.ts";
import React, { useEffect, useRef, useState } from "react";
import { isFocusLost } from "../../components/useRestoredFocus.ts";
import { pixels, replacement, unbase64, flip } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";

export async function layer(c: StudioController, r: Asset, name: string) {
  if (name === "Temporary" && c.tab.temp)
    return { source: "Temporary", data: unbase64(c.tab.temp.png) };
  const png = c.edited[r.id]?.png;
  if (name === "Project" && png)
    return { source: "Project", data: unbase64(png) };
  if (name !== "Original" && r.hd)
    return {
      source: "HD",
      data: await readViewerBytes(c.cat.layers.resolve("hd/" + r.image)),
    };
  return { source: "Original", data: await readViewerBytes(r.image) };
}
function ImagePanel({
  name,
  onPixel,
}: {
  name: string;
  onPixel: (s: string) => void;
}) {
  const c = useStudio(),
    r = c.cat.get(c.tab.id),
    t = c.tab,
    canvas = useRef<HTMLCanvasElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState([1, 1]);
  const { value, error } = useResource(async () => {
    const { source, data } = await layer(c, r, name);
    return { source, ...pixels(data) };
  }, [r, name, c.edited[r.id], t.temp, r.winner]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setBounds([entry.contentRect.width, entry.contentRect.height]),
    );
    if (panel.current) observer.observe(panel.current);
    return () => observer.disconnect();
  }, []);
  const grid = t.tiles ? 3 : 1;
  const scale =
    t.zoom * Math.min((bounds[0] - 24) / r.w, (bounds[1] - 44) / r.h);
  const w = Math.max(1, Math.round(r.w * scale)),
    h = Math.max(1, Math.round(r.h * scale));
  useEffect(() => {
    if (!value) return;
    const { width, height, data } = value,
      view = new Uint8ClampedArray(data);
    for (let i = 0; i < view.length; i += 4) {
      if (t.channel === "Alpha")
        view[i] = view[i + 1] = view[i + 2] = view[i + 3];
      if (t.channel !== "RGBA") view[i + 3] = 255;
    }
    const tile = document.createElement("canvas");
    tile.width = width;
    tile.height = height;
    tile
      .getContext("2d")!
      .putImageData(new ImageData(view, width, height), 0, 0);
    const dest = canvas.current!,
      context = dest.getContext("2d")!;
    // Avoid a ninefold memory spike for large replacement images.
    const limit = Math.min(grid, 4096 / Math.max(width, height));
    dest.width = Math.max(1, Math.floor((width * limit) / grid)) * grid;
    dest.height = Math.max(1, Math.floor((height * limit) / grid)) * grid;
    context.imageSmoothingEnabled = false;
    for (let i = 0; i < grid; i++)
      for (let j = 0; j < grid; j++) {
        context.drawImage(
          tile,
          (i * dest.width) / grid,
          (j * dest.height) / grid,
          dest.width / grid,
          dest.height / grid,
        );
      }
  }, [value, t.channel, grid]);
  useEffect(() => {
    const p = panel.current;
    if (!p) return;
    p.scrollLeft = (p.scrollWidth - p.clientWidth) / 2;
    p.scrollTop = (p.scrollHeight - p.clientHeight) / 2;
  }, [r, w, h, value]);
  function inspect(e: React.MouseEvent<HTMLCanvasElement>) {
    if (!value) return;
    const b = e.currentTarget.getBoundingClientRect(),
      x =
        Math.floor(((e.clientX - b.left) / b.width) * grid * value.width) %
        value.width,
      y =
        Math.floor(((e.clientY - b.top) / b.height) * grid * value.height) %
        value.height;
    if (x >= 0 && y >= 0) {
      const i = (x + y * value.width) * 4;
      onPixel(
        value.source +
          "    X " +
          x +
          "   Y " +
          y +
          "     RGBA  " +
          value.data.slice(i, i + 4).join("  "),
      );
    }
  }
  function sync(e: React.UIEvent<HTMLDivElement>) {
    const p = e.currentTarget;
    const panels = p.parentElement?.parentElement;
    if (!panels) return;
    for (const other of panels.querySelectorAll(".texture-scroll-area")) {
      if (other === p) continue;
      if (Math.abs(p.scrollTop - other.scrollTop) > 1)
        other.scrollTop = p.scrollTop;
      if (Math.abs(p.scrollLeft - other.scrollLeft) > 1)
        other.scrollLeft = p.scrollLeft;
    }
  }
  return (
    <section className="texture-preview">
      {value && (
        <span className="texture-source-label">
          {name}
          {name !== value.source ? " → " + value.source : ""} · {value.width} ×{" "}
          {value.height}
        </span>
      )}
      <div className="texture-scroll-area" ref={panel} onScroll={sync}>
        {value ? (
          <div style={{ width: w, height: h }}>
            <canvas
              ref={canvas}
              aria-label={name + " texture"}
              onPointerMove={inspect}
            />
          </div>
        ) : (
          <p>{error || "Decoding image…"}</p>
        )}
      </div>
    </section>
  );
}
function Frames() {
  const c = useStudio(),
    r = c.cat.get(c.tab.id);
  const [playing, play] = useState(false);
  const show = (n: number, format = r.format) =>
    c.set({
      id:
        "texture:sprite-" +
        r.native +
        "-" +
        ((n + r.frames) % r.frames) +
        "-" +
        format,
    });
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => show(r.frame + 1), 125);
    return () => clearTimeout(timer);
  }, [r, playing]);
  return (
    <Toolbar>
      <SegmentedControl
        values={["RGBA16", "I4"]}
        value={r.format}
        onChange={(f) => show(r.frame, f)}
      />
      <Button disabled={r.frames < 2} onClick={() => play(!playing)}>
        {playing ? "Pause" : "Play at 8 fps"}
      </Button>
      <Button
        aria-label="Previous sprite frame"
        onClick={() => show(r.frame - 1)}
      >
        ‹
      </Button>
      <span>
        Frame {r.frame + 1} / {r.frames}
      </span>
      <Button aria-label="Next sprite frame" onClick={() => show(r.frame + 1)}>
        ›
      </Button>
    </Toolbar>
  );
}
export function Textures() {
  const c = useStudio(),
    t = c.tab,
    r = c.cat.get(c.tab.id);
  const [pixel, setPixel] = useState("");
  useEffect(() => setPixel(""), [r, t.layer]);
  const last = t.temp ? "Temporary" : c.edited[r.id] ? "Project" : "HD";
  const zoom = (delta: number) =>
    c.set({ zoom: Math.max(0.25, Math.min(8, t.zoom + delta)) });
  const options = [
    "Original",
    ...(r.hd ? ["HD"] : []),
    ...(c.project ? ["Project"] : []),
    ...(t.temp ? ["Temporary"] : []),
  ];
  const explicit = t.compare?.every((k) => options.includes(k))
    ? t.compare
    : ["Original", last];
  const layers = r.hashes.length
    ? t.layer === "Compare" && options.includes(last)
      ? explicit
      : [options.includes(t.layer) ? t.layer : "Original"]
    : ["Original"];
  function choose(index: number, layer: string) {
    const compare = layers.slice();
    if (compare[1 - index] === layer) compare.reverse();
    else compare[index] = layer;
    c.set({ compare });
  }
  return (
    <div className="workspace-content">
      <Toolbar>
        <SegmentedControl
          values={["RGBA", "RGB", "Alpha"]}
          value={t.channel}
          onChange={(channel) => c.set({ channel })}
        />
        <span className="flexible-spacer" />
        <Button
          icon="Grid2X2"
          active={!!t.tiles}
          onClick={() => c.set({ tiles: !t.tiles })}
        >
          Tiles
        </Button>
        <ZoomControls onZoomOut={() => zoom(-0.25)} onZoomIn={() => zoom(0.25)}>
          <Button title="Fit" onClick={() => c.set({ zoom: 1 })}>
            {Math.round(t.zoom * 100)}%
          </Button>
        </ZoomControls>
      </Toolbar>
      {r.frames && <Frames key={r.native} />}
      {layers.length === 2 && (
        <Toolbar className="texture-comparison-toolbar">
          {layers.map((layer, i) => (
            <label key={i}>
              {i === 0 ? "A" : "B"}
              <select
                aria-label={"Compare layer " + (i === 0 ? "A" : "B")}
                value={layer}
                onChange={(e) => choose(i, e.target.value)}
              >
                {options.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          ))}
        </Toolbar>
      )}
      {layers.map((name) => (
        <ImagePanel key={name} name={name} onPixel={setPixel} />
      ))}
      <div className="pixel-readout">
        {pixel || "Move over a pixel to inspect RGBA"}
      </div>
    </div>
  );
}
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
