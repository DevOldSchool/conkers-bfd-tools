import { sceneAction } from "../scenes/sceneEdit.ts";
import type { StudioController } from "../controller/StudioController.ts";

export function handleStudioMenu(studio: StudioController, action: string) {
  if (
    studio.modal ||
    studio.prompt ||
    document.querySelector("#dialog[open],.sourceShade")
  )
    return;
  if (/^workspace-[1-5]$/.test(action))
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
    case "commands":
    case "issues":
    case "assets":
      return studio.open(action);
  }
}
export function handleStudioKey(
  studio: StudioController,
  event: KeyboardEvent,
) {
  if (
    studio.modal ||
    studio.prompt ||
    document.querySelector("#dialog[open],.sourceShade") ||
    (event.target instanceof Element &&
      event.target.closest("input,textarea,select,[contenteditable=true]"))
  )
    return;
  const key = event.key.toLowerCase(),
    hasCommandKey = event.metaKey || event.ctrlKey;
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
    if (/^[1-5]$/.test(key))
      action = () => studio.navigate({ space: Number(key) - 1 });
    if (key === "k") action = () => studio.open("assets");
    if (key === "o") action = () => studio.switchProject("open");
    if (key === "s")
      action = () =>
        event.shiftKey && studio.project
          ? studio.switchProject("copy")
          : studio.save();
    if (key === "z" && studio.session && !studio.readOnly)
      action = () => studio.edit(event.shiftKey ? "redo" : "undo");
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
