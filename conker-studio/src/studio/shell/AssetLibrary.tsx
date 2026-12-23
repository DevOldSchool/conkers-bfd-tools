import type { Asset } from "../types.ts";
import { useStudio } from "../StudioContext.ts";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";

export function AssetLibrary() {
  const studio = useStudio(),
    tab = studio.tab,
    texture = studio.space === 1;
  const isUnstaged = (id: string) =>
    !!studio.textureDrafts.drafts.get(id)?.isChanged;
  const rows = studio.catalog
    .search({
      space: studio.space,
      kind: tab.kind,
      query: tab.query,
      limit: 100000,
    })
    .results.filter(
      (row) =>
        !texture ||
        ((!tab.category ||
          (tab.category === "Scenery"
            ? row.scenery
            : tab.category === row.category)) &&
          (!tab.status ||
            (tab.status === "Project"
              ? !!studio.edited[row.id]
              : tab.status === "Editing"
                ? isUnstaged(row.id)
                : tab.status === "HD"
                  ? !!row.hd
                  : tab.status === "Unmatched"
                    ? row.hashes.length && !row.hd
                    : !row.hashes.length))),
    );
  // Search can open an asset that these filters or the page limit leave out.
  const selected = studio.row,
    isSelectionHidden =
      selected?.space === studio.space &&
      !rows.slice(0, tab.listLimit).some((row) => row.id === selected.id);
  const assetRow = (row: Asset, isPinned = false) => (
    <Button
      className={"asset-row" + (isPinned ? " open-asset" : "")}
      key={row.id}
      active={tab.id === row.id}
      onClick={() => studio.go(row.id)}
    >
      {texture ? (
        <AssetThumbnail image={row.image} />
      ) : (
        <Icon name="AudioLines" />
      )}
      <span>
        {row.label}
        <small>
          {texture
            ? row.w +
              "×" +
              row.h +
              " · " +
              row.format +
              (isUnstaged(row.id)
                ? " · Unstaged"
                : studio.edited[row.id]
                  ? " · Project"
                  : row.hd
                    ? " · HD"
                    : "")
            : row.id +
              " · " +
              (row.format || "Event") +
              (row.frames
                ? " · " + (row.frames / row.rate).toFixed(2) + " s"
                : "")}
        </small>
      </span>
    </Button>
  );
  return (
    <>
      <h4>{texture ? "Texture" : "Sound"} library</h4>
      <SearchInput
        aria-label={texture ? "Filter textures" : "Filter audio"}
        placeholder={
          texture ? "ID, size, hash or format" : "Name, bank, ID or format"
        }
        value={tab.query}
        onChange={(event) => studio.set({ query: event.target.value })}
      />
      {texture && (
        <>
          <select
            aria-label="Texture category"
            value={tab.category || ""}
            onChange={(event) =>
              studio.set({ category: event.target.value, scroll: 0 })
            }
          >
            <option value="">All images</option>
            {Object.entries(studio.catalog.categories).map(
              ([category, count]) => (
                <option value={category} key={category}>
                  {category} · {count.toLocaleString()}
                </option>
              ),
            )}
          </select>
          <select
            aria-label="Replacement status"
            value={tab.status || ""}
            onChange={(event) =>
              studio.set({ status: event.target.value, scroll: 0 })
            }
          >
            <option value="">All layers</option>
            <option value="HD">HD matched</option>
            <option value="Unmatched">No pack match</option>
            <option value="Project">Project override</option>
            <option value="Editing">Unstaged edits</option>
            <option value="Storage">No verified key</option>
          </select>
        </>
      )}
      {!texture && (
        <select
          aria-label="Audio type"
          value={tab.kind || ""}
          onChange={(event) => studio.set({ kind: event.target.value })}
        >
          <option value="">All audio</option>
          {["sound", "bank", "sample", "stream", "sequence"].map((kind) => (
            <option key={kind}>{kind}</option>
          ))}
        </select>
      )}
      <small>
        {rows.length.toLocaleString()} results ·{" "}
        {texture ? tab.category || "Indexed images" : "US audio"}
      </small>
      {isSelectionHidden && (
        <>
          <small>Open now</small>
          {assetRow(selected, true)}
          <small>Results</small>
        </>
      )}
      <ExpandableList
        pagination={{
          limit: studio.tab.listLimit,
          onChange: (listLimit) => studio.set({ listLimit }),
        }}
        rows={rows}
        render={(row) => assetRow(row)}
      />
    </>
  );
}
