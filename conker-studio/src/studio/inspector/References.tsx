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
  const studio = useStudio(),
    { incoming, outgoing } = studio.catalog.refs(id),
    [filter, set] = useState(""),
    [graph, toggle] = useState(false);
  function section(label: string, edges: Edge[], endpoint: "from" | "to") {
    const rows = edges.filter((edge) =>
      (
        edge[endpoint] +
        " " +
        edge.role +
        " " +
        studio.catalog.records.get(edge[endpoint])?.label
      )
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
          render={(edge, i) => (
            <AssetLink
              key={i}
              id={edge[endpoint]}
              time={endpoint === "from" ? edge.time : undefined}
              part={edge.part}
            >
              <span>
                {studio.catalog.records.get(edge[endpoint])?.label ||
                  edge[endpoint]}
                <small>
                  {edge.role} · {edge.evidence}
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
            onChange={(event) => set(event.target.value)}
          />
          {section("Used by", incoming, "from")}
          {section("Uses", outgoing, "to")}
        </>
      )}
      <p>{coverage}</p>
    </>
  );
}
