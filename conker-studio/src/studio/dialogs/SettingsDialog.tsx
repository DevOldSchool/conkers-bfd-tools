import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { StudioController } from "../controller/StudioController.ts";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import {
  hasPaintKeys,
  paintKeysSetting,
  paintToolKeys,
  paintTools,
} from "../controller/textureDrafts.ts";
import { useState } from "react";
import { spaces } from "../catalog.ts";
import { modelViewer } from "../desktopViewer.ts";
import { readStoredList, updateStoredList } from "../storedList.ts";

function LayoutPresets() {
  const studio = useStudio(),
    key = "studio-presets-" + studio.layoutKey;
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
      ...presets.filter((preset) => preset.title !== title),
      {
        title,
        layout: { ...studio.layout },
        models: studio.space === 0 ? modelViewer().panelSizes() : undefined,
      },
    ]);
    setName("");
  }
  async function restore(option: Preset) {
    if (studio.space === 0) modelViewer().restorePanels(option.models ?? {});
    else studio.layouts[studio.layoutKey] = { ...option.layout };
    studio.update();
    await studio.recoverViews?.();
    studio.open(null);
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
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          disabled={
            !name.trim() ||
            options.some((preset) => preset.title === name.trim())
          }
          onClick={create}
        >
          Save preset
        </Button>
      </div>
      {options.map((option) => (
        <div className="control-row" key={option.title}>
          <Button onClick={() => restore(option)}>{option.title}</Button>
          <Button
            icon="X"
            aria-label={"Remove layout " + option.title}
            onClick={() =>
              save((presets) =>
                presets.filter((saved) => saved.title !== option.title),
              )
            }
          />
        </div>
      ))}
    </>
  );
}
export function SettingsDialog() {
  const studio = useStudio(),
    layout = studio.layout;
  const [key, set] = useState(localStorage.getItem("studio-command") || "p");
  const [areKeysOn, setKeysOn] = useState(hasPaintKeys);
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
          ["Movement speed", "studio-scene-speed", studio.sceneDefault, 12],
          ["Mouse sensitivity", "studio-scene-look", studio.lookSensitivity, 4],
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
            onChange={(event) => {
              const next = Number(event.target.value);
              localStorage.setItem(storage, String(next));
              if (storage === "studio-scene-speed")
                studio.sceneSpeed = studio.sceneDefault = next;
              else studio.lookSensitivity = next;
              studio.update();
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
            studio.sceneDefault =
              studio.sceneSpeed =
              studio.lookSensitivity =
                1;
            studio.update();
          }}
        >
          Reset camera settings
        </Button>
      </div>
      <small>
        Right-click + wheel temporarily adjusts speed. Click the viewport
        multiplier to return to your saved speed.
      </small>
      <h4>Layout · {spaces[studio.space]}</h4>
      {studio.space !== 0 &&
        (["left", "right"] as const).map((side) => (
          <label key={side}>
            {side === "left" ? "Library" : "Inspector"} width
            <input
              type="range"
              min={190}
              max={480}
              value={layout[side]}
              onChange={(event) => {
                layout[side] = +event.target.value;
                studio.update();
              }}
            />
          </label>
        ))}
      <div className="control-row">
        <Button
          onClick={() => {
            localStorage.setItem(
              "studio-layouts",
              JSON.stringify(studio.layouts),
            );
            studio.open(null);
          }}
        >
          Save layout
        </Button>
        <Button
          onClick={() => {
            studio.layouts = {};
            localStorage.removeItem("studio-layouts");
            modelViewer().reset();
            studio.pin = null;
            studio.open(null);
          }}
        >
          Reset layout
        </Button>
      </div>
      <LayoutPresets />
      {studio.recoverViews && (
        <Button onClick={studio.recoverViews}>
          Centre all secondary windows
        </Button>
      )}
      <h4>Keyboard shortcuts</h4>
      <PropertyRow label="Workspaces">⌘ / Ctrl + 1–7</PropertyRow>
      <PropertyRow label="Find asset">⌘ / Ctrl + K</PropertyRow>
      <PropertyRow label="Back / Forward">Alt + ← / →</PropertyRow>
      <PropertyRow label="Undo / Redo">⌘ / Ctrl + Z / Shift Z</PropertyRow>
      <PropertyRow label="Place in Scene Edit">
        {place.toUpperCase()} · Copy C, paste V, duplicate D with ⌘ / Ctrl
      </PropertyRow>
      <PropertyRow label="Paint tools in Textures">
        {paintTools.map((tool) => `${tool} ${paintToolKeys[tool]}`).join(", ")},
        brush size [ and ]
      </PropertyRow>
      <Checkbox
        checked={areKeysOn}
        onChange={(isOn) => {
          localStorage.setItem(paintKeysSetting, isOn ? "on" : "off");
          setKeysOn(isOn);
          studio.update();
        }}
      >
        Use these keys for paint tools
      </Checkbox>
      <label>
        Command palette · ⌘ / Ctrl + Shift
        <input
          value={key}
          maxLength={1}
          onChange={(event) => set(event.target.value.toLowerCase())}
        />
      </label>
      <label>
        Place model · Scene Edit
        <input
          value={place}
          maxLength={1}
          onChange={(event) => setPlace(event.target.value.toLowerCase())}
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
            studio.open(null);
          }}
        >
          Apply shortcut
        </Button>
      )}
      <h4>Agent access</h4>
      <p>Let a local MCP client inspect or edit the open project.</p>
      <Button onClick={() => studio.open("mcp")}>Agent access (MCP)…</Button>
      <p>
        Display preferences, personal reviews and saved views stay on this
        device.
      </p>
    </>
  );
}
