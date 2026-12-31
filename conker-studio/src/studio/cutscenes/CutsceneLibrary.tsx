import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { sceneName } from "../catalog.ts";
import { clock } from "../scenes/cutscene.ts";
import { editedLength } from "../scenes/cutsceneEdit.ts";
import { cutsceneName } from "../scripts/referenceNames.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { findCutscenes } from "./findCutscenes.ts";
import { openCutscene } from "./openCutscene.ts";

/** The cutscenes of every scene, by scene, number and what is said. */
export function CutsceneLibrary() {
  const studio = useStudio(),
    tab = studio.tab;
  const all = findCutscenes(studio.catalog, ""),
    scenes = [...new Set(all.map(({ scene }) => scene))].sort((a, b) => a - b),
    rows = findCutscenes(studio.catalog, tab.query).filter(
      ({ id, scene }) =>
        (!tab.category || scene === Number(tab.category)) &&
        (!tab.status || studio.edited[id]),
    );
  const selected = studio.row,
    isSelectionHidden =
      selected && !rows.slice(0, tab.listLimit).includes(selected);
  const cutsceneRow = (row: Asset, isPinned = false) => (
    <Button
      className={"asset-row" + (isPinned ? " open-asset" : "")}
      key={row.id}
      icon="Film"
      active={tab.id === row.id}
      onClick={() => openCutscene(studio, row)}
    >
      <span>
        {cutsceneName(row) || "Cutscene " + row.native}
        <small>
          {sceneName(row.scene)} · Cutscene {row.native} ·{" "}
          {clock(editedLength(row, studio.edited[row.id]) - row.start)}
          {studio.edited[row.id] && " · Edited"}
        </small>
      </span>
    </Button>
  );
  return (
    <>
      <h4>Cutscene library</h4>
      <SearchInput
        aria-label="Find a cutscene"
        placeholder="Words, scene or number"
        value={tab.query}
        onChange={(event) => studio.set({ query: event.target.value })}
      />
      <select
        aria-label="Cutscenes of scene"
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
      <select
        aria-label="Which cutscenes"
        value={tab.status || ""}
        onChange={(event) =>
          studio.set({ status: event.target.value, scroll: 0 })
        }
      >
        <option value="">Edited or not</option>
        <option value="Edited">Edited in this project</option>
      </select>
      <small>{rows.length.toLocaleString()} results</small>
      {isSelectionHidden && (
        <>
          <small>Open now</small>
          {cutsceneRow(selected, true)}
          <small>Results</small>
        </>
      )}
      <ExpandableList
        pagination={{
          limit: tab.listLimit,
          onChange: (listLimit) => studio.set({ listLimit }),
        }}
        rows={rows}
        render={(row) => cutsceneRow(row)}
      />
    </>
  );
}
