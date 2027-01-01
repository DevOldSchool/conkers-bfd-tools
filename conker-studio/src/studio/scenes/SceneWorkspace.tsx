import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import type { Tab } from "../types.ts";
import { selection } from "./placements.ts";
import { sceneName } from "../catalog.ts";
import { spawnedActor } from "./characters.ts";
import { SceneViewport } from "./SceneViewport.tsx";
import { SceneViewStatus } from "./SceneViewStatus.tsx";
import { SceneViewTools } from "./SceneViewTools.tsx";
import { useSceneView } from "./useSceneView.ts";

export function SceneWorkspace() {
  const studio = useStudio(),
    tab = studio.tab,
    selected = studio.catalog.get(studio.tab.id),
    view = useSceneView({ scene: selected.scene }),
    spawned =
      selected.spawn &&
      spawnedActor(studio.catalog.actors[selected.scene], selected.spawn.id);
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
      <SceneViewTools view={view} />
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
      <SceneViewport view={view} />
      <SceneViewStatus view={view} />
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
