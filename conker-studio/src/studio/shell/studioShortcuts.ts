import { sceneAction } from "../scenes/sceneEdit.ts";
import { modelViewer } from "../desktopViewer.ts";
import { isPanelHidden, type SidePanel } from "./sidePanels.ts";
import type { StudioController } from "../controller/StudioController.ts";

function togglePanel(studio: StudioController, panel: SidePanel) {
  // The model viewer hides both of its panels together.
  if (studio.space === 0) return modelViewer().togglePanels();
  studio.layout[panel] = !isPanelHidden(studio, panel);
  studio.update();
}

async function exportModel(studio: StudioController) {
  if (studio.space !== 0) await studio.navigate({ space: 0 });
  modelViewer().export();
}

export function handleStudioMenu(studio: StudioController, action: string) {
  if (
    studio.modal ||
    studio.prompt ||
    document.querySelector("#dialog[open],.sourceShade")
  )
    return;
  if (/^workspace-[1-7]$/.test(action))
    return studio.navigate({ space: Number(action.at(-1)) - 1 });
  switch (action) {
    case "undo":
    case "redo":
      if (studio.session && !studio.readOnly) {
        return studio.edit(action);
      }

      return;
    case "settings":
      return studio.open("layout");
    case "new":
      return studio.switchProject("create");
    case "open":
      return studio.switchProject("open");
    case "recent":
      return studio.projects.showRecentProjects();
    case "save":
      return studio.save();
    case "save-as":
      return studio.project ? studio.switchProject("copy") : studio.save();
    case "close-project":
      return studio.project
        ? studio.switchProject("close")
        : studio.note("No project is open");
    case "open-rom":
      return modelViewer().library();
    case "export":
      return exportModel(studio);
    case "commands":
    case "issues":
    case "assets":
    case "packs":
    case "changes":
      return studio.open(action);
    case "back":
    case "forward":
      return studio.navigation.navigateHistory(action);
    case "new-view":
      return studio.navigate({ duplicate: true });
    case "close-view":
      return studio.navigation.closeTab();
    case "new-window":
      return studio.newWindow
        ? studio.newWindow()
        : studio.note("Open new windows from the main window");
    case "toggle-library":
      return togglePanel(studio, "hideLeft");
    case "toggle-inspector":
      return togglePanel(studio, "hideRight");
    case "theme":
      return modelViewer().toggleTheme();
    case "shortcuts":
      return modelViewer().help();
  }
}
export function handleStudioKey(
  studio: StudioController,
  event: KeyboardEvent,
) {
  const key = event.key.toLowerCase(),
    hasCommandKey = event.metaKey || event.ctrlKey,
    // A menu needs the plain keys, but has no Undo of its own.
    fields =
      "input,textarea,[contenteditable=true]" +
      (hasCommandKey ? "" : ",select");
  if (
    studio.modal ||
    studio.prompt ||
    document.querySelector("#dialog[open],.sourceShade") ||
    (event.target instanceof Element && event.target.closest(fields))
  )
    return;
  let action;
  if (
    event.altKey &&
    !event.shiftKey &&
    (key === "arrowleft" || key === "arrowright")
  )
    action = () =>
      studio.navigation.navigateHistory(
        key === "arrowleft" ? "back" : "forward",
      );
  if (
    !hasCommandKey &&
    !event.altKey &&
    studio.space === 3 &&
    studio.tab.edit &&
    key === (localStorage.getItem("studio-place") || "p")
  )
    action = () => sceneAction(studio, "place");
  if (hasCommandKey) {
    if (key === ",") action = () => handleStudioMenu(studio, "settings");
    if (key === "n" && !event.shiftKey)
      action = () => handleStudioMenu(studio, "new");
    if (/^[1-7]$/.test(key))
      action = () => studio.navigate({ space: Number(key) - 1 });
    if (key === "k") action = () => studio.open("assets");
    if (key === "e" && !event.shiftKey)
      action = () => handleStudioMenu(studio, "export");
    if (key === "t" && !event.shiftKey)
      action = () => handleStudioMenu(studio, "new-view");
    if (key === "o") action = () => studio.switchProject("open");
    if (key === "s")
      action = () =>
        event.shiftKey && studio.project
          ? studio.switchProject("copy")
          : studio.save();
    const direction = event.shiftKey ? "redo" : "undo";
    if (key === "z" && studio.textureDrafts.hasHistory())
      action = () => studio.textureDrafts.step(direction);
    else if (key === "z" && studio.session && !studio.readOnly)
      action = () => studio.edit(direction);
    if (
      studio.space === 3 &&
      studio.tab.edit &&
      ["c", "v", "d"].includes(key) &&
      !event.shiftKey
    )
      action = () =>
        sceneAction(
          studio,
          key === "c" ? "copy" : key === "v" ? "paste" : "duplicate",
        );
    if (
      event.shiftKey &&
      key === (localStorage.getItem("studio-command") || "p")
    )
      action = () => studio.open("commands");
    if (
      event.shiftKey &&
      key === "t" &&
      studio.navigation.history.closed.length
    )
      action = () => {
        return studio.navigation.reopenClosedTab();
      };
  }
  if (action) {
    event.preventDefault();
    event.stopImmediatePropagation();
    studio.run(action);
  }
}
