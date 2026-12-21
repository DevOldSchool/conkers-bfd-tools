import { StudioContext } from "../StudioContext.ts";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { StudioController } from "../controller/StudioController.ts";
import { Inspector } from "../ui/inspect.tsx";
import { StudioDialog } from "../dialogs/StudioDialog.tsx";
import { StudioStatusBar } from "./StudioStatusBar.tsx";
import { StudioNavigation } from "./StudioNavigation.tsx";
import { WorkspaceLayout } from "./WorkspaceLayout.tsx";
import { AnimationEventMarkers } from "../models/AnimationEventMarkers.tsx";

export function StudioShell({
  c,
  ready,
}: {
  c: StudioController;
  ready: () => void;
}) {
  // WebKit suspends frame requests in hidden webviews. Finish connecting as
  // soon as React has mounted the controls, independently of frame timing.
  useLayoutEffect(() => {
    ready();
  }, [ready]);
  useSyncExternalStore(c.subscribe, c.snapshot);
  if (c.panel)
    return (
      <StudioContext.Provider value={c}>
        <div className="studio-ui detached-inspector">
          <Inspector pinned />
        </div>
      </StudioContext.Provider>
    );
  return (
    <StudioContext.Provider value={c}>
      <div className="studio-ui studio-frame">
        <StudioNavigation />
        {c.space !== 0 && <WorkspaceLayout key={c.tab.uid} />}
        {c.pin && (
          <aside className="pinned-inspector">
            <Inspector pinned />
          </aside>
        )}
        {c.space === 0 && c.tab.page === "animation" && (
          <AnimationEventMarkers />
        )}
        <StudioStatusBar />
        {(c.modal || c.prompt) && (
          <StudioDialog key={c.prompt?.type || c.modal} />
        )}
      </div>
    </StudioContext.Provider>
  );
}
