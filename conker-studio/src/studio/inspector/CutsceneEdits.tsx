import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { cutsceneSpace, isCutscene } from "../catalog.ts";
import { valueNames } from "../cutscenes/editTimes.ts";
import { trackRow } from "../cutscenes/timelineRows.ts";
import { displayText } from "../audio/dialogue.ts";
import { changedValues, LEAST } from "../scenes/cameraValues.ts";
import {
  eventKind,
  shots,
  toSeconds,
  trackKind,
  type Cutscene,
} from "../scenes/cutscene.ts";
import {
  changedLists,
  editedCutscene,
  withCutsceneEdit,
  type CutsceneLists,
} from "../scenes/cutsceneEdit.ts";
import { eventLabel, trackLabel } from "../scenes/cutsceneEvents.ts";
import { cutsceneNames } from "../scenes/cutsceneLinks.ts";
import { cutsceneTimes, type EventGroup } from "../scenes/cutsceneTimes.ts";
import { readText } from "../scenes/subtitleText.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset, CutsceneEdit } from "../types.ts";
import { useResource } from "../useResource.ts";

interface CutsceneChange {
  title: string;
  before: string;
  after: string;
  /** Where to look at it. */
  time: number;
  /** The camera to choose there. */
  camera?: number;
}
const inTime = (before: number, after: number) => ({
  before: `${toSeconds(before)} s`,
  after: `${toSeconds(after)} s`,
});

/** One line for a subtitle or sound that moved as a whole, else one for each. */
function movedEvents(
  { events, time, original }: EventGroup,
  name: string,
  texts: string[],
): CutsceneChange[] {
  const isWhole = events.every(
    (event) => event.time - event.original === time - original,
  );
  return (isWhole ? events.slice(0, 1) : events)
    .filter((event) => event.time !== event.original)
    .map(({ time, original, record: [kind, , value, ...rest] }) => ({
      title: isWhole
        ? name
        : `${name} · ${eventLabel({ kind, value, arguments: rest }, texts)}`,
      ...inTime(original, time),
      time,
    }));
}

/** A change of shape or color shows too. */
function textWithCodes(text = "") {
  const { shape, pages } = readText(text);
  return (
    (shape === "speech" ? "" : `(${shape}) `) +
    pages.join(" / ").replace(/\s+/g, " ").trim()
  );
}

/** One line for each point and value, or for what Studio does not set. */
function movedCameras(
  stored: CutsceneLists,
  { paths }: CutsceneLists,
  edit: CutsceneEdit,
  cutscene: Cutscene,
): CutsceneChange[] {
  const place = (point: number[] | undefined) =>
      point?.slice(0, 3).join(", ") ?? "None",
    changed = new Set(
      [edit.paths, edit.keys].flatMap((lists) => Object.keys(lists ?? {})),
    );
  return [...changed].map(Number).flatMap((track): CutsceneChange[] => {
    if (cutscene.tracks[track]?.kind !== trackKind.camera) return [];
    const label = trackLabel(cutscene.tracks[track], track),
      time =
        shots(cutscene).find((shot) => shot.track === track)?.from ??
        cutscene.start,
      points = paths[track].flatMap((point, i) => {
        const [before, after] = [place(stored.paths[track]?.[i]), place(point)];
        return before === after
          ? []
          : [
              {
                title: `${label} · point ${i + 1}`,
                before,
                after,
                time,
                camera: track,
              },
            ];
      });
    const values = changedValues(stored, edit, cutscene, track).map(
      ({ name, time, before, after }) => ({
        title: `${label} · ${valueNames[name].toLowerCase()}`,
        // Keys can be other ones without a change yet.
        ...(Math.abs(after - before) < LEAST
          ? { before: "Original", after: "Other keys" }
          : {
              before: `${Math.round(before * 10) / 10}°`,
              after: `${Math.round(after * 10) / 10}°`,
            }),
        time,
        camera: track,
      }),
    );
    return points.length || values.length
      ? [...points, ...values]
      : [
          {
            title: `${label} · values`,
            before: "Original",
            after: "Changed",
            time,
            camera: track,
          },
        ];
  });
}

/** Lists what an edit changes. Each one opens there. */
export function CutsceneEdits({
  row,
  edit,
}: {
  row: Asset;
  edit: CutsceneEdit;
}) {
  const studio = useStudio(),
    { value: stored, error } = useResource(
      () => studio.catalog.cutscene(row.id),
      [row],
    );
  if (error) return <p className="warning-message">{error}</p>;
  if (!stored) return <p>Reading changes…</p>;
  const { start, length, originalLength, cuts, groups } = cutsceneTimes(
      stored,
      edit,
    ),
    lists = withCutsceneEdit(stored, edit),
    { texts } = lists,
    names = cutsceneNames(studio.catalog, row);
  function nameOf({ events: [{ record }] }: EventGroup) {
    const [kind, , value] = record;
    if (kind === eventKind.subtitle)
      return `Subtitle “${displayText(texts[value] ?? "")}”`;
    return kind === eventKind.speech
      ? `Speech “${names.speech(value).name}”`
      : names.effect(value).name;
  }
  const changes: CutsceneChange[] = cuts
    .filter(({ time, original }) => time !== original && time < length)
    .map(({ time, original, camera }) => ({
      title: `Cut to camera ${camera}`,
      ...inTime(original, time),
      time,
    }));
  changes.push(
    ...groups.flatMap((group) => movedEvents(group, nameOf(group), texts)),
    ...texts.flatMap((text, index) =>
      text === stored.texts[index]
        ? []
        : [
            {
              title: `Text ${index}`,
              before: textWithCodes(stored.texts[index]),
              after: textWithCodes(text),
              time:
                groups.find(
                  ({ events: [{ record }] }) =>
                    record[0] === eventKind.subtitle && record[2] === index,
                )?.time ?? start,
            },
          ],
    ),
  );
  changes.push(
    ...movedCameras(stored, lists, edit, editedCutscene(row, stored, edit)),
  );
  if (length !== originalLength)
    changes.unshift({
      title: "Length",
      ...inTime(originalLength - start, length - start),
      time: length,
    });
  if (!changes.length) return <p>Changed {changedLists(edit).join(", ")}</p>;
  return (
    <div className="script-edits">
      <ExpandableList
        rows={changes}
        render={({ title, before, after, time, camera }, index) => (
          <Button
            key={index}
            title={isCutscene(row) ? "Show in the cutscene" : "Open the script"}
            onClick={async () => {
              if (!isCutscene(row)) return studio.navigate({ id: row.id });
              await studio.navigate({ space: cutsceneSpace, id: row.id });
              studio.set({
                cutsceneTime: time,
                ...(camera !== undefined && {
                  timelineRow: trackRow(camera),
                  cameraPoint: null,
                }),
              });
            }}
          >
            <span>{title}</span>
            <b>
              {before} → {after}
            </b>
          </Button>
        )}
      />
    </div>
  );
}
