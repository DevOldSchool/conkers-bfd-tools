import { cameraView, clamp, fitCamera } from "../rendering/cameraProjection.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import {
  isBlade,
  scytheCharacterId,
  scythePropId,
  viewerCamera,
  viewerState,
} from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce } from "../ui/ViewerNotice.ts";
import { $, $$, segmentedOptions } from "../ui/viewerControls.ts";
import type { PosedGeometry, ViewerModel } from "../viewerTypes.ts";
import { endLook, orbitPivot } from "./cameraNavigation.ts";
import { currentGeometry, isWeapon } from "./visibleGeometry.ts";

const viewNames: Record<string, string> = {
  front: "Front",
  rear: "Back",
  right: "Right",
  left: "Left",
  above: "Top",
  below: "Bottom",
  under: "Underside",
  default: "Reset view",
};
const viewKeys: Record<string, string> = {
  front: "1",
  right: "3",
  above: "7",
  under: "U",
  default: "R",
};
const reverseView: Record<string, string> = {
  right: "left",
  left: "right",
  above: "below",
  below: "above",
  front: "rear",
  rear: "front",
};
function activeAxis() {
  const view = cameraView(viewerCamera()),
    axis = [view[8], view[9], view[10]].findIndex(
      (component) => Math.abs(component) > 0.999999,
    );
  return axis >= 0
    ? [
        ["left", "right"],
        ["below", "above"],
        ["rear", "front"],
      ][axis][+(view[8 + axis] > 0)]
    : null;
}
function viewerOrientation() {
  return `<button class="orientation" type="button" aria-label="Camera axes. Drag to orbit or activate for view options." title="Drag to orbit · Click an axis to align the camera">${compass()}</button>`;
}
function compass() {
  const view = cameraView(viewerCamera()),
    list = [];
  for (const [i, suffix] of ["X", "Y", "Z"].entries()) {
    for (const sign of [-1, 1]) {
      const letter = sign > 0 ? suffix : "−" + suffix;
      const depth = sign * view[8 + i];
      if (depth < -0.963) continue;
      const x = 50 + sign * view[i] * 36,
        y = 50 - sign * view[4 + i] * 36;
      const direction = [
        ["left", "right"],
        ["below", "above"],
        ["rear", "front"],
      ][i][+(sign > 0)];
      const color = ["#ff8c97", "#a0e57e", "#89befe"][i];
      list.push({ x, y, depth, sign, letter, color, direction });
    }
  }
  // At diagonal views projected +/- axes can coincide. Spread those targets
  // along the tangent instead of covering a selectable axis with another.
  for (let pass = 0; pass < 7; pass++) {
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const first = list[i],
          second = list[j],
          deltaX = second.x - first.x,
          deltaY = second.y - first.y,
          separation = Math.hypot(deltaX, deltaY);
        const min =
          (first.sign > 0 || first.depth > 0.86 ? 13 : 9) +
          (second.sign > 0 || second.depth > 0.86 ? 13 : 9);
        if (separation >= min) continue;
        const middleX = (first.x + second.x) * 0.5 - 50,
          middleY = (first.y + second.y) * 0.5 - 50,
          radius = Math.hypot(middleX, middleY);
        let directionX = deltaX / (separation || 1),
          directionY = deltaY / (separation || 1);
        if (
          (radius > 7 &&
            Math.abs(directionX * middleX + directionY * middleY) >
              radius * 0.48) ||
          separation < 0.001
        ) {
          directionX = radius ? -middleY / radius : 1;
          directionY = radius ? middleX / radius : 0;
          if (directionX * deltaX + directionY * deltaY < 0) {
            directionX = -directionX;
            directionY = -directionY;
          }
        }
        const along = deltaX * directionX + deltaY * directionY,
          push =
            (Math.sqrt(
              Math.max(0, min * min - separation * separation + along * along),
            ) -
              along) /
            2;
        first.x -= directionX * push;
        first.y -= directionY * push;
        second.x += directionX * push;
        second.y += directionY * push;
      }
    for (const node of list) {
      const radius = Math.hypot(node.x - 50, node.y - 50);
      if (radius > 37) {
        node.x = 50 + ((node.x - 50) * 37) / radius;
        node.y = 50 + ((node.y - 50) * 37) / radius;
      }
    }
  }
  list.sort((a, b) => a.depth - b.depth);
  const axes = list
    .map(
      ({ x, y, color, sign }) =>
        `<path d="M50 50L${x} ${y}" stroke="${color}" opacity="${sign > 0 ? 0.94 : 0.56}" stroke-width="2"/>`,
    )
    .join("");
  const nodes = list
    .map(({ x, y, depth, sign, letter, color, direction }) => {
      if (depth < -0.963) return "";
      const name = depth > 0.999999 ? reverseView[direction] : direction;
      const front = sign > 0 || depth > 0.86;
      return `<g class="axisEnd" data-axis="${name}" transform="translate(${x} ${y})">
   <title>${viewNames[name]} view</title><circle r="14" fill="transparent"/>
   <circle class="ball" r="${front ? 11.8 : 7}" stroke="${color}" fill="${front ? color : "var(--stage)"}" stroke-width="1.6"/>
   ${front ? `<text font-family="system-ui,sans-serif" font-size="${sign > 0 ? 13 : 11}" font-weight="750" y="4.5" text-anchor="middle" fill="#12232f">${letter}</text>` : ""}</g>`;
    })
    .join("");
  return `<svg aria-hidden="true" viewBox="0 0 100 100" class="axis">${axes}${nodes}</svg>`;
}
function lensText() {
  const axis = activeAxis();
  return (
    (axis ? viewNames[axis] + " · " : "") +
    (viewerState.perspective ? "Perspective" : "Orthographic")
  );
}
function viewButton() {
  return `<button class="projectionButton glass" data-do="switchLens" title="Switch projection (5)"><span>${lensText()}</span>${viewerIcon("swap", 16)}</button>`;
}
function updateAxes() {
  const key = [
    viewerCamera().yaw,
    viewerCamera().pitch,
    viewerState.perspective,
  ].join("|");
  $$(".orientation").forEach((element) => {
    if (element._key !== key) {
      element._key = key;
      element.innerHTML = compass();
    }
  });
  const orientation = $(".projectionButton");
  if (orientation) {
    $(".projectionButton span").textContent = lensText();
    orientation.setAttribute(
      "aria-label",
      lensText() +
        ". Switch to " +
        (viewerState.perspective ? "orthographic" : "perspective") +
        " (5)",
    );
  }
  $$('[data-do^="lens:"]').forEach((element) =>
    element.setAttribute(
      "aria-pressed",
      String(
        element.dataset.do ===
          "lens:" + (viewerState.perspective ? "perspective" : "ortho"),
      ),
    ),
  );
}
function setLens(isPerspective: boolean) {
  viewerState.perspective = isPerspective;
  if (!isPerspective) endLook();
  updateAxes();
  scheduleViewportRender();
  announce(lensText() + " view");
}
function setGrid(isVisible: boolean, value = 0) {
  if (value > 0) viewerState.gridAlpha = clamp(Math.round(value), 1, 100);
  viewerState.grid = !!isVisible;
  $$(".scene").forEach((scene) =>
    scene.classList.toggle("withGrid", viewerState.grid),
  );
  $$('[data-do="grid"]').forEach((element) =>
    element.setAttribute("aria-pressed", String(viewerState.grid)),
  );
  const opacity = viewerState.grid ? viewerState.gridAlpha : 0;
  if ($("#gridAlpha")) {
    $("#gridAlpha").value = String(opacity);
    $("#gridAlpha").setAttribute(
      "aria-valuetext",
      opacity ? opacity + "%" : "Off",
    );
    $("#gridValue").textContent = opacity ? opacity + "%" : "Off";
  }
  scheduleViewportRender();
}
function cameraControls() {
  return `<div class="lensOptions">${segmentedOptions(
    "Projection",
    "lens",
    viewerState.perspective ? "perspective" : "ortho",
    [
      ["ortho", "Orthographic"],
      ["perspective", "Perspective"],
    ],
  )}</div>
 <div class="opacityField"><div class="line"><label for="gridAlpha">Grid opacity</label><output id="gridValue" for="gridAlpha">${viewerState.grid ? viewerState.gridAlpha + "%" : "Off"}</output></div>
 <input type="range" id="gridAlpha" min="0" max="100" step="1" value="${viewerState.grid ? viewerState.gridAlpha : 0}" aria-valuetext="${viewerState.grid ? viewerState.gridAlpha + "%" : "Off"}"></div>
 <h3>View angle</h3><div class="cameraChoices">${["front", "rear", "right", "left", "above", "below", "under", "default"].map((name) => `<button type="button" data-do="angle:${name}" class="soft">${viewNames[name]}${viewKeys[name] ? `<kbd>${viewKeys[name]}</kbd>` : ""}</button>`).join("")}</div>`;
}

// Keep the cursor over the same surface point on zoom. All offsets are in
// normalized view coordinates so a linked view works across window sizes.

function setCamera(action: string) {
  if (!viewerState.model) return;
  const camera = viewerCamera();
  if (/^turn/.test(action)) orbitPivot($(".scene canvas"), camera);
  const angles: Record<string, number[]> = {
    front: [0, 0],
    right: [-90, 0],
    left: [90, 0],
    rear: [180, 0],
    above: [0, 90],
    below: [0, -90],
    under: isWeapon() ? [0, -138] : [0, -48],
  };
  switch (action) {
    case "default":
      viewerState.cam = makeCamera(
        viewerState.model,
        currentGeometry(),
        viewerState.part,
      );
      break;
    case "fit":
      fitCamera(currentGeometry(), camera);
      break;
    case "in":
      camera.zoom = clamp(camera.zoom * 1.2, 0.12, 24);
      break;
    case "out":
      camera.zoom = clamp(camera.zoom / 1.2, 0.12, 24);
      break;
    case "turnL":
      camera.yaw -= 15;
      break;
    case "turnR":
      camera.yaw += 15;
      break;
    case "turnU":
      camera.pitch += 15;
      break;
    case "turnD":
      camera.pitch -= 15;
      break;
    case "panL":
      camera.x -= 0.05;
      break;
    case "panR":
      camera.x += 0.05;
      break;
    case "panU":
      camera.y -= 0.05;
      break;
    case "panD":
      camera.y += 0.05;
      break;
    default:
      if (Object.hasOwn(angles, action)) {
        if (action !== "under") viewerState.perspective = false;
        [camera.yaw, camera.pitch] = angles[action];
        fitCamera(currentGeometry(), camera);
        announce(viewNames[action] + " view");
      }
  }
  scheduleViewportRender();
}

const angles: Record<string, number[]> = {
  "01-0112-00": [9, 4, 0, 8],
  "01-0000-00": [-19, 4, 2, 8],
  "01-0008-00": [26, 7, 0, 8],
  "01-0090-00": [-19, 4, 2, 8],
  "01-0083-00": [-27, 7, 2, 8],
  "01-0054-00": [-16, 4, 1, 6],
  "01-0118-00": [16, 5, 0, 6],
  "01-0012-00": [-17, 4, 0, 6],
  "01-0020-00": [22, 9, 0, 5],
  "03-0039-00": [-19, 16],
  "03-0062-00": [-52, 24],
  "09-0113-00": [4, -90],
  "09-0043-00": [12, 15],
  "04-0045-13": [25, 15],
  "03-0095-00": [33, 15],
  "03-0078-00": [24, -9],
  "04-0060-17": [-25, 9],
  "01-0034-00": [11, 14, 0, 4],
};
function preset(id: string) {
  return angles[id] || [14, 6, 0, 6];
}
function makeCamera(model: ViewerModel, pose: PosedGeometry, part = -1) {
  let [yaw, pitch] = preset(model.id);
  if (part >= 0 && isBlade(model.id, model.parts[part]))
    [yaw, pitch] = [0, -138];
  else if (
    part >= 0 &&
    (model.id === scytheCharacterId || model.id === scythePropId) &&
    [1701, 1483].includes(model.parts[part].texture)
  )
    [yaw, pitch] = [4, -90];
  return fitCamera(pose, { yaw, pitch });
}

export {
  makeCamera,
  viewerOrientation,
  preset,
  viewNames,
  setCamera,
  cameraControls,
  updateAxes,
  setGrid,
  setLens,
  viewButton,
  reverseView,
};
