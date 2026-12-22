import { useStudio } from "../StudioContext.ts";
import { RecordDetails } from "./RecordDetails.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { Program } from "../scenes/Program.tsx";
import { motionHandlers } from "../scenes/logic.ts";
import { modelViewer } from "../desktopViewer.ts";
import { References } from "./References.tsx";

export function Events({ row }: { row: Asset }) {
  const c = useStudio();
  if (row.kind === "route")
    return (
      <>
        <h3>{row.label}</h3>
        <p>
          Table {row.table ?? "—"} · Logical {row.logical ?? "—"} · Pair{" "}
          {row.pair}
        </p>
        {(row.events || []).map((e) => (
          <div key={e.index} className="event-entry">
            <Button
              icon="Focus"
              onClick={() => {
                if (row === c.selected) {
                  c.open(null);
                  modelViewer().seek(e.time);
                } else c.navigate({ id: row.id, time: e.time });
              }}
            >
              Time {e.time} · {e.meaning}
            </Button>
            <PropertyRow label={"Operation " + e.op}>
              Argument {e.arg}
            </PropertyRow>
            {motionHandlers[e.op] && (
              <small>
                func_{motionHandlers[e.op]} ·{" "}
                {e.op === 90 ? "Unresolved callback" : "Stored event"}
              </small>
            )}
            {e.attachments?.map(({ prop, kind, entry, updater }, i) =>
              prop ? (
                <AssetLink key={i} id={prop}>
                  Prop {entry} · Kind {kind} · Updater {updater}
                </AssetLink>
              ) : (
                <small key={i}>Parent change</small>
              ),
            )}
            {e.target && (
              <AssetLink id={e.target}>Open sound {e.sound}</AssetLink>
            )}
          </div>
        ))}
        <p>
          {row.events.length
            ? "Stored actions only. Timing is shown in source units."
            : row.eventStatus === "unrouted"
              ? "Unrouted preview. No timed context."
              : row.eventStatus === "missing"
                ? "Missing route event data."
                : "The decoded event list is empty."}
        </p>
      </>
    );
  return (
    <>
      {row.file || row.handler || row.kind === "trigger" ? (
        <Program key={row.id} row={row} />
      ) : (
        <RecordDetails record={row} />
      )}
      <References id={row.id} />
    </>
  );
}
