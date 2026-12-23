import { StudioContext } from "../StudioContext.ts";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { StudioController } from "../controller/StudioController.ts";
import { Inspector } from "./Inspector.tsx";
import { StudioDialog } from "../dialogs/StudioDialog.tsx";
import { StudioMessage } from "./StudioMessage.tsx";
import { ViewBar } from "./ViewBar.tsx";
import { WorkspaceRail } from "./WorkspaceRail.tsx";
import { WorkspaceLayout } from "./WorkspaceLayout.tsx";
import { AnimationEventMarkers } from "../models/AnimationEventMarkers.tsx";
import { canPaintModel, ModelPaintTools } from "../models/ModelPaintTools.tsx";
import { EventAudioToggle } from "../models/EventAudioToggle.tsx";
import { useWindowTitle } from "./useWindowTitle.ts";

export function StudioShell({
  studio,
  ready,
}: {
  studio: StudioController;
  ready: () => void;
}) {
  // WebKit suspends frame requests in hidden webviews. Finish connecting as
  // soon as React has mounted the controls, independently of frame timing.
  useLayoutEffect(() => {
    ready();
  }, [ready]);
  useSyncExternalStore(studio.subscribe, studio.snapshot);
  useWindowTitle(studio);
  if (studio.panel)
    return (
      <StudioContext.Provider value={studio}>
        <div className="studio-ui detached-inspector">
          <Inspector pinned />
        </div>
      </StudioContext.Provider>
    );
  return (
    <StudioContext.Provider value={studio}>
      <div className="studio-ui studio-frame">
        <WorkspaceRail />
        <ViewBar />
        {studio.space !== 0 && <WorkspaceLayout key={studio.tab.uid} />}
        {studio.pin && (
          <aside className="pinned-inspector">
            <Inspector pinned />
          </aside>
        )}
        {studio.space === 0 && studio.tab.page === "animation" && (
          <AnimationEventMarkers />
        )}
        {studio.space === 0 && <EventAudioToggle />}
        {canPaintModel(studio) && studio.textureDrafts.modelPainting.isOn && (
          <ModelPaintTools />
        )}
        <StudioMessage />
        {(studio.modal || studio.prompt) && (
          <StudioDialog key={studio.prompt?.type || studio.modal} />
        )}
      </div>
    </StudioContext.Provider>
  );
}
