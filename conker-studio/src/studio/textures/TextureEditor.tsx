import { useEffect, useState } from "react";
import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import {
  hasPaintKeys,
  isPainting,
  paintToolKeys,
  paintTools,
  type PaintTool,
} from "../controller/textureDrafts.ts";
import { pixels } from "../pack/pack.ts";
import { primaryKey } from "../shortcutLabels.ts";
import { isPanelHidden } from "../shell/sidePanels.ts";
import { useResource } from "../useResource.ts";
import { editScales } from "./adjustTexture.ts";
import { DraftCanvas } from "./DraftCanvas.tsx";
import { DraftHistoryButtons } from "./DraftHistoryButtons.tsx";
import { between, BrushSizeField, PaintColorFields } from "./PaintFields.tsx";
import { zoomBy } from "./editorZoom.ts";
import {
  decodeImage,
  looksSame,
  pastedImage,
  readClipboardImage,
  writeClipboardImage,
} from "./imageClipboard.ts";
import {
  maxBrushSize,
  maxEditSize,
  mirrors,
  wholeImage,
  type Mirror,
  type Point,
} from "./pixelEdits.ts";
import { PaintToolSwitch } from "./PaintToolSwitch.tsx";
import { SelectionChanges, SelectionFields } from "./SelectionTools.tsx";
import type { TextureDraft } from "./textureDraft.ts";
import { layer } from "./textureLayer.ts";

const toolsByKey = new Map(
  paintTools.map((tool) => [paintToolKeys[tool].toLowerCase(), tool]),
);
const nudges: Record<string, Point> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};

function StartEditing() {
  const studio = useStudio(),
    row = studio.row!;
  const sources = [
    ...(studio.edited[row.id] ? ["Project"] : []),
    ...(row.hd ? ["HD"] : []),
    "Original",
  ];
  const [chosen, setSource] = useState(sources[0]),
    [scale, setScale] = useState(1);
  const source = sources.includes(chosen) ? chosen : sources[0];
  const { value: size, error } = useResource(async () => {
    const { width, height } = pixels((await layer(studio, row, source)).data);
    return { width, height };
  }, [row, source, studio.edited[row.id], row.winner]);
  const scales = editScales.filter(
    (scale) => size && Math.max(size.width, size.height) * scale <= maxEditSize,
  );
  const usedScale = scales.find((option) => option === scale) ?? 1;
  return (
    <div className="start-editing">
      <h3>Edit {row.label}</h3>
      <label>
        Start from
        <select
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          {sources.map((name) => (
            <option key={name} value={name}>
              {name === "HD" ? "Pack" : name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Size
        <select
          value={usedScale}
          disabled={!scales.length}
          onChange={(event) => setScale(Number(event.target.value))}
        >
          {size &&
            scales.map((scale) => (
              <option key={scale} value={scale}>
                {scale}× · {size.width * scale} × {size.height * scale}
              </option>
            ))}
        </select>
      </label>
      {size && !scales.length && (
        <p className="warning-message">
          This image is over {maxEditSize} pixels per side. Start from another
          layer.
        </p>
      )}
      {error && <p className="error-message">{error}</p>}
      <Button
        primary
        disabled={!scales.length}
        onClick={() => studio.textureDrafts.start(row.id, source, usedScale)}
      >
        Start editing
      </Button>
      <p>The ROM and texture packs stay unchanged.</p>
    </div>
  );
}

function ToolOptions({ draft }: { draft: TextureDraft }) {
  const studio = useStudio(),
    { tools, refresh } = studio.textureDrafts;
  const { tool } = tools;
  if (tools.isChoosingReplaced)
    return (
      <Toolbar className="paint-options">
        <span>Click the color to replace</span>
        <Button
          onClick={() => {
            tools.isChoosingReplaced = false;
            refresh();
          }}
        >
          Cancel
        </Button>
      </Toolbar>
    );
  if (draft.pending)
    return (
      <Toolbar className="paint-options">
        <Button
          primary
          onClick={() => {
            draft.apply();
            refresh();
          }}
        >
          Apply
        </Button>
        <Button
          onClick={() => {
            draft.cancel();
            refresh();
          }}
        >
          Cancel
        </Button>
        {draft.pending.kind === "move" ? (
          <>
            <SelectionFields draft={draft} />
            <SelectionChanges draft={draft} />
          </>
        ) : (
          <span>Previewing color changes</span>
        )}
      </Toolbar>
    );
  return (
    <Toolbar className="paint-options">
      {tool !== "Select" && tool !== "Eraser" && <PaintColorFields />}
      {isPainting(tool) && (
        <>
          <BrushSizeField />
          <Checkbox
            checked={tools.wrap}
            onChange={(wrap) => {
              tools.wrap = wrap;
              refresh();
            }}
          >
            Wrap at edges
          </Checkbox>
        </>
      )}
      {tool === "Rectangle" && (
        <Checkbox
          checked={tools.isFilled}
          onChange={(isFilled) => {
            tools.isFilled = isFilled;
            refresh();
          }}
        >
          Filled
        </Checkbox>
      )}
      {(isPainting(tool) || tool === "Fill") && (
        <label>
          Mirror
          <select
            value={tools.mirror}
            onChange={(event) => {
              tools.mirror = event.target.value as Mirror;
              refresh();
            }}
          >
            {mirrors.map((mirror) => (
              <option key={mirror}>{mirror}</option>
            ))}
          </select>
        </label>
      )}
      {tool === "Fill" && (
        <label>
          Tolerance
          <NumberField
            label="Fill tolerance"
            value={tools.tolerance}
            problem={between(0, 255)}
            onCommit={(tolerance) => {
              tools.tolerance = tolerance;
              refresh();
            }}
          />
        </label>
      )}
      {tool === "Pick" && <span>Click a pixel to use its color</span>}
      {tool === "Select" && !draft.selection && (
        <>
          <span>Drag to select an area</span>
          <Button
            onClick={() => {
              draft.select(wholeImage(draft));
              refresh();
            }}
          >
            Select all
          </Button>
        </>
      )}
      {draft.selection && (
        <>
          <SelectionFields draft={draft} />
          <Button
            icon="Copy"
            aria-label="Copy"
            title={"Copy · " + primaryKey + "C"}
            onClick={() => copySelection(studio, draft)}
          />
          <Button
            onClick={() => {
              draft.clearSelection();
              refresh();
            }}
          >
            Erase area
          </Button>
          <Button
            onClick={() => {
              draft.select(null);
              refresh();
            }}
          >
            Deselect
          </Button>
          <SelectionChanges draft={draft} />
        </>
      )}
      {tool === "Select" && (
        <Button
          icon="ClipboardPaste"
          aria-label="Paste"
          title={"Paste · " + primaryKey + "V"}
          onClick={async () => {
            // Without access, fall back to what was copied in Studio.
            const image = await readClipboardImage().catch(() => null);
            await paste(studio, draft, image);
          }}
        />
      )}
    </Toolbar>
  );
}
type Studio = ReturnType<typeof useStudio>;
async function copySelection(studio: Studio, draft: TextureDraft) {
  const { tools } = studio.textureDrafts;
  const clip = draft.copySelection();
  if (!clip) return;
  tools.clipboard = clip;
  try {
    await writeClipboardImage(clip);
  } catch {
    studio.note("Copied for use in Studio only");
  }
}
async function paste(studio: Studio, draft: TextureDraft, image: Blob | null) {
  const { tools, refresh } = studio.textureDrafts;
  const shared = image && (await decodeImage(image));
  if (shared && !(tools.clipboard && looksSame(tools.clipboard, shared)))
    tools.clipboard = shared;
  if (!tools.clipboard) return studio.note("Copy an image first");
  tools.tool = "Select";
  draft.paste(tools.clipboard);
  refresh();
}

/** Panel splitters and tabs use the arrow keys themselves. */
const isArrowControl = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest('[role="separator"],[role="tablist"],.workspace-tabs');
const canNudge = (draft: TextureDraft, tool: PaintTool) =>
  draft.pending
    ? draft.pending.kind === "move"
    : tool === "Select" && !!draft.selection;

/** Hides the library and inspector together to leave room for the image. */
function PanelToggle() {
  const studio = useStudio(),
    { layout } = studio;
  const isRoomy =
    isPanelHidden(studio, "hideLeft") && isPanelHidden(studio, "hideRight");
  return (
    <Button
      icon="Columns3"
      aria-label="Side panels"
      title={isRoomy ? "Show side panels" : "Hide side panels"}
      active={!isRoomy}
      onClick={() => {
        layout.hideLeft = layout.hideRight = !isRoomy;
        studio.update();
      }}
    />
  );
}

/** Paints one texture. The project changes only when the result is staged. */
export function TextureEditor() {
  const studio = useStudio(),
    { tab } = studio,
    { textureDrafts } = studio,
    { tools, refresh } = textureDrafts;
  const draft = textureDrafts.drafts.get(tab.id);
  const [isStaging, setStaging] = useState(false),
    [scale, setScale] = useState(1);

  useEffect(() => {
    if (!draft) return;
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && tools.isChoosingReplaced) {
        event.preventDefault();
        tools.isChoosingReplaced = false;
        return refresh();
      }
      if (
        event.defaultPrevented ||
        event.altKey ||
        studio.modal ||
        studio.prompt ||
        draft.isPainting ||
        document.querySelector("#dialog[open],.sourceShade") ||
        (event.target instanceof Element &&
          event.target.closest("input,textarea,select"))
      )
        return;
      const key = event.key.toLowerCase();
      if (event.metaKey || event.ctrlKey) {
        // Leave text selected elsewhere in the window to the system.
        if (event.shiftKey || window.getSelection()?.toString()) return;
        if (key === "c" && draft.selection)
          studio.run(() => copySelection(studio, draft));
        else if (key === "x" && draft.selection) {
          studio.run(() => copySelection(studio, draft));
          draft.clearSelection("Cut");
        } else if (key === "a") {
          tools.tool = "Select";
          draft.select(wholeImage(draft));
        } else return;
      } else if (toolsByKey.has(key) && hasPaintKeys()) {
        draft.apply();
        tools.isChoosingReplaced = false;
        tools.tool = toolsByKey.get(key)!;
      } else if (key === "[" && hasPaintKeys())
        tools.size = Math.max(1, tools.size - 1);
      else if (key === "]" && hasPaintKeys())
        tools.size = Math.min(maxBrushSize, tools.size + 1);
      else if (
        nudges[key] &&
        canNudge(draft, tools.tool) &&
        !isArrowControl(event.target)
      ) {
        const [dx, dy] = nudges[key],
          step = event.shiftKey ? 10 : 1;
        draft.lift();
        const { x, y } = draft.selection!;
        draft.moveTo({ x: x + dx * step, y: y + dy * step });
      } else if (key === "escape" && draft.pending) draft.cancel();
      else if (key === "escape" && draft.selection) draft.select(null);
      else if (
        key === "enter" &&
        draft.pending &&
        !(event.target instanceof HTMLButtonElement)
      )
        draft.apply();
      else if ((key === "delete" || key === "backspace") && draft.selection)
        draft.clearSelection();
      else return;
      event.preventDefault();
      refresh();
    };
    const isElsewhere = (event: Event) =>
      studio.modal ||
      studio.prompt ||
      draft.isPainting ||
      (event.target instanceof Element &&
        event.target.closest("input,textarea,select"));
    const onPaste = (event: ClipboardEvent) => {
      if (isElsewhere(event)) return;
      event.preventDefault();
      const image = pastedImage(event) ?? null;
      studio.run(() => paste(studio, draft, image));
    };
    // WebKit only sends a paste event outside a text field if this is handled.
    const allowPaste = (event: Event) => {
      if (!isElsewhere(event)) event.preventDefault();
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("paste", onPaste);
    window.addEventListener("beforepaste", allowPaste);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("beforepaste", allowPaste);
    };
  }, [draft]);

  // Another texture or a closed draft has nothing to pick from.
  useEffect(
    () => () => {
      tools.isChoosingReplaced = false;
    },
    [draft],
  );

  if (!draft)
    return (
      <div className="workspace-content">
        <StartEditing key={tab.id} />
      </div>
    );
  const zoom = (factor: number) =>
    studio.set({ zoom: zoomBy(tab.zoom, factor) });
  async function stage() {
    setStaging(true);
    try {
      await textureDrafts.stage([draft!.id]);
    } finally {
      setStaging(false);
    }
  }
  const isStaged = !!draft.stagedAs && !draft.isChanged,
    discardLabel = draft.isChanged ? "Discard edits" : "Close editor";
  return (
    <div className="workspace-content texture-editor">
      <Toolbar className="editor-toolbar">
        <PaintToolSwitch
          options={paintTools}
          hasKeys
          onChange={() => {
            tools.isChoosingReplaced = false;
            draft.apply();
          }}
        />
        <DraftHistoryButtons />
        <span className="flexible-spacer" />
        <Button
          className="discard-edits"
          icon="Trash2"
          aria-label={discardLabel}
          title={discardLabel}
          onClick={() => textureDrafts.discard([draft.id])}
          disabled={isStaging}
        >
          <span>{discardLabel}</span>
        </Button>
        <Button
          primary={!draft.pending}
          disabled={isStaging || isStaged || studio.busy || studio.readOnly}
          title={isStaged ? "The project holds these edits" : undefined}
          onClick={stage}
        >
          {draft.pending ? "Apply and stage" : "Stage edits"}
        </Button>
      </Toolbar>
      <ToolOptions draft={draft} />
      <DraftCanvas draft={draft} onScale={setScale} />
      <Toolbar>
        <SegmentedControl
          values={["RGBA", "RGB", "Alpha"]}
          value={tab.channel}
          onChange={(channel) => studio.set({ channel })}
        />
        <Button
          icon="Grid2X2"
          active={tools.grid}
          onClick={() => {
            tools.grid = !tools.grid;
            refresh();
          }}
        >
          Grid
        </Button>
        <PanelToggle />
        <span className="flexible-spacer" />
        <ZoomControls onZoomOut={() => zoom(0.5)} onZoomIn={() => zoom(2)}>
          <span className="zoom-scale" title="Size of the image on screen">
            {Math.round(scale * 100)}%
          </span>
        </ZoomControls>
        <Button
          active={tab.zoom === 1}
          title="Fit the image in the view"
          onClick={() => studio.set({ zoom: 1 })}
        >
          Fit
        </Button>
      </Toolbar>
    </div>
  );
}
