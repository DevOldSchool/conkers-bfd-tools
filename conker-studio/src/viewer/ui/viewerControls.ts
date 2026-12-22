import type { MotionThumbnail, ViewerCanvas } from "../viewerTypes.ts";
import { viewerIcon } from "./ViewerIcon.ts";

interface ViewerElements {
  "#exportStatus": HTMLElement & { indices: () => number[] };
  ".orientation": HTMLElement & { _key?: string };
  "#dialog": HTMLDialogElement;
  "#editDesc": HTMLTextAreaElement;
  "#motionCategory": HTMLSelectElement;
  ".filmThumb": MotionThumbnail;
  "#mapCanvas": ViewerCanvas;
  canvas: ViewerCanvas;
  ".scene canvas": ViewerCanvas;
  ".filmPick": HTMLButtonElement;
  "#pickMatches": HTMLButtonElement;
  "#clearMatches": HTMLButtonElement;
  '[data-do="writeExport:original"]': HTMLButtonElement;
  '[data-do="writeExport:hd"]': HTMLButtonElement;
  'button[data-do^="writeExport"]:enabled,fieldset:enabled':
    HTMLButtonElement | HTMLFieldSetElement;
  "input[name=clipMode]:checked": HTMLInputElement;
  ".routePicker input": HTMLInputElement;
  "#confirmed": HTMLInputElement;
  "#gridAlpha": HTMLInputElement;
  "#findJoint": HTMLInputElement;
  "#findMotion": HTMLInputElement;
  "#query": HTMLInputElement;
  "#mark0": HTMLInputElement;
  "#mark1": HTMLInputElement;
  "#editName": HTMLInputElement;
  "#editTags": HTMLInputElement;
  "#clipSearch": HTMLInputElement;
  "#frame": HTMLInputElement;
  "#scrub": HTMLInputElement;
  "#viewTitle": HTMLInputElement;
  "#exportFilter": HTMLInputElement;
  "#uniqueClips": HTMLInputElement;
  "#findPart": HTMLInputElement;
  "#textureFile": HTMLInputElement;
  "#findIn": HTMLInputElement;
}
type VElement<S extends string> = S extends keyof ViewerElements
  ? ViewerElements[S]
  : S extends keyof HTMLElementTagNameMap
    ? HTMLElementTagNameMap[S]
    : HTMLElement;
const $ = <S extends string>(s: S, el: ParentNode = document) =>
    el.querySelector<VElement<S>>(s)!,
  $$ = <S extends string>(s: S, el: ParentNode = document) => [
    ...el.querySelectorAll<VElement<S>>(s),
  ];
const escapeHtml = (x: unknown) =>
  String(x ?? "").replace(
    /[<>&"']/g,
    (k) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[
        k
      ]!,
  );
const formatNumber = (n: number) => Number(n).toLocaleString("en-US");
const padNumber = (n: number, w = 2) => String(n).padStart(w, "0");
const accessibleLabel = (label: string, extra = "") =>
  `aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" ${extra}`;
const viewerButton = (
  act: string,
  svg: string,
  label: string,
  css = "",
  extra = "",
  text = "",
) =>
  `<button type="button" class="${css} ${text ? "labeled" : "iconButton"}" data-do="${act}" ${accessibleLabel(label, extra)}>${svg ? viewerIcon(svg) : ""}${text ? "<span>" + escapeHtml(text) + "</span>" : ""}</button>`;
const pressedAttribute = (v: unknown) => 'aria-pressed="' + Boolean(v) + '"';
function segmentedOptions(
  label: string,
  cmd: string,
  value: unknown,
  options: string[][],
  css = "",
  unavailable: Record<string, string> = {},
) {
  return `<div class="segment ${css}" role="group" aria-label="${label}">${options.map(([key, text, svg]) => `<button data-do="${cmd}:${key}" ${pressedAttribute(value === key)} ${unavailable[key] ? `disabled title="${unavailable[key]}"` : ""}>${svg ? viewerIcon(svg, 16) : ""}${text}</button>`).join("")}</div>`;
}

export {
  $,
  escapeHtml,
  viewerButton,
  segmentedOptions,
  pressedAttribute,
  accessibleLabel,
  formatNumber,
  $$,
  padNumber,
};
