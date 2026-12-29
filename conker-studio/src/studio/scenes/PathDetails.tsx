import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { characterPath } from "./characterPaths.ts";

/** The stored path of the selected character. */
export function PathDetails({ row }: { row: Asset }) {
  const studio = useStudio(),
    path = characterPath(row);
  if (!path)
    return (
      <>
        <h4>Path</h4>
        <p>This character has no path.</p>
      </>
    );
  const { area, flow, points } = path,
    hasValues = points.some((point) => point[3]);
  return (
    <>
      <h4>Path · {points.length}</h4>
      <Button icon="Focus" onClick={() => void studio.framePath?.()}>
        Frame path
      </Button>
      {flow ? (
        <p>
          Nothing walks this line. The game uses lines like it for water
          currents and river sounds. In a current, the value is the speed
          towards that point, and 0 means 8.
        </p>
      ) : points.length ? (
        <p>
          A move command heads for these points in order, then for point 0
          again, unless a behavior or event says otherwise. Having a path does
          not mean the character walks it. The game can also move the points, as
          it does for characters that follow the navigation graph.
        </p>
      ) : (
        <p>It has no points to walk to, only the middle of its area.</p>
      )}
      {area && (
        <>
          <PropertyRow label="Area center">
            {area.center.join(", ")}
          </PropertyRow>
          <PropertyRow label="Area">
            {area.radius ? `Within ${area.radius} units` : "No limit"}
          </PropertyRow>
          {area.radius > 0 && (
            <small>
              It reacts to seeing the player only while they are inside, and
              most chases end outside.
            </small>
          )}
        </>
      )}
      {points.length > 0 && (
        <table className="path-points">
          <thead>
            <tr>
              <th scope="col">Point</th>
              <th scope="col">Position</th>
              {hasValues && <th scope="col">Value</th>}
            </tr>
          </thead>
          <tbody>
            {points.map(([x, y, z, value], index) => (
              <tr key={index}>
                <th scope="row">{index}</th>
                <td>{[x, y, z].join(", ")}</td>
                {hasValues && <td>{value}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!flow && hasValues && (
        <small>
          Some behaviors test a point&apos;s value. It does not set a speed or a
          pause.
        </small>
      )}
    </>
  );
}
