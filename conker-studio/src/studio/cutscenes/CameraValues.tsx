import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import {
  cameraValue,
  handmadeValues,
  isOnlyKey,
  keyAt,
  shotAt,
  valueRange,
  valuesOf,
  type CameraValue,
  type ValueScope,
} from "../scenes/cameraValues.ts";
import {
  clock,
  shots,
  shotsOf,
  type CutsceneTrack,
} from "../scenes/cutscene.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import {
  changeValue,
  putValueBack,
  toggleKey,
  valueNames,
} from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { useCutsceneTime } from "./useCutsceneTime.ts";

/** One decimal is less than anyone can see. */
const rounded = (value: number) => Math.round(value * 10) / 10 || 0;
const hints: Record<CameraValue, string> = {
  yaw: "Higher numbers turn it left",
  pitch: "Higher numbers tilt it up",
  roll: "Higher numbers lean it left",
  fieldOfView: "Lower numbers zoom in",
};

/** Turns, tilts, rolls and zooms a camera at the time of the picture. */
export function CameraValues({
  script,
  opened,
  camera,
}: {
  script: Asset;
  opened: OpenCutscene;
  camera: CutsceneTrack;
}) {
  const studio = useStudio(),
    { cutscene, stored, edit } = opened,
    { index: track } = camera,
    now = useCutsceneTime(cutscene),
    /** A typed number is for the picture at which the typing started. */
    [typedAt, setTypedAt] = useState<number | null>(null),
    time = typedAt ?? now,
    own = shotsOf(cutscene, track),
    originals = useMemo(
      () => handmadeValues(stored, edit, track),
      [opened, track],
    ),
    section = useRef<HTMLElement>(null),
    hasFocus = useRef(false),
    fields = useRef<HTMLDivElement>(null),
    isLocked = studio.busy || studio.readOnly;
  const shot = shotAt(cutscene, track, time);
  // What had the focus goes away when another camera takes over.
  useEffect(() => {
    if (hasFocus.current && document.activeElement === document.body)
      section.current?.focus({ preventScroll: true });
  }, [!shot]);
  if (!own.length) return null;
  const list = shots(cutscene),
    /** The numbers of the shots that go on with this camera. */
    joined = list.flatMap(({ track: other, from }, i) =>
      shot && other === track && from >= shot.from && from < shot.to
        ? i + 1
        : [],
    ),
    isJoined = joined.length > 1,
    all = list.filter((shot) => shot.track === track).length;
  const labels: Partial<Record<ValueScope, string>> = {
      shot: isJoined
        ? `Shots ${joined[0]} ${joined.length > 2 ? "to" : "and"} ${joined.at(-1)}`
        : "This shot",
      ...(own.length > 1 && { camera: `All ${all} shots` }),
      moment: "This moment",
    },
    chosen = studio.tab.valueScope ?? "shot",
    // Another camera can have only one shot.
    scope = labels[chosen] ? chosen : "shot";
  return (
    <section
      ref={section}
      className="cutscene-timing camera-values"
      aria-label="Direction and zoom of the camera"
      tabIndex={-1}
      onFocus={() => (hasFocus.current = true)}
      onBlur={({ relatedTarget, currentTarget }) => {
        // Without a target, it can be that the focused button went away.
        if (relatedTarget && !currentTarget.contains(relatedTarget))
          hasFocus.current = false;
      }}
    >
      <h4>Direction and zoom</h4>
      {shot ? (
        <>
          <SegmentedControl
            values={Object.values(labels)}
            value={labels[scope]!}
            onChange={(label) =>
              studio.set({
                valueScope: (Object.keys(labels) as ValueScope[]).find(
                  (scope) => labels[scope] === label,
                ),
              })
            }
          />
          <div
            ref={fields}
            className={scope === "moment" ? "has-keys" : undefined}
            role="group"
            aria-label="Values in degrees"
            tabIndex={-1}
            onFocusCapture={({ target }) => {
              // The numbers follow the picture, so it has to stand still.
              if (target instanceof HTMLInputElement) studio.stopAudio?.();
            }}
            onInput={() => setTypedAt(time)}
            onBlur={() => setTypedAt(null)}
            onKeyDownCapture={({ key }) => {
              if (key === "Enter" || key === "Escape") setTypedAt(null);
            }}
          >
            {valuesOf(camera).map((name) => {
              const place = { track, name, time },
                label = valueNames[name],
                original = originals.get(name),
                value = rounded(cameraValue(camera, name, time)),
                before = original && rounded(cameraValue(original, name, time)),
                hasKey = !!keyAt(camera, place),
                isOnly = hasKey && isOnlyKey(stored, camera, name);
              return (
                <PropertyRow
                  key={name}
                  label={
                    <span title={hints[name]}>
                      {before === undefined || before === value
                        ? label
                        : `${label} · ${before}\u00a0→`}
                    </span>
                  }
                >
                  <NumberField
                    label={`${label} in degrees`}
                    value={value}
                    step={1}
                    disabled={isLocked}
                    problem={(next) => {
                      const [min, max] = valueRange(cutscene, place, scope);
                      return next >= min - 0.05 && next <= max + 0.05
                        ? null
                        : `Enter ${rounded(min)} to ${rounded(max)} degrees.`;
                    }}
                    onCommit={(next) => {
                      if (rounded(next) !== value)
                        return changeValue(
                          studio,
                          script,
                          opened,
                          place,
                          scope,
                          // The field shows it with one decimal.
                          original && next === before
                            ? cameraValue(original, name, time)
                            : next,
                        );
                    }}
                  />
                  {scope === "moment" && (
                    <Button
                      icon="Diamond"
                      className="camera-key"
                      active={hasKey}
                      aria-label={`${label}: key at this time`}
                      title={
                        isOnly
                          ? "The only key of this value"
                          : hasKey
                            ? "Remove the key at this time"
                            : "Add a key that holds this value here"
                      }
                      disabled={isLocked || isOnly}
                      onClick={() => {
                        studio.stopAudio?.();
                        return toggleKey(studio, script, opened, place, hasKey);
                      }}
                    />
                  )}
                  {original && (
                    <Button
                      icon="RotateCcw"
                      aria-label={`${label}: back to the original`}
                      title={
                        own.length > 1
                          ? "Back to the original in all shots of this camera"
                          : "Back to the original"
                      }
                      disabled={isLocked}
                      onClick={() => {
                        // The button goes away. In a field, the keys for Undo
                        // would not reach the project.
                        fields.current?.focus({ preventScroll: true });
                        return putValueBack(studio, script, opened, place);
                      }}
                    />
                  )}
                </PropertyRow>
              );
            })}
          </div>
          <small>
            {scope === "moment"
              ? `A change sets a key at ${clock(time)}. The camera moves there from the key before it or the start of the shot, and on to the next key.`
              : `In degrees, at the time of the picture. ${
                  scope === "camera"
                    ? "All shots of this camera change"
                    : isJoined
                      ? "These shots follow each other with one camera, so they all change"
                      : "The rest of the shot changes"
                } by as much.`}
          </small>
        </>
      ) : (
        <>
          <small>The picture is from another camera now.</small>
          <Button
            icon="Focus"
            onClick={() => {
              const next = own.find(({ from }) => from > time) ?? own[0];
              studio.seekCutscene?.(next.from);
            }}
          >
            Go to its shot
          </Button>
        </>
      )}
    </section>
  );
}
