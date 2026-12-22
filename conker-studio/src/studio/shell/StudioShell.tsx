import { StudioContext } from "../StudioContext.ts";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { StudioController } from "../controller/StudioController.ts";
import { Inspector } from "./Inspector.tsx";
import { StudioDialog } from "../dialogs/StudioDialog.tsx";
import { StudioStatusBar } from "./StudioStatusBar.tsx";
import { StudioNavigation } from "./StudioNavigation.tsx";
import { WorkspaceLayout } from "./WorkspaceLayout.tsx";
import { AnimationEventMarkers } from "../models/AnimationEventMarkers.tsx";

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
        <StudioNavigation />
        {studio.space !== 0 && <WorkspaceLayout key={studio.tab.uid} />}
        {studio.pin && (
          <aside className="pinned-inspector">
            <Inspector pinned />
          </aside>
        )}
        {studio.space === 0 && studio.tab.page === "animation" && (
          <AnimationEventMarkers />
        )}
        <StudioStatusBar />
        {(studio.modal || studio.prompt) && (
          <StudioDialog key={studio.prompt?.type || studio.modal} />
        )}
      </div>
    </StudioContext.Provider>
  );
}
