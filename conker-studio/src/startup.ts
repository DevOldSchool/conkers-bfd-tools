import { invoke } from "@tauri-apps/api/core";
import { select, readCatalog, type Catalog } from "./sources/catalog";
const report = (message: unknown) =>
  invoke<number>("report", { message: JSON.stringify(message) });
window.addEventListener("error", (e) =>
  report([e.message, e.lineno, e.filename.split("/").pop()]),
);
window.addEventListener("unhandledrejection", (e) => report(String(e.reason)));

window.addEventListener("studio-menu", (event) => {
  if (!(event instanceof CustomEvent)) return;
  if (event.detail === "credits") {
    event.stopImmediatePropagation();
    void import("./studio/dialogs/CreditsDialog.tsx").then((m) =>
      m.showCredits(),
    );
  } else if (document.querySelector(".studio-credits[open]")) {
    event.stopImmediatePropagation();
  }
});
window.addEventListener(
  "keydown",
  (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest(".studio-credits")
    )
      event.stopImmediatePropagation();
  },
  true,
);

// Ask Rust for its in-flight import while the GPU module is being fetched.
// Only mount the picker for incomplete sources, errors or longer imports.
async function initialCatalog(webgl2?: boolean): Promise<Catalog | null> {
  if (new URLSearchParams(location.search).has("secondary"))
    return readCatalog(false);
  const sources = await select("reset", webgl2).catch(() => null);
  if (!sources?.rom || !(sources.original || sources.pack))
    return (await import("./sources/picker")).showPicker(
      false,
      sources ? { sources } : undefined,
    );
  const pending = readCatalog(false);
  const ready = await Promise.race([
    pending.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 80)),
  ]);
  if (ready) return ready;
  return (await import("./sources/picker")).showPicker(false, {
    sources,
    pending,
  });
}
async function catalog(change: boolean, webgl2?: boolean) {
  const data = change
    ? await (await import("./sources/picker")).showPicker(true)
    : await initialCatalog(webgl2);
  return data
    ? {
        ...data,
        started: data.started ?? 0,
        png: Object.fromEntries(data.png.map((k) => [k, true])),
      }
    : null;
}
async function startViewer() {
  // On Linux, probe the renderer before loading sources in case WebKit
  // needs to restart with Mesa software rendering.
  const pending = navigator.platform.startsWith("Linux")
    ? null
    : catalog(false);
  const { draw, prepareViewport, timerAvailable } =
    await import("./models/gpu");
  let webgl2 = true;
  try {
    prepareViewport();
  } catch (e) {
    webgl2 = false;
    console.warn(e);
  }
  const data = await (pending ?? catalog(false, webgl2));
  if (!data) return;
  Object.assign(window, {
    nativeViewer: {
      glb: async (...args: Parameters<typeof import("./models/export").glb>) =>
        (await import("./models/export")).glb(...args),
      pngZip: async (
        ...args: Parameters<typeof import("./models/export").pngZip>
      ) => (await import("./models/export")).pngZip(...args),
      saveExport: (name: string, data: Uint8Array) =>
        invoke<boolean>("save_export", data, {
          headers: { "x-filename": name },
        }),
      webgl2,
      draw,
      timerAvailable,
      catalog,
      report,
      read: (key: string) => invoke<ArrayBuffer>("asset", { key }),
      save: (data: string) => invoke("save_review", { data }),
    } satisfies Window["nativeViewer"],
  });
  if (data.benchmark || data.fresh)
    await report({
      js: Math.round(performance.now()),
      indexed: Object.keys(data.items).length,
      source: data.source,
    });
  let ready!: () => void;
  Object.assign(window, {
    suiteReady: new Promise<void>((r) => {
      ready = r;
    }),
  });
  const studio = import("./studio/shell.tsx");
  const { startModelViewer } = await import("./viewer/startModelViewer.ts");
  startModelViewer(data);
  try {
    await (await studio).mount(data);
  } finally {
    ready();
  }
}
startViewer();
