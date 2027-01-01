import { useMemo, useRef, useState, type RefObject } from "react";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useRestoredFocus } from "../../components/useRestoredFocus.ts";
import {
  isAnimationNew,
  isNeverPlayed,
  newAnimationProblem,
  type AnimationTime,
  type RunKind,
} from "../scenes/animationTimes.ts";
import {
  animationLabel,
  characterAnimations,
  isRunChanged,
  runText,
  speedOf,
  type CharacterAnimations,
} from "../scenes/characterAnimations.ts";
import { clock, toSeconds, type CutsceneTrack } from "../scenes/cutscene.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  changeAnimation,
  changeRun,
  newAnimation,
  putAnimationBack,
  takeAnimation,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { MovableTime } from "./MovableTime.tsx";
import { useCutsceneTime } from "./useCutsceneTime.ts";

const runNames: Record<RunKind, string> = {
  fit: "Once, until the next one",
  repeat: "Again and again",
  once: "Once, then holds",
  still: "Holds its first pose",
};
/** Nobody can see anything that is faster. */
const FASTEST = 10;

/** The title of the list takes the focus from a button that goes away. */
const listOf = (button: Element) =>
  button.closest(".animation-editor")?.querySelector("summary");

interface Props {
  script: Asset;
  opened: OpenCutscene;
  track: CutsceneTrack;
}
type OwnProps = Props & { own: CharacterAnimations };

/** Changes which animations a character plays, and when and how. */
export function AnimationEditor({ script, opened, track }: Props) {
  const { catalog } = useStudio(),
    own = characterAnimations(catalog, script, track.subject);
  if (!own) return null;
  const rows = opened.times.animations.filter(
    (one) => one.track === track.index,
  );
  return (
    <section
      className="animation-editor cutscene-timing"
      aria-label="Animations"
    >
      <Playing
        script={script}
        opened={opened}
        track={track}
        own={own}
        rows={rows}
      />
      <details open>
        <summary>Animations · {rows.length}</summary>
        <small>Seconds at which each one starts</small>
        <ExpandableList
          rows={rows}
          empty="It plays none yet."
          render={(one) => {
            const label = animationLabel(one.animation, own);
            return (
              <MovableTime
                key={one.id}
                script={script}
                opened={opened}
                moving={one}
                label={`Start of animation ${one.animation}`}
              >
                {label}
                {isAnimationNew(one) && " · new"}
                {isNeverPlayed(one) && " · before the start, never plays"}
                {one.time >= opened.times.length && " · after the end"}
              </MovableTime>
            );
          }}
        />
        <Removed script={script} opened={opened} track={track} own={own} />
      </details>
    </section>
  );
}

/** The animation at the time of the picture, and a new one there. */
function Playing({
  script,
  opened,
  track,
  own,
  rows,
}: OwnProps & { rows: AnimationTime[] }) {
  const studio = useStudio(),
    { cutscene, times } = opened,
    now = useCutsceneTime(cutscene),
    index = rows.findLastIndex(
      (one) =>
        one.time <= now && one.time < times.length && !isNeverPlayed(one),
    ),
    one = rows[index] as AnimationTime | undefined,
    [picked, setPicked] = useState<number | null>(null),
    field = useRef<HTMLSelectElement>(null),
    isLocked = studio.busy || studio.readOnly,
    used = useMemo(
      () => [...new Set(rows.map(({ animation }) => animation))],
      [rows],
    ),
    next = picked ?? one?.animation ?? own.numbers[0],
    problem = newAnimationProblem(times, track.index, now);
  return (
    <div
      className="animation-playing"
      role="group"
      aria-label="At the time of the picture"
      // It is for the time of the picture, so that has to stand still. A click
      // gives a button no focus in the Mac app.
      onFocus={() => studio.stopAudio?.()}
      onPointerDownCapture={({ target }) => {
        if ((target as Element).closest("button, select, input"))
          studio.stopAudio?.();
      }}
    >
      {one ? (
        <>
          <h4>
            Animation {index + 1} of {rows.length} · {clock(one.time)} to{" "}
            {clock(one.until)}
          </h4>
          <One
            script={script}
            opened={opened}
            own={own}
            one={one}
            used={used}
            field={field}
          />
        </>
      ) : (
        <>
          <h4>No animation at {clock(now)}</h4>
          <small>
            In the game it goes on with what it did before the cutscene, which
            the picture does not show.
          </small>
        </>
      )}
      <div
        className="control-row"
        role="group"
        aria-label={`New animation at ${clock(now)}`}
      >
        <AnimationSelect
          label="New animation"
          own={own}
          used={used}
          value={next}
          disabled={isLocked}
          onChange={setPicked}
        />
        <Button
          icon="Plus"
          disabled={isLocked || !!problem}
          title={problem ?? "It repeats until the next animation starts"}
          onClick={async ({ currentTarget }) => {
            // There is an animation now, so the button turns off.
            const target = field.current ?? listOf(currentTarget);
            target?.focus({ preventScroll: true });
            const place = { track: track.index, time: now, animation: next };
            if (await newAnimation(studio, script, opened, place, own))
              setPicked(null);
          }}
        >
          Start at {clock(now)}
        </Button>
      </div>
    </div>
  );
}

function One({
  script,
  opened,
  own,
  one,
  used,
  field,
}: Omit<OwnProps, "track"> & {
  one: AnimationTime;
  used: number[];
  field: RefObject<HTMLSelectElement | null>;
}) {
  const studio = useStudio(),
    { animation, originalAnimation, run, originalRun, room } = one,
    normal = own.lengthOf(animation),
    isLocked = studio.busy || studio.readOnly,
    hasSpeed = run.how === "repeat" || run.how === "once",
    how = useRef<HTMLSelectElement>(null),
    clip = own.clip(animation);
  useRestoredFocus(how, isLocked);
  const kinds = (Object.keys(runNames) as RunKind[]).filter(
      (kind) => kind !== "once" || kind === run.how || !own.repeats(animation),
    ),
    setRun = (next: AnimationTime["originalRun"]) =>
      changeRun(studio, script, opened, one, next, own),
    slowest = speedOf(normal, room),
    fastest = Math.max(FASTEST, speedOf(normal, run.ticks), slowest);
  return (
    <>
      <PropertyRow label="Animation">
        <AnimationSelect
          field={field}
          label="Animation in the picture"
          own={own}
          used={used}
          value={animation}
          disabled={isLocked}
          onChange={(next) =>
            changeAnimation(studio, script, opened, one, next, own)
          }
        />
        {originalAnimation !== null && originalAnimation !== animation && (
          <Button
            icon="RotateCcw"
            aria-label="Animation in the picture: back to the original"
            title={`Back to the original animation ${animationLabel(originalAnimation, own)}`}
            disabled={isLocked}
            onClick={() => {
              // The button goes away.
              field.current?.focus();
              return changeAnimation(
                studio,
                script,
                opened,
                one,
                originalAnimation,
                own,
              );
            }}
          />
        )}
      </PropertyRow>
      <PropertyRow label="Plays">
        <select
          ref={how}
          aria-label="How it plays"
          value={run.how}
          disabled={isLocked}
          onChange={({ target }) => {
            const next = target.value as RunKind;
            studio.run(
              async () =>
                void (await setRun({
                  how: next,
                  ticks:
                    originalRun?.how === next && animation === originalAnimation
                      ? originalRun.ticks
                      : hasSpeed
                        ? run.ticks
                        : normal,
                })),
            );
          }}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {runNames[kind]}
            </option>
          ))}
        </select>
        {originalRun && isRunChanged(one, own.lengthOf) && (
          <Button
            icon="RotateCcw"
            aria-label="How it plays: back to the original"
            title={`Back to the original: ${runText(originalRun, normal).toLowerCase()}`}
            disabled={isLocked}
            onClick={() => {
              how.current?.focus();
              return setRun(null);
            }}
          />
        )}
      </PropertyRow>
      {hasSpeed && (
        <PropertyRow label="Times normal speed">
          <NumberField
            // What was typed for another animation is not for this one.
            key={one.id}
            label="Times normal speed"
            value={speedOf(normal, run.ticks)}
            step={0.1}
            disabled={isLocked}
            problem={(speed) =>
              speed >= slowest && speed <= fastest
                ? null
                : `Enter ${slowest} to ${fastest}. A run cannot take longer than until the next animation.`
            }
            onCommit={(speed) => {
              if (speed === speedOf(normal, run.ticks)) return;
              // Two decimals are not enough to find the original's ticks.
              const isOriginal =
                originalRun?.how === run.how &&
                speed === speedOf(normal, originalRun.ticks);
              const ticks = isOriginal
                ? originalRun.ticks
                : Math.round(normal / speed);
              return setRun({
                how: run.how,
                ticks: Math.max(1, Math.min(ticks, room)),
              });
            }}
          />
        </PropertyRow>
      )}
      {run.how === "fit" && (
        <small>
          One run takes {toSeconds(run.ticks)} s, which is{" "}
          {speedOf(normal, run.ticks)} times its normal speed. That changes with
          the start of the next one.
        </small>
      )}
      {clip && <AssetLink id={clip}>Open in Models</AssetLink>}
      <Button
        icon="Trash2"
        disabled={isLocked}
        title="The animation before it goes on until the next one"
        onClick={({ currentTarget }) => {
          listOf(currentTarget)?.focus({ preventScroll: true });
          return takeAnimation(studio, script, opened, one);
        }}
      >
        Remove animation
      </Button>
    </>
  );
}

/** The animations that the project took away, with a way back for each. */
function Removed({ script, opened, track, own }: OwnProps) {
  const studio = useStudio(),
    removed = opened.times.removedAnimations.filter(
      (one) => one.track === track.index,
    );
  if (!removed.length) return null;
  return (
    <section aria-label="Removed animations">
      <small>Removed animations</small>
      {removed.map((one) => (
        <PropertyRow
          key={one.id}
          label={`${toSeconds(one.time)} s · ${animationLabel(one.animation, own)}`}
        >
          <Button
            icon="RotateCcw"
            aria-label={`Put back animation ${one.animation} at ${toSeconds(one.time)} seconds`}
            title={one.problem ?? "Put this animation back"}
            disabled={studio.busy || studio.readOnly || !!one.problem}
            onClick={({ currentTarget }) => {
              listOf(currentTarget)?.focus({ preventScroll: true });
              return putAnimationBack(studio, script, opened, one);
            }}
          />
        </PropertyRow>
      ))}
    </section>
  );
}

/** Typing a number goes to that animation. */
function AnimationSelect({
  field,
  label,
  own,
  used,
  value,
  disabled,
  onChange,
}: {
  field?: RefObject<HTMLSelectElement | null>;
  label: string;
  own: CharacterAnimations;
  /** Those that the character plays in this cutscene. */
  used: number[];
  value: number;
  disabled: boolean;
  onChange: (animation: number) => unknown;
}) {
  const studio = useStudio(),
    fallback = useRef<HTMLSelectElement>(null),
    select = field ?? fallback,
    // The one that is picked for later can be any.
    isKnown = own.numbers.includes(value) || used.includes(value),
    extra = isKnown ? null : value;
  useRestoredFocus(select, disabled);
  // The picture draws this again on every tick, and Conker has 857.
  const options = useMemo(() => {
    const here = used.toSorted((a, b) => a - b),
      others = own.numbers.filter((number) => !used.includes(number));
    if (extra !== null) others.unshift(extra);
    const option = (animation: number) => (
      <option key={animation} value={animation}>
        {animationLabel(animation, own)} · {toSeconds(own.lengthOf(animation))}{" "}
        s
      </option>
    );
    return (
      <>
        {here.length > 0 && (
          <optgroup label="In this cutscene">{here.map(option)}</optgroup>
        )}
        <optgroup label="All others">{others.map(option)}</optgroup>
      </>
    );
  }, [own, used, extra]);
  return (
    <select
      ref={select}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const animation = +event.target.value;
        studio.run(async () => void (await onChange(animation)));
      }}
    >
      {options}
    </select>
  );
}
