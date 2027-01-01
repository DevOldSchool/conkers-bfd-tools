import { useMemo, useRef, useState } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import { clock, eventKind, toSeconds, trackKind } from "../scenes/cutscene.ts";
import { eventLabel, trackLabel } from "../scenes/cutsceneEvents.ts";
import { cutsceneNames } from "../scenes/cutsceneLinks.ts";
import { soundRecord } from "../scenes/cutsceneSounds.ts";
import type { TimedRecord } from "../scenes/cutsceneTimes.ts";
import {
  isHeld,
  newSpeechProblem,
  newSubtitleRange,
  soundSources,
} from "../scenes/partEdits.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  newSound,
  newSpeech,
  newSubtitle,
  putPartBack,
  takePart,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { playedRow, subtitleRow } from "./timelineRows.ts";
import { useCutsceneTime } from "./useCutsceneTime.ts";

const { speech: SPEECH, subtitle: SUBTITLE } = eventKind;

const sourceKinds: number[] = [
  trackKind.actor,
  trackKind.prop,
  trackKind.camera,
];

interface Props {
  script: Asset;
  opened: OpenCutscene;
}
/** Adds subtitles, sounds and recordings at the time of the picture. */
export function NewParts({ script, opened }: Props) {
  const studio = useStudio(),
    { cutscene, times } = opened,
    now = useCutsceneTime(cutscene),
    isLocked = studio.busy || studio.readOnly,
    sources = soundSources(cutscene, now)
      // Most sounds come from a character, and few from a camera.
      .sort((a, b) => sourceKinds.indexOf(a.kind) - sourceKinds.indexOf(b.kind))
      .map(({ index }) => index),
    [pickedSource, setSource] = useState<number | null>(null),
    source =
      pickedSource !== null && sources.includes(pickedSource)
        ? pickedSource
        : sources[0],
    [earliest, latest] = newSubtitleRange(times, "");
  const subtitleProblem =
      now < earliest || now > latest
        ? latest < earliest
          ? "This cutscene is too short for a subtitle"
          : `A subtitle can start from ${toSeconds(earliest)} to ${toSeconds(latest)} seconds`
        : null,
    soundProblem =
      now >= times.length
        ? "This is the end of the cutscene"
        : source === undefined
          ? "Nothing is there for a sound to come from"
          : null;
  /** Shows what is new, so that it can be changed at once. */
  function choose(row: string) {
    studio.set({ timelineRow: row, cameraPoint: null });
  }
  return (
    <details open>
      <summary>Subtitles and sounds</summary>
      <section
        className="new-parts"
        aria-label={`New at ${clock(now)}`}
        // It is for the time of the picture, so that has to stand still. A click
        // gives a button no focus in the Mac app.
        onFocus={() => studio.stopAudio?.()}
        onPointerDownCapture={({ target }) => {
          if ((target as Element).closest("button, select"))
            studio.stopAudio?.();
        }}
      >
        <Button
          icon="Plus"
          disabled={isLocked || !!subtitleProblem}
          title={
            subtitleProblem ?? "You can change its words, place and end then"
          }
          onClick={async () => {
            const id = await newSubtitle(studio, script, opened, now);
            if (id) choose(subtitleRow(id));
          }}
        >
          Subtitle at {clock(now)}
        </Button>
        <PropertyRow label="Sounds come from">
          <SourceSelect
            opened={opened}
            script={script}
            sources={sources}
            value={source}
            disabled={isLocked}
            onChange={setSource}
          />
        </PropertyRow>
        <SoundRow
          script={script}
          opened={opened}
          part="sound"
          problem={soundProblem}
          now={now}
          onAdd={async (sound, isHeld) => {
            const place = { track: source!, time: now, sound };
            if (await newSound(studio, script, opened, place, isHeld))
              choose(playedRow("sound", sound));
          }}
        />
        <SoundRow
          script={script}
          opened={opened}
          part="speech"
          problem={soundProblem ?? newSpeechProblem(times, now)}
          now={now}
          onAdd={async (stream) => {
            const place = { track: source!, time: now, stream };
            if (await newSpeech(studio, script, opened, place))
              choose(playedRow("speech", stream));
          }}
        />
      </section>
      <GoneParts script={script} opened={opened} />
    </details>
  );
}

function SourceSelect({
  script,
  opened: { cutscene },
  sources,
  value,
  disabled,
  onChange,
}: Props & {
  sources: number[];
  value: number | undefined;
  disabled: boolean;
  onChange: (track: number) => void;
}) {
  const { catalog } = useStudio(),
    field = useRef<HTMLSelectElement>(null),
    names = useMemo(() => cutsceneNames(catalog, script), [catalog, script]);
  useRestoredFocus(field, disabled);
  return (
    <select
      ref={field}
      aria-label="What a new sound comes from"
      value={value ?? ""}
      disabled={disabled || !sources.length}
      onChange={({ target }) => onChange(+target.value)}
    >
      {sources.map((index) => {
        const track = cutscene.tracks[index],
          label = trackLabel(track, index),
          name = names.ofTrack(track)?.name;
        return (
          <option key={index} value={index}>
            {name && name !== label ? `${name} · ${label}` : label}
          </option>
        );
      })}
    </select>
  );
}

const kinds = {
  sound: { noun: "Sound effect", record: soundRecord },
  speech: { noun: "Recording", record: (stream: number) => `stream:${stream}` },
};
/** Picks a sound effect or a recording to play. Typing goes to its name. */
function SoundRow({
  script,
  opened: { times },
  part,
  problem,
  now,
  onAdd,
}: Props & {
  part: keyof typeof kinds;
  problem: string | null;
  now: number;
  onAdd: (number: number, isHeld: boolean) => Promise<void>;
}) {
  const studio = useStudio(),
    { catalog } = studio,
    { noun, record } = kinds[part],
    isLocked = studio.busy || studio.readOnly,
    field = useRef<HTMLSelectElement>(null),
    [picked, setPicked] = useState<number | null>(null);
  useRestoredFocus(field, isLocked);
  const used = useMemo(
    () => [
      ...new Set(
        times.groups.flatMap(({ events: [{ record }] }) =>
          (part === "speech") === (record[0] === SPEECH) &&
          record[0] !== SUBTITLE
            ? record[2]
            : [],
        ),
      ),
    ],
    [times, part],
  );
  // The picture draws this again on every tick, and there are hundreds.
  const { all, options } = useMemo(() => {
    const names = cutsceneNames(catalog, script),
      nameOf = (number: number) =>
        (part === "speech" ? names.speech(number) : names.effect(number)).name,
      prefix = part === "speech" ? "stream:" : "bank:0:",
      all = [...catalog.records.values()].flatMap(({ id, frames }) => {
        if (!id.startsWith(prefix) || !frames) return [];
        const number = +id.slice(prefix.length);
        return part === "speech" ? number : number + 1;
      }),
      option = (number: number) => {
        const name = nameOf(number),
          isNumbered = name.split(" ").includes(String(number));
        return (
          <option key={number} value={number}>
            {isNumbered ? name : `${number} · ${name}`}
          </option>
        );
      };
    const others = all.filter((number) => !used.includes(number));
    return {
      all,
      options: (
        <>
          {used.length > 0 && (
            <optgroup label="In this cutscene">{used.map(option)}</optgroup>
          )}
          <optgroup label="All others">{others.map(option)}</optgroup>
        </>
      ),
    };
  }, [catalog, script, part, used]);
  const value = picked ?? used[0] ?? all[0],
    held = part === "sound" && isHeld(catalog.records.get(record(value)));
  return (
    <div
      className="control-row"
      role="group"
      aria-label={`New ${noun.toLowerCase()}`}
    >
      <select
        ref={field}
        aria-label={noun}
        value={value}
        disabled={isLocked}
        onChange={({ target }) => setPicked(+target.value)}
      >
        {options}
      </select>
      <Button
        icon="Plus"
        disabled={isLocked || !!problem}
        title={
          problem ??
          (part === "speech"
            ? "The game has one voice, so it ends the recording before it"
            : held
              ? "It goes on for two seconds, and you can change that then"
              : "It plays once")
        }
        onClick={() => onAdd(value, held)}
      >
        {noun} at {clock(now)}
      </Button>
    </div>
  );
}

/** What the project took away, and what a shorter cutscene does not reach. */
function GoneParts({ script, opened }: Props) {
  const studio = useStudio(),
    { removedParts, lateParts } = opened.times,
    isLocked = studio.busy || studio.readOnly,
    nameOf = ({ record: [kind, , value, ...rest] }: TimedRecord) =>
      eventLabel({ kind, value, arguments: rest }, opened.texts);
  /** Keeps the focus near when the row of a pressed button goes away. */
  const focusSummary = (button: Element) =>
    button
      .closest("details")
      ?.querySelector("summary")
      ?.focus({ preventScroll: true });
  return (
    <>
      {lateParts.length > 0 && (
        <section className="gone-parts" aria-label="New ones after the end">
          <small>New ones after the end</small>
          {lateParts.map((part) => (
            <PropertyRow
              key={part.id}
              label={`${toSeconds(part.time)} s · ${nameOf(part)}`}
            >
              <Button
                icon="Trash2"
                aria-label={`Remove ${nameOf(part)} at ${toSeconds(part.time)} seconds`}
                title="Remove it"
                disabled={isLocked}
                onClick={({ currentTarget }) => {
                  focusSummary(currentTarget);
                  return takePart(studio, script, opened, part);
                }}
              />
            </PropertyRow>
          ))}
        </section>
      )}
      {removedParts.length > 0 && (
        <section
          className="gone-parts"
          aria-label="Removed subtitles and sounds"
        >
          <small>Removed subtitles and sounds</small>
          {removedParts.map((part) => (
            <PropertyRow
              key={part.id}
              label={`${toSeconds(part.time)} s · ${nameOf(part)}`}
            >
              <Button
                icon="RotateCcw"
                aria-label={`Put back ${nameOf(part)} at ${toSeconds(part.time)} seconds`}
                title={part.problem ?? "Put it back"}
                disabled={isLocked || !!part.problem}
                onClick={({ currentTarget }) => {
                  focusSummary(currentTarget);
                  return putPartBack(studio, script, opened, part);
                }}
              />
            </PropertyRow>
          ))}
        </section>
      )}
    </>
  );
}
