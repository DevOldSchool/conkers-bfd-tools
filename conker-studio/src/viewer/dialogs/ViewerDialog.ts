import { clearMotionThumbnails } from "../playback/motionThumbnails.ts";
import { bookmarkObserver } from "../reviews/SavedViewsDialog.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  escapeHtml,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import {
  cameraDrag,
  cameraLook,
  stopNavigation,
} from "../viewport/cameraNavigation.ts";

const viewerDialog = $("#dialog");
let dialogFocusTarget: HTMLElement | null = null;
function closeViewerDialog() {
  if (!viewerDialog.open) return;
  if (viewerDialog.classList.contains("motionDialog")) clearMotionThumbnails();
  bookmarkObserver?.disconnect();
  viewerDialog.close();
  viewerDialog.replaceChildren();
  dialogFocusTarget?.focus({ preventScroll: true });
  dialogFocusTarget = null;
}
function openViewerDialog(title: string, body: string, kind = "") {
  if (kind !== "savedDialog") bookmarkObserver?.disconnect();
  if (cameraDrag || cameraLook) stopNavigation();
  if (!viewerDialog.open)
    dialogFocusTarget =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  viewerDialog.className = kind;
  viewerDialog.innerHTML = `<div class="dialogHeader line"><h2 id="dialogTitle">${title}</h2>${viewerButton("close", "close", "Close dialog")}</div><div class="dialogBody">${body}</div>`;
  if (!viewerDialog.open) viewerDialog.showModal();
  (
    viewerDialog.querySelector<HTMLElement>("input:not([type=range])") ||
    viewerDialog.querySelector<HTMLElement>('[aria-pressed="true"]') ||
    viewerDialog.querySelector<HTMLElement>("button")
  )?.focus({ preventScroll: true });
}

function bindDialogEvents() {
  viewerDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeViewerDialog();
  });
  viewerDialog.addEventListener("click", (event) => {
    if (event.target === viewerDialog) {
      const bounds = viewerDialog.getBoundingClientRect();
      if (
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      )
        closeViewerDialog();
    }
  });
}
function menuChoices(
  command: string,
  choices: (string | number)[][],
  current: unknown,
) {
  return `<div class="options">${choices.map(([key, name, hint]) => `<button data-do="${command}:${key}" ${pressedAttribute(key === current)}><span>${escapeHtml(name)}${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</span>${key === current ? viewerIcon("check", 18) : ""}</button>`).join("")}</div>`;
}

export {
  viewerDialog,
  openViewerDialog,
  closeViewerDialog,
  menuChoices,
  bindDialogEvents,
};
