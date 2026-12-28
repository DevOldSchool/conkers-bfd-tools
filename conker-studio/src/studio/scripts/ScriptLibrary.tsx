import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import type { Asset } from "../types.ts";
import { sceneName, scriptSpace } from "../catalog.ts";
import { scriptScenes } from "./scriptScenes.ts";

const kinds = {
  program: "Event programs",
  script: "Scene scripts",
  behavior: "Actor behavior",
};
// Event programs come first because they have a readable view.
const kindOrder = Object.keys(kinds);

function whereUsed(row: Asset) {
  if (row.kind === "behavior") return "Shared by actors";
  const [first, ...more] = scriptScenes(row);
  if (first == null) return "No scene lists it";
  return sceneName(first) + (more.length ? " +" + more.length : "");
}

/** Every script in the game, with filters for its type and scene. */
export function ScriptLibrary() {
  const studio = useStudio(),
    tab = studio.tab;
  const all = studio.catalog.search({
    space: scriptSpace,
    limit: 100000,
  }).results;
  const scenes = [...new Set(all.flatMap(scriptScenes))].sort((a, b) => a - b);
  const rows = studio.catalog
    .search({
      space: scriptSpace,
      kind: tab.kind,
      query: tab.query,
      limit: 100000,
    })
    .results.filter(
      (row) =>
        !tab.category || scriptScenes(row).includes(Number(tab.category)),
    )
    .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind));
  const selected = studio.row;
  const isSelectionHidden =
    selected?.space === scriptSpace &&
    !rows.slice(0, tab.listLimit).some((row) => row.id === selected.id);
  const scriptRow = (row: Asset, isPinned = false) => (
    <Button
      className={"asset-row" + (isPinned ? " open-asset" : "")}
      key={row.id}
      icon="FileCode2"
      active={tab.id === row.id}
      onClick={() => studio.go(row.id)}
    >
      <span>
        {row.label}
        <small>
          {whereUsed(row)}
          {studio.edited[row.id] ? " · Edited" : ""}
        </small>
      </span>
    </Button>
  );
  return (
    <>
      <h4>Script library</h4>
      <SearchInput
        aria-label="Filter scripts"
        placeholder="Number, scene or ID"
        value={tab.query}
        onChange={(event) => studio.set({ query: event.target.value })}
      />
      <select
        aria-label="Script type"
        value={tab.kind || ""}
        onChange={(event) =>
          studio.set({ kind: event.target.value, scroll: 0 })
        }
      >
        <option value="">All scripts</option>
        {Object.entries(kinds).map(([kind, label]) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Script scene"
        value={tab.category || ""}
        onChange={(event) =>
          studio.set({ category: event.target.value, scroll: 0 })
        }
      >
        <option value="">All scenes</option>
        {scenes.map((scene) => (
          <option key={scene} value={scene}>
            {sceneName(scene)}
          </option>
        ))}
      </select>
      <small>{rows.length.toLocaleString()} results</small>
      {isSelectionHidden && (
        <>
          <small>Open now</small>
          {scriptRow(selected, true)}
          <small>Results</small>
        </>
      )}
      <ExpandableList
        pagination={{
          limit: tab.listLimit,
          onChange: (listLimit) => studio.set({ listLimit }),
        }}
        rows={rows}
        render={(row) => scriptRow(row)}
      />
    </>
  );
}
