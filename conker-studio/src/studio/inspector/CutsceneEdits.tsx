import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { cutsceneSpace, isCutscene } from "../catalog.ts";
import { valueNames } from "../cutscenes/editTimes.ts";
import { playedRow, subtitleRow, trackRow } from "../cutscenes/timelineRows.ts";
import { displayText } from "../audio/dialogue.ts";
import { isAnimationChanged } from "../scenes/animationTimes.ts";
import { captionsOf } from "../scenes/captions.ts";
import { changedValues, LEAST } from "../scenes/cameraValues.ts";
import {
  animationLabel,
  characterAnimations,
  isRunChanged,
  runText,
  type CharacterAnimations,
} from "../scenes/characterAnimations.ts";
import {
  eventKind,
  shotsOf,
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
import {
  cutsceneTimes,
  isNewId,
  listedCuts,
  type CutsceneTimes,
  type EventGroup,
  type TimedRecord,
} from "../scenes/cutsceneTimes.ts";
import { subtitlePlace } from "../scenes/subtitlePages.ts";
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
  /** The row to choose there. */
  row?: string;
}
const inTime = (before: number, after: number) => ({
  before: `${toSeconds(before)} s`,
  after: `${toSeconds(after)} s`,
});

/** New, removed and moved cuts, and shots with another camera. */
function changedCuts(times: CutsceneTimes): CutsceneChange[] {
  const { removed, start, length } = times,
    seconds = (time: number) =>
      `${toSeconds(time)} s${time < length ? "" : ", after the end"}`;
  return [
    ...listedCuts(times).flatMap(
      ({ time, original, camera, originalCamera }) => {
        const title = `Cut to camera ${camera}`,
          seen = Math.max(start, time);
        if (originalCamera === null)
          return { title, before: "None", after: seconds(time), time };
        return [
          ...(time === original
            ? []
            : [{ title, ...inTime(original, time), time }]),
          ...(camera === originalCamera
            ? []
            : [
                {
                  title: `Shot at ${seconds(seen)}`,
                  before: `Camera ${originalCamera}`,
                  after: `Camera ${camera}`,
                  time: seen,
                },
              ]),
        ];
      },
    ),
    ...removed.map(({ time, camera }) => ({
      title: `Cut to camera ${camera}`,
      before: seconds(time),
      after: "Removed",
      time,
    })),
  ].sort((a, b) => a.time - b.time);
}

/** New and removed animations, and each change of one. */
function changedAnimations(
  { animations, removedAnimations, length }: CutsceneTimes,
  ownOf: (track: number) => CharacterAnimations | null,
  nameOf: (track: number) => string,
): CutsceneChange[] {
  const seconds = (time: number) =>
    `${toSeconds(time)} s${time < length ? "" : ", after the end"}`;
  const label = (animation: number, track: number) =>
    `animation ${animationLabel(animation, ownOf(track))}`;
  return [
    ...animations.filter(isAnimationChanged).flatMap((one) => {
      const { track, time, original, animation, originalAnimation, run } = one,
        title = `${nameOf(track)} · ${label(animation, track)}`,
        lengthOf = ownOf(track)?.lengthOf ?? (() => run.ticks),
        place = { time, row: trackRow(track) };
      if (originalAnimation === null)
        return [
          {
            title,
            before: "None",
            after: `${seconds(time)}, ${runText(run, lengthOf(animation)).toLowerCase()}`,
            ...place,
          },
        ];
      return [
        ...(time === original
          ? []
          : [{ title, ...inTime(original, time), ...place }]),
        ...(animation === originalAnimation
          ? []
          : [
              {
                title: `${nameOf(track)} at ${seconds(time)}`,
                before: cap(label(originalAnimation, track)),
                after: cap(label(animation, track)),
                ...place,
              },
            ]),
        ...(isRunChanged(one, lengthOf)
          ? [
              {
                title,
                before: runText(one.originalRun!, lengthOf(originalAnimation)),
                after: runText(run, lengthOf(animation)),
                ...place,
              },
            ]
          : []),
      ];
    }),
    ...removedAnimations.map(({ track, animation, time }) => ({
      title: `${nameOf(track)} · ${label(animation, track)}`,
      before: seconds(time),
      after: "Removed",
      time,
      row: trackRow(track),
    })),
  ].sort((a, b) => a.time - b.time);
}
const cap = (text: string) => text[0].toUpperCase() + text.slice(1);

/** One line for a subtitle or sound that moved as a whole, else one for each. */
function movedEvents(
  { events, time, original }: EventGroup,
  name: string,
  texts: string[],
  row: string,
): CutsceneChange[] {
  // The words tell which pages are new.
  const own = events.filter(({ id }) => !isNewId(id)),
    isWhole = own.every(
      (event) => event.time - event.original === time - original,
    );
  return (isWhole ? own.slice(0, 1) : own)
    .filter((event) => event.time !== event.original)
    .map(({ time, original, record: [kind, , value, ...rest] }) => ({
      title: isWhole
        ? name
        : `${name} · ${eventLabel({ kind, value, arguments: rest }, texts)}`,
      ...inTime(original, time),
      time,
      row,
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
      row = trackRow(track),
      time = shotsOf(cutscene, track)[0]?.from ?? cutscene.start,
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
                row,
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
        row,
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
            row,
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
  const times = cutsceneTimes(stored, edit),
    { start, length, originalLength, groups } = times,
    lists = withCutsceneEdit(stored, edit),
    { texts } = lists,
    names = cutsceneNames(studio.catalog, row);
  function nameOf({ record: [kind, , value] }: Pick<TimedRecord, "record">) {
    if (kind === eventKind.subtitle)
      return `Subtitle “${displayText(texts[value] ?? "")}”`;
    return kind === eventKind.speech
      ? `Speech “${names.speech(value).name}”`
      : names.effect(value).name;
  }
  function rowOf({
    id,
    record: [kind, , value],
  }: TimedRecord & { id: string }) {
    if (kind === eventKind.subtitle) return subtitleRow(id);
    return playedRow(kind === eventKind.speech ? "speech" : "sound", value);
  }
  function changesOf(group: EventGroup): CutsceneChange[] {
    const [first] = group.events,
      { time } = first,
      title = nameOf(first),
      row = rowOf(first);
    if (group.isNew)
      return [
        { title, before: "None", after: `${toSeconds(time)} s`, time, row },
      ];
    const moved = movedEvents(group, title, texts, row);
    if (first.record[0] !== eventKind.subtitle) return moved;
    const { now, original } = subtitlePlace(stored!, edit, first, time);
    if (original!.some((value, i) => value !== now[i]))
      moved.push({
        title: `${title} · place`,
        before: `${original!.join(", ")} %`,
        after: `${now.join(", ")} %`,
        time,
        row,
      });
    return moved;
  }
  const captions = captionsOf(stored, edit),
    changes = changedCuts(times),
    subjectOf = (track: number) => lists.bindings[track][1];
  changes.push(
    ...changedAnimations(
      times,
      (track) => characterAnimations(studio.catalog, row, subjectOf(track)),
      (track) =>
        names.character(subjectOf(track))?.name ?? `Actor ${subjectOf(track)}`,
    ),
    ...groups.flatMap(changesOf),
    ...times.lateParts.map((part) => ({
      title: nameOf(part),
      before: "None",
      after: `${toSeconds(part.time)} s, after the end`,
      time: length,
    })),
    ...times.removedParts.map((part) => ({
      title: nameOf(part),
      before: `${toSeconds(part.time)} s`,
      after: "Removed",
      time: part.time,
    })),
    ...texts.flatMap((text, index) =>
      // A new subtitle has its words in its name.
      text === stored.texts[index] || !(index in stored.texts)
        ? []
        : [
            {
              title: captions.some((caption) => caption.index === index)
                ? "Caption"
                : `Text ${index}`,
              before: textWithCodes(stored.texts[index]),
              after: textWithCodes(text),
              time:
                groups.find(
                  ({ events: [{ record }] }) =>
                    record[0] === eventKind.subtitle && record[2] === index,
                )?.time ??
                captions.find((caption) => caption.index === index)?.time ??
                start,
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
        render={({ title, before, after, time, row: chosen }, index) => (
          <Button
            key={index}
            title={isCutscene(row) ? "Show in the cutscene" : "Open the script"}
            onClick={() =>
              studio.navigate(
                isCutscene(row)
                  ? {
                      space: cutsceneSpace,
                      id: row.id,
                      timeline: { time, row: chosen },
                    }
                  : { id: row.id },
              )
            }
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
