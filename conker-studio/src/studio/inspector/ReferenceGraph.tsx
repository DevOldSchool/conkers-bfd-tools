import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { useState } from "react";
import { walk } from "../scenes/logic.ts";

export function ReferenceGraph({ id }: { id: string }) {
  const studio = useStudio(),
    [direction, set] = useState<"incoming" | "outgoing">("outgoing"),
    [open, expand] = useState(new Set([id])),
    [query, filter] = useState("");
  const prop = direction === "incoming" ? "from" : "to";
  const seen = new Set([id]);
  let remaining = 120;
  function node(key: string, depth: number) {
    const edges = walk(studio.catalog, key, { direction, query, limit: 50 });
    const result = [];
    for (const [i, edge] of edges.results.entries()) {
      if (remaining-- <= 0) break;
      const child = edge[prop],
        repeated = seen.has(child);
      seen.add(child);
      const children =
        !repeated &&
        !edge.missing &&
        depth < 5 &&
        studio.catalog.refs(child)[direction].length > 0;
      result.push(
        <li key={child + i}>
          <small>
            {edge.role} · {edge.evidence}
            {edge.missing
              ? " · Missing target"
              : repeated
                ? " · Already listed"
                : ""}
          </small>
          <div className="control-row">
            {children && (
              <Button
                aria-label={"Expand " + child}
                active={open.has(child)}
                onClick={() => {
                  const next = new Set(open);
                  next.has(child) ? next.delete(child) : next.add(child);
                  expand(next);
                }}
              >
                {open.has(child) ? "−" : "+"}
              </Button>
            )}
            <AssetLink
              id={child}
              part={edge.part}
              time={prop === "from" ? edge.time : undefined}
            />
          </div>
          {children && open.has(child) && node(child, depth + 1)}
        </li>,
      );
    }
    return (
      <ul className="reference-graph">
        {result}
        {(edges.more || remaining <= 0) && (
          <li>Limited view · Narrow the filter or use the full list</li>
        )}
      </ul>
    );
  }
  return (
    <>
      <SegmentedControl
        values={["incoming", "outgoing"]}
        value={direction}
        onChange={set}
      />
      <input
        aria-label="Filter graph edges"
        type="search"
        value={query}
        placeholder="Role, source, evidence or target"
        onChange={(event) => filter(event.target.value)}
      />
      <b>{studio.catalog.get(id).label}</b>
      {node(id, 1)}
      <small>
        Expand up to five steps. Repeated records link to the same asset.
      </small>
    </>
  );
}
