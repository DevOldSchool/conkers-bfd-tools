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
  const input = $("#query");
  viewerState.query = input.value;
  $(".search kbd", input.parentElement!).hidden = !!viewerState.query;
  $("[data-do=clear]", input.parentElement!).hidden = !viewerState.query;
  renderModelResults(false);
}

function bindViewerEvents() {
  document.addEventListener("focusin", (event) => {
    const item = (event.target as HTMLElement).closest(".asset");
    if (!item) return;
    for (const element of $$(
      '.asset button[tabindex="0"]',
      item.parentElement!,
    ))
      element.tabIndex = -1;
    for (const element of item.children as HTMLCollectionOf<HTMLElement>)
      element.tabIndex = 0;
  });

  bindDialogEvents();
  document.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
      "[data-do]",
    );
    if (!button || button.disabled) return;
    executeViewerCommand(button.dataset.do!);
  });

  document.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    switch (input.id) {
      case "query":
        searchChange();
        break;
      case "findIn": {
        let found = false;
        $$(".options button", viewerDialog).forEach((element) => {
          element.hidden = !element.textContent
            .toLowerCase()
            .includes(input.value.toLowerCase().trim());
          found ||= !element.hidden;
        });
        $("#none").hidden = found;
        break;
      }
      case "gridAlpha":
        setGrid(+input.value > 0, +input.value);
        break;
      case "scrub":
        seekFrame(+input.value - 1);
        break;
      case "wipe":
        viewerState.wipe = +input.value;
        $(".compareField").style.setProperty("--wipe", input.value + "%");
        break;
    }
  });
  document.addEventListener("change", (event) => {
    if ((event.target as HTMLElement).id === "frame" && viewerState.clip) {
      seekFrame(+(event.target as HTMLInputElement).value - 1);
      (event.target as HTMLInputElement).value = String(viewerState.frame + 1);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (window.studio && !window.studio.modelKeys(event)) return;
    const input = event.target as HTMLInputElement,
      key = event.key.toLowerCase();
    if (
      panelKeydown(event) ||
      handleAnimationKey(event) ||
      handleFilmstripKey(event) ||
      handleCameraKey(event)
    )
      return;
    if (panelLayout.drag) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (input.id === "frame" && key === "enter") {
      event.preventDefault();
      input.blur();
      $(".scene canvas")?.focus({ preventScroll: true });
      return;
    }
    if (
      input.id === "query" &&
      ["enter", "arrowdown", "arrowup", "escape"].includes(key)
    ) {
      event.preventDefault();
      if (key === "escape") {
        if (viewerState.query) executeViewerCommand("clear");
        else if (viewerDialog.open) closeViewerDialog();
        else $("canvas")?.focus();
        return;
      }
      const list = $$(".asset .row");
      if (key === "enter") list[0]?.click();
      else list[key === "arrowup" ? list.length - 1 : 0]?.focus();
      return;
    }
    if (input.id === "findIn" && ["arrowdown", "arrowup"].includes(key)) {
      event.preventDefault();
      $$(".options button:not([hidden])", viewerDialog)
        .at(key === "arrowdown" ? 0 : -1)
        ?.focus();
      return;
    }
    if (
      input.matches(".partRow,.options button") &&
      ["arrowup", "arrowdown"].includes(key)
    ) {
      event.preventDefault();
      const rows = $$("button:not([hidden])", input.parentElement!),
        i = rows.indexOf(input);
      if (i === 0 && key === "arrowup" && $("#findIn")) $("#findIn").focus();
      else
        rows[
          clamp(i + (key === "arrowup" ? -1 : 1), 0, rows.length - 1)
        ]?.focus();
      return;
    }
    if (input.id === "findIn" && key === "enter") {
      event.preventDefault();
      $(".options button:not([hidden])", viewerDialog)?.click();
      return;
    }
    if (
      input.closest(".row") &&
      ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)
    ) {
      event.preventDefault();
      const rows = $$(".asset .row"),
        i = rows.indexOf(input.closest<HTMLElement>(".row")!);
      let cols = 1;
      if ($(".browse")) {
        const top = rows[0].getBoundingClientRect().top;
        while (
          cols < rows.length &&
          rows[cols].getBoundingClientRect().top === top
        )
          cols++;
      }
      const direction =
        key === "arrowup"
          ? -cols
          : key === "arrowdown"
            ? cols
            : key === "arrowleft"
              ? -1
              : 1;
      rows[clamp(i + direction, 0, rows.length - 1)]?.focus();
      return;
    }
    if (input.matches("input,textarea,select") || viewerDialog.open) return;
    if (key === "escape") {
      if (viewerState.focus) executeViewerCommand("focus");
      else if (viewerState.part >= 0) selectModelPart(-1);
      return;
    }
    if (key === "/") {
      event.preventDefault();
      if (!$("#query")) executeViewerCommand("choose");
      $("#query")?.focus();
      return;
    }
    if (key === "?") {
      event.preventDefault();
      showViewerHelp();
      return;
    }
    if (!input.matches("canvas,body") || !viewerState.model) return;
    if (
      viewerState.page === "studio" &&
      ["a", "b", "s", "t", "w"].includes(key)
    ) {
      event.preventDefault();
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
        }[key]!,
      );
      $("canvas")?.focus({ preventScroll: true });
      return;
    }
    if (
      viewerState.page !== "gallery" &&
      viewerState.model.rec.clips.length &&
      [" ", "arrowleft", "arrowright", ",", "."].includes(key)
    ) {
      event.preventDefault();
      if (key === " ") playAnimation();
      else if (key === "," || key === ".") stepFrame(key === "," ? -1 : 1);
      else
        selectAnimationClip(
          clamp(
            (viewerState.clip?.n ?? -1) + (key === "arrowleft" ? -1 : 1),
            -1,
            viewerState.model.rec.clips.length - 1,
          ),
        );
      return;
    }
    if (key === "0") {
      if (viewerState.part >= 0) selectModelPart(-1);
      else if (partStatus()) executeViewerCommand("showParts");
    }
    if (["r", "u", "+", "-", "="].includes(key))
      setCamera(
        { r: "default", u: "under", "+": "in", "=": "in", "-": "out" }[key]!,
      );
  });
  bindWorkspaceEvents();
  bindAnimationEvents();
  bindPanelEvents();
  bindCameraEvents();
  document.addEventListener("pointerover", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "#desk .partRow",
    );
    if (!button || viewerState.part !== -1 || event.pointerType !== "mouse")
      return;
    const index = +button.dataset.do!.split(":")[1];
    if (index !== viewerState.hover) {
      viewerState.hover = index;
      scheduleViewportRender();
    }
  });
  document.addEventListener("pointerout", (event) => {
    const partRow = (event.target as HTMLElement).closest(".partRow");
    if (
      partRow &&
      !partRow.contains(event.relatedTarget as Node | null) &&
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
