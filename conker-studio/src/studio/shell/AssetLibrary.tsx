import type { Asset } from "../types.ts";
import { useStudio } from "../StudioContext.ts";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";

export function AssetLibrary() {
  const c = useStudio(),
    t = c.tab,
    texture = c.space === 1;
  const rows = c.cat
    .search({ space: c.space, kind: t.kind, query: t.query, limit: 100000 })
    .results.filter(
      (r) =>
        !texture ||
        ((!t.category ||
          (t.category === "Scenery" ? r.scenery : t.category === r.category)) &&
          (!t.status ||
            (t.status === "Project"
              ? !!c.edited[r.id]
              : t.status === "HD"
                ? !!r.hd
                : t.status === "Unmatched"
                  ? r.hashes.length && !r.hd
                  : !r.hashes.length))),
    );
  // Search can open an asset that these filters or the page limit leave out.
  const selected = c.row,
    isSelectionHidden =
      selected?.space === c.space &&
      !rows.slice(0, t.listLimit).some((r) => r.id === selected.id);
  const assetRow = (r: Asset, isPinned = false) => (
    <Button
      className={"asset-row" + (isPinned ? " open-asset" : "")}
      key={r.id}
      active={t.id === r.id}
      onClick={() => c.go(r.id)}
    >
      {texture ? (
        <AssetThumbnail image={r.image} />
      ) : (
        <Icon name="AudioLines" />
      )}
      <span>
        {r.label}
        <small>
          {texture
            ? r.w +
              "×" +
              r.h +
              " · " +
              r.format +
              (c.edited[r.id] ? " · Project" : r.hd ? " · HD" : "")
            : r.id +
              " · " +
              (r.format || "Event") +
              (r.frames ? " · " + (r.frames / r.rate).toFixed(2) + " s" : "")}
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
        value={t.query}
        onChange={(e) => c.set({ query: e.target.value })}
      />
      {texture && (
        <>
          <select
            aria-label="Texture category"
            value={t.category || ""}
            onChange={(e) => c.set({ category: e.target.value, scroll: 0 })}
          >
            <option value="">All images</option>
            {Object.entries(c.cat.categories).map(([k, n]) => (
              <option value={k} key={k}>
                {k} · {n.toLocaleString()}
              </option>
            ))}
          </select>
          <select
            aria-label="Replacement status"
            value={t.status || ""}
            onChange={(e) => c.set({ status: e.target.value, scroll: 0 })}
          >
            <option value="">All layers</option>
            <option value="HD">HD matched</option>
            <option value="Unmatched">No pack match</option>
            <option value="Project">Project override</option>
            <option value="Storage">No verified key</option>
          </select>
        </>
      )}
      {!texture && (
        <select
          aria-label="Audio type"
          value={t.kind || ""}
          onChange={(e) => c.set({ kind: e.target.value })}
        >
          <option value="">All audio</option>
          {["sound", "bank", "sample", "stream", "sequence"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      )}
      <small>
        {rows.length.toLocaleString()} results ·{" "}
        {texture ? t.category || "Indexed images" : "US audio"}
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
          limit: c.tab.listLimit,
          onChange: (listLimit) => c.set({ listLimit }),
        }}
        rows={rows}
        render={(r) => assetRow(r)}
      />
    </>
  );
}
