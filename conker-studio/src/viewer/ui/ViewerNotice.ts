import { $ } from "./viewerControls.ts";

let noticeTimer: ReturnType<typeof setTimeout>;
function announce(message: string) {
  $("#live").textContent = message;
}
function showNotice(message: string) {
  const element = $("#notice");
  element.textContent = message;
  element.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (element.hidden = true), 3100);
}

export { showNotice, announce };
