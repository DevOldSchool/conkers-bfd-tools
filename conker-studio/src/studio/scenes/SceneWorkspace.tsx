import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ZoomControls } from "../../components/ZoomControls/ZoomControls.tsx";
import type { Tab } from "../types.ts";
import { selection } from "./placements.ts";
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { sceneName } from "../catalog.ts";
import { spawnedActor } from "./characters.ts";
import { sceneRecords } from "./sceneRecords.ts";
import { createSceneRenderer } from "./sceneRenderer.ts";
import { CutsceneTimeline } from "./CutsceneTimeline.tsx";
import { isInCamera } from "./openCutscene.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import type { CutsceneFrame } from "./cutsceneOverlay.ts";
import { partModel } from "./cutsceneParts.ts";

export function SceneWorkspace() {
  const studio = useStudio(),
    tab = studio.tab,
    selected = studio.catalog.get(studio.tab.id),
    ref = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof createSceneRenderer> | null>(null),
    cutsceneFrame = useRef<CutsceneFrame | null>(null),
    [status, report] = useState(""),
    [, showSpeed] = useState(0);
  function setSpeed(value: number) {
    studio.sceneSpeed = value;
    showSpeed((revision) => revision + 1);
  }
  const cutscene = tab.edit || tab.previewModel ? null : tab.cutscene,
    inCamera = isInCamera(tab);
  function showCutscene(frame: CutsceneFrame | null) {
    cutsceneFrame.current = frame;
    renderer.current?.showCutscene(frame);
  }
  /** Moving the view does nothing while it belongs to a cutscene's camera. */
  function leaveCamera() {
    if (isInCamera(tab)) studio.set({ cutsceneView: "Outside" });
  }
  const rows = tab.previewModel ? [] : sceneRecords(studio, selected.scene);
  const spawned =
    selected.spawn &&
    spawnedActor(studio.catalog.actors[selected.scene], selected.spawn.id);
  const hasAnimatedSurface = rows.some(
    (row) =>
      row.textureSequence ||
      row.tileScroll ||
      row.tileOrbit ||
      row.spinRate ||
      row.rippleRadius ||
      ["0x1511CB44", "0x1511D394"].includes(row.callbacks?.[0]),
  );
  const groupKey = rows
    .filter((row) => row.kind === "draft")
    .map((row) => row.id)
    .join("|");
  const meshKey =
    tab.surface === "Project"
      ? tab.previewModel
        ? studio.edited["model:" + tab.previewModel]?.sha256
        : [
            ...rows.flatMap((row) =>
              row.kind === "draft"
                ? row.members.map((member) => member.model)
                : [row.model],
            ),
            // A cutscene also draws the player, who has no record, and what
            // the characters wear.
            ...(studio.catalog.actors[selected.scene] ?? []).map(({ body }) =>
              body === null ? "" : characterModel(body),
            ),
            ...Object.values(studio.catalog.attachments)
              .flat()
              .map(([, model]) => partModel(model)),
          ]
            .map((key) => studio.edited["model:" + key]?.sha256)
            .join("|")
      : "";
  useLayoutEffect(() => {
    report("Opening scene…");
    try {
      renderer.current = createSceneRenderer(
        ref.current!,
        studio,
        tab,
        rows,
        report,
        setSpeed,
      );
    } catch (error) {
      report(String(error));
    }
    renderer.current?.showCutscene(cutsceneFrame.current);
    studio.sceneReady = renderer.current?.ready;
    studio.frameScene = async () => {
      await studio.sceneReady;
      leaveCamera();
      renderer.current?.fit(false);
    };
    studio.framePath = async () => {
      await studio.sceneReady;
      leaveCamera();
      renderer.current?.fitPath();
    };
    return () => {
      studio.frameScene = studio.framePath = null;
      studio.sceneReady = undefined;
      renderer.current?.close();
    };
  }, [selected.scene, tab.previewModel, studio.catalog, groupKey, meshKey]);
  useLayoutEffect(() => {
    const current = renderer.current;
    if (!current) return;
    studio.sceneReady = current.ready
      .then(() => current.refresh())
      .catch(studio.fail);
  }, [
    studio.previewPictures,
    studio.layerStamp,
    studio.catalog,
    tab.surface,
    tab.previewModel,
    selected.scene,
    groupKey,
    meshKey,
  ]);
  useEffect(
    () => renderer.current?.sync(),
    [
      selected.id,
      JSON.stringify(tab.layers),
      tab.triggerKind,
      studio.revision,
      tab.edit,
      tab.tool,
      tab.axis,
      tab.snap,
      tab.grid,
      tab.faces,
      tab.paused,
      tab.locks,
      tab.selection,
      tab.original,
    ],
  );
  function turn(direction: number) {
    leaveCamera();
    tab.angle += direction;
    renderer.current?.draw();
  }
  function fit(all: boolean) {
    leaveCamera();
    renderer.current?.fit(all);
  }
  function zoom(factor: number) {
    leaveCamera();
    renderer.current?.zoom(factor);
  }
  function bookmark() {
    tab.bookmark = {
      center: tab.center?.slice(),
      distance: tab.distance,
      angle: tab.angle,
      tilt: tab.tilt,
    };
    studio.update();
  }
  return (
    <div className="workspace-content">
      {tab.previewModel && (
        <Toolbar>
          <b>
            Preview · {studio.catalog.get("model:" + tab.previewModel).label}
          </b>
          <span className="flexible-spacer" />
          <Button onClick={() => studio.navigation.endModelPreview()}>
            Return to scene
          </Button>
        </Toolbar>
      )}
      <Toolbar>
        <Button icon="Focus" onClick={() => fit(false)}>
          Frame
        </Button>
        <Button onClick={() => fit(true)}>Fit all</Button>
        <Button
          icon="Orbit"
          title="WASD to move · Q/E down/up · Shift for speed · Drag to orbit · Right-drag to look · Right button + wheel for speed · Middle or Option-drag to pan"
          onClick={() => turn(0.3)}
        >
          Orbit
        </Button>
        <Button
          title="Ground grid at world Y = 0"
          active={tab.grid !== false}
          onClick={() => studio.set({ grid: tab.grid === false })}
        >
          Grid
        </Button>
        <ZoomControls onZoomOut={() => zoom(1.25)} onZoomIn={() => zoom(0.8)} />
        {hasAnimatedSurface && (
          <Button onClick={() => studio.set({ paused: !tab.paused })}>
            {tab.paused ? "Play animations" : "Pause animations"}
          </Button>
        )}
        <span className="flexible-spacer" />
        {!tab.previewModel && (
          <label
            className="control-row"
            title="Auto hides the backs of one-sided level surfaces. Solid shows both sides."
          >
            Faces
            <select
              aria-label="Level faces"
              value={tab.faces || "Auto"}
              onChange={(event) => studio.set({ faces: event.target.value })}
            >
              <option>Auto</option>
              <option>Solid</option>
            </select>
          </label>
        )}
        <select
          aria-label="Scene surface"
          value={tab.surface || "Original"}
          onChange={(event) => studio.set({ surface: event.target.value })}
        >
          <option>Original</option>
          <option>HD</option>
          {(studio.project || studio.previewPictures.size > 0) && (
            <option>Project</option>
          )}
        </select>
      </Toolbar>
      {tab.edit ? (
        <Toolbar>
          <select
            aria-label="Transform tool"
            value={tab.tool || "translate"}
            onChange={(event) =>
              studio.set({ tool: event.target.value as Tab["tool"] })
            }
          >
            <option value="translate">Move</option>
            <option value="rotate" disabled={!selected.rotation}>
              Rotate
            </option>
            <option
              value="scale"
              disabled={!selected.dimensions && !selected.scale}
            >
              Scale
            </option>
          </select>
          <select
            aria-label="Transform axes"
            value={tab.axis || "world"}
            onChange={(event) =>
              studio.set({ axis: event.target.value as Tab["axis"] })
            }
          >
            <option value="world">World</option>
            <option value="local">Local</option>
          </select>
          <span className="flexible-spacer" />
          <small>
            {selection(tab).length > 1
              ? "Multi-edit · numeric fields"
              : "Shift-click to add to selection"}
          </small>
        </Toolbar>
      ) : (
        studio.project && (
          <Toolbar>
            <Button
              active={!!tab.original}
              onClick={() => studio.set({ original: !tab.original })}
            >
              {tab.original
                ? "Viewing original • Return to project"
                : "Compare original transforms"}
            </Button>
            <span className="flexible-spacer" />
            <small>
              r{studio.revision}
              {studio.dirty ? " · Pending" : ""}
            </small>
          </Toolbar>
        )
      )}
      <canvas
        className={"scene-viewport" + (inCamera ? " in-camera" : "")}
        ref={ref}
        tabIndex={0}
        title={
          inCamera
            ? "Choose Outside to move around"
            : "WASD to move · Q/E down/up · Shift for speed · Drag to orbit · Right-drag to look · Right button + wheel for speed · Middle or Option-drag to pan · Wheel to zoom · F to frame"
        }
        aria-label="Scene viewport"
        onKeyDown={(event) => {
          if (event.key === "f") fit(false);
          if (inCamera) return;
          if (["ArrowLeft", "ArrowRight"].includes(event.key))
            turn(event.key === "ArrowLeft" ? -0.2 : 0.2);
          if (["ArrowUp", "ArrowDown"].includes(event.key)) {
            tab.tilt = Math.max(
              -1.5,
              Math.min(
                1.5,
                tab.tilt + (event.key === "ArrowUp" ? 0.15 : -0.15),
              ),
            );
            renderer.current?.draw();
          }
        }}
      />
      {cutscene && (
        <CutsceneTimeline
          key={tab.uid + cutscene}
          id={cutscene}
          show={showCutscene}
          frameCameras={() => renderer.current?.fitCutscene()}
          close={() => {
            studio.set({ cutscene: null });
            ref.current?.focus();
          }}
        />
      )}
      <Toolbar>
        <small>{status}</small>
        <small>
          {inCamera
            ? "Choose Outside to move around"
            : "WASD move · Q/E height · Shift fast"}
        </small>
        <Button
          title="Hold right mouse and scroll to change speed · Click to reset"
          onClick={() => setSpeed(studio.sceneDefault)}
        >
          Speed · {+studio.sceneSpeed.toFixed(2)}×
        </Button>
        <span className="flexible-spacer" />
        <Button onClick={bookmark}>Bookmark</Button>
        <Button
          disabled={!tab.bookmark}
          onClick={() => {
            leaveCamera();
            Object.assign(tab, tab.bookmark);
            renderer.current?.draw();
          }}
        >
          Recall
        </Button>
      </Toolbar>
      {tab.previewModel ? (
        <div className="scene-event-log">
          <p>Model preview only · No indexed scene placement required.</p>
          <AssetLink id={"model:" + tab.previewModel} />
        </div>
      ) : (
        <div className="scene-event-log">
          <Button onClick={() => studio.open("events")}>
            Scripts & events · Read only
          </Button>
          {selected.kind === "trigger" ? (
            <>
              <p>
                Kind {selected.type} · Action {selected.action} · Mode{" "}
                {selected.mode} · Parameter {selected.parameter}
              </p>
              {selected.type === 8 ? (
                <AssetLink id={"scene:" + selected.mode}>
                  Possible exit → {sceneName(selected.mode)}
                </AssetLink>
              ) : (
                <p>Unresolved handler · Trace stops here</p>
              )}
            </>
          ) : selected.handler ? (
            <p>
              Instance selector {selected.selector} · Update value{" "}
              {selected.handler} · Open Events for callback evidence
            </p>
          ) : selected.spawn ? (
            <p>
              Scripts use actor({selected.index}) for this character
              {spawned === selected.index
                ? ` and spawnActor(${selected.spawn.id}) to add it.`
                : `. spawnActor(${selected.spawn.id}) adds actor ${spawned}, which has the same ID.`}
            </p>
          ) : (
            <p>Select an object or trigger to inspect its stored fields.</p>
          )}
        </div>
      )}
    </div>
  );
}
