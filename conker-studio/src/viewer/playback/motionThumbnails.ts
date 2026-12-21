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
    raf: number;
    draw: MotionThumbnail["_paint"];
    still: number;
  } | null = null;

function stopThumbnailPlayback() {
  if (!moving) return;
  cancelAnimationFrame(moving.raf);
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
async function renderMotionThumbnail(el: MotionThumbnail) {
  const m = viewerModel(),
    n = +el.dataset.tile!,
    token = thumbnailGeneration;
  el._pending = true;
  try {
    const clip = await loadAnimationClip(m, n);
    if (!el.isConnected || token !== thumbnailGeneration || !el._visible)
      return;
    const frame = Math.min(
      m.id === scytheCharacterId ? 8 : Math.round(clip!.frames * 0.32),
      clip!.frames - 1,
    );
    const c = document.createElement("canvas");
    c.width = 208;
    c.height = 148;
    c.setAttribute("aria-hidden", "true");
    const [yaw, pitch] = preset(m.id);
    const still = computeMeshPose(m, clip, frame),
      cam = fitCamera(still, { yaw, pitch }),
      opts = { hd: true, perspective: viewerState.perspective, margin: 0.91 };
    let motionCam: ViewerCamera | undefined;
    el._paint = (f: number) => {
      if (f !== frame && !motionCam) {
        const sample = [0, 0.25, 0.5, 0.75, 1].map((t) =>
          Math.round(t * (clip!.frames - 1)),
        );
        const groups = [...still.groups];
        for (const i of new Set(sample))
          if (i !== frame) groups.push(...computeMeshPose(m, clip, i).groups);
        motionCam = fitCamera({ groups }, { yaw, pitch });
      }
      drawSoftwareMesh(
        c,
        f === frame ? still : computeMeshPose(m, clip, f),
        moving?.node === el && motionCam ? motionCam : cam,
        opts,
      );
    };
    el._frame = frame;
    el._clip = clip;
    el.append(c);
    el._paint(frame);
    $(".length", el).textContent = +(clip!.frames / 30).toFixed(1) + "s";
    if (moving?.node === el) playMotionThumbnail(el);
  } catch {
    if (el.isConnected) {
      el.classList.add("bad");
      el.textContent = "Unavailable";
      $(".filmPick", el.parentElement!.parentElement!).disabled = true;
    }
  } finally {
    el._pending = false;
  }
}
function playMotionThumbnail(el: MotionThumbnail) {
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (moving?.node === el && moving.draw) return;
  stopThumbnailPlayback();
  const live = (moving = {
    node: el,
    raf: 0,
    draw: el._paint,
    still: el._frame,
  });
  if (!el._paint || el._clip!.frames < 2) return;
  const start = performance.now();
  let last = 0;
  function next(t: number) {
    if (
      live !== moving ||
      !el.isConnected ||
      !el._visible ||
      document.hidden ||
      (viewerDialog.open && !viewerDialog.contains(el))
    ) {
      stopThumbnailPlayback();
      return;
    }
    if (t - last > 58) {
      live.draw!(Math.floor((t - start) * 0.03) % el._clip!.frames);
      last = t;
    }
    live.raf = requestAnimationFrame(next);
  }
  live.raf = requestAnimationFrame(next);
}

function observeMotionThumbnails(root: HTMLElement) {
  thumbnailObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const el = e.target as MotionThumbnail;
        el._visible = e.isIntersecting;
        if (e.isIntersecting) {
          if (!el._paint && !el._pending) thumbnailQueue.push(el);
        } else if (el._paint) {
          if (moving?.node === el) stopThumbnailPlayback();
          $("canvas", el)?.remove();
          el._paint = el._clip = null;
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
