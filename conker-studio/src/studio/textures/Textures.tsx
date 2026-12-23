import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import { useEffect, useState } from "react";
import { TextureEditor } from "./TextureEditor.tsx";
import { ImagePanel } from "./ImagePanel.tsx";

function Frames() {
  const studio = useStudio(),
    row = studio.catalog.get(studio.tab.id);
  const [playing, play] = useState(false);
  const show = (frame: number, format = row.format) =>
    studio.set({
      id:
        "texture:sprite-" +
        row.native +
        "-" +
        ((frame + row.frames) % row.frames) +
        "-" +
        format,
    });
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => show(row.frame + 1), 125);
    return () => clearTimeout(timer);
  }, [row, playing]);
  return (
    <Toolbar>
      <SegmentedControl
        values={["RGBA16", "I4"]}
        value={row.format}
        onChange={(nextFormat) => show(row.frame, nextFormat)}
      />
      <Button disabled={row.frames < 2} onClick={() => play(!playing)}>
        {playing ? "Pause" : "Play at 8 fps"}
      </Button>
      <Button
        aria-label="Previous sprite frame"
        onClick={() => show(row.frame - 1)}
      >
        ‹
      </Button>
      <span>
        Frame {row.frame + 1} / {row.frames}
      </span>
      <Button
        aria-label="Next sprite frame"
        onClick={() => show(row.frame + 1)}
      >
        ›
      </Button>
    </Toolbar>
  );
}

export function Textures() {
  const { row, tab } = useStudio();
  return row?.hashes.length && tab.layer === "Edit" ? (
    <TextureEditor />
  ) : (
    <TextureLayers />
  );
}

function TextureLayers() {
  const studio = useStudio(),
    tab = studio.tab,
    row = studio.catalog.get(studio.tab.id);
  const [pixel, setPixel] = useState("");
  useEffect(() => setPixel(""), [row, tab.layer]);
  const last = tab.temp
    ? "Temporary"
    : studio.edited[row.id]
      ? "Project"
      : "HD";
  const zoom = (delta: number) =>
    studio.set({ zoom: Math.max(0.25, Math.min(8, tab.zoom + delta)) });
  const options = [
    "Original",
    ...(row.hd ? ["HD"] : []),
    ...(studio.project ? ["Project"] : []),
    ...(tab.temp ? ["Temporary"] : []),
  ];
  const explicit = tab.compare?.every((option) => options.includes(option))
    ? tab.compare
    : ["Original", last];
  const layers = row.hashes.length
    ? tab.layer === "Compare" && options.includes(last)
      ? explicit
      : [options.includes(tab.layer) ? tab.layer : "Original"]
    : ["Original"];
  function choose(index: number, layer: string) {
    const compare = layers.slice();
    if (compare[1 - index] === layer) compare.reverse();
    else compare[index] = layer;
    studio.set({ compare });
  }
  return (
    <div className="workspace-content">
      <Toolbar>
        <SegmentedControl
          values={["RGBA", "RGB", "Alpha"]}
          value={tab.channel}
          onChange={(channel) => studio.set({ channel })}
        />
        <span className="flexible-spacer" />
        <Button
          icon="Grid2X2"
          active={!!tab.tiles}
          onClick={() => studio.set({ tiles: !tab.tiles })}
        >
          Tiles
        </Button>
        <ZoomControls onZoomOut={() => zoom(-0.25)} onZoomIn={() => zoom(0.25)}>
          <Button title="Fit" onClick={() => studio.set({ zoom: 1 })}>
            {Math.round(tab.zoom * 100)}%
          </Button>
        </ZoomControls>
      </Toolbar>
      {row.frames && <Frames key={row.native} />}
      {layers.length === 2 && (
        <Toolbar className="texture-comparison-toolbar">
          {layers.map((layer, i) => (
            <label key={i}>
              {i === 0 ? "A" : "B"}
              <select
                aria-label={"Compare layer " + (i === 0 ? "A" : "B")}
                value={layer}
                onChange={(event) => choose(i, event.target.value)}
              >
                {options.map((label) => (
                  <option key={label}>{label}</option>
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
