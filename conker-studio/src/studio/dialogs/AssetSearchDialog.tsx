import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import type { AssetCollection } from "../controller/StudioController.ts";
import { updateStoredList } from "../storedList.ts";
import type { Asset } from "../types.ts";
import { previewPlacement } from "../scenes/placements.ts";
import { useState } from "react";
import { spaces } from "../catalog.ts";

export function AssetSearchDialog({ placing = false }: { placing?: boolean }) {
  const c = useStudio(),
    [query, setQuery] = useState(""),
    [kind, choose] = useState(placing ? "model" : ""),
    [stars, setStars] = useState(false);
  const [status, setStatus] = useState("");
  const [collection, setCollection] = useState(""),
    [showOnly, only] = useState(false),
    [name, rename] = useState("");
  const groups = c.collections;
  const group = groups.find((g) => g.name === collection);
  function save(change: (items: AssetCollection[]) => AssetCollection[]) {
    c.collections = updateStoredList("studio-collections", change);
    c.update();
  }
  function create() {
    const k = name.trim();
    if (!k || groups.some((g) => g.name === k)) {
      return;
    }

    save((items) =>
      items.some((g) => g.name === k)
        ? items
        : [...items, { name: k, ids: [] }],
    );
    setCollection(k);
    rename("");
    only(false);
  }
  function include(id: string) {
    const isMember = group?.ids.includes(id);
    save((items) =>
      items.map((x) => {
        if (x.name !== group?.name) {
          return x;
        }

        const others = x.ids.filter((k) => k !== id);
        return { ...x, ids: isMember ? others : [...others, id] };
      }),
    );
  }
  const compatible = (r: Asset) =>
    r.kind === "model" &&
    (r.key.startsWith("03-") ||
      r.key.startsWith("04-" + String(c.row?.scene).padStart(4, "0") + "-"));
  const results = c.cat
    .search({ query: query, kind, limit: 100000 })
    .results.filter(
      (r) =>
        (!status ||
          (status === "staged"
            ? !!c.edited[r.id]
            : status === "hd"
              ? !!r.hd
              : status === "place"
                ? compatible(r)
                : c.affected?.includes(r.id))) &&
        (!stars || c.favorites.has(r.id)) &&
        (!showOnly || !group || group.ids.includes(r.id)) &&
        (!placing || compatible(r)),
    );
  return (
    <>
      <SearchInput
        aria-label="Search all assets"
        placeholder="Search all assets by name, ID, type or hash"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.length) {
            e.preventDefault();
            e.stopPropagation();
            const first = results[0];
            if (placing) {
              c.run(() => previewPlacement(c, [first]));
            } else {
              c.go(first.id);
            }
          }
        }}
      />
      {placing && (
        <p>
          Scene {c.row?.scene} · Compatible props and scenery. Enter previews
          placement at the snapped camera pivot.
        </p>
      )}
      {!placing && (
        <details>
          <summary>Local collections</summary>
          <div className="control-row">
            <input
              maxLength={50}
              aria-label="Collection name"
              value={name}
              placeholder="New collection"
              onChange={(e) => rename(e.target.value)}
            />
            <Button
              onClick={create}
              disabled={
                !name.trim() || groups.some((g) => g.name === name.trim())
              }
            >
              Create collection
            </Button>
          </div>
          <select
            aria-label="Active collection"
            value={collection}
            onChange={(e) => setCollection(e.target.value)}
          >
            <option value="">Choose collection</option>
            {groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name} · {g.ids.length}
              </option>
            ))}
          </select>
          {group && (
            <Checkbox checked={showOnly} onChange={only}>
              Only members
            </Checkbox>
          )}
        </details>
      )}
      {!placing && (
        <div className="control-row">
          <select
            aria-label="Asset type"
            value={kind}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All types</option>
            {[...new Set(c.cat.list.map((r) => r.kind))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            aria-label="Asset status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All states</option>
            <option value="hd">HD match</option>
            <option value="staged">Overridden</option>
            <option value="affected">Last change</option>
            {c.space === 3 && <option value="place">Placeable here</option>}
          </select>
          <Button active={stars} onClick={() => setStars(!stars)}>
            ★ Starred
          </Button>
          <small>{results.length.toLocaleString()} results</small>
        </div>
      )}
      {c.space === 3 && c.tab.edit && (
        <div
          className="placement-drop-zone"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("application/x-studio-asset")) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            const r = c.cat.records.get(
              e.dataTransfer.getData("application/x-studio-asset"),
            );
            if (!r || !compatible(r)) {
              c.note(
                "Choose a compatible prop or scenery model for this scene",
              );
              return;
            }
            c.run(() => previewPlacement(c, [r]));
          }}
        >
          Drop a model here or choose Place to preview it in Scene{" "}
          {c.row?.scene}
        </div>
      )}
      <ExpandableList
        key={query + kind + stars + status}
        rows={results}
        render={(r) => (
          <div
            className="control-row"
            key={r.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-studio-asset", r.id);
              e.dataTransfer.effectAllowed = "copy";
            }}
          >
            <AssetThumbnail
              model={r.kind === "model" ? r.key : null}
              image={r.kind === "texture" ? r.image : null}
              kind={r.kind}
            />
            {placing ? (
              <Button
                className="navigation-link"
                onClick={() => previewPlacement(c, [r])}
              >
                Place {r.label} · {r.key}
              </Button>
            ) : (
              <>
                <AssetLink id={r.id}>
                  <span>
                    {r.review?.name || r.label}
                    <small>
                      {r.review?.name ? r.label + " · " : ""}
                      {spaces[r.space]} · {r.id}
                    </small>
                  </span>
                </AssetLink>
                <Button
                  aria-label={"Star " + r.id}
                  active={c.favorites.has(r.id)}
                  onClick={() => c.star(r.id)}
                >
                  ★
                </Button>
                {group && (
                  <Button
                    onClick={() => include(r.id)}
                    active={group.ids.includes(r.id)}
                  >
                    {group.ids.includes(r.id) ? "Remove" : "Add"}
                  </Button>
                )}
                {c.space === 3 && c.tab.edit && r.kind === "model" && (
                  <Button
                    disabled={!compatible(r)}
                    title={
                      compatible(r)
                        ? "Place model"
                        : "No verified placement format"
                    }
                    onClick={() => previewPlacement(c, [r])}
                  >
                    Place
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      />
    </>
  );
}
