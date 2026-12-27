import { useStudio } from "../StudioContext.ts";
import { RecordDetails } from "./RecordDetails.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { Program } from "../scripts/Program.tsx";
import { motionHandlers } from "../scenes/logic.ts";
import { modelViewer } from "../desktopViewer.ts";
import { References } from "./References.tsx";

export function Events({ row }: { row: Asset }) {
  const studio = useStudio();
  if (row.kind === "route")
    return (
      <>
        <h3>{row.label}</h3>
        <p>
          Table {row.table ?? "—"} · Logical {row.logical ?? "—"} · Pair{" "}
          {row.pair}
        </p>
        {(row.events || []).map((event) => (
          <div key={event.index} className="event-entry">
            <Button
              icon="Focus"
              onClick={() => {
                if (row === studio.selected) {
                  studio.open(null);
                  modelViewer().seek(event.time);
                } else studio.navigate({ id: row.id, time: event.time });
              }}
            >
              Time {event.time} · {event.meaning}
            </Button>
            <PropertyRow label={"Operation " + event.op}>
              Argument {event.arg}
            </PropertyRow>
            {motionHandlers[event.op] && (
              <small>
                func_{motionHandlers[event.op]} ·{" "}
                {event.op === 90 ? "Unresolved callback" : "Stored event"}
              </small>
            )}
            {event.attachments?.map(({ prop, kind, entry, updater }, i) =>
              prop ? (
                <AssetLink key={i} id={prop}>
                  Prop {entry} · Kind {kind} · Updater {updater}
                </AssetLink>
              ) : (
                <small key={i}>Parent change</small>
              ),
            )}
            {event.target && (
              <AssetLink id={event.target}>Open sound {event.sound}</AssetLink>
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
