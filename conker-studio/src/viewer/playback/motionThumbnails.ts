import { viewerDialog } from "../dialogs/ViewerDialog.ts";
import { fitCamera } from "../rendering/cameraProjection.ts";
import { computeMeshPose } from "../rendering/meshPose.ts";
import { loadAnimationClip } from "../rendering/modelLoader.ts";
import { drawSoftwareMesh } from "../rendering/softwareRenderer.ts";
import {
  scytheCharacterId,
  viewerModel,
  viewerState,
} from "../state/viewerState.ts";
import { $, $$ } from "../ui/viewerControls.ts";
import type { MotionThumbnail, ViewerCamera } from "../viewerTypes.ts";
import { preset } from "../viewport/CameraControls.ts";

let thumbnailObserver: IntersectionObserver,
  thumbnailGeneration = 0,
  moving: {
    node: MotionThumbnail;
    animationFrame: number;
    draw: MotionThumbnail["_paint"];
    still: number;
  } | null = null;

function stopThumbnailPlayback() {
  if (!moving) return;
  cancelAnimationFrame(moving.animationFrame);
  const last = moving;
  moving = null;
  if (last.draw && last.node.isConnected) last.draw(last.still);
}
let thumbnailQueue: MotionThumbnail[] = [],
  thumbnailFrame = 0,
  activeThumbnailJobs = 0;
function clearMotionThumbnails() {
  thumbnailObserver?.disconnect();
  thumbnailGeneration++;
  stopThumbnailPlayback();
  thumbnailQueue = [];
  cancelAnimationFrame(thumbnailFrame);
  thumbnailFrame = 0;
}
function processThumbnailQueue() {
  if (thumbnailFrame || activeThumbnailJobs >= 2 || !thumbnailQueue.length)
    return;
  thumbnailFrame = requestAnimationFrame(() => {
    thumbnailFrame = 0;
    while (thumbnailQueue.length && activeThumbnailJobs < 2) {
      const item = thumbnailQueue.shift()!;
      if (item._visible && item.isConnected && !item._pending && !item._paint) {
        activeThumbnailJobs++;
        renderMotionThumbnail(item).finally(() => {
          activeThumbnailJobs--;
          processThumbnailQueue();
        });
      }
    }
  });
}
async function renderMotionThumbnail(element: MotionThumbnail) {
  const model = viewerModel(),
    clipIndex = +element.dataset.tile!,
    token = thumbnailGeneration;
  element._pending = true;
  try {
    const clip = await loadAnimationClip(model, clipIndex);
    if (
      !element.isConnected ||
      token !== thumbnailGeneration ||
      !element._visible
    )
      return;
    const frame = Math.min(
      model.id === scytheCharacterId ? 8 : Math.round(clip!.frames * 0.32),
      clip!.frames - 1,
    );
    const canvas = document.createElement("canvas");
    canvas.width = 208;
    canvas.height = 148;
    canvas.setAttribute("aria-hidden", "true");
    const [yaw, pitch] = preset(model.id);
    const still = computeMeshPose(model, clip, frame),
      camera = fitCamera(still, { yaw, pitch }),
      options = {
        hd: true,
        perspective: viewerState.perspective,
        margin: 0.91,
      };
    let motionCam: ViewerCamera | undefined;
    element._paint = (nextFrame: number) => {
      if (nextFrame !== frame && !motionCam) {
        const sample = [0, 0.25, 0.5, 0.75, 1].map((fraction) =>
          Math.round(fraction * (clip!.frames - 1)),
        );
        const groups = [...still.groups];
        for (const i of new Set(sample))
          if (i !== frame)
            groups.push(...computeMeshPose(model, clip, i).groups);
        motionCam = fitCamera({ groups }, { yaw, pitch });
      }
      drawSoftwareMesh(
        canvas,
        nextFrame === frame ? still : computeMeshPose(model, clip, nextFrame),
        moving?.node === element && motionCam ? motionCam : camera,
        options,
      );
    };
    element._frame = frame;
    element._clip = clip;
    element.append(canvas);
    element._paint(frame);
    $(".length", element).textContent = +(clip!.frames / 30).toFixed(1) + "s";
    if (moving?.node === element) playMotionThumbnail(element);
  } catch {
    if (element.isConnected) {
      element.classList.add("bad");
      element.textContent = "Unavailable";
      $(".filmPick", element.parentElement!.parentElement!).disabled = true;
    }
  } finally {
    element._pending = false;
  }
}
function playMotionThumbnail(element: MotionThumbnail) {
  if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  if (moving?.node === element && moving.draw) return;
  stopThumbnailPlayback();
  const live = (moving = {
    node: element,
    animationFrame: 0,
    draw: element._paint,
    still: element._frame,
  });
  if (!element._paint || element._clip!.frames < 2) return;
  const start = performance.now();
  let last = 0;
  function next(now: number) {
    if (
      live !== moving ||
      !element.isConnected ||
      !element._visible ||
      document.hidden ||
      (viewerDialog.open && !viewerDialog.contains(element))
    ) {
      stopThumbnailPlayback();
      return;
    }
    if (now - last > 58) {
      live.draw!(Math.floor((now - start) * 0.03) % element._clip!.frames);
      last = now;
    }
    live.animationFrame = requestAnimationFrame(next);
  }
  live.animationFrame = requestAnimationFrame(next);
}

function observeMotionThumbnails(root: HTMLElement) {
  thumbnailObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const element = entry.target as MotionThumbnail;
        element._visible = entry.isIntersecting;
        if (entry.isIntersecting) {
          if (!element._paint && !element._pending)
            thumbnailQueue.push(element);
        } else if (element._paint) {
          if (moving?.node === element) stopThumbnailPlayback();
          $("canvas", element)?.remove();
          element._paint = element._clip = null;
        }
      }
      processThumbnailQueue();
    },
    { root, rootMargin: "75px 0px" },
  );
  for (const tile of $$(".filmThumb", root)) thumbnailObserver.observe(tile);
}
export {
  clearMotionThumbnails,
  stopThumbnailPlayback,
  playMotionThumbnail,
  observeMotionThumbnails,
};
