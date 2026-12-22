import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { StudioController } from "../controller/StudioController.ts";
import { useState } from "react";
import { spaces } from "../catalog.ts";
import { modelViewer } from "../desktopViewer.ts";
import { readStoredList, updateStoredList } from "../storedList.ts";

function LayoutPresets() {
  const c = useStudio(),
    key = "studio-presets-" + c.space;
  type Preset = {
    title: string;
    layout: StudioController["layout"];
    models?: ReturnType<ReturnType<typeof modelViewer>["panelSizes"]>;
  };
  const [options, update] = useState<Preset[]>(() => readStoredList(key));
  const [name, setName] = useState("");
  function save(change: (presets: Preset[]) => Preset[]) {
    update(updateStoredList(key, change));
  }
  function create() {
    const title = name.trim();
    save((presets) => [
      ...presets.filter((v) => v.title !== title),
      {
        title,
        layout: { ...c.layout },
        models: c.space === 0 ? modelViewer().panelSizes() : undefined,
      },
    ]);
    setName("");
  }
  async function restore(option: Preset) {
    if (c.space === 0) modelViewer().restorePanels(option.models ?? {});
    else c.layouts[c.space] = { ...option.layout };
    c.update();
    await c.recoverViews?.();
    c.open(null);
  }
  return (
    <>
      <h4>Saved panel layouts</h4>
      <div className="control-row">
        <input
          aria-label="Layout name"
          placeholder="Preset name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          disabled={
            !name.trim() || options.some((v) => v.title === name.trim())
          }
          onClick={create}
        >
          Save preset
        </Button>
      </div>
      {options.map((v) => (
        <div className="control-row" key={v.title}>
          <Button onClick={() => restore(v)}>{v.title}</Button>
          <Button
            icon="X"
            aria-label={"Remove layout " + v.title}
            onClick={() =>
              save((presets) => presets.filter((x) => x.title !== v.title))
            }
          />
        </div>
      ))}
    </>
  );
}
export function SettingsDialog() {
  const c = useStudio(),
    layout = c.layout;
  const [key, set] = useState(localStorage.getItem("studio-command") || "p");
  const [place, setPlace] = useState(
    localStorage.getItem("studio-place") || "p",
  );
  return (
    <>
      <h4>Scene camera</h4>
      <small>
        Saved on this device. Changes apply immediately in this window and to
        new windows.
      </small>
      {(
        [
          ["Movement speed", "studio-scene-speed", c.sceneDefault, 12],
          ["Mouse sensitivity", "studio-scene-look", c.lookSensitivity, 4],
        ] as const
      ).map(([label, storage, value, max]) => (
        <label className="camera-preference" key={storage}>
          {label}
          <input
            type="range"
            aria-label={label}
            min="0.1"
            max={max}
            step="0.1"
            value={value}
            onChange={(e) => {
              const next = Number(e.target.value);
              localStorage.setItem(storage, String(next));
              if (storage === "studio-scene-speed")
                c.sceneSpeed = c.sceneDefault = next;
              else c.lookSensitivity = next;
              c.update();
            }}
          />
          <span>{value.toFixed(1)}×</span>
        </label>
      ))}
      <div className="control-row">
        <Button
          onClick={() => {
            localStorage.removeItem("studio-scene-speed");
            localStorage.removeItem("studio-scene-look");
            c.sceneDefault = c.sceneSpeed = c.lookSensitivity = 1;
            c.update();
          }}
        >
          Reset camera settings
        </Button>
      </div>
      <small>
        Right-click + wheel temporarily adjusts speed. Click the viewport
        multiplier to return to your saved speed.
      </small>
      <h4>Layout · {spaces[c.space]}</h4>
      {c.space !== 0 &&
        (["left", "right"] as const).map((side) => (
          <label key={side}>
            {side === "left" ? "Library" : "Inspector"} width
            <input
              type="range"
              min={190}
              max={480}
              value={layout[side]}
              onChange={(e) => {
                layout[side] = +e.target.value;
                c.update();
              }}
            />
          </label>
        ))}
      <div className="control-row">
        <Button
          onClick={() => {
            localStorage.setItem("studio-layouts", JSON.stringify(c.layouts));
            c.open(null);
          }}
        >
          Save layout
        </Button>
        <Button
          onClick={() => {
            c.layouts = {};
            localStorage.removeItem("studio-layouts");
            modelViewer().reset();
            c.pin = null;
            c.open(null);
          }}
        >
          Reset layout
        </Button>
      </div>
      <LayoutPresets />
      {c.recoverViews && (
        <Button onClick={c.recoverViews}>Centre all secondary windows</Button>
      )}
      <h4>Keyboard shortcuts</h4>
      <PropertyRow label="Workspaces">⌘ / Ctrl + 1–5</PropertyRow>
      <PropertyRow label="Find asset">⌘ / Ctrl + K</PropertyRow>
      <PropertyRow label="Back / Forward">Alt + ← / →</PropertyRow>
      <PropertyRow label="Undo / Redo">⌘ / Ctrl + Z / Shift Z</PropertyRow>
      <PropertyRow label="Place in Scene Edit">
        {place.toUpperCase()} · Copy C, paste V, duplicate D with ⌘ / Ctrl
      </PropertyRow>
      <label>
        Command palette · ⌘ / Ctrl + Shift
        <input
          value={key}
          maxLength={1}
          onChange={(e) => set(e.target.value.toLowerCase())}
        />
      </label>
      <label>
        Place model · Scene Edit
        <input
          value={place}
          maxLength={1}
          onChange={(e) => setPlace(e.target.value.toLowerCase())}
        />
      </label>
      {!/^[a-z]$/.test(key) ||
      "zstokdvc".includes(key) ||
      !/^[a-z]$/.test(place) ||
      "fwasdqe".includes(place) ? (
        <p>Choose a free letter. This shortcut is reserved.</p>
      ) : (
        <Button
          onClick={() => {
            localStorage.setItem("studio-command", key);
            localStorage.setItem("studio-place", place);
            c.open(null);
          }}
        >
          Apply shortcut
        </Button>
      )}
      <h4>Agent access</h4>
      <p>Let a local MCP client inspect or edit the open project.</p>
      <Button onClick={() => c.open("mcp")}>Agent access (MCP)…</Button>
      <p>
        Display preferences, personal reviews and saved views stay on this
        device.
      </p>
    </>
  );
}
