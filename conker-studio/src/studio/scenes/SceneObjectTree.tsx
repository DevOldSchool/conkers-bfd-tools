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
  const c = useStudio(),
    t = c.tab,
    r = c.cat.get(c.tab.id);
  const all = sceneRecords(c, r.scene).filter((v) =>
    v.search.includes(t.query.toLowerCase()),
  );
  const rows = all.filter((r) => !r.file),
    programs = all.filter((r) => r.file),
    layersShown = Object.keys(layerLabels).filter((k) => t.layers[k]).length;
  return (
    <>
      <h4>Scene library</h4>
      <select
        aria-label="Scene"
        value={r.scene}
        onChange={(e) => {
          c.set({ center: null, query: "", bookmark: null });
          c.go("scene:" + e.target.value);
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
        value={t.query}
        onChange={(e) => c.set({ query: e.target.value })}
      />
      <details>
        <summary>Viewport layers · {layersShown} shown</summary>
        {Object.entries(layerLabels).map(([k, v]) => (
          <Checkbox
            className="scene-layer-toggle"
            key={k}
            checked={!!t.layers[k]}
            onChange={() =>
              c.set({ layers: { ...t.layers, [k]: !t.layers[k] } })
            }
          >
            {v}
          </Checkbox>
        ))}
        {t.layers.collision && (
          <small>
            Green cylinders show pickup checks at placed positions with default
            player scale.
          </small>
        )}
        {t.layers.surfaces && (
          <small>
            Gold wireframes show collision input before runtime filtering and
            motion.
          </small>
        )}
        <small>Y up · World units · Trigger bounds approximate</small>
      </details>
      <details>
        <summary>Scripts & events · {programs.length}</summary>
        {programs.map((x) => (
          <AssetLink key={x.id} id={x.id} />
        ))}
      </details>
      <h4>Records · {rows.length}</h4>
      <ExpandableList
        pagination={{
          limit: c.tab.listLimit,
          onChange: (listLimit) => c.set({ listLimit }),
        }}
        rows={rows}
        render={(x) => (
          <Button
            className="asset-row"
            key={x.id}
            icon={
              x.model ? "Box" : x.kind === "trigger" ? "Workflow" : "CircleDot"
            }
            active={selection(t).includes(x.id)}
            onClick={(e) => toggleSelection(c, x.id, e.shiftKey)}
          >
            <span>
              {x.label}
              <small>
                {x.id}
                {x.drawEnabled === false ? " · Hidden" : ""}
              </small>
            </span>
          </Button>
        )}
      />
    </>
  );
}
