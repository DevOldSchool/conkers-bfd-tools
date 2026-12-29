import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { animationClip } from "../../models/animationNames.ts";
import { useStudio } from "../StudioContext.ts";
import { behaviorTable } from "../scripts/behaviorNames.ts";
import { attachmentModels } from "../scripts/valueNames.ts";
import type { Asset } from "../types.ts";
import { useResource } from "../useResource.ts";
import {
  characterFields,
  isCharacter,
  isMenuSlot,
  presence,
} from "./characters.ts";
import { PathDetails } from "./PathDetails.tsx";
import { selection } from "./placements.ts";

const MAX_COMPARED = 3;

/** What a scene stores about a character, beside the others selected. */
export function CharacterDetails({ row }: { row: Asset }) {
  const studio = useStudio();
  const others = selection(studio.tab)
    .filter((id) => id !== row.id)
    .map((id) => studio.catalog.get(id));
  const characters = [row, ...others].filter(isCharacter),
    shown = characters.slice(0, MAX_COMPARED);
  const ids = shown.map(({ id }) => id);
  // Keyed by record, because the last selection's shows until this one loads.
  const { value: starts, error } = useResource(
    async () =>
      new Map(
        await Promise.all(
          ids.map(
            async (id) =>
              [id, await studio.catalog.startingBehavior(id)] as const,
          ),
        ),
      ),
    [studio.catalog, ids.join()],
  );
  const columns = shown.map((character) =>
    characterFields(
      character,
      starts?.get(character.id)?.text ?? (error ? "" : "…"),
    ),
  );
  if (!row.spawn) return null;
  const { spawn, model, startAnimation, startPair } = row;
  const { routes = [] } = studio.catalog.data.items[model] ?? {};
  const start =
    startPair === undefined || startAnimation === undefined
      ? undefined
      : animationClip(routes, startPair, startAnimation);
  const table = "behavior:" + behaviorTable(spawn.character),
    parts = attachmentModels(spawn.attachmentSet);
  return (
    <>
      <p>
        {isMenuSlot(row)
          ? "The menu adds this one. It picks the character, its place and its size, so the stored ones never show."
          : presence(spawn)}
      </p>
      {!row.model && <p>It has no body, so a marker shows its position.</p>}
      {starts?.get(row.id)?.startsOnPath && (
        <p>
          Its starting behavior can move it onto a path first, away from the
          stored position.
        </p>
      )}
      <table className="character-fields">
        {shown.length > 1 && (
          <thead>
            <tr>
              <td />
              {shown.map(({ id, label }) => (
                <th key={id} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {columns[0].map(([label], field) => {
            const values = columns.map((fields) => fields[field][1]);
            const differs = new Set(values).size > 1;
            return (
              <tr key={label} className={differs ? "differs" : undefined}>
                <th scope="row">{label}</th>
                {values.map((value, i) => (
                  <td key={ids[i]}>{value}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {characters.length > MAX_COMPARED && (
        <small>
          Comparing {MAX_COMPARED} of {characters.length} characters.
        </small>
      )}
      {others.length > 0 ? (
        <Button onClick={() => studio.set({ selection: [] })}>
          Clear selection · {others.length + 1}
        </Button>
      ) : (
        <small>Shift-click another character to compare them.</small>
      )}
      {studio.catalog.records.has(table) && (
        <AssetLink id={table}>
          Behaviors · Table {table.split(":")[1]}
        </AssetLink>
      )}
      {start?.key && (
        <AssetLink id={`route:${model}:${start.key}`}>
          {start.exact
            ? "Starting animation · " + startAnimation
            : "Motion of the starting animation"}
        </AssetLink>
      )}
      {parts.map((id) => (
        <AssetLink key={id} id={id}>
          Attached part · {studio.catalog.get(id).label}
        </AssetLink>
      ))}
      {spawn.attachmentSet > 0 && (
        <small>Attached parts are not drawn in the scene.</small>
      )}
      <PathDetails row={row} />
    </>
  );
}
