import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { selection } from "./placements.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  describeUse,
  neighborNodes,
  nodeUse,
  triggerText,
} from "./navigation.ts";

/** A point of a scene's navigation graph and the points it leads to. */
export function NodeDetails({ row }: { row: Asset }) {
  const studio = useStudio(),
    { records } = studio.catalog,
    { node, scene } = row,
    selected = selection(studio.tab).length;
  if (!node) return null;
  const use = nodeUse(row, (id) => records.get(id)?.node?.group),
    trigger = triggerText(use, scene, node.trigger),
    neighbors = neighborNodes(row),
    known = neighbors.filter(({ id }) => records.has(id)),
    missing = neighbors.filter(({ id }) => !records.has(id));
  return (
    <>
      <p>{describeUse(use).text}</p>
      {selected > 1 && (
        <Button onClick={() => studio.set({ selection: [] })}>
          Clear selection · {selected}
        </Button>
      )}
      <PropertyRow label="Number in the graph">{row.index}</PropertyRow>
      <PropertyRow label="ID in scripts">{node.id}</PropertyRow>
      <PropertyRow label="Group">{node.group}</PropertyRow>
      <PropertyRow label="Floor">{node.band}</PropertyRow>
      <PropertyRow label="Stored radius">{node.radius}</PropertyRow>
      {use === "bots" && node.radius > 0 && (
        <small>
          A computer player aims up to {node.radius * 2} units to one side of
          this point.
        </small>
      )}
      <PropertyRow label="Trigger">{node.trigger}</PropertyRow>
      {trigger && <small>{trigger}</small>}
      <h4>Neighbors · {known.length}</h4>
      {known.map(({ id }, slot) => (
        <AssetLink key={slot} id={id} />
      ))}
      {!neighbors.length && <p>This point has no links.</p>}
      {missing.length > 0 && (
        <p>
          {missing.length} stored {missing.length === 1 ? "link" : "links"} to
          point {[...new Set(missing.map(({ index }) => index))].join(", ")},
          which this graph does not have.
        </p>
      )}
    </>
  );
}
