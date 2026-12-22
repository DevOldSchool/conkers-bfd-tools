import { createRoot, type Root } from "react-dom/client";
import { StudioController } from "./controller/StudioController.ts";
import "./studio.scss";
import { connectViews } from "./windows.ts";
import { StudioShell } from "./shell/StudioShell.tsx";
import {
  StudioErrorBoundary,
  StudioFailure,
} from "../components/StudioFailure/StudioFailure.tsx";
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
  const c = new StudioController();
  const ready = document.body.dataset.ready
    ? Promise.resolve()
    : new Promise((r) =>
        window.addEventListener("viewer-ready", r, { once: true }),
      );
  await c.reindex(data, ready);
  window.studio = c;
  await connectViews(c).catch(c.fail);
  document.body.dataset.space = String(c.space);
  document.body.classList.add("studio-active");
  window.addEventListener("keydown", (e) => handleStudioKey(c, e), true);
  window.addEventListener("studio-menu", (event) => {
    if (event instanceof CustomEvent && typeof event.detail === "string")
      c.run(() => handleStudioMenu(c, event.detail));
  });
  window.addEventListener("studio-close", () =>
    c.run(() => c.projects.requestClose()),
  );
  const dest = Number(new URLSearchParams(location.search).get("workspace"));
  if (dest > 0 && dest < 5) c.navigate({ space: dest });
  await new Promise<void>((ready) =>
    root.render(
      <StudioErrorBoundary
        onError={(error) => {
          void window.nativeViewer.report(String(error));
          ready();
        }}
      >
        <StudioShell c={c} ready={ready} />
      </StudioErrorBoundary>,
    ),
  );
}
