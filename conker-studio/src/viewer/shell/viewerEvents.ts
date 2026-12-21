import {
  handleAnimationKey,
  bindAnimationEvents,
} from "../animation/AnimationWorkspace.ts";
import { renderModelResults } from "../catalog/ModelLibrary.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import {
  bindDialogEvents,
  closeViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { showViewerHelp } from "../dialogs/ViewerHelpDialog.ts";
import { partStatus } from "../inspector/PartInspector.ts";
import { handleFilmstripKey } from "../playback/MotionFilmstrip.ts";
import {
  pausePlayback,
  playAnimation,
  selectAnimationClip,
} from "../playback/clipPlayback.ts";
import { seekFrame, stepFrame } from "../playback/frameNavigation.ts";
import { clamp } from "../rendering/cameraProjection.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { viewerState } from "../state/viewerState.ts";
import { $, $$ } from "../ui/viewerControls.ts";
import { setCamera, setGrid } from "../viewport/CameraControls.ts";
import {
  bindCameraEvents,
  handleCameraKey,
} from "../viewport/cameraNavigation.ts";
import {
  bindPanelEvents,
  panelKeydown,
  panelLayout,
} from "./ResizablePanels.ts";
import { renderViewerLayout } from "./ViewerLayout.ts";
import { compactLayout } from "./compactLayout.ts";
import { executeViewerCommand } from "./viewerCommands.ts";
import { bindWorkspaceEvents } from "./workspaceActions.ts";

function searchChange() {
  const el = $("#query");
  viewerState.query = el.value;
  $(".search kbd", el.parentElement!).hidden = !!viewerState.query;
  $("[data-do=clear]", el.parentElement!).hidden = !viewerState.query;
  renderModelResults(false);
}

function bindViewerEvents() {
  document.addEventListener("focusin", (e) => {
    const item = (e.target as HTMLElement).closest(".asset");
    if (!item) return;
    for (const b of $$('.asset button[tabindex="0"]', item.parentElement!))
      b.tabIndex = -1;
    for (const b of item.children as HTMLCollectionOf<HTMLElement>)
      b.tabIndex = 0;
  });

  bindDialogEvents();
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-do]");
    if (!b || b.disabled) return;
    executeViewerCommand(b.dataset.do!);
  });

  document.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    switch (t.id) {
      case "query":
        searchChange();
        break;
      case "findIn": {
        let found = false;
        $$(".options button", viewerDialog).forEach((b) => {
          b.hidden = !b.textContent
            .toLowerCase()
            .includes(t.value.toLowerCase().trim());
          found ||= !b.hidden;
        });
        $("#none").hidden = found;
        break;
      }
      case "gridAlpha":
        setGrid(+t.value > 0, +t.value);
        break;
      case "scrub":
        seekFrame(+t.value - 1);
        break;
      case "wipe":
        viewerState.wipe = +t.value;
        $(".compareField").style.setProperty("--wipe", t.value + "%");
        break;
    }
  });
  document.addEventListener("change", (e) => {
    if ((e.target as HTMLElement).id === "frame" && viewerState.clip) {
      seekFrame(+(e.target as HTMLInputElement).value - 1);
      (e.target as HTMLInputElement).value = String(viewerState.frame + 1);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (window.studio && !window.studio.modelKeys(e)) return;
    const t = e.target as HTMLInputElement,
      k = e.key.toLowerCase();
    if (
      panelKeydown(e) ||
      handleAnimationKey(e) ||
      handleFilmstripKey(e) ||
      handleCameraKey(e)
    )
      return;
    if (panelLayout.drag) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (t.id === "frame" && k === "enter") {
      e.preventDefault();
      t.blur();
      $(".scene canvas")?.focus({ preventScroll: true });
      return;
    }
    if (
      t.id === "query" &&
      ["enter", "arrowdown", "arrowup", "escape"].includes(k)
    ) {
      e.preventDefault();
      if (k === "escape") {
        if (viewerState.query) executeViewerCommand("clear");
        else if (viewerDialog.open) closeViewerDialog();
        else $("canvas")?.focus();
        return;
      }
      const list = $$(".asset .row");
      if (k === "enter") list[0]?.click();
      else list[k === "arrowup" ? list.length - 1 : 0]?.focus();
      return;
    }
    if (t.id === "findIn" && ["arrowdown", "arrowup"].includes(k)) {
      e.preventDefault();
      $$(".options button:not([hidden])", viewerDialog)
        .at(k === "arrowdown" ? 0 : -1)
        ?.focus();
      return;
    }
    if (
      t.matches(".partRow,.options button") &&
      ["arrowup", "arrowdown"].includes(k)
    ) {
      e.preventDefault();
      const rows = $$("button:not([hidden])", t.parentElement!),
        i = rows.indexOf(t);
      if (i === 0 && k === "arrowup" && $("#findIn")) $("#findIn").focus();
      else
        rows[
          clamp(i + (k === "arrowup" ? -1 : 1), 0, rows.length - 1)
        ]?.focus();
      return;
    }
    if (t.id === "findIn" && k === "enter") {
      e.preventDefault();
      $(".options button:not([hidden])", viewerDialog)?.click();
      return;
    }
    if (
      t.closest(".row") &&
      ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)
    ) {
      e.preventDefault();
      const rows = $$(".asset .row"),
        i = rows.indexOf(t.closest<HTMLElement>(".row")!);
      let cols = 1;
      if ($(".browse")) {
        const top = rows[0].getBoundingClientRect().top;
        while (
          cols < rows.length &&
          rows[cols].getBoundingClientRect().top === top
        )
          cols++;
      }
      const d =
        k === "arrowup"
          ? -cols
          : k === "arrowdown"
            ? cols
            : k === "arrowleft"
              ? -1
              : 1;
      rows[clamp(i + d, 0, rows.length - 1)]?.focus();
      return;
    }
    if (t.matches("input,textarea,select") || viewerDialog.open) return;
    if (k === "escape") {
      if (viewerState.focus) executeViewerCommand("focus");
      else if (viewerState.part >= 0) selectModelPart(-1);
      return;
    }
    if (k === "/") {
      e.preventDefault();
      if (!$("#query")) executeViewerCommand("choose");
      $("#query")?.focus();
      return;
    }
    if (k === "?") {
      e.preventDefault();
      showViewerHelp();
      return;
    }
    if (!t.matches("canvas,body") || !viewerState.model) return;
    if (
      viewerState.page === "studio" &&
      ["a", "b", "s", "t", "w"].includes(k)
    ) {
      e.preventDefault();
      executeViewerCommand(
        {
          a:
            "alpha:" +
            { cutout: "opaque", opaque: "mask", mask: "cutout" }[
              viewerState.alpha
            ],
          b:
            "back:" +
            { auto: "show", show: "hide", hide: "tint", tint: "auto" }[
              viewerState.back
            ],
          s: "untextured",
          t:
            "texture:" +
            (viewerState.untextured
              ? viewerState.hd
                ? "hd"
                : "original"
              : viewerState.hd
                ? "original"
                : "hd"),
          w: "wire",
        }[k]!,
      );
      $("canvas")?.focus({ preventScroll: true });
      return;
    }
    if (
      viewerState.page !== "gallery" &&
      viewerState.model.rec.clips.length &&
      [" ", "arrowleft", "arrowright", ",", "."].includes(k)
    ) {
      e.preventDefault();
      if (k === " ") playAnimation();
      else if (k === "," || k === ".") stepFrame(k === "," ? -1 : 1);
      else
        selectAnimationClip(
          clamp(
            (viewerState.clip?.n ?? -1) + (k === "arrowleft" ? -1 : 1),
            -1,
            viewerState.model.rec.clips.length - 1,
          ),
        );
      return;
    }
    if (k === "0") {
      if (viewerState.part >= 0) selectModelPart(-1);
      else if (partStatus()) executeViewerCommand("showParts");
    }
    if (["r", "u", "+", "-", "="].includes(k))
      setCamera(
        { r: "default", u: "under", "+": "in", "=": "in", "-": "out" }[k]!,
      );
  });
  bindWorkspaceEvents();
  bindAnimationEvents();
  bindPanelEvents();
  bindCameraEvents();
  document.addEventListener("pointerover", (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>(
      "#desk .partRow",
    );
    if (!button || viewerState.part !== -1 || e.pointerType !== "mouse") return;
    const n = +button.dataset.do!.split(":")[1];
    if (n !== viewerState.hover) {
      viewerState.hover = n;
      scheduleViewportRender();
    }
  });
  document.addEventListener("pointerout", (e) => {
    const b = (e.target as HTMLElement).closest(".partRow");
    if (
      b &&
      !b.contains(e.relatedTarget as Node | null) &&
      viewerState.hover !== -1
    ) {
      viewerState.hover = -1;
      scheduleViewportRender();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && viewerState.playing) pausePlayback();
  });
  compactLayout.addEventListener("change", () => {
    closeViewerDialog();
    renderViewerLayout();
  });
}
export { bindViewerEvents, searchChange };
