import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { routeId } from "../catalog.ts";

// The desktop reads the existing viewer's personal review store only when
// this dialog opens. The server never reads local viewer preferences.
export function PromoteReviewsDialog() {
  const studio = useStudio(),
    [selected, choose] = useState<string[]>([]),
    [query, filter] = useState("");
  const list = modelViewer()
    .reviews()
    .flatMap(([key, value]) => {
      const [model, clip] = key.split("/");
      const id = clip ? routeId(model, clip) : "model:" + model;
      if (!studio.catalog.records.has(id)) return [];
      return [{ id, value }];
    });
  const visible = list.filter(({ id, value }) =>
    [id, value.name, value.tags, value.description]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const pending = list.filter(({ id }) => selected.includes(id));
  const changed = pending.filter(({ id }) => studio.project?.reviews?.[id]);
  return (
    <>
      <p>
        Choose which local model or animation details to copy to this project.
        Other people with the project can read them. These copies are excluded
        from packages.
      </p>
      {!list.length ? (
        <p>
          No personal details found for this ROM. Edit a model or animation name
          in Models first.
        </p>
      ) : (
        <>
          <SearchInput
            placeholder="Filter names, tags or IDs"
            aria-label="Filter personal details"
            value={query}
            onChange={(event) => filter(event.target.value)}
          />
          <div className="review-selection-list">
            {visible.map(({ id, value }) => (
              <Checkbox
                key={id}

                checked={selected.includes(id)}
                disabled={selected.length >= 512 && !selected.includes(id)}
                onChange={(checked) =>
                  choose(
                    checked
                      ? [...selected, id]
                      : selected.filter((selectedId) => selectedId !== id),
                  )
                }
              >
                <span>
                  <strong>{value.name || "Unnamed"}</strong>
                  {value.confirmed ? " · Confirmed" : ""}
                  <small>{id}</small>
                  {value.tags && <small>{value.tags}</small>}
                  {value.description && <small>{value.description}</small>}
                </span>
              </Checkbox>
            ))}
          </div>
          {changed.length > 0 && (
            <p className="warning-message">
              Replaces {changed.length} existing project reviews.
            </p>
          )}
          <Button
            primary
            disabled={studio.busy || studio.readOnly || !pending.length}
            onClick={async () => {
              if (
                await studio.edit(
                  "Promote personal details",
                  pending.map(({ id, value }) => ({
                    target: "review:" + id,
                    value,
                  })),
                )
              )
                studio.open("changes");
            }}
          >
            Copy to project · {pending.length}
          </Button>
        </>
      )}
    </>
  );
}
