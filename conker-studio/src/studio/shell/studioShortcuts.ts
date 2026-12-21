import { sceneAction } from "../scenes/scene-edit.tsx";
import type { StudioController } from "../controller/StudioController.ts";

export function handleStudioMenu(c: StudioController, action: string) {
  if (
    c.modal ||
    c.prompt ||
    document.querySelector("#dialog[open],.sourceShade")
  )
    return;
  if (/^workspace-[1-5]$/.test(action))
    return c.navigate({ space: Number(action.at(-1)) - 1 });
  switch (action) {
    case "undo":
    case "redo":
      if (c.session && !c.readOnly) {
        return c.edit(action);
      }

      return;
    case "settings":
      return c.open("layout");
    case "new":
      return c.switchProject("create");
    case "open":
      return c.switchProject("open");
    case "recent":
      return c.projects.showRecentProjects();
    case "save":
      return c.save();
    case "save-as":
      return c.project ? c.switchProject("copy") : c.save();
    case "commands":
    case "issues":
    case "assets":
      return c.open(action);
  }
}
export function handleStudioKey(c: StudioController, e: KeyboardEvent) {
  if (
    c.modal ||
    c.prompt ||
    document.querySelector("#dialog[open],.sourceShade") ||
    (e.target instanceof Element &&
      e.target.closest("input,textarea,select,[contenteditable=true]"))
  )
    return;
  const k = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey;
  let action;
  if (e.altKey && !e.shiftKey && (k === "arrowleft" || k === "arrowright"))
    action = () =>
      c.navigation.navigateHistory(k === "arrowleft" ? "back" : "forward");
  if (
    !cmd &&
    !e.altKey &&
    c.space === 3 &&
    c.tab.edit &&
    k === (localStorage.getItem("studio-place") || "p")
  )
    action = () => sceneAction(c, "place");
  if (cmd) {
    if (k === ",") action = () => handleStudioMenu(c, "settings");
    if (k === "n" && !e.shiftKey) action = () => handleStudioMenu(c, "new");
    if (/^[1-5]$/.test(k)) action = () => c.navigate({ space: Number(k) - 1 });
    if (k === "k") action = () => c.open("assets");
    if (k === "o") action = () => c.switchProject("open");
    if (k === "s")
      action = () =>
        e.shiftKey && c.project ? c.switchProject("copy") : c.save();
    if (k === "z" && c.session && !c.readOnly)
      action = () => c.edit(e.shiftKey ? "redo" : "undo");
    if (
      c.space === 3 &&
      c.tab.edit &&
      ["c", "v", "d"].includes(k) &&
      !e.shiftKey
    )
      action = () =>
        sceneAction(c, k === "c" ? "copy" : k === "v" ? "paste" : "duplicate");
    if (e.shiftKey && k === (localStorage.getItem("studio-command") || "p"))
      action = () => c.open("commands");
    if (e.shiftKey && k === "t" && c.navigation.history.closed.length)
      action = () => {
        return c.navigation.reopenClosedTab();
      };
  }
  if (action) {
    e.preventDefault();
    e.stopImmediatePropagation();
    c.run(action);
  }
}
