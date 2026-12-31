import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { cutsceneSpace, isCutscene } from "../catalog.ts";
import { toSeconds } from "../cutscenes/editTimes.ts";
import { displayText } from "../audio/dialogue.ts";
import { eventKind } from "../scenes/cutscene.ts";
import { changedLists, withCutsceneEdit } from "../scenes/cutsceneEdit.ts";
import { eventLabel } from "../scenes/cutsceneEvents.ts";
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

/** Lists the times and texts that an edit changes. Each one opens there. */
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
    { texts } = withCutsceneEdit(stored, edit),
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
        render={({ title, before, after, time }, index) => (
          <Button
            key={index}
            title={isCutscene(row) ? "Show in the cutscene" : "Open the script"}
            onClick={async () => {
              if (!isCutscene(row)) return studio.navigate({ id: row.id });
              await studio.navigate({ space: cutsceneSpace, id: row.id });
              studio.set({ cutsceneTime: time });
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
