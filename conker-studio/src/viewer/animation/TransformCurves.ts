import { clamp } from "../rendering/cameraProjection.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  $$,
  accessibleLabel,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import { jointName } from "./SkeletonInspector.ts";
import { animationInspection, channelNames } from "./animationInspection.ts";
import { curveScale, localCurve } from "./skeletonMath.ts";

// The plot would leave too little height for the model in these windows.
const shortWindow = matchMedia("(max-height: 625px)");
function isCurvePlotOpen() {
  return animationInspection.isCurvePlotOpen ?? !shortWindow.matches;
}
shortWindow.addEventListener("change", () => {
  if (viewerState.page === "animation") renderViewerLayout();
});
function toggleCurvePlot() {
  animationInspection.isCurvePlotOpen = !isCurvePlotOpen();
  renderViewerLayout();
  $('[data-do="curvePlot"]')?.focus({ preventScroll: true });
}

function transformCurves() {
  const inspection = animationInspection;
  inspection.curve = null;
  if (!viewerState.clip || !viewerModel().joints.length || viewerState.focus)
    return "";
  const { values, keyed } = localCurve(
    viewerModel(),
    viewerState.clip,
    inspection.joint,
    inspection.path,
  );
  const names = "XYZW".slice(0, values[0].length).split("");
  const axes = names.map((_, i) => i).filter((i) => !inspection.hidden.has(i));
  const scale = curveScale(values, axes);
  inspection.curve = { values, scale };
  const end = Math.max(1, values.length - 1);
  const [first, last] = reviewState.loop || [0, values.length - 1];
  const paths = axes
    .map((i) => {
      const points = values.length === 1 ? [values[0], values[0]] : values;
      return `<polyline class="component${i}" vector-effect="non-scaling-stroke" points="${points
        .map((value, frame) => frame + "," + scale.y(value[i]).toFixed(3))
        .join(" ")}"/>`;
    })
    .join("");
  const digits = clamp(
    2 - Math.floor(Math.log10(scale.ticks[0] - scale.ticks[1])),
    0,
    6,
  );
  const label =
    jointName(inspection.joint) +
    " · Local " +
    inspection.path +
    (inspection.path === "rotation" ? " quaternion" : "");
  const controls = names
    .map(
      (name, i) =>
        `<button class="component${i}" data-do="curveAxis:${i}" ${pressedAttribute(axes.includes(i))} ${accessibleLabel("Show " + name + " component")}
      ${axes.length === 1 && axes.includes(i) ? "disabled" : ""}>${name}<span class="axisValue"></span></button>`,
    )
    .join("");
  const isOpen = isCurvePlotOpen();
  const plot = `<div class="curveRow">
      <div class="curveTicks" aria-hidden="true">${scale.ticks.map((tick) => "<span>" + tick.toFixed(digits) + "</span>").join("")}</div>
      <div class="curvePlot" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="1" aria-valuemax="${values.length}">
        <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 ${end} 100">${paths}</svg>
        ${
          viewerState.loop && reviewState.loop
            ? `<span class="rangeShade" style="right:${100 - (100 * first) / end}%"></span>
          <span class="rangeShade" style="left:${(100 * last) / end}%"></span>`
            : ""
        }
        <div class="curveHead">${axes.map((i) => `<i class="component${i}" data-axis="${i}"></i>`).join("")}</div>
        ${keyed ? "" : "<small>Bind value · No track</small>"}
      </div>
      <div class="curveBounds">
        ${viewerButton("loopIn", "", "Set loop start to current frame ([)", "", "", "Start " + (first + 1))}
        ${viewerButton("loopOut", "", "Set loop end to current frame (])", "", "", "End " + (last + 1))}
        ${viewerButton("allFrames", "reset", "Reset loop to full clip", "", reviewState.loop ? "" : "disabled", "Full")}
      </div>
    </div>`;
  return `<section class="curves" aria-label="Local transform curves">
    <div class="curveControls">
      <button class="iconButton" data-do="curvePlot" aria-expanded="${isOpen}" ${accessibleLabel(isOpen ? "Hide curve plot" : "Show curve plot")}>${viewerIcon(isOpen ? "down" : "right", 16)}</button>
      <strong title="${label}">${jointName(inspection.joint)}</strong>
      <select aria-label="Local transform" title="${label}" id="curvePath">
        ${Object.entries(channelNames)
          .map(
            ([key, name]) =>
              `<option value="${key}" ${key === inspection.path ? "selected" : ""}>${name}</option>`,
          )
          .join("")}
      </select>
      <div class="components" role="group" aria-label="Visible components">${controls}</div>
    </div>
    ${isOpen ? plot : ""}
  </section>`;
}

function updateCurves() {
  const data = animationInspection.curve,
    plot = $(".curvePlot");
  if (!data || !$(".curves")) return;
  const value = data.values[viewerState.frame];
  if (!plot) {
    showAxisValues(value);
    return;
  }

  const head = $(".curveHead", plot);
  head.style.left =
    (100 * viewerState.frame) / Math.max(1, viewerClip().frames - 1) + "%";
  for (const dot of head.children as HTMLCollectionOf<HTMLElement>)
    dot.style.top = data.scale.y(value[+dot.dataset.axis!]) + "%";
  const text = showAxisValues(value);
  plot.setAttribute("aria-valuenow", String(viewerState.frame + 1));
  plot.setAttribute(
    "aria-valuetext",
    "Frame " + (viewerState.frame + 1) + ", " + text.join(", "),
  );
}

function showAxisValues(value: number[]) {
  const results = $$(".components .axisValue");
  return value.map((component, i) => {
    const text = Math.abs(component) < 0.0005 ? "0.000" : component.toFixed(3);
    results[i].textContent = text.length <= 7 ? text : component.toPrecision(5);
    results[i].title = String(component);
    return "XYZW"[i] + " " + text;
  });
}

function updateCurvePanel() {
  const old = $(".curves");
  if (!old) return;
  const focus = document.activeElement;
  const button = focus instanceof HTMLElement ? focus.dataset.do : undefined;
  old.outerHTML = transformCurves();
  updateCurves();
  if (focus?.id === "curvePath")
    $("#curvePath")?.focus({ preventScroll: true });
  else if (button) $(`[data-do="${button}"]`)?.focus({ preventScroll: true });
}

export { toggleCurvePlot, updateCurvePanel, transformCurves, updateCurves };
