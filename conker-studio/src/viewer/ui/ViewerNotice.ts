import { $ } from "./viewerControls.ts";

let noticeTimer: ReturnType<typeof setTimeout>;
function announce(msg: string) {
  $("#live").textContent = msg;
}
function showNotice(msg: string) {
  const el = $("#notice");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (el.hidden = true), 3100);
}

export { showNotice, announce };
