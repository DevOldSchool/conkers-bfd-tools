import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import { useEffect, useState } from "react";
import { ImagePanel } from "./ImagePanel.tsx";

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
