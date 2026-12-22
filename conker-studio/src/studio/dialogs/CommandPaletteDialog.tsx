import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { sceneAction } from "../scenes/sceneEdit.ts";
import { useState } from "react";
import { spaces } from "../catalog.ts";
import { altKey, primaryKey, shiftKey } from "../shortcutLabels.ts";
import { handleStudioMenu } from "../shell/studioShortcuts.ts";

export function CommandPaletteDialog() {
  const studio = useStudio();
  const [query, setQuery] = useState("");
  type Action = [
    label: string,
    run: () => unknown,
    shortcut?: string | null,
    disabledReason?: string,
  ];
  const undoBlocker = (step: "undo" | "redo") => {
    if (studio.readOnly) return "Read only";
    return studio.session?.[step].length ? "" : "Nothing to " + step;
  };
  // The menu ignores commands while a dialog is open.
  const menuCommand = (action: string) => () => {
    studio.open(null);
    return handleStudioMenu(studio, action);
  };
  const actions: Action[] = [
    ...spaces.map<Action>((key, i) => [
      key,
      () => studio.navigate({ space: i }),
      primaryKey + (i + 1),
    ]),
    ["Assets", () => studio.open("assets"), primaryKey + "K"],
    ["New project", menuCommand("new"), primaryKey + "N"],
    ["Open project", () => studio.switchProject("open"), primaryKey + "O"],
    ["Recent projects", menuCommand("recent")],
    ["Save", () => studio.save(), primaryKey + "S"],
    ["Save as", menuCommand("save-as"), primaryKey + shiftKey + "S"],
    [
      "Close project",
      menuCommand("close-project"),
      null,
      studio.project ? "" : "No project open",
    ],
    ["Open ROM", menuCommand("open-rom")],
    ["Texture packs", () => studio.open("packs")],
    ["Export model", menuCommand("export"), primaryKey + "E"],
    [
      "Undo project change",
      () => studio.edit("undo"),
      primaryKey + "Z",
      undoBlocker("undo"),
    ],
    [
      "Redo project change",
      () => studio.edit("redo"),
      primaryKey + shiftKey + "Z",
      undoBlocker("redo"),
    ],
    ["Agent access (MCP)", () => studio.open("mcp")],
    ["Project changes", () => studio.open("changes")],
    ["Settings", () => studio.open("layout"), primaryKey + ","],
    ["Problems & output", () => studio.open("issues")],
    ["Show or hide library", menuCommand("toggle-library")],
    ["Show or hide inspector", menuCommand("toggle-inspector")],
    ["Switch light or dark theme", menuCommand("theme")],
    ["Keyboard shortcuts", menuCommand("shortcuts")],
    ["New view", () => studio.navigate({ duplicate: true }), primaryKey + "T"],
    [
      "Close view",
      () => {
        studio.open(null);
        studio.navigation.closeTab();
      },
      null,
      studio.tabs[studio.space].length === 1 ? "Only view" : "",
    ],
    [
      "Reopen view",
      () => {
        return studio.navigation.reopenClosedTab();
      },
      null,
      !studio.navigation.history.closed.length ? "No closed views" : "",
    ],
    [
      "Back",
      () => {
        studio.open(null);
        studio.navigation.navigateHistory("back");
      },
      altKey + "←",
      !studio.navigation.history.back.length ? "No earlier view" : "",
    ],
    [
      "Forward",
      () => {
        studio.open(null);
        studio.navigation.navigateHistory("forward");
      },
      altKey + "→",
      !studio.navigation.history.forward.length ? "No next view" : "",
    ],
  ];
  const tabs = studio.tabs[studio.space],
    tabIndex = tabs.indexOf(studio.tab);
  for (const direction of [-1, 1]) {
    actions.push([
      "Move view " + (direction < 0 ? "left" : "right"),
      () => {
        studio.navigation.moveTab(studio.tab.uid, tabIndex + direction);
        studio.open(null);
      },
      altKey + shiftKey + (direction < 0 ? "←" : "→"),
      !tabs[tabIndex + direction] ? "At edge" : "",
    ]);
  }

  if (studio.newWindow) {
    actions.push(["Open view in new window", () => studio.newWindow()]);
    actions.push([
      "Move view to new window",
      async () => {
        await studio.newWindow();
        if (tabs.length > 1) {
          await studio.navigation.closeTab();
        }
      },
      null,
      tabs.length < 2 ? "Keep one view open" : "",
    ]);
  }

  if (studio.space === 3) {
    actions.push([
      "Place asset",
      () => sceneAction(studio, "place"),
      (localStorage.getItem("studio-place") || "p").toUpperCase(),
      studio.tab.edit ? "" : "Enter Edit first",
    ]);
  }

  const results = actions.filter(([label]) =>
    label.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <SearchInput
        aria-label="Search commands"
        placeholder="Search commands"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !results.length) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          const [, run, , disabledReason] = results[0];
          if (!disabledReason) {
            studio.run(run);
          }
        }}
      />
      <ExpandableList
        key={query}
        rows={results}
        render={([label, run, shortcut, disabledReason]) => (
          <Button
            key={label}
            className="navigation-link"
            disabled={!!disabledReason}
            onClick={run}
          >
            {label} <span className="flexible-spacer" />
            {disabledReason || shortcut}
          </Button>
        )}
      />
    </>
  );
}
