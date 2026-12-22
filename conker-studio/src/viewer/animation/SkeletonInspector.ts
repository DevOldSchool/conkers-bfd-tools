import { modelPartName } from "../catalog/modelLabels.ts";
import { scheduleViewportRender } from "../rendering/renderViewport.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce } from "../ui/ViewerNotice.ts";
import {
  $,
  $$,
  accessibleLabel,
  escapeHtml,
  padNumber,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import type {
  AnimationTrack,
  CameraProjection,
  PosedGeometry,
  ViewerCanvas,
} from "../viewerTypes.ts";
import {
  animationSearchField,
  captureAnimationScroll,
  restoreRail,
} from "./AnimationBrowser.ts";
import { updateCurvePanel } from "./TransformCurves.ts";
import { animationInspection, channelNames } from "./animationInspection.ts";
import { jointMatches, projectRig } from "./skeletonMath.ts";

function jointName(joint: number) {
  return "Joint " + padNumber(joint, 3);
}
function skeletonInspector() {
  const model = viewerModel();
  const visible = animationInspection.overlay && viewerState.part < 0;
  return `<header><div class="line"><h2>Skeleton <span id="jointCount" class="count">${model.joints.length}</span></h2>
    ${
      model.joints.length
        ? viewerButton(
            "rigToggle",
            visible ? "eye" : "eyeOff",
            viewerState.part < 0
              ? "Show skeleton on model"
              : "Show whole model and skeleton",
            "",
            pressedAttribute(visible),
          )
        : ""
    }</div>
    ${model.joints.length ? animationSearchField("findJoint", animationInspection.jointQuery, "Search joints by ID, part or channel", "Joint, part or channel") : ""}</header>
    <div class="jointList" role="group" aria-label="Joint hierarchy"></div><div class="jointInfo"></div>`;
}

function listJoints(
  reveal = false,
  previous?: ReturnType<typeof captureAnimationScroll>["clips"],
) {
  const root = $(".jointList"),
    inspection = animationInspection;
  if (!root) return;
  const rows = inspection.rows.filter((row) =>
    jointMatches(row, inspection.jointQuery, viewerModel()),
  );
  $("#jointCount").textContent = String(rows.length);
  root.innerHTML =
    rows
      .map(({ joint: i, parent, depth, paths, parts }) => {
        const description = [
          jointName(i),
          parent < 0 ? "Root" : "Parent " + jointName(parent),
          ...paths,
          ...parts.map((part) =>
            modelPartName(viewerModel(), viewerModel().parts[part]),
          ),
        ].join(" · ");
        const channels = Object.entries(channelNames)
          .map(([key, name]) =>
            paths.has(key as AnimationTrack[1])
              ? `<span class="tracked">${name[0]}</span>`
              : "<span>·</span>",
          )
          .join("");
        return `<button class="jointRow" data-do="joint:${i}" ${accessibleLabel(description)} ${pressedAttribute(i === inspection.joint)}
      style="--depth:${inspection.jointQuery ? 0 : Math.min(depth, 7)}">
      ${viewerIcon(parent < 0 ? "target" : "bone", 16)}
      <span>${jointName(i)}</span>
      <span class="trackFlags" aria-hidden="true">${channels}</span>
    </button>`;
      })
      .join("") ||
    `<div class="animationEmptyState">${inspection.rows.length ? "No matching joints" + viewerButton("animClear:findJoint", "", "Clear joint search", "link", "", "Clear search") : "This model has no skeleton."}</div>`;
  const active = $('[aria-pressed="true"]', root);
  for (const button of $$(".jointRow", root))
    button.tabIndex = button === (active || root.firstElementChild) ? 0 : -1;
  restoreRail(
    root,
    JSON.stringify([viewerState.id, inspection.jointQuery]),
    previous,
    reveal,
  );
  const row = inspection.rows.find((row) => row.joint === inspection.joint);
  if (!row) return;
  const partNames = row.parts.map((i) =>
    modelPartName(viewerModel(), viewerModel().parts[i]),
  );
  $(".jointInfo").innerHTML =
    `<div class="line"><strong>${jointName(row.joint)}</strong>${
      row.parent < 0
        ? "Root"
        : viewerButton(
            "joint:" + row.parent,
            "up",
            "Select parent joint",
            "link",
            "",
            "Parent " + padNumber(row.parent, 3),
          )
    }</div>
    <p title="${escapeHtml(partNames.join(", "))}">${escapeHtml(partNames.join(", ") || "No vertices attached directly")}</p>
    <small>${viewerState.part >= 0 ? "Show the whole model to see the skeleton." : viewerState.clip ? "T Translation · R Rotation · S Scale" : "Bind pose"}</small>`;
}

// The graph shares the scrubber's horizontal scale and inclusive frame numbers.

function drawRig(
  canvas: ViewerCanvas,
  pose: PosedGeometry,
  projection: CameraProjection,
) {
  const overlay = $(".rigOverlay", canvas.parentElement!);
  if (!overlay) return;
  const inspection = animationInspection;
  const points = (inspection.projected = projectRig(
    viewerModel(),
    pose.skinMatrices,
    projection,
  ));
  const line = (index: number) => {
    const parent = viewerModel().joints[index][0];
    return points[index] && points[parent]
      ? "M" + points[parent] + "L" + points[index]
      : "";
  };
  const joint = points[inspection.joint];
  const links = points.map((_, i) => line(i)).join("");
  const dots = points
    .map((point) => (point ? "M" + point + "h0.01" : ""))
    .join("");
  overlay.innerHTML = `<path d="${links}" stroke="#17202b" stroke-width="3.5"/>
    <path d="${links}" stroke="#ecf5fe" stroke-width="1.35"/>
    <path d="${line(inspection.joint)}" stroke="#ffa057" stroke-width="3"/>
    <path d="${dots}" stroke="#182432" stroke-width="7"/>
    <path d="${dots}" stroke="#ecf5fe" stroke-width="4"/>
    ${
      joint
        ? `<g transform="translate(${joint})"><circle r="8" stroke="#1a1c22" stroke-width="3"/>
    <circle r="7" stroke="#fff" stroke-width="1.5" fill="#ff8829"/></g>`
        : ""
    }`;
}

function pickJoint(canvas: ViewerCanvas, event: MouseEvent) {
  if (viewerState.page !== "animation" || !$(".rigOverlay")) return false;
  const rect = canvas.getBoundingClientRect();
  let nearest = -1,
    distance = 11;
  animationInspection.projected.forEach((point, joint) => {
    if (!point) return;
    const pointerDistance = Math.hypot(
      event.clientX - rect.left - point[0],
      event.clientY - rect.top - point[1],
    );
    if (pointerDistance < distance) {
      nearest = joint;
      distance = pointerDistance;
    }
  });
  if (nearest < 0) return false;
  selectJoint(nearest);
  return true;
}

function selectJoint(joint: number) {
  const inspection = animationInspection,
    row = inspection.rows.find((row) => row.joint === joint);
  if (!row) return;
  const focus = !!document.activeElement?.closest(".animationSkeleton");
  inspection.joint = joint;
  if (!row.paths.has(inspection.path) && row.paths.size) {
    inspection.path = row.paths.values().next().value!;
    inspection.hidden.clear();
  }
  if (!jointMatches(row, inspection.jointQuery, viewerModel())) {
    inspection.jointQuery = "";
    if ($("#findJoint")) $("#findJoint").value = "";
    if ($('[data-do="animClear:findJoint"]'))
      $('[data-do="animClear:findJoint"]').hidden = true;
  }
  listJoints(true, captureAnimationScroll($("#desk")).joints);
  updateCurvePanel();
  if (focus)
    $('.jointRow[aria-pressed="true"]')?.focus({ preventScroll: true });
  announce(jointName(joint) + " selected");
  scheduleViewportRender();
}

export {
  skeletonInspector,
  listJoints,
  selectJoint,
  jointName,
  drawRig,
  pickJoint,
};
