import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { selection, toggleSelection } from "./placements.ts";
import { sceneName } from "../catalog.ts";
import { sceneRecords } from "./sceneRecords.ts";

const layerLabels = {
  initial: "Level geometry",
  scenery: "Scenery",
  placement: "Objects",
  hidden: "Hidden placements",
  spawn: "Spawn points",
  trigger: "Triggers",
  collision: "Collision",
  surfaces: "Collision triangles",
  sphere: "Stored scene bounds",
  camera: "Camera points",
  draft: "Project drafts",
};
export function SceneObjectTree() {
  const studio = useStudio(),
    tab = studio.tab,
    selected = studio.catalog.get(studio.tab.id);
  const all = sceneRecords(studio, selected.scene).filter((row) =>
    row.search.includes(tab.query.toLowerCase()),
  );
  const rows = all.filter((row) => !row.file),
    programs = all.filter((row) => row.file),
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
        <small>Y up · World units · Trigger bounds approximate</small>
      </details>
      <details>
        <summary>Scripts & events · {programs.length}</summary>
        {programs.map((row) => (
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
                {row.drawEnabled === false ? " · Hidden" : ""}
              </small>
            </span>
          </Button>
        )}
      />
    </>
  );
}
