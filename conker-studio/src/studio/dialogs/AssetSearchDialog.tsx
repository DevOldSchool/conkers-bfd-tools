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
  const studio = useStudio(),
    [query, setQuery] = useState(""),
    [kind, choose] = useState(placing ? "model" : ""),
    [stars, setStars] = useState(false);
  const [status, setStatus] = useState("");
  const [collection, setCollection] = useState(""),
    [showOnly, only] = useState(false),
    [name, rename] = useState("");
  const groups = studio.collections;
  const group = groups.find((group) => group.name === collection);
  function save(change: (items: AssetCollection[]) => AssetCollection[]) {
    studio.collections = updateStoredList("studio-collections", change);
    studio.update();
  }
  function create() {
    const trimmed = name.trim();
    if (!trimmed || groups.some((group) => group.name === trimmed)) {
      return;
    }

    save((items) =>
      items.some((group) => group.name === trimmed)
        ? items
        : [...items, { name: trimmed, ids: [] }],
    );
    setCollection(trimmed);
    rename("");
    only(false);
  }
  function include(id: string) {
    const isMember = group?.ids.includes(id);
    save((items) =>
      items.map((item) => {
        if (item.name !== group?.name) {
          return item;
        }

        const others = item.ids.filter((memberId) => memberId !== id);
        return { ...item, ids: isMember ? others : [...others, id] };
      }),
    );
  }
  const compatible = (row: Asset) =>
    row.kind === "model" &&
    (row.key.startsWith("03-") ||
      row.key.startsWith(
        "04-" + String(studio.row?.scene).padStart(4, "0") + "-",
      ));
  const results = studio.catalog
    .search({ query, kind, limit: 100000 })
    .results.filter(
      (row) =>
        (!status ||
          (status === "staged"
            ? !!studio.edited[row.id]
            : status === "hd"
              ? !!row.hd
              : status === "place"
                ? compatible(row)
                : studio.affected?.includes(row.id))) &&
        (!stars || studio.favorites.has(row.id)) &&
        (!showOnly || !group || group.ids.includes(row.id)) &&
        (!placing || compatible(row)),
    );
  return (
    <>
      <SearchInput
        aria-label="Search all assets"
        placeholder="Search all assets by name, ID, type or hash"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && results.length) {
            event.preventDefault();
            event.stopPropagation();
            const first = results[0];
            if (placing) {
              studio.run(() => previewPlacement(studio, [first]));
            } else {
              studio.go(first.id);
            }
          }
        }}
      />
      {placing && (
        <p>
          Scene {studio.row?.scene} · Compatible props and scenery. Enter
          previews placement at the snapped camera pivot.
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
              onChange={(event) => rename(event.target.value)}
            />
            <Button
              onClick={create}
              disabled={
                !name.trim() ||
                groups.some((group) => group.name === name.trim())
              }
            >
              Create collection
            </Button>
          </div>
          <select
            aria-label="Active collection"
            value={collection}
            onChange={(event) => setCollection(event.target.value)}
          >
            <option value="">Choose collection</option>
            {groups.map((group) => (
              <option key={group.name} value={group.name}>
                {group.name} · {group.ids.length}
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
            onChange={(event) => choose(event.target.value)}
          >
            <option value="">All types</option>
            {[...new Set(studio.catalog.list.map((row) => row.kind))].map(
              (kind) => (
                <option key={kind}>{kind}</option>
              ),
            )}
          </select>
          <select
            aria-label="Asset status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">All states</option>
            <option value="hd">HD match</option>
            <option value="staged">Overridden</option>
            <option value="affected">Last change</option>
            {studio.space === 3 && (
              <option value="place">Placeable here</option>
            )}
          </select>
          <Button active={stars} onClick={() => setStars(!stars)}>
            ★ Starred
          </Button>
          <small>{results.length.toLocaleString()} results</small>
        </div>
      )}
      {studio.space === 3 && studio.tab.edit && (
        <div
          className="placement-drop-zone"
          onDragOver={(event) => {
            if (
              event.dataTransfer.types.includes("application/x-studio-asset")
            ) {
              event.preventDefault();
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            const row = studio.catalog.records.get(
              event.dataTransfer.getData("application/x-studio-asset"),
            );
            if (!row || !compatible(row)) {
              studio.note(
                "Choose a compatible prop or scenery model for this scene",
              );
              return;
            }
            studio.run(() => previewPlacement(studio, [row]));
          }}
        >
          Drop a model here or choose Place to preview it in Scene{" "}
          {studio.row?.scene}
        </div>
      )}
      <ExpandableList
        key={query + kind + stars + status}
        rows={results}
        render={(row) => (
          <div
            className="control-row"
            key={row.id}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData("application/x-studio-asset", row.id);
              event.dataTransfer.effectAllowed = "copy";
            }}
          >
            <AssetThumbnail
              model={row.kind === "model" ? row.key : null}
              image={row.kind === "texture" ? row.image : null}
              kind={row.kind}
            />
            {placing ? (
              <Button
                className="navigation-link"
                onClick={() => previewPlacement(studio, [row])}
              >
                Place {row.label} · {row.key}
              </Button>
            ) : (
              <>
                <AssetLink id={row.id}>
                  <span>
                    {row.review?.name || row.label}
                    <small>
                      {row.review?.name ? row.label + " · " : ""}
                      {spaces[row.space]} · {row.id}
                    </small>
                  </span>
                </AssetLink>
                <Button
                  aria-label={"Star " + row.id}
                  active={studio.favorites.has(row.id)}
                  onClick={() => studio.star(row.id)}
                >
                  ★
                </Button>
                {group && (
                  <Button
                    onClick={() => include(row.id)}
                    active={group.ids.includes(row.id)}
                  >
                    {group.ids.includes(row.id) ? "Remove" : "Add"}
                  </Button>
                )}
                {studio.space === 3 &&
                  studio.tab.edit &&
                  row.kind === "model" && (
                    <Button
                      disabled={!compatible(row)}
                      title={
                        compatible(row)
                          ? "Place model"
                          : "No verified placement format"
                      }
                      onClick={() => previewPlacement(studio, [row])}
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
