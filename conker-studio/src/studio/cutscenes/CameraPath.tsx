import { useEffect, useRef } from "react";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { NumberField } from "../../components/NumberField/NumberField.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import {
  isPlaced,
  lookMode,
  shots,
  trackKind,
  type CutsceneTrack,
} from "../scenes/cutscene.ts";
import {
  hidesByCamera,
  isPointMoved,
  isTurnedByKeys,
  placeProblem,
} from "../scenes/cutsceneCameras.ts";
import { trackLabel } from "../scenes/cutsceneEvents.ts";
import { cutsceneNames } from "../scenes/cutsceneLinks.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { chooseTrack } from "./cameraPoints.ts";
import { changePoint, putCameraBack, putPointBack } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";

/** Moves the points of a camera's path. */
export function CameraPath({
  script,
  opened,
  camera,
  point,
}: {
  script: Asset;
  opened: OpenCutscene;
  camera: CutsceneTrack;
  /** The chosen one. */
  point: number | null;
}) {
  const studio = useStudio(),
    isLocked = studio.busy || studio.readOnly,
    { cutscene, stored, edit } = opened,
    { index: track, points } = camera,
    isEdited = !!(edit?.paths?.[track] || edit?.keys?.[track]),
    isMoved = (point: number) => isPointMoved(stored, edit, { track, point }),
    fields = useRef<HTMLDivElement>(null);
  // The fields are below what else a camera has, and a click in the Outside
  // view can choose a point too. The only point is chosen by itself.
  const { cameraPoint } = studio.tab;
  useEffect(() => {
    if (cameraPoint != null)
      fields.current?.scrollIntoView({ block: "nearest" });
  }, [track, cameraPoint]);
  return (
    <section
      className="cutscene-timing camera-path"
      aria-label="Path of the camera"
    >
      <h4>
        Path · {points.length} {points.length === 1 ? "point" : "points"}
      </h4>
      {points.length > 1 && (
        <div className="camera-points" role="group" aria-label="Points">
          {points.map((_, i) => (
            <Button
              key={i}
              active={i === point}
              className={isMoved(i) ? "edited" : ""}
              title={
                (isMoved(i) ? "Edited · " : "") +
                "Choose it, and go to when the camera is there"
              }
              onClick={() => chooseTrack(studio, cutscene, { track, point: i })}
            >
              Point {i + 1}
            </Button>
          ))}
        </div>
      )}
      <Button
        icon="Focus"
        title="Show this camera's path in the Outside view"
        onClick={() =>
          studio.frameScene
            ? studio.frameScene()
            : studio.set({ cutsceneView: "Outside" })
        }
      >
        Show the path
      </Button>
      {point === null ? (
        <small>Choose a point here or in the Outside view to move it.</small>
      ) : (
        <div
          ref={fields}
          role="group"
          aria-label={`Point ${point + 1}`}
          tabIndex={-1}
        >
          <div className="camera-point">
            <strong>Point {point + 1}</strong>
            {isMoved(point) && (
              <Button
                icon="RotateCcw"
                aria-label={`Point ${point + 1}: back to the original`}
                title="Back to the original place"
                disabled={isLocked}
                onClick={() => {
                  // The button goes away. In a field, the keys for Undo would
                  // not reach the project.
                  fields.current?.focus({ preventScroll: true });
                  return putPointBack(studio, script, opened, { track, point });
                }}
              />
            )}
          </div>
          {points[point].slice(0, 3).map((value, axis, place) => {
            const original = stored.paths[track]?.[point]?.[axis],
              name = "XYZ"[axis];
            return (
              <PropertyRow
                key={`${point}:${axis}`}
                label={
                  original === undefined || value === original
                    ? name
                    : `${name} · ${original} →`
                }
              >
                <NumberField
                  label={`Point ${point + 1} ${name}`}
                  value={value}
                  step={1}
                  disabled={isLocked}
                  problem={placeProblem}
                  onCommit={(next) => {
                    if (next === value) return;
                    const [x, y, z] = place.with(axis, next);
                    return changePoint(
                      studio,
                      script,
                      opened,
                      { track, point },
                      [x, y, z],
                    );
                  }}
                />
              </PropertyRow>
            );
          })}
        </div>
      )}
      {isTurnedByKeys(camera) && (
        <Checkbox
          checked={!studio.tab.isAimFixed}
          onChange={(isKept) => studio.set({ isAimFixed: !isKept })}
        >
          Keep looking at the same things
        </Checkbox>
      )}
      <Notes script={script} opened={opened} camera={camera} />
      {isEdited && (
        <Button
          icon="RotateCcw"
          disabled={isLocked}
          onClick={() => putCameraBack(studio, script, opened, track)}
        >
          Put this camera back
        </Button>
      )}
    </section>
  );
}

/** What else changes with the path, or does not. */
function Notes({
  script,
  opened: { cutscene },
  camera,
}: {
  script: Asset;
  opened: OpenCutscene;
  camera: CutsceneTrack;
}) {
  const { catalog } = useStudio(),
    { index, points, subject, target } = camera,
    { length: uses } = shots(cutscene).filter(({ track }) => track === index),
    followed =
      subject === lookMode.actor
        ? cutsceneNames(catalog, script).character(target & 255)?.name
        : trackLabel(cutscene.tracks[target], target);
  const notes = [
    !uses && "No shot shows this camera.",
    uses > 1 && `A change shows in all ${uses} shots of this camera.`,
    !isTurnedByKeys(camera) && followed && `It always looks at ${followed}.`,
    points.length > 2 &&
      "The camera keeps its speed along the path, so it can pass the other points sooner or later.",
    cutscene.tracks.some(
      (track) => track.kind === trackKind.set && isPlaced(track),
    ) &&
      "The game can move this whole set. The camera then moves along with it.",
    hidesByCamera(script.scene) &&
      "The game hides parts of this level by where the camera is. Studio draws all of it, so try a move in the game.",
  ].filter((note) => note);
  return notes.map((note) => <small key={String(note)}>{note}</small>);
}
