import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { useState } from "react";
import { walk } from "../scenes/logic.ts";

export function ReferenceGraph({ id }: { id: string }) {
  const c = useStudio(),
    [direction, set] = useState<"incoming" | "outgoing">("outgoing"),
    [open, expand] = useState(new Set([id])),
    [query, filter] = useState("");
  const prop = direction === "incoming" ? "from" : "to";
  const seen = new Set([id]);
  let remaining = 120;
  function node(key: string, depth: number) {
    const edges = walk(c.cat, key, { direction, query, limit: 50 });
    const result = [];
    for (const [i, e] of edges.results.entries()) {
      if (remaining-- <= 0) break;
      const child = e[prop],
        repeated = seen.has(child);
      seen.add(child);
      const children =
        !repeated &&
        !e.missing &&
        depth < 5 &&
        c.cat.refs(child)[direction].length > 0;
      result.push(
        <li key={child + i}>
          <small>
            {e.role} · {e.evidence}
            {e.missing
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
                  const n = new Set(open);
                  n.has(child) ? n.delete(child) : n.add(child);
                  expand(n);
                }}
              >
                {open.has(child) ? "−" : "+"}
              </Button>
            )}
            <AssetLink
              id={child}
              part={e.part}
              time={prop === "from" ? e.time : undefined}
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
        onChange={(e) => filter(e.target.value)}
      />
      <b>{c.cat.get(id).label}</b>
      {node(id, 1)}
      <small>
        Expand up to five steps. Repeated records link to the same asset.
      </small>
    </>
  );
}
