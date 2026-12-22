import { modelPartRow } from "../inspector/ModelInspector.ts";
import { clipName } from "../playback/motionSearch.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  formatNumber,
  padNumber,
  pressedAttribute,
} from "../ui/viewerControls.ts";
import { menuChoices, openViewerDialog } from "./ViewerDialog.ts";

function showSelectionDialog(which: string) {
  if (which === "parts") {
    openViewerDialog(
      "Isolate a part",
      `<div class="search">${viewerIcon("search")}<input type="search" autocorrect="off" autocapitalize="off" id="findIn" aria-label="Search parts" placeholder="Part name, number or texture ID"></div>
   <div class="options searchable"><button data-do="part:-1" ${pressedAttribute(viewerState.part < 0)}>Whole model<span>${formatNumber(viewerModel().tris)} tris</span></button>${viewerModel().order.map(modelPartRow).join("")}</div><p id="none" hidden>No parts found. Try a texture ID.</p>`,
    );
  } else {
    const item = viewerModel().rec;
    openViewerDialog(
      "Animation clips",
      `<div class="search">${viewerIcon("search")}<input id="findIn" type="search" autocorrect="off" autocapitalize="off" aria-label="Search clips" placeholder="Clip or pair number"></div>
  ${item.clips.length < item.total ? `<p class="supportingText">Sample includes ${item.clips.length} of ${item.total} clips. Open your local library to see all.</p>` : ""}
  ${menuChoices("anim", [[-1, "Bind pose", "No animation"], ...item.clips.map((_, i) => [i, clipName(viewerModel(), i), "Pair " + (viewerModel().clips[i].match(/pair_(\d+)/)?.[1] || padNumber(i, 4))])], viewerState.clip?.n ?? -1)}
  <p id="none" hidden>No clips found. Try another number.</p>`,
    );
  }
}

export { showSelectionDialog };
