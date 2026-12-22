import { viewerState, views } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { $, viewerButton } from "../ui/viewerControls.ts";

function renderViewerHeader() {
  document.documentElement.dataset.theme = viewerState.theme;
  document.body.dataset.view = viewerState.page;
  document.body.classList.toggle("zen", viewerState.focus);
  $("#top").innerHTML =
    `<div class="brand">${viewerIcon("logo", 31)}<span>Conker Studio</span></div>
 <nav aria-label="Workspace">${views.map(([view, label, svg]) => `<button data-do="view:${view}" ${viewerState.page === view ? 'aria-current="page"' : ""}>${viewerIcon(svg, 18)}${label}</button>`).join("")}</nav>
 <div class="utilities">${viewerButton("exportModel", "export", "Export model and textures", "soft", "", "Export")}${viewerButton("saved", "saved", "Saved views")}${viewerButton("library", "folder", "ROM & HD pack", "soft", "", "ROM & HD pack")}<span class="rule"></span>${
   viewerButton(
     "theme",
     viewerState.theme === "dark" ? "sun" : "moon",
     "Switch to " +
       (viewerState.theme === "dark" ? "light" : "dark") +
       " theme",
   ) + viewerButton("help", "key", "Controls and shortcuts")
 }</div>`;
}

function compactNavigation() {
  return `<div class="compactNav">${viewerButton("choose", "gallery", "Choose a model", "soft", "", "Models") + viewerButton("settings", "filter", "Display settings and parts", "soft", "", "Inspector")}</div>`;
}

export { renderViewerHeader, compactNavigation };
