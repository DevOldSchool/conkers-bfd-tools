import { handleAnimationAction } from "../animation/AnimationWorkspace.ts";
import {
  changeCatalogPage,
  modelLibrary,
  redrawCatalog,
  renderModelResults,
} from "../catalog/ModelLibrary.ts";
import { chooseViewerSources } from "../catalog/catalogSelection.ts";
import { allModelIds, matchingModelIds } from "../catalog/modelSearch.ts";
import {
  selectModel,
  selectModelPart,
  toggleFavoriteModel,
} from "../catalog/modelSelection.ts";
import {
  comparisonOptions,
  optionInfo,
} from "../comparison/ModelComparison.ts";
import { showCameraDialog } from "../dialogs/CameraDialog.ts";
import {
  showModelExportDialog,
  writeExport,
} from "../dialogs/ModelExportDialog.ts";
import { showSelectionDialog } from "../dialogs/SelectionDialog.ts";
import {
  closeViewerDialog,
  menuChoices,
  openViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { showViewerHelp } from "../dialogs/ViewerHelpDialog.ts";
import {
  modelInspector,
  refreshInspector,
} from "../inspector/ModelInspector.ts";
import { drawTextureMap } from "../inspector/TextureInspector.ts";
import { playAnimation } from "../playback/clipPlayback.ts";
import { stepFrame } from "../playback/frameNavigation.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { viewerState } from "../state/viewerState.ts";
import { announce, showNotice } from "../ui/ViewerNotice.ts";
import { $, $$, formatNumber } from "../ui/viewerControls.ts";
import { setCamera, setGrid, setLens } from "../viewport/CameraControls.ts";
import { resetLayout } from "./ResizablePanels.ts";
import { renderViewerHeader } from "./ViewerHeader.ts";
import { renderViewerLayout, switchViewerPage } from "./ViewerLayout.ts";
import { compactLayout } from "./compactLayout.ts";
import { searchChange } from "./viewerEvents.ts";
import { handleWorkspaceCommand } from "./workspaceActions.ts";

function executeViewerCommand(command: string) {
  const [action, value] = command.split(":"),
    number = Number(value);
  if (
    viewerState.page === "animation" &&
    handleAnimationAction(action, value, number)
  )
    return;
  if (handleWorkspaceCommand(action, value, number)) return;
  if (
    [
      "part",
      "anim",
      "speedset",
      "bg",
      "bank",
      "angle",
      "setside",
      "select",
      "demo",
    ].includes(action)
  )
    closeViewerDialog();
  switch (action) {
    case "page":
      changeCatalogPage(number);
      break;
    case "view":
      switchViewerPage(value);
      break;
    case "select":
      selectModel(value);
      break;
    case "choose":
      openViewerDialog("Choose a model", modelLibrary(), "modelDialog");
      renderModelResults(false);
      $(".chosen", viewerDialog)?.scrollIntoView({ block: "nearest" });
      $("#query").focus();
      break;
    case "settings":
      openViewerDialog("Inspector", modelInspector(), "inspectorDialog");
      drawTextureMap();
      break;
    case "exportModel":
      showModelExportDialog();
      break;
    case "writeExport":
      writeExport(value);
      break;
    case "library":
      chooseViewerSources();
      break;

    case "close":
      closeViewerDialog();
      break;
    case "help":
      showViewerHelp();
      break;
    case "resetPanels":
      resetLayout();
      break;
    case "theme":
      viewerState.theme = viewerState.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = viewerState.theme;
      renderViewerHeader();
      $("[data-do=theme]")?.focus({ preventScroll: true });
      scheduleViewportRender();
      break;
    case "star":
      toggleFavoriteModel(value);
      break;
    case "filter":
      viewerState.filter = value;
      redrawCatalog();
      break;
    case "banks": {
      const ids = allModelIds(),
        banks = [...new Set(ids.map((id) => id.slice(0, 2)))].sort();
      if (viewerDialog.open) closeViewerDialog();
      openViewerDialog(
        "Filter by bank",
        menuChoices(
          "bank",
          [
            ["all", "All banks", formatNumber(ids.length) + " models"],
            ...banks.map((bank) => [
              bank,
              "Bank " + bank,
              formatNumber(
                ids.filter((id) => id.startsWith(bank + "-")).length,
              ) + " models",
            ]),
          ],
          viewerState.bank,
        ),
      );
      break;
    }
    case "bank":
      viewerState.bank = value;
      if (
        viewerState.page === "compare" ||
        viewerState.page === "animation" ||
        (viewerState.page === "studio" &&
          (compactLayout.matches || viewerState.focus))
      )
        executeViewerCommand("choose");
      else redrawCatalog();
      break;
    case "uses":
      closeViewerDialog();
      reviewState.coverage = "all";
      viewerState.bank = viewerState.filter = "all";
      viewerState.query = "Texture " + number;
      if (!$("#query")) executeViewerCommand("choose");
      else redrawCatalog();
      $("#query")?.focus();
      announce(matchingModelIds().length + " models use texture " + number);
      break;
    case "clearAll":
      reviewState.coverage = "all";
      viewerState.bank = viewerState.filter = "all";
      viewerState.query = "";
      redrawCatalog();
      $("#query")?.focus();
      break;
    case "clear":
      viewerState.query = "";
      $("#query").value = "";
      searchChange();
      $("#query").focus();
      break;
    case "resetStyle":
      reviewState.layer = "hd";
      Object.assign(viewerState, {
        untextured: false,
        hd: true,
        wire: false,
        alpha: "cutout",
        back: "auto",
      });
      refreshInspector();
      break;
    case "wire":
      viewerState.wire = !viewerState.wire;
      refreshInspector();
      break;
    case "untextured":
      viewerState.untextured = !viewerState.untextured;
      refreshInspector();
      break;
    case "texture":
      reviewState.layer = value === "original" ? "original" : "hd";
      viewerState.untextured = value === "untextured";
      if (!viewerState.untextured) viewerState.hd = value === "hd";
      refreshInspector();
      break;
    case "alpha":
      if (viewerState.untextured) {
        showNotice("Select Original or HD to inspect transparency.");
        break;
      }
      viewerState.alpha = value;
      refreshInspector();
      break;
    case "back":
      viewerState.back = value;
      refreshInspector();
      break;
    case "part":
      selectModelPart(number);
      break;
    case "parts":
      showSelectionDialog("parts");
      break;

    case "speed":
      openViewerDialog(
        "Playback speed",
        menuChoices(
          "speedset",
          [0.25, 0.5, 1, 1.5, 2].map((speed) => [
            speed,
            speed + "×" + (speed === 1 ? "  Normal" : ""),
          ]),
          viewerState.speed,
        ),
      );
      break;
    case "speedset":
      viewerState.speed = number;
      renderViewerLayout();
      break;
    case "step":
      stepFrame(number);
      break;
    case "play":
      playAnimation();
      break;
    case "loop":
      viewerState.loop = !viewerState.loop;
      if (
        viewerState.loop &&
        reviewState.loop &&
        (viewerState.frame < reviewState.loop[0] ||
          viewerState.frame > reviewState.loop[1])
      )
        viewerState.frame = reviewState.loop[0];
      renderViewerLayout();
      break;
    case "mode":
      viewerState.tool = value;
      $$('.dock button[data-do^="mode:"]').forEach((element) =>
        element.setAttribute(
          "aria-pressed",
          String(element.dataset.do === "mode:" + value),
        ),
      );
      scheduleViewportRender();
      break;
    case "grid":
      setGrid(!viewerState.grid);
      break;
    case "lens":
      setLens(value === "perspective");
      break;
    case "switchLens":
      setLens(!viewerState.perspective);
      break;
    case "focus":
      viewerState.focus = !viewerState.focus;
      renderViewerLayout();
      break;
    case "camera":
      showCameraDialog();
      break;
    case "angle":
    case "move":
      setCamera(value);
      break;
    case "in":
    case "out":
    case "fit":
    case "under":
      setCamera(action);
      break;
    case "background":
      openViewerDialog(
        "Viewport background",
        menuChoices(
          "bg",
          [
            ["studio", "Studio"],
            ["light", "Light gray"],
            ["dark", "Charcoal"],
            ["checker", "Checkerboard"],
          ],
          viewerState.bg,
        ),
      );
      break;
    case "bg":
      viewerState.bg = value;
      renderViewerLayout();
      break;
    case "style":
      openViewerDialog(
        number === 0 ? "Left view" : "Right view",
        menuChoices(
          "setside",
          comparisonOptions
            .filter(
              ([option]) =>
                option !== "preview" ||
                (reviewState.preview &&
                  reviewState.preview.id === viewerState.id &&
                  (viewerState.part < 0 ||
                    reviewState.preview.part === viewerState.part)),
            )
            .map(([option, label]) => [
              number + "-" + option,
              label,
              optionInfo(option),
            ]),
          number + "-" + viewerState.sides[number],
        ),
      );
      break;
    case "setside": {
      let [index, option] = value.split("-");
      if (viewerState.sides[1 - Number(index)] === option)
        viewerState.sides.reverse();
      else viewerState.sides[+index] = option;
      renderViewerLayout();
      break;
    }
    case "swap":
      viewerState.sides.reverse();
      renderViewerLayout();
      break;
    case "layout":
      viewerState.layout = value;
      renderViewerLayout();
      break;
  }
}

export { executeViewerCommand };
