import { viewerButton } from "../ui/viewerControls.ts";
import { cameraControls } from "../viewport/CameraControls.ts";
import { openViewerDialog } from "./ViewerDialog.ts";

function showCameraDialog() {
  openViewerDialog(
    "Camera",
    `${cameraControls()}
 <div class="moveSets">${["turn", "pan"].map((mode, i) => `<div><h3>${i ? "Pan" : "Orbit"}</h3><div class="arrows">${["U", "L", "R", "D"].map((arrow, j) => viewerButton("move:" + mode + arrow, ["up", "left", "right", "down"][j], (i ? "Pan" : "Orbit") + " " + ["up", "left", "right", "down"][j], "soft")).join("")}</div></div>`).join("")}</div><div class="moveZoom">${viewerButton("out", "minus", "Zoom out", "soft") + viewerButton("fit", "fit", "Fit in view", "soft", "", "Fit in view") + viewerButton("in", "plus", "Zoom in", "soft")}</div>`,
    "cameraPanel",
  );
}

export { showCameraDialog };
