import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { characterModel } from "../scripts/behaviorNames.ts";
import { useStudio } from "../StudioContext.ts";
import type { CutsceneFrame, TrackPick } from "./cutsceneOverlay.ts";
import { partModel } from "./cutsceneParts.ts";
import { createSceneRenderer } from "./sceneRenderer.ts";
import { sceneRecords } from "./sceneRecords.ts";

const animatedCallbacks = ["0x1511CB44", "0x1511D394"];

export type SceneView = ReturnType<typeof useSceneView>;

/** The 3D view of a scene, for every workspace that shows one. */
export function useSceneView({
  scene,
  isLocked = false,
  unlock,
  pickTrack,
}: {
  scene: number;
  /** Whether the view belongs to a cutscene's camera. */
  isLocked?: boolean;
  /** Gives the view back before it moves. */
  unlock?: () => void;
  /** Replaces the selection of records in a cutscene. */
  pickTrack?: (picked: TrackPick | null) => void;
}) {
  const studio = useStudio(),
    tab = studio.tab,
    canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof createSceneRenderer> | null>(null),
    cutsceneFrame = useRef<CutsceneFrame | null>(null),
    // The renderer outlives the callbacks of one render.
    latest = useRef({ isLocked, unlock, pickTrack }),
    [status, setStatus] = useState({ text: "", isOpen: false }),
    [, showSpeed] = useState(0);
  latest.current = { isLocked, unlock, pickTrack };
  function setSpeed(value: number) {
    studio.sceneSpeed = value;
    showSpeed((revision) => revision + 1);
  }
  const release = () => latest.current.isLocked && latest.current.unlock?.();

  const rows = tab.previewModel ? [] : sceneRecords(studio, scene);
  const groupKey = rows
    .filter((row) => row.kind === "draft")
    .map((row) => row.id)
    .join("|");
  const meshKey =
    tab.surface === "Project"
      ? tab.previewModel
        ? studio.edited["model:" + tab.previewModel]?.sha256
        : [
            ...rows.flatMap((row) =>
              row.kind === "draft"
                ? row.members.map((member) => member.model)
                : [row.model],
            ),
            // A cutscene also draws the player, who has no record, and what
            // the characters wear.
            ...(studio.catalog.actors[scene] ?? []).map(({ body }) =>
              body === null ? "" : characterModel(body),
            ),
            ...Object.values(studio.catalog.attachments)
              .flat()
              .map(([, model]) => partModel(model)),
          ]
            .map((key) => studio.edited["model:" + key]?.sha256)
            .join("|")
      : "";
  useLayoutEffect(() => {
    setStatus({ text: "Opening scene…", isOpen: false });
    try {
      renderer.current = createSceneRenderer(
        canvas.current!,
        studio,
        tab,
        rows,
        (text) => setStatus({ text, isOpen: true }),
        setSpeed,
        pickTrack && ((track) => latest.current.pickTrack?.(track)),
      );
    } catch (error) {
      setStatus({ text: String(error), isOpen: false });
    }
    renderer.current?.showCutscene(cutsceneFrame.current);
    studio.sceneReady = renderer.current?.ready;
    studio.frameScene = async () => {
      await studio.sceneReady;
      fit(false);
    };
    studio.framePath = async () => {
      await studio.sceneReady;
      release();
      renderer.current?.fitPath();
    };
    return () => {
      studio.frameScene = studio.framePath = null;
      studio.sceneReady = undefined;
      renderer.current?.close();
    };
  }, [scene, tab.previewModel, studio.catalog, groupKey, meshKey]);
  useLayoutEffect(() => {
    const current = renderer.current;
    if (!current) return;
    studio.sceneReady = current.ready
      .then(() => current.refresh())
      .catch(studio.fail);
  }, [
    studio.previewPictures,
    studio.layerStamp,
    studio.catalog,
    tab.surface,
    tab.previewModel,
    scene,
    groupKey,
    meshKey,
  ]);
  useEffect(
    () => renderer.current?.sync(),
    [
      tab.id,
      JSON.stringify(tab.layers),
      tab.triggerKind,
      studio.revision,
      tab.edit,
      tab.tool,
      tab.axis,
      tab.snap,
      tab.grid,
      tab.faces,
      tab.paused,
      tab.locks,
      tab.selection,
      tab.original,
    ],
  );

  function fit(all: boolean) {
    release();
    renderer.current?.fit(all);
  }
  return {
    canvas,
    isLocked,
    status: status.text,
    isOpen: status.isOpen,
    hasAnimatedSurface: rows.some(
      (row) =>
        row.textureSequence ||
        row.tileScroll ||
        row.tileOrbit ||
        row.spinRate ||
        row.rippleRadius ||
        animatedCallbacks.includes(row.callbacks?.[0]),
    ),
    setSpeed,
    fit,
    zoom(factor: number) {
      release();
      renderer.current?.zoom(factor);
    },
    turn(angle: number, tilt = 0) {
      release();
      tab.angle += angle;
      tab.tilt = Math.max(-1.5, Math.min(1.5, tab.tilt + tilt));
      renderer.current?.draw();
    },
    bookmark() {
      tab.bookmark = {
        center: tab.center?.slice(),
        distance: tab.distance,
        angle: tab.angle,
        tilt: tab.tilt,
      };
      studio.update();
    },
    recall() {
      release();
      Object.assign(tab, tab.bookmark);
      renderer.current?.draw();
    },
    showCutscene(frame: CutsceneFrame | null) {
      cutsceneFrame.current = frame;
      renderer.current?.showCutscene(frame);
    },
  };
}
