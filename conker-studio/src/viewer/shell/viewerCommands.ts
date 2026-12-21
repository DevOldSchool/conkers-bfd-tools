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

function executeViewerCommand(str: string) {
  const [action, v] = str.split(":"),
    num = Number(v);
  if (viewerState.page === "animation" && handleAnimationAction(action, v, num))
    return;
  if (handleWorkspaceCommand(action, v, num)) return;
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
      changeCatalogPage(num);
      break;
    case "view":
      switchViewerPage(v);
      break;
    case "select":
      selectModel(v);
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
      writeExport(v);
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
      toggleFavoriteModel(v);
      break;
    case "filter":
      viewerState.filter = v;
      redrawCatalog();
      break;
    case "banks": {
      const ids = allModelIds(),
        banks = [...new Set(ids.map((s) => s.slice(0, 2)))].sort();
      if (viewerDialog.open) closeViewerDialog();
      openViewerDialog(
        "Filter by bank",
        menuChoices(
          "bank",
          [
            ["all", "All banks", formatNumber(ids.length) + " models"],
            ...banks.map((k) => [
              k,
              "Bank " + k,
              formatNumber(ids.filter((x) => x.startsWith(k + "-")).length) +
                " models",
            ]),
          ],
          viewerState.bank,
        ),
      );
      break;
    }
    case "bank":
      viewerState.bank = v;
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
      viewerState.query = "Texture " + num;
      if (!$("#query")) executeViewerCommand("choose");
      else redrawCatalog();
      $("#query")?.focus();
      announce(matchingModelIds().length + " models use texture " + num);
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
      reviewState.layer = v === "original" ? "original" : "hd";
      viewerState.untextured = v === "untextured";
      if (!viewerState.untextured) viewerState.hd = v === "hd";
      refreshInspector();
      break;
    case "alpha":
      if (viewerState.untextured) {
        showNotice("Select Original or HD to inspect transparency.");
        break;
      }
      viewerState.alpha = v;
      refreshInspector();
      break;
    case "back":
      viewerState.back = v;
      refreshInspector();
      break;
    case "part":
      selectModelPart(num);
      break;
    case "parts":
      showSelectionDialog("parts");
      break;

    case "speed":
      openViewerDialog(
        "Playback speed",
        menuChoices(
          "speedset",
          [0.25, 0.5, 1, 1.5, 2].map((x) => [
            x,
            x + "×" + (x === 1 ? "  Normal" : ""),
          ]),
          viewerState.speed,
        ),
      );
      break;
    case "speedset":
      viewerState.speed = num;
      renderViewerLayout();
      break;
    case "step":
      stepFrame(num);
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
      viewerState.tool = v;
      $$('.dock button[data-do^="mode:"]').forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.do === "mode:" + v)),
      );
      scheduleViewportRender();
      break;
    case "grid":
      setGrid(!viewerState.grid);
      break;
    case "lens":
      setLens(v === "perspective");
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
      setCamera(v);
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
      viewerState.bg = v;
      renderViewerLayout();
      break;
    case "style":
      openViewerDialog(
        num === 0 ? "Left view" : "Right view",
        menuChoices(
          "setside",
          comparisonOptions
            .filter(
              ([k]) =>
                k !== "preview" ||
                (reviewState.preview &&
                  reviewState.preview.id === viewerState.id &&
                  (viewerState.part < 0 ||
                    reviewState.preview.part === viewerState.part)),
            )
            .map(([k, t]) => [num + "-" + k, t, optionInfo(k)]),
          num + "-" + viewerState.sides[num],
        ),
      );
      break;
    case "setside": {
      let [index, k] = v.split("-");
      if (viewerState.sides[1 - Number(index)] === k)
        viewerState.sides.reverse();
      else viewerState.sides[+index] = k;
      renderViewerLayout();
      break;
    }
    case "swap":
      viewerState.sides.reverse();
      renderViewerLayout();
      break;
    case "layout":
      viewerState.layout = v;
      renderViewerLayout();
      break;
  }
}

export { executeViewerCommand };
