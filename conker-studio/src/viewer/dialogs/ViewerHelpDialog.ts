import { viewerButton } from "../ui/viewerControls.ts";
import { openViewerDialog } from "./ViewerDialog.ts";

function showViewerHelp() {
  const groups: [string, string[][]][] = [
    [
      "Every workspace",
      [
        ["Models to Mod Builder", "⌘ / Ctrl + 1–5"],
        ["Find asset", "⌘ / Ctrl + K"],
        ["Command palette", "⌘ / Ctrl + Shift + P"],
        ["Back or forward", "Alt + ← →"],
        ["New view", "⌘ / Ctrl + T"],
        ["Reopen closed view", "⌘ / Ctrl + Shift + T"],
        ["Undo or redo", "⌘ / Ctrl + Z · Shift + Z"],
      ],
    ],
    [
      "Viewport",
      [
        ["Orbit", "Middle or left drag"],
        ["Pan", "Shift + drag"],
        ["Zoom to pointer", "Wheel or pinch"],
        ["Zoom by dragging", "Ctrl + middle drag"],
        ["Frame selection", "F"],
        ["Reset camera", "R"],
        ["Show or hide grid", "G"],
        ["Hide or show panels", "Shift + Space"],
      ],
    ],
    [
      "Panel sizes",
      [
        ["Resize a panel", "Drag its edge"],
        ["Adjust a focused divider", "Arrow keys"],
        ["Reset a panel", "Double-click or Enter"],
        ["Cancel a drag", "Esc"],
      ],
    ],
    [
      "Camera angles",
      [
        ["Front, right, top", "1 · 3 · 7"],
        ["Back, left, bottom", "Shift + 1 · 3 · 7"],
        ["Switch projection", "5"],
        ["Look underneath", "U"],
        ["Pan in orthographic view", "Right drag"],
      ],
    ],
    [
      "Perspective free look",
      [
        ["Look around", "Hold right button"],
        ["Move while looking", "W A S D"],
        ["Fly down or up", "Q · E"],
        ["Change speed", "Wheel"],
        ["Faster or slower", "Shift · Alt"],
      ],
    ],
    [
      "Models and parts",
      [
        ["Search by name, ID or hash", "/"],
        ["Choose a result", "↑ ↓ Enter"],
        ["Find a shared texture", "Used by"],
        ["Isolate a part", "Click model"],
        ["Show whole model", "0"],
      ],
    ],
    [
      "Surface",
      [
        ["Wireframe overlay", "W"],
        ["Switch Original and HD", "T"],
        ["Toggle Untextured", "S"],
        ["Cycle transparency", "A"],
        ["Cycle backfaces", "B"],
      ],
    ],
    [
      "Animation",
      [
        ["Play or pause", "Space"],
        ["Previous or next frame", ", ."],
        ["Previous or next clip", "← →"],
        ["Set loop start or end", "[  ]"],
      ],
    ],
  ];
  openViewerDialog(
    "Controls and shortcuts",
    `<p>Drag the axis gizmo to orbit. Click an axis to align the camera. The camera button also has directional controls and a grid opacity slider.</p>${groups.map(([title, rows]) => `<h3>${title}</h3>${rows.map(([keys, description]) => `<div class="helpRow"><span>${keys}</span><kbd>${description}</kbd></div>`).join("")}`).join("")}<div class="actions">${viewerButton("resetPanels", "reset", "Reset panel sizes", "soft", "", "Reset panel sizes")}</div><p>In Models, focus the viewport for surface and animation shortcuts. In Animation, select a joint on the model or in the skeleton. Drag across its local curve to inspect a frame. Choose Shared to find the characters and clip IDs for a motion.</p>`,
  );
}

export { showViewerHelp };
