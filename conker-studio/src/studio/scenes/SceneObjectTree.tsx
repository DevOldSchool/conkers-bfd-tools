import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { selection, toggleSelection } from "./placements.ts";
import type { Asset } from "../types.ts";
import { sceneName } from "../catalog.ts";
import { triggerKindName } from "./triggerKinds.ts";
import { sceneRecords, sceneScripts, offAtStart } from "./sceneRecords.ts";

const layerLabels = {
  initial: "Level geometry",
  scenery: "Scenery",
  placement: "Objects",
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
  const rows = records.filter(matches),
    scripts = sceneScripts(studio, selected.scene).filter(matches),
    layersShown = Object.keys(layerLabels).filter(
      (layer) => tab.layers[layer],
    ).length;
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
      <details>
        <summary>Scripts & events · {scripts.length}</summary>
        {scripts.map((row) => (
          <AssetLink key={row.id} id={row.id} />
        ))}
      </details>
      <h4>Records · {rows.length}</h4>
      <ExpandableList
        pagination={{
          limit: studio.tab.listLimit,
          onChange: (listLimit) => studio.set({ listLimit }),
        }}
        rows={rows}
        render={(row) => (
          <Button
            className="asset-row"
            key={row.id}
            icon={
              row.model
                ? "Box"
                : row.kind === "trigger"
                  ? "Workflow"
                  : "CircleDot"
            }
            active={selection(tab).includes(row.id)}
            onClick={(event) => toggleSelection(studio, row.id, event.shiftKey)}
          >
            <span>
              {row.label}
              <small>
                {row.id}
                {row.drawEnabled === false
                  ? " · Hidden"
                  : offAtStart(row)
                    ? " · Off at start"
                    : ""}
              </small>
            </span>
          </Button>
        )}
      />
    </>
  );
}
