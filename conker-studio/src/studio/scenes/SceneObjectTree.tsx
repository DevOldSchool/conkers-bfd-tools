import type { MouseEvent } from "react";
import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { selection, toggleSelection } from "./placements.ts";
import type { Asset } from "../types.ts";
import { isCutscene, sceneName } from "../catalog.ts";
import { triggerKindName } from "./triggerKinds.ts";
import { addedLater, isCharacter } from "./characters.ts";
import { clock } from "./cutscene.ts";
import { editedLength } from "./cutsceneEdit.ts";
import { openCutscene } from "../cutscenes/openCutscene.ts";
import { cutsceneName } from "../scripts/referenceNames.ts";
import { sceneRecords, sceneScripts, offAtStart } from "./sceneRecords.ts";

const layerLabels = {
  initial: "Level geometry",
  scenery: "Scenery",
  placement: "Objects",
  character: "Characters",
  laterCharacters: "Characters added later",
  path: "Character paths",
  node: "Navigation graph",
  hidden: "Hidden placements",
  spawn: "Spawn points",
  trigger: "Triggers",
  disabledTriggers: "Triggers off at start",
  collision: "Collision",
  surfaces: "Collision triangles",
  sphere: "Look-at points",
  camera: "Camera points",
  draft: "Project drafts",
};
export function SceneObjectTree() {
  const studio = useStudio(),
    tab = studio.tab,
    selected = studio.catalog.get(studio.tab.id);
  const records = sceneRecords(studio, selected.scene);
  const matches = (row: Asset) => row.search.includes(tab.query.toLowerCase());
  // Keep the current choice listed when another scene has none of that kind.
  const triggerKinds = [
    ...new Set([
      ...records.filter((row) => row.kind === "trigger").map((row) => row.type),
      ...(tab.triggerKind == null ? [] : [tab.triggerKind]),
    ]),
  ].sort((a, b) => a - b);
  const matching = records.filter(matches),
    characters = matching.filter(isCharacter),
    nodes = matching.filter((row) => row.node),
    rows = matching.filter((row) => !isCharacter(row) && !row.node),
    scripts = sceneScripts(studio, selected.scene).filter(matches),
    cutscenes = scripts.filter(isCutscene),
    later = records.filter(addedLater).length,
    layersShown = Object.keys(layerLabels).filter(
      (layer) => tab.layers[layer],
    ).length;
  const absent = [
    !records.some((row) => row.path) && "no character paths",
    !records.some((row) => row.node) && "no navigation graph",
  ]
    .filter(Boolean)
    .join(" and ");
  const recordRow = (
    row: Asset,
    onClick: (event: MouseEvent<HTMLButtonElement>) => void,
  ) => (
    <Button
      className="asset-row"
      key={row.id}
      icon={
        row.model ? "Box" : row.kind === "trigger" ? "Workflow" : "CircleDot"
      }
      active={selection(tab).includes(row.id)}
      onClick={onClick}
    >
      <span>
        {row.label}
        <small>
          {row.id}
          {row.drawEnabled === false
            ? " · Hidden"
            : offAtStart(row)
              ? " · Off at start"
              : addedLater(row)
                ? " · Added later"
                : ""}
        </small>
      </span>
    </Button>
  );
  return (
    <>
      <h4>Scene library</h4>
      <select
        aria-label="Scene"
        value={selected.scene}
        onChange={(event) => {
          studio.set({ center: null, query: "", bookmark: null });
          studio.go("scene:" + event.target.value);
        }}
      >
        {Array.from({ length: 69 }, (_, i) => (
          <option key={i} value={i}>
            {sceneName(i)}
          </option>
        ))}
      </select>
      <SearchInput
        aria-label="Find scene or placement"
        placeholder="Filter this scene"
        value={tab.query}
        onChange={(event) => studio.set({ query: event.target.value })}
      />
      <details>
        <summary>Viewport layers · {layersShown} shown</summary>
        {Object.entries(layerLabels).map(([layer, label]) => (
          <Checkbox
            className="scene-layer-toggle"
            key={layer}
            checked={!!tab.layers[layer]}
            onChange={() =>
              studio.set({
                layers: { ...tab.layers, [layer]: !tab.layers[layer] },
              })
            }
          >
            {label}
          </Checkbox>
        ))}
        {tab.layers.trigger && triggerKinds.length > 0 && (
          <label>
            Trigger kind
            <select
              aria-label="Trigger kind"
              value={tab.triggerKind ?? ""}
              onChange={(event) =>
                studio.set({
                  triggerKind:
                    event.target.value === "" ? null : +event.target.value,
                })
              }
            >
              <option value="">All kinds</option>
              {triggerKinds.map((kind) => (
                <option key={kind} value={kind}>
                  {triggerKindName(kind)}
                </option>
              ))}
            </select>
          </label>
        )}
        {tab.layers.character && (
          <small>
            Characters hold the first frame of their starting animation. The
            game runs at most 25 actors at once.
          </small>
        )}
        {tab.layers.collision && (
          <small>
            Green cylinders show pickup checks at placed positions with default
            player scale.
          </small>
        )}
        {tab.layers.surfaces && (
          <small>
            Gold wireframes show collision input before runtime filtering and
            motion.
          </small>
        )}
        <small>Y up · World units</small>
      </details>
      {cutscenes.length > 0 && (
        <details
          open={tab.isCutsceneListOpen}
          onToggle={(event) => {
            const isCutsceneListOpen = event.currentTarget.open;
            if (isCutsceneListOpen !== !!tab.isCutsceneListOpen)
              studio.set({ isCutsceneListOpen });
          }}
        >
          <summary>Cutscenes · {cutscenes.length}</summary>
          {cutscenes.map((row) => (
            <Button
              className="asset-row cutscene-row"
              key={row.id}
              icon="Film"
              title="Open in Cutscenes"
              onClick={() => openCutscene(studio, row)}
            >
              <span>
                {cutsceneName(row) || "Cutscene " + row.native}
                <small>
                  {row.id} ·{" "}
                  {clock(editedLength(row, studio.edited[row.id]) - row.start)}
                </small>
              </span>
            </Button>
          ))}
        </details>
      )}
      {characters.length > 0 && (
        <details open>
          <summary>Characters · {characters.length}</summary>
          {later > 0 && tab.layers.character && (
            <Button
              onClick={() =>
                studio.set({
                  layers: {
                    ...tab.layers,
                    laterCharacters: !tab.layers.laterCharacters,
                  },
                })
              }
            >
              {tab.layers.laterCharacters ? "Hide" : "Show"} characters added
              later · {later}
            </Button>
          )}
          {characters.map((row) =>
            recordRow(row, (event) => {
              toggleSelection(studio, row.id, event.shiftKey);
              // They are too small to find from a view of the whole scene.
              if (!event.shiftKey) void studio.frameScene?.();
            }),
          )}
        </details>
      )}
      <details>
        <summary>Scripts & events · {scripts.length}</summary>
        {scripts.map((row) => (
          <AssetLink key={row.id} id={row.id} />
        ))}
      </details>
      {nodes.length > 0 && (
        <details>
          <summary>Navigation graph · {nodes.length}</summary>
          <ExpandableList
            rows={nodes}
            render={(row) =>
              recordRow(row, (event) =>
                toggleSelection(studio, row.id, event.shiftKey),
              )
            }
          />
        </details>
      )}
      {absent && <p>This scene has {absent}.</p>}
      <h4>Records · {rows.length}</h4>
      <ExpandableList
        pagination={{
          limit: studio.tab.listLimit,
          onChange: (listLimit) => studio.set({ listLimit }),
        }}
        rows={rows}
        render={(row) =>
          recordRow(row, (event) =>
            toggleSelection(studio, row.id, event.shiftKey),
          )
        }
      />
    </>
  );
}
