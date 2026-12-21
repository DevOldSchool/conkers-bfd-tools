import { hdInfo } from "../inspector/ModelInspector.ts";
import { viewerModel } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { formatNumber, viewerButton } from "../ui/viewerControls.ts";
import { viewerOrientation } from "../viewport/CameraControls.ts";
import { currentTitle, viewportMarkup } from "../viewport/ModelStage.ts";
import { modelLibrary } from "./ModelLibrary.ts";

function modelGallery() {
  const m = viewerModel(),
    info = hdInfo(m);
  return `${modelLibrary(true)}
 <section class="detail" aria-label="Model preview">
 <div class="line"><h2>Quick look</h2>${viewerButton("fit", "fit", "Fit in view")}</div>
 <div class="viewport">${viewportMarkup()}${viewerOrientation()}</div>
 <div class="detailBody">
 ${currentTitle()}
 <dl><div><dt>Parts</dt><dd>${m.parts.length}</dd></div><div><dt>Clips</dt><dd>${m.rec.clips.length < m.clips.length ? formatNumber(m.rec.clips.length) + " / " : ""}${formatNumber(m.clips.length)}</dd></div><div><dt>HD parts</dt><dd>${info.howMany > info.matched ? `<button data-do="missing" class="gaps" title="Find ${info.howMany - info.matched} parts missing HD textures" aria-label="Show parts missing HD textures">${info.matched} / ${info.howMany}${viewerIcon("right", 16)}</button>` : info.matched + " / " + info.howMany}</dd></div></dl>
 <div class="detailActions">${viewerButton("view:studio", "cube", "Inspect model", "primary", "", "Inspect model") + viewerButton("view:compare", "compare", "Compare views", "soft", "", "Compare")}</div>
 </div>
 </section>`;
}

export { modelGallery };
