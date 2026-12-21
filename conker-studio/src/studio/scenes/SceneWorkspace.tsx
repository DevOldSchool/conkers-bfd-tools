import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import type { Tab } from "../types.ts";
import { selection } from "./placements.ts";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { sceneName } from "../catalog.ts";
import { sceneRecords } from "./sceneRecords.ts";
import { createSceneRenderer } from "./sceneRenderer.ts";

export function SceneWorkspace() {
  const c = useStudio(),
    t = c.tab,
    r = c.cat.get(c.tab.id),
    ref = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof createSceneRenderer> | null>(null),
    [status, report] = useState(""),
    [, showSpeed] = useState(0);
  function setSpeed(value: number) {
    c.sceneSpeed = value;
    showSpeed((n) => n + 1);
  }
  const rows = t.previewModel ? [] : sceneRecords(c, r.scene);
  const groupKey = rows
    .filter((x) => x.kind === "draft")
    .map((x) => x.id)
    .join("|");
  const meshKey =
    t.surface === "Project"
      ? t.previewModel
        ? c.edited["model:" + t.previewModel]?.sha256
        : rows
            .flatMap((x) =>
              x.kind === "draft" ? x.members.map((m) => m.model) : [x.model],
            )
            .map((k) => c.edited["model:" + k]?.sha256)
            .join("|")
      : "";
  useLayoutEffect(() => {
    report("Opening scene…");
    try {
      renderer.current = createSceneRenderer(
        ref.current!,
        c,
        t,
        rows,
        report,
        setSpeed,
      );
    } catch (e) {
      report(String(e));
    }
    c.sceneReady = renderer.current?.ready;
    c.frameScene = async () => {
      await c.sceneReady;
      renderer.current?.fit(false);
    };
    return () => {
      c.frameScene = null;
      c.sceneReady = undefined;
      renderer.current?.close();
    };
  }, [r.scene, t.previewModel, c.cat, groupKey, meshKey]);
  useLayoutEffect(() => {
    const current = renderer.current;
    if (!current) return;
    c.sceneReady = current.ready.then(() => current.refresh()).catch(c.fail);
  }, [
    c.pictures,
    c.layerStamp,
    c.cat,
    t.surface,
    t.previewModel,
    r.scene,
    groupKey,
    meshKey,
  ]);
  useEffect(
    () => renderer.current?.sync(),
    [
      r.id,
      JSON.stringify(t.layers),
      c.revision,
      t.edit,
      t.tool,
      t.axis,
      t.snap,
      t.grid,
      t.faces,
      t.paused,
      t.locks,
      t.selection,
      t.original,
    ],
  );
  function turn(n: number) {
    t.angle += n;
    renderer.current?.draw();
  }
  function bookmark() {
    t.bookmark = {
      center: t.center?.slice(),
      distance: t.distance,
      angle: t.angle,
      tilt: t.tilt,
    };
    c.update();
  }
  return (
    <div className="workspace-content">
      {t.previewModel ? (
        <Toolbar>
          <b>Preview · {c.cat.get("model:" + t.previewModel).label}</b>
          <span className="flexible-spacer" />
          <Button onClick={() => c.navigation.endModelPreview()}>
            Return to scene
          </Button>
        </Toolbar>
      ) : (
        <Toolbar>
          <b>{sceneName(r.scene)}</b>
          {rows.some(
            (x) =>
              x.textureSequence ||
              x.tileScroll ||
              x.tileOrbit ||
              x.spinRate ||
              x.rippleRadius ||
              ["0x1511CB44", "0x1511D394"].includes(x.callbacks?.[0]),
          ) && (
            <Button onClick={() => c.set({ paused: !t.paused })}>
              {t.paused ? "Play animations" : "Pause animations"}
            </Button>
          )}
          <span className="flexible-spacer" />
          <Button
            icon="Lock"
            active={!t.edit}
            onClick={() => c.set({ edit: false })}
          >
            Inspect
          </Button>
          <Button
            icon="PencilRuler"
            active={!!t.edit}
            disabled={c.readOnly}
            onClick={async () => {
              if ((await c.projects.ensureWritableProject()) && !c.readOnly)
                c.set({ edit: true, original: false });
            }}
          >
            Edit
          </Button>
        </Toolbar>
      )}
      <Toolbar>
        <Button icon="Focus" onClick={() => renderer.current?.fit(false)}>
          Frame
        </Button>
        <Button onClick={() => renderer.current?.fit(true)}>Fit all</Button>
        <Button
          icon="Orbit"
          title="WASD to move · Q/E down/up · Shift for speed · Drag to orbit · Right-drag to look · Right button + wheel for speed · Middle or Option-drag to pan"
          onClick={() => turn(0.3)}
        >
          Orbit
        </Button>
        <Button
          title="Ground grid at world Y = 0"
          active={t.grid !== false}
          onClick={() => c.set({ grid: t.grid === false })}
        >
          Grid
        </Button>
        <ZoomControls
          onZoomOut={() => renderer.current?.zoom(1.25)}
          onZoomIn={() => renderer.current?.zoom(0.8)}
        />
        <span className="flexible-spacer" />
        {!t.previewModel && (
          <label
            className="control-row"
            title="Auto hides the backs of one-sided level surfaces. Solid shows both sides."
          >
            Faces
            <select
              aria-label="Level faces"
              value={t.faces || "Auto"}
              onChange={(e) => c.set({ faces: e.target.value })}
            >
              <option>Auto</option>
              <option>Solid</option>
            </select>
          </label>
        )}
        <select
          aria-label="Scene surface"
          value={t.surface || "Original"}
          onChange={(e) => c.set({ surface: e.target.value })}
        >
          <option>Original</option>
          <option>HD</option>
          {c.project && <option>Project</option>}
        </select>
      </Toolbar>
      {t.edit ? (
        <Toolbar>
          <select
            aria-label="Transform tool"
            value={t.tool || "translate"}
            onChange={(e) => c.set({ tool: e.target.value as Tab["tool"] })}
          >
            <option value="translate">Move</option>
            <option value="rotate" disabled={!r.rotation}>
              Rotate
            </option>
            <option value="scale" disabled={!r.dimensions && !r.scale}>
              Scale
            </option>
          </select>
          <select
            aria-label="Transform axes"
            value={t.axis || "world"}
            onChange={(e) => c.set({ axis: e.target.value as Tab["axis"] })}
          >
            <option value="world">World</option>
            <option value="local">Local</option>
          </select>
          <span className="flexible-spacer" />
          <small>
            {selection(t).length > 1
              ? "Multi-edit · numeric fields"
              : "Shift-click to add to selection"}
          </small>
        </Toolbar>
      ) : (
        c.project && (
          <Toolbar>
            <Button
              active={!!t.original}
              onClick={() => c.set({ original: !t.original })}
            >
              {t.original
                ? "Viewing original • Return to project"
                : "Compare original transforms"}
            </Button>
            <span className="flexible-spacer" />
            <small>
              r{c.revision}
              {c.dirty ? " · Pending" : ""}
            </small>
          </Toolbar>
        )
      )}
      <canvas
        className="scene-viewport"
        ref={ref}
        tabIndex={0}
        title="WASD to move · Q/E down/up · Shift for speed · Drag to orbit · Right-drag to look · Right button + wheel for speed · Middle or Option-drag to pan · Wheel to zoom · F to frame"
        aria-label="Scene viewport"
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight"].includes(e.key))
            turn(e.key === "ArrowLeft" ? -0.2 : 0.2);
          if (["ArrowUp", "ArrowDown"].includes(e.key)) {
            t.tilt = Math.max(
              -1.5,
              Math.min(1.5, t.tilt + (e.key === "ArrowUp" ? 0.15 : -0.15)),
            );
            renderer.current?.draw();
          }
          if (e.key === "f") renderer.current?.fit(false);
        }}
      />
      <Toolbar>
        <small>{status}</small>
        <small>WASD move · Q/E height · Shift fast</small>
        <Button
          title="Hold right mouse and scroll to change speed · Click to reset"
          onClick={() => setSpeed(c.sceneDefault)}
        >
          Right + wheel · {+c.sceneSpeed.toFixed(2)}×
        </Button>
        <span className="flexible-spacer" />
        <Button onClick={bookmark}>Bookmark</Button>
        <Button
          disabled={!t.bookmark}
          onClick={() => {
            Object.assign(t, t.bookmark);
            renderer.current?.draw();
          }}
        >
          Recall
        </Button>
      </Toolbar>
      {t.previewModel ? (
        <div className="scene-event-log">
          <p>Model preview only · No indexed scene placement required.</p>
          <AssetLink id={"model:" + t.previewModel} />
        </div>
      ) : (
        <div className="scene-event-log">
          <Button onClick={() => c.open("events")}>
            Scripts & events · Read only
          </Button>
          {r.kind === "trigger" ? (
            <>
              <p>
                Kind {r.type} · Action {r.action} · Mode {r.mode} · Parameter{" "}
                {r.parameter}
              </p>
              {r.type === 8 ? (
                <AssetLink id={"scene:" + r.mode}>
                  Possible exit → {sceneName(r.mode)}
                </AssetLink>
              ) : (
                <p>Unresolved handler · Trace stops here</p>
              )}
            </>
          ) : r.handler ? (
            <p>
              Instance selector {r.selector} · Update value {r.handler} · Open
              Events for callback evidence
            </p>
          ) : (
            <p>Select an object or trigger to inspect its stored fields.</p>
          )}
        </div>
      )}
    </div>
  );
}
