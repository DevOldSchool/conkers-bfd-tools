import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import type { Edge } from "../types.ts";
import { ReferenceGraph } from "./ReferenceGraph.tsx";
import { useState } from "react";
import { coverage } from "../catalog.ts";

export function References({ id }: { id: string }) {
  const c = useStudio(),
    { incoming, outgoing } = c.cat.refs(id),
    [filter, set] = useState(""),
    [graph, toggle] = useState(false);
  function section(label: string, edges: Edge[], k: "from" | "to") {
    const rows = edges.filter((e) =>
      (e[k] + " " + e.role + " " + c.cat.records.get(e[k])?.label)
        .toLowerCase()
        .includes(filter.toLowerCase()),
    );
    return (
      <>
        <h4>
          {label} · {rows.length}
        </h4>
        <ExpandableList
          key={label + id + filter}
          rows={rows}
          empty="No indexed matches"
          render={(e, i) => (
            <AssetLink
              key={i}
              id={e[k]}
              time={k === "from" ? e.time : undefined}
              part={e.part}
            >
              <span>
                {c.cat.records.get(e[k])?.label || e[k]}
                <small>
                  {e.role} · {e.evidence}
                </small>
              </span>
            </AssetLink>
          )}
        />
      </>
    );
  }
  return (
    <>
      <Button active={graph} onClick={() => toggle(!graph)}>
        {graph ? "List view" : "Expand graph"}
      </Button>
      {graph ? (
        <ReferenceGraph key={id} id={id} />
      ) : (
        <>
          <SearchInput
            placeholder="Filter references"
            aria-label="Filter references"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
          {section("Used by", incoming, "from")}
          {section("Uses", outgoing, "to")}
        </>
      )}
      <p>{coverage}</p>
    </>
  );
}
