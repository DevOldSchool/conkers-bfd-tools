import type { StudioController } from "../controller/StudioController.ts";
import { trackKind, type Cutscene } from "../scenes/cutscene.ts";
import { timeAtPoint } from "../scenes/cutsceneCameras.ts";
import type { TrackPick } from "../scenes/cutsceneOverlay.ts";
import type { Tab } from "../types.ts";
import { trackRow, type TimelineRow } from "./timelineRows.ts";

/** The camera of the chosen row, and the point of its path to move. */
export function chosenCamera(
  { tracks }: Cutscene,
  row: TimelineRow | undefined,
  { cameraPoint }: Tab,
) {
  const camera = tracks[row?.tracks[0] ?? -1];
  if (camera?.kind !== trackKind.camera || row?.id !== trackRow(camera.index))
    return null;
  const { length } = camera.points,
    // The only one needs no choice.
    point = length === 1 ? 0 : (cameraPoint ?? -1);
  return { camera, point: point >= 0 && point < length ? point : null };
}

/** Chooses what a click or a button names, and goes to where it matters. */
export function chooseTrack(
  studio: StudioController,
  cutscene: Cutscene | undefined,
  picked: TrackPick | null,
) {
  studio.set({
    timelineRow: picked && trackRow(picked.track),
    cameraPoint: picked?.point ?? null,
  });
  if (!cutscene || picked?.point === undefined) return;
  const now = studio.tab.cutsceneTime ?? cutscene.start,
    time = timeAtPoint(
      cutscene,
      { track: picked.track, point: picked.point },
      Math.floor(now),
    );
  if (time !== Math.floor(now)) studio.seekCutscene?.(time);
}
