import { pageSize } from "../catalog/ModelLibrary.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import { viewerDialog } from "../dialogs/ViewerDialog.ts";
import { playAnimation } from "../playback/clipPlayback.ts";
import {
  markLoopBoundary,
  seekFrame,
  stepFrame,
} from "../playback/frameNavigation.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import { executeViewerCommand } from "../shell/viewerCommands.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { $, $$, segmentedOptions } from "../ui/viewerControls.ts";
import type { AnimationTrack } from "../viewerTypes.ts";
import { modelStage } from "../viewport/ModelStage.ts";
import {
  animationBrowser,
  captureAnimationScroll,
  listMotions,
  mountClips,
} from "./AnimationBrowser.ts";
import { openRoute, showCharacters } from "./SharedMotionDialog.ts";
import {
  listJoints,
  selectJoint,
  skeletonInspector,
} from "./SkeletonInspector.ts";
import { toggleCurvePlot, updateCurvePanel } from "./TransformCurves.ts";
import { animationInspection, resetInspection } from "./animationInspection.ts";
import { sharedLibrary } from "./sharedMotionIndex.ts";
import { rigRows } from "./skeletonMath.ts";

function animationWorkspace() {
  const a = animationInspection,
    m = viewerModel();
  if (a.model !== m) resetInspection();
  a.projected = [];
  a.rows = rigRows(m, viewerState.clip);
  if (viewerState.focus) return modelStage();
  const tabs = segmentedOptions(
    "Animation panels",
    "animSide",
    a.side,
    [
      ["local", "Clips", "film"],
      ["skeleton", "Skeleton", "rig"],
    ],
    "animationSideTabs",
  );
  return `<aside class="animationClips" aria-label="Clips">${tabs}${animationBrowser()}</aside>
    ${modelStage()}
    <aside class="animationSkeleton" aria-label="Skeleton">${tabs}${skeletonInspector()}</aside>`;
}

function mountAnimation(previous?: ReturnType<typeof captureAnimationScroll>) {
  if (viewerState.page !== "animation") return;
  $("#desk").dataset.side = animationInspection.side;
  listJoints(true, previous?.joints);
  mountClips(previous?.clips);
}

function handleAnimationAction(action: string, v: string, n: number) {
  const a = animationInspection;
  switch (action) {
    case "joint":
      selectJoint(n);
      break;
    case "rigToggle":
      if (viewerState.part >= 0) {
        a.overlay = true;
        selectModelPart(-1);
      } else {
        a.overlay = !a.overlay;
        renderViewerLayout();
      }
      break;
    case "curveAxis":
      if (a.hidden.has(n)) a.hidden.delete(n);
      else a.hidden.add(n);
      updateCurvePanel();
      break;
    case "curvePlot":
      toggleCurvePlot();
      break;
    case "loopIn":
    case "loopOut":
      markLoopBoundary(action === "loopIn");
      break;
    case "animSide":
      a.side = v;
      renderViewerLayout();
      break;
    case "clipScope":
      a.scope = v;
      a.offset = 0;
      renderViewerLayout();
      $("#findMotion")?.focus();
      break;
    case "animClear": {
      const input = $("#" + v) as HTMLInputElement;
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      break;
    }
    case "reloadShared":
      mountClips();
      break;
    case "motionPage":
      a.offset += n * pageSize;
      listMotions();
      $(".animationResult")?.focus();
      break;
    case "sharedMotion": {
      const hit = a.hits[n];
      if (hit?.group) showCharacters(hit.group, hit.route);
      break;
    }
    case "clipTargets": {
      const group = sharedLibrary(modelCatalog).groups?.get(
        viewerModel().rec.clips[viewerState.clip?.n ?? -1],
      );
      if (group) showCharacters(group);
      break;
    }
    case "route":
      openRoute(v);
      break;
    default:
      return false;
  }
  return true;
}

function handleAnimationKey(e: KeyboardEvent) {
  if (
    viewerState.page !== "animation" ||
    viewerDialog.open ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.isComposing
  )
    return false;
  const key = e.key.toLowerCase(),
    target = e.target as HTMLInputElement;
  if (target.matches(".curvePlot")) {
    if (key === " " && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) playAnimation();
      return true;
    }
    const to = {
      home: 0,
      end: viewerClip().frames - 1,
      arrowleft: viewerState.frame - 1,
      arrowdown: viewerState.frame - 1,
      arrowright: viewerState.frame + 1,
      arrowup: viewerState.frame + 1,
    };
    if (Object.hasOwn(to, key)) {
      e.preventDefault();
      seekFrame(to[key as keyof typeof to]);
      return true;
    }
  }
  if (
    viewerState.clip &&
    !target.matches("input,select,textarea") &&
    ["[", "]", ",", "."].includes(key)
  ) {
    e.preventDefault();
    if (key === "[" || key === "]") markLoopBoundary(key === "[");
    else stepFrame(key === "," ? -1 : 1);
    return true;
  }
  const joint = target.matches("#findJoint,.jointRow");
  const search = target.matches("#findJoint,#findMotion");
  if (joint || target.matches("#findMotion,.animationResult")) {
    const buttons = $$(joint ? ".jointRow" : ".animationResult");
    const input = $(joint ? "#findJoint" : "#findMotion");
    if (key === "escape" && input.value) {
      e.preventDefault();
      executeViewerCommand("animClear:" + input.id);
      return true;
    }
    if (search && key === "enter") {
      e.preventDefault();
      buttons[0]?.click();
      return true;
    }
    if (
      key === "arrowup" ||
      key === "arrowdown" ||
      (!search && ["home", "end"].includes(key))
    ) {
      e.preventDefault();
      const i = buttons.indexOf(target);
      const next =
        key === "home"
          ? 0
          : key === "end"
            ? buttons.length - 1
            : key === "arrowup"
              ? search
                ? buttons.length - 1
                : i - 1
              : Math.min(buttons.length - 1, i + 1);
      (buttons[next] || input).focus();
      return true;
    }
  }
  return false;
}

function bindAnimationEvents() {
  document.addEventListener("input", (event) => {
    const target = event.target as HTMLInputElement;
    const a = animationInspection;
    if (target.id === "findMotion") {
      a.queries[a.scope] = target.value;
      a.offset = 0;
      listMotions();
    } else if (target.id === "findJoint") {
      a.jointQuery = target.value;
      listJoints();
    } else return;
    $("button", target.parentElement!).hidden = !target.value;
  });
  document.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement;
    if (target.id !== "curvePath") return;
    animationInspection.path = target.value as AnimationTrack[1];
    animationInspection.hidden.clear();
    updateCurvePanel();
  });
  function seek(e: PointerEvent) {
    const plot = (e.target as HTMLElement).closest<HTMLElement>(".curvePlot");
    if (!plot || !viewerState.clip || !e.isPrimary) return;
    if (e.type === "pointerdown") {
      if (e.button !== 0) return;
      plot.setPointerCapture(e.pointerId);
      plot.focus({ preventScroll: true });
    } else if (!plot.hasPointerCapture(e.pointerId)) return;
    const rect = plot.getBoundingClientRect();
    seekFrame(
      ((e.clientX - rect.left) * (viewerState.clip.frames - 1)) / rect.width,
    );
  }
  document.addEventListener("pointerdown", seek);
  document.addEventListener("pointermove", seek);
}

export {
  animationWorkspace,
  mountAnimation,
  handleAnimationAction,
  handleAnimationKey,
  bindAnimationEvents,
};
