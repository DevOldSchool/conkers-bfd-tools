import { allModelIds } from "../catalog/modelSearch.ts";
import { selectModel, selectModelPart } from "../catalog/modelSelection.ts";
import { pausePlayback, playAnimation } from "../playback/clipPlayback.ts";
import { seekFrame } from "../playback/frameNavigation.ts";
import { switchViewerPage } from "../shell/ViewerLayout.ts";
import {
  isBlade,
  scytheCharacterId,
  scythePropId,
  viewerClip,
  viewerModel,
  viewerRequests,
  viewerState,
} from "../state/viewerState.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import { $$, formatNumber } from "../ui/viewerControls.ts";
import type { ViewerCatalog } from "../viewerTypes.ts";
import { scheduleViewportRender } from "./renderViewport.ts";

let samples: number[][] | null = null;
function showLoadTime(catalog: ViewerCatalog) {
  if (!catalog.fresh || !viewerState.model) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(async () => {
      const duration = (performance.now() - (catalog.started || 0)) / 1000;
      // Automatic imports begin before WebView creation. Use the native
      // startup clock for those, and the button timestamp for manual loads.
      const elapsed = await window.nativeViewer.report({
        fresh: true,
        models: allModelIds().length,
        first: viewerState.id,
        source: catalog.source,
      });
      const seconds = catalog.started ? duration : elapsed;
      showNotice(
        "Fresh load · " +
          formatNumber(allModelIds().length) +
          " models in " +
          seconds.toFixed(2) +
          " s",
      );
    }),
  );
}

async function benchmarkViewer() {
  const next = () => new Promise(requestAnimationFrame),
    report = window.nativeViewer.report;
  const stats = (samples: number[]) => {
    samples.sort((a, b) => a - b);
    return [
      samples[Math.floor(samples.length / 2)],
      samples[Math.ceil(samples.length * 0.95) - 1],
    ];
  };
  await next();
  await report({
    first: viewerState.id,
    clip: viewerModel().clips[viewerClip().n],
    frame: viewerState.frame + 1,
    dpr: devicePixelRatio,
    window: [innerWidth, innerHeight],
    gpuTimer: window.nativeViewer.timerAvailable(),
  });
  for (const page of ["studio", "compare", "animation"]) {
    if (page !== viewerState.page) switchViewerPage(page);
    await playAnimation();
    const playing = viewerRequests.playback;
    for (let i = 0; i < 60; i++) await next();
    samples = [];
    const intervals = [],
      changes = [];
    let last = await next(),
      previous = viewerState.frame,
      change = last;
    for (let i = 0; i < 224; i++) {
      const timestamp = await next();
      intervals.push(timestamp - last);
      last = timestamp;
      if (previous !== viewerState.frame) {
        changes.push(timestamp - change);
        previous = viewerState.frame;
        change = timestamp;
      }
    }
    const timings = samples;
    samples = null;
    await report({
      page,
      interrupted:
        viewerState.page !== page ||
        playing !== viewerRequests.playback ||
        !viewerState.playing,
      buffers: $$(".scene canvas").map((canvas) => [
        canvas.width,
        canvas.height,
      ]),
      interval: stats(intervals),
      over25: intervals.filter((interval) => interval > 25).length,
      changes: changes.length,
      clipInterval: stats(changes.slice(1)),
      pose: stats(timings.map((timing) => timing[0])),
      submit: stats(timings.map((timing) => timing[1])),
    });
    pausePlayback();
    seekFrame(8);
    await next();
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
  switchViewerPage("studio");
  for (const id of [
    "01-0059-00",
    "01-0122-00",
    scytheCharacterId,
    scythePropId,
    "01-0000-00",
  ]) {
    const begin = performance.now();
    await selectModel(id);
    await next();
    await next();
    const blade = viewerModel().parts.find((part) => isBlade(id, part));
    await report({
      id: viewerState.id,
      switchMs: performance.now() - begin,
      clips: viewerModel().clips.length,
      selected: viewerState.clip && viewerModel().clips[viewerState.clip.n],
      blade: blade && [
        blade.n,
        blade.original!.w,
        blade.original!.h,
        blade.hd?.w,
        blade.hd?.h,
      ],
    });
    if (id === scytheCharacterId && blade) {
      selectModelPart(blade.index);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      viewerState.alpha = "mask";
      viewerState.wire = true;
      scheduleViewportRender();
      await new Promise((resolve) => setTimeout(resolve, 2500));
      viewerState.alpha = "cutout";
      viewerState.wire = false;
    }
  }
  await report("done");
}

export { showLoadTime, benchmarkViewer, samples };
