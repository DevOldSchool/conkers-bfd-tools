import { viewerModel, viewerState } from "../state/viewerState.ts";
import type {
  AnimationTrack,
  MotionRoute,
  SharedMotion,
  SharedMotionRows,
  SkeletonRow,
  ViewerModel,
} from "../viewerTypes.ts";
import { curveScale, projectRig } from "./skeletonMath.ts";

const channelNames = {
  translation: "Translation",
  rotation: "Rotation",
  scale: "Scale",
};

// The workspace owns inspection choices only. Model, pose, playback,
// transport, camera, exports and the filmstrip all belong to the viewer.
const animationInspection = {
  model: null as ViewerModel | null,
  joint: 0,
  path: "rotation" as AnimationTrack[1],
  hidden: new Set<number>(),
  overlay: true,
  side: "skeleton",
  jointQuery: "",
  scope: "local",
  queries: { local: "", shared: "" } as Record<string, string>,
  offset: 0,
  // Unset until the user chooses. Short windows then start without the plot.
  isCurvePlotOpen: null as boolean | null,
  rows: [] as SkeletonRow[],
  sharedRows: null as SharedMotionRows | null,
  hits: [] as {
    clipIndex?: number;
    group?: SharedMotion;
    route?: MotionRoute;
  }[],
  curve: null as {
    values: number[][];
    scale: ReturnType<typeof curveScale>;
  } | null,
  projected: [] as ReturnType<typeof projectRig>,
};

function inspectionSnapshot() {
  const { joint, path, hidden, overlay } = animationInspection;
  return { joint, path, hidden: [...hidden], overlay };
}

function resetInspection(snapshot?: ReturnType<typeof inspectionSnapshot>) {
  const inspection = animationInspection;
  inspection.model = viewerState.model;
  inspection.joint =
    snapshot &&
    Number.isInteger(snapshot.joint) &&
    viewerModel().joints[snapshot.joint]
      ? snapshot.joint
      : 0;
  inspection.jointQuery = inspection.queries.local = "";
  inspection.offset = 0;
  inspection.path =
    snapshot && Object.hasOwn(channelNames, snapshot.path)
      ? snapshot.path
      : viewerState.clip?.tracks.some(
            ([i, path]) => i === inspection.joint && path === "translation",
          )
        ? "translation"
        : "rotation";
  const axes = inspection.path === "rotation" ? 4 : 3;
  inspection.hidden = new Set(
    Array.isArray(snapshot?.hidden)
      ? snapshot.hidden.filter((i) => Number.isInteger(i) && i >= 0 && i < axes)
      : [],
  );
  if (inspection.hidden.size === axes) inspection.hidden.clear();
  if (typeof snapshot?.overlay === "boolean")
    inspection.overlay = snapshot.overlay;
}

export {
  animationInspection,
  inspectionSnapshot,
  resetInspection,
  channelNames,
};
