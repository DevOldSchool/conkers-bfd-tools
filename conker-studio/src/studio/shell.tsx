import { createRoot, type Root } from "react-dom/client";
import { StudioController } from "./controller/StudioController.ts";
import "./studio.scss";
import { spaces } from "./catalog.ts";
import { connectViews } from "./windows.ts";
import { StudioShell } from "./shell/StudioShell.tsx";
import { StudioErrorBoundary, StudioFailure } from "./shell/StudioFailure.tsx";
import { handleStudioKey, handleStudioMenu } from "./shell/studioShortcuts.ts";

export async function mount(data: import("./types.ts").Data) {
  if (!window.modelDesk) return;
  const container = document.getElementById("suite");
  if (!container) throw Error("Missing Studio workspace");
  const root = createRoot(container);
  try {
    await startStudio(data, root);
  } catch (error) {
    root.render(<StudioFailure error={error} />);
    throw error;
  }
}
async function startStudio(data: import("./types.ts").Data, root: Root) {
  const studio = new StudioController();
  const ready = document.body.dataset.ready
    ? Promise.resolve()
    : new Promise((resolve) =>
        window.addEventListener("viewer-ready", resolve, { once: true }),
      );
  await studio.reindex(data, ready);
  window.studio = studio;
  await connectViews(studio).catch(studio.fail);
  document.body.dataset.space = String(studio.space);
  document.body.classList.add("studio-active");
  window.addEventListener(
    "keydown",
    (event) => handleStudioKey(studio, event),
    true,
  );
  window.addEventListener("studio-menu", (event) => {
    if (event instanceof CustomEvent && typeof event.detail === "string")
      studio.run(() => handleStudioMenu(studio, event.detail));
  });
  window.addEventListener("studio-close", () =>
    studio.run(() => studio.projects.requestClose()),
  );
  const workspace = Number(
    new URLSearchParams(location.search).get("workspace"),
  );
  if (workspace > 0 && workspace < spaces.length)
    studio.navigate({ space: workspace });
  await new Promise<void>((ready) =>
    root.render(
      <StudioErrorBoundary
        onError={(error) => {
          void window.nativeViewer.report(String(error));
          ready();
        }}
      >
        <StudioShell studio={studio} ready={ready} />
      </StudioErrorBoundary>,
    ),
  );
  studio.run(() => studio.textureDrafts.recovery.offer());
}
