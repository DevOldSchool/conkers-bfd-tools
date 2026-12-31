import { useEffect, useRef } from "react";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { SceneViewport } from "../scenes/SceneViewport.tsx";
import { SceneViewStatus } from "../scenes/SceneViewStatus.tsx";
import { SceneViewTools, SurfaceChoices } from "../scenes/SceneViewTools.tsx";
import { useSceneView } from "../scenes/useSceneView.ts";
import { useStudio } from "../StudioContext.ts";
import { chooseTrack } from "./cameraPoints.ts";
import { CutsceneTimeline } from "./CutsceneTimeline.tsx";
import { useCutscene } from "./loadCutscene.ts";
import { TimelineSplitter } from "./TimelineSplitter.tsx";
import { isInCamera } from "./openCutscene.ts";
import type { Asset } from "../types.ts";
import type { SceneView } from "../scenes/useSceneView.ts";

const views = ["Camera", "Outside"] as const;

export function CutsceneWorkspace() {
  const studio = useStudio(),
    tab = studio.tab,
    script = studio.catalog.get(tab.id),
    inCamera = isInCamera(tab),
    { value: opened } = useCutscene(script),
    /** The cutscene on the timeline. */
    open = useRef<string | null>(null),
    /** The last one whose cameras the view was moved to. */
    framed = useRef<string | null>(null),
    /** Outside was chosen before this one had cameras to frame. */
    waiting = useRef<string | null>(null);
  const view = useSceneView({
    scene: script.scene,
    isLocked: inCamera,
    unlock() {
      // The view moves by itself, and Outside then keeps it.
      framed.current = script.id;
      studio.set({ cutsceneView: "Outside" });
    },
    pickTrack: (picked) => chooseTrack(studio, opened?.cutscene, picked),
  });
  function choose(next: (typeof views)[number]) {
    studio.set({ cutsceneView: next });
    waiting.current = null;
    if (next === "Camera" || framed.current === script.id) return;
    if (open.current === script.id) frame();
    else waiting.current = script.id;
  }
  function frame() {
    framed.current = script.id;
    view.fit(false);
  }
  function timelineOpened() {
    open.current = script.id;
    // Back can open one Outside too, and then the view stays as it was.
    if (waiting.current === script.id && !inCamera) frame();
    waiting.current = null;
    return () => {
      open.current = null;
    };
  }
  return (
    <div className="workspace-content cutscene-workspace">
      <SceneViewTools view={view} hasSurfaces={inCamera}>
        <SegmentedControl
          values={views}
          value={inCamera ? "Camera" : "Outside"}
          onChange={choose}
        />
        {inCamera && !view.isOpen && <small role="status">{view.status}</small>}
      </SceneViewTools>
      <SceneViewport view={view} />
      {!inCamera && (
        <SceneViewStatus view={view}>
          <SurfaceChoices />
        </SceneViewStatus>
      )}
      <OpenTimeline
        key={script.id}
        script={script}
        view={view}
        onOpen={timelineOpened}
      />
    </div>
  );
}

function OpenTimeline({
  script,
  view,
  onOpen,
}: {
  script: Asset;
  view: SceneView;
  /** The view has the cutscene by then. */
  onOpen: () => () => void;
}) {
  const { value: opened, error } = useCutscene(script);
  useEffect(() => {
    if (opened) return onOpen();
  }, [opened]);
  if (opened)
    return (
      <>
        <TimelineSplitter />
        <CutsceneTimeline script={script} opened={opened} view={view} />
      </>
    );
  return (
    <p className="cutscene-message" role={error ? "alert" : "status"}>
      {error || "Reading cutscene…"}
    </p>
  );
}
