import { defaultClipName, modelTitle } from "../catalog/modelLabels.ts";
import { pausePlayback } from "../playback/clipPlayback.ts";
import {
  displayMotion,
  motionQuery,
  motionSearch,
} from "../playback/motionSearch.ts";
import { loadAnimationClip } from "../rendering/modelLoader.ts";
import {
  clipReviewKey,
  reviewSearchText,
  reviewState,
} from "../reviews/reviewState.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  $$,
  escapeHtml,
  formatNumber,
  viewerButton,
} from "../ui/viewerControls.ts";
import { openViewerDialog, viewerDialog } from "./ViewerDialog.ts";

function showModelExportDialog() {
  if (!viewerState.model) return;
  pausePlayback();
  const model = viewerModel(),
    current = viewerState.clip?.n,
    count = model.clips.length;
  const choices = count
    ? `<fieldset class="exportAnimations">
 <legend>Animations</legend>
 <div class="clipModes">${[
   ["current", "Current"],
   ["selected", "Choose…"],
   ["all", "All " + formatNumber(count)],
   ["none", "None"],
 ]
   .map(
     ([key, label]) =>
       `<label><input type="radio" name="clipMode" value="${key}" ${key === (current == null ? "none" : "current") ? "checked" : ""} ${key === "current" && current == null ? "disabled" : ""}><span>${label}</span></label>`,
   )
   .join("")}</div>
 <div id="pickClips" hidden>
 <div class="search">${viewerIcon("search", 16)}<input id="exportFilter" type="search" autocorrect="off" autocapitalize="off" placeholder="Search clip, pair, name or tag" aria-label="Filter animations"></div>
 <div class="line"><button type="button" id="pickMatches" class="link">Select matches</button><button type="button" id="clearMatches" class="link">Clear matches</button><button type="button" id="clearPicks" class="link">Clear all</button></div>
 <div id="clipOptions"></div></div>
 <div id="clipSummary" aria-live="polite"></div></fieldset>`
    : "";
  openViewerDialog(
    "Export " + escapeHtml(modelTitle(model.id)),
    `
 <p>Whole model with embedded textures${model.joints.length ? " and rig" : ""}. HD falls back to original images. Temporary PNG previews are excluded.</p>
 ${choices}
 <div class="formActions">${viewerButton("writeExport:original", "export", "Save original GLB", "soft", "", "Original GLB")}${viewerButton("writeExport:hd", "export", "Save HD GLB", "primary", model.hdCount ? "" : "disabled", "HD GLB")}</div>
 ${window.studio?.session ? viewerButton("writeExport:project", "export", "Save Project GLB", "soft", "", "Project GLB") : ""}
 <h3>PNG textures</h3>
 <p>Original and available HD images with material and RT64 details.</p>
 ${viewerButton("writeExport:png", "export", "Save PNG textures", "soft", model.imageCount ? "" : "disabled", "Save PNGs as ZIP")}
 <p id="exportStatus" role="status"></p>`,
    "exportDialog",
  );
  const status = $("#exportStatus");
  status.indices = () => [];
  if (!count) return;
  const picked = new Set(current == null ? [] : [current]);
  const indices = model.clips.map((_, i) => i);
  const mode = () => $("input[name=clipMode]:checked", viewerDialog).value;
  status.indices = () =>
    mode() === "current"
      ? [current!]
      : mode() === "all"
        ? indices
        : mode() === "selected"
          ? indices.filter((i) => picked.has(i))
          : [];
  const options = $("#clipOptions"),
    filter = $("#exportFilter");
  const entries = indices.map((i) => {
    const label = displayMotion(model, i),
      id = model.clips[i],
      pair = id.match(/pair_(\d+)/)?.[1];
    return {
      label,
      id,
      pair,
      search: [
        id,
        id.replaceAll("_", " "),
        label,
        defaultClipName(model, i),
        motionSearch(model, i),
        reviewSearchText(clipReviewKey(model, i)),
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
  let matches = indices;
  function update() {
    const selected = status.indices();
    const empty = mode() === "selected" && !selected.length;
    $("#clipSummary").textContent =
      mode() === "current"
        ? displayMotion(model, current!) + " · " + model.clips[current!]
        : mode() === "none"
          ? "Bind pose only"
          : formatNumber(selected.length) +
            " of " +
            formatNumber(count) +
            " animations selected";
    $('[data-do="writeExport:original"]').disabled = empty;
    $('[data-do="writeExport:hd"]').disabled = empty || !model.hdCount;
    status.textContent = "";
  }
  function list() {
    const match = motionQuery(filter.value);
    matches = indices.filter((i) => match(entries[i].id, entries[i].search));
    options.innerHTML =
      matches
        .map((i) => {
          const { label, id, pair } = entries[i];
          return `<label title="${escapeHtml(id)}"><input type="checkbox" value="${i}" ${picked.has(i) ? "checked" : ""}><span>${escapeHtml(label)}</span><small>${escapeHtml(pair ? "Pair " + pair : id)}</small></label>`;
        })
        .join("") || "<p>No animations match.</p>";
    $("#pickMatches").disabled = $("#clearMatches").disabled = !matches.length;
    update();
  }
  filter.oninput = () => {
    list();
    options.scrollTop = 0;
  };
  options.onchange = (event) => {
    const input = event.target as HTMLInputElement;
    if (input.checked) picked.add(+input.value);
    else picked.delete(+input.value);
    update();
  };
  $("#pickMatches").onclick = () => {
    matches.forEach((i) => picked.add(i));
    list();
  };
  $("#clearMatches").onclick = () => {
    matches.forEach((i) => picked.delete(i));
    list();
  };
  $("#clearPicks").onclick = () => {
    picked.clear();
    list();
  };
  for (const radio of $$("input[name=clipMode]", viewerDialog))
    radio.onchange = () => {
      const choosing = mode() === "selected";
      $("#pickClips").hidden = !choosing;
      if (choosing) {
        list();
        filter.focus();
      } else update();
    };
  update();
}
async function writeExport(mode: string) {
  const status = $("#exportStatus");
  if (!status || status.dataset.busy) return;
  const model = viewerModel(),
    zip = mode === "png",
    indices = status.indices();
  status.dataset.busy = "yes";
  status.textContent = "Preparing export…";
  const controls = $$(
    'button[data-do^="writeExport"]:enabled,fieldset:enabled',
    viewerDialog,
  );
  controls.forEach((button) => (button.disabled = true));
  async function* clips() {
    for (let i = 0; i < indices.length; i += 8) {
      if (!status.isConnected || !viewerDialog.open) throw Error("Cancelled");
      status.textContent =
        "Adding animations · " +
        formatNumber(i) +
        " of " +
        formatNumber(indices.length);
      const batch = await Promise.all(
        indices
          .slice(i, i + 8)
          .map((clipIndex) => loadAnimationClip(model, clipIndex)),
      );
      yield* batch.filter((clip) => clip !== null);
    }
    status.textContent = "Building GLB…";
  }
  try {
    const editor = window.studio;
    const revision = editor?.project,
      source = modelCatalog;
    const bytes = zip
      ? await window.nativeViewer.pngZip(
          model,
          window.studio?.readHD || window.nativeViewer.read,
          modelCatalog.selected,
        )
      : await window.nativeViewer.glb(
          {
            ...model,
            blenderNames: true,
            parts:
              mode === "project" && editor
                ? editor.modelFor(model).parts.map((part) => ({
                    ...part,
                    hd: part.hd || editor.pictures.has(part.image),
                  }))
                : model.parts,
            reviewedNames: model.clips.map((_, i) => {
              const note = reviewState.labels.get(clipReviewKey(model, i));
              return note?.confirmed ? note.name : undefined;
            }),
          },
          clips(),
          mode !== "original",
          mode === "project" && editor
            ? editor.readLayer
            : window.studio?.readHD || window.nativeViewer.read,
        );
    if (!status.isConnected || !viewerDialog.open) return;
    if (revision !== window.studio?.project || source !== modelCatalog)
      throw Error(
        "Source or project changed. Review the layers and export again.",
      );
    const suffix =
      indices.length === 0
        ? "bind"
        : indices.length === 1
          ? model.clips[indices[0]].replace(/[^a-z0-9_-]/gi, "_")
          : indices.length === model.clips.length
            ? "all-clips"
            : indices.length + "-clips";
    const name =
      model.id + (zip ? "-textures.zip" : "-" + mode + "-" + suffix + ".glb");
    const saved = await window.nativeViewer.saveExport(name, bytes);
    status.textContent = saved ? "Export saved." : "Save cancelled.";
  } catch (error) {
    status.textContent = "Export failed. " + String(error);
  } finally {
    delete status.dataset.busy;
    controls.forEach((button) => (button.disabled = false));
  }
}

export { showModelExportDialog, writeExport };
