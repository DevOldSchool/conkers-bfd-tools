import {
  defaultClipName,
  formattedModelId,
  modelNameSource,
} from "../catalog/modelLabels.ts";
import {
  closeViewerDialog,
  openViewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { pausePlayback } from "../playback/clipPlayback.ts";
import { motionFiltersForModel, motionHint } from "../playback/motionSearch.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import { $, escapeHtml, viewerButton } from "../ui/viewerControls.ts";
import {
  clipReviewKey,
  reviewState,
  validateReviewNote,
} from "./reviewState.ts";
import {
  refreshLocalReviews,
  reviewStorageHint,
  updateLocalReviews,
} from "./reviewStorage.ts";

function proofCount() {
  return [...reviewState.labels.values()].filter(
    (label) => label.confirmed && label.name,
  ).length;
}

function showLabelDialog(kind: string) {
  pausePlayback();
  const model = viewerModel(),
    clipIndex = kind === "clip" ? viewerState.clip?.n : -1;
  if (clipIndex == null) return;
  refreshLocalReviews();
  const key = clipReviewKey(model, clipIndex),
    isClip = clipIndex >= 0;
  const info = isClip
    ? motionFiltersForModel(model).info[clipIndex]
    : undefined;
  const evidence = isClip
    ? info && info.detail + " · " + info.evidence
    : model.rec.nameHint
      ? "Unverified description · " + model.rec.nameHint
      : modelNameSource(model.id);
  const name = isClip
    ? info?.name || defaultClipName(model, clipIndex)
    : model.rec.name === "Unnamed"
      ? ""
      : model.rec.name;
  const label = reviewState.labels.get(key) || {
    name,
    tags: "",
    description: "",
    confirmed: false,
  };
  const hint = isClip ? motionHint(model, clipIndex) : "";
  const count = proofCount();
  openViewerDialog(
    isClip ? "Animation details" : "Model details",
    `
 <section class="assetRef"><span class="refIcon">${viewerIcon(isClip ? "film" : "cube", 22)}</span>
 <div><strong>${escapeHtml(info ? info.name + " · " + info.confidence : name || model.id)}</strong>${isClip || name ? "<small>" + escapeHtml(isClip ? model.clips[clipIndex] : formattedModelId(model.id)) + "</small>" : ""}
 ${evidence ? `<span class="motionEvidence">${escapeHtml(evidence)}</span>` : ""}</div></section>
 <form class="reviewFields" id="reviewLabel" data-kind="${kind}">
 <label>Name<input class="field" id="editName" maxlength="90" value="${escapeHtml(label.name)}" placeholder="${escapeHtml(hint || "Add a descriptive name")}" autocomplete="off"></label>
 ${hint && !reviewState.labels.has(key) ? `<div class="suggestion">Pose description ${viewerButton("useHint", "", hint, "link", "", hint)}</div>` : ""}
 <label>Tags <small>Separate with commas</small><input class="field" id="editTags" maxlength="170" value="${escapeHtml(label.tags)}" placeholder="${isClip ? "Gesture, dialogue" : "Character, Spooky"}"></label>
 <label>Description<textarea class="field" id="editDesc" rows="3" maxlength="650" placeholder="Where did you see it? What helped identify it?">${escapeHtml(label.description)}</textarea></label>
 <label class="checkField"><input id="confirmed" type="checkbox" ${label.confirmed ? "checked" : ""}><span>Confirmed for review<small>${isClip ? "Use this name in GLB exports and the proposal file." : "Only confirmed entries appear in the proposal file."}</small></span></label>
 <div class="formActions">${reviewState.labels.has(key) ? viewerButton("forgetLabel", "", "Clear local details", "link", "", "Clear local edits") : ""}
 ${viewerButton("close", "", "Cancel", "soft", "", "Cancel")}<button type="submit" class="primary labeled">Save details</button></div>
 </form>
 <div class="reviewFooter"><small>${reviewStorageHint()}</small>${viewerButton("proposals", "export", "Review name proposals", "link", "", "Proposals (" + count + ")")}</div>`,
    "editDialog",
  );
}
function saveLabel() {
  const key = clipReviewKey(
    viewerModel(),
    $("#reviewLabel").dataset.kind === "clip" ? viewerClip().n : -1,
  );
  const name = $("#editName").value.trim();
  if ($("#confirmed").checked && !name) {
    $("#editName").setCustomValidity("Give the confirmed entry a name.");
    $("#editName").reportValidity();
    return;
  }
  const row = validateReviewNote({
    name,
    tags: $("#editTags").value,
    description: $("#editDesc").value,
    confirmed: $("#confirmed").checked,
  });
  updateLocalReviews(() => {
    if (row) {
      reviewState.labels.set(key, row);
    } else {
      reviewState.labels.delete(key);
    }
  });
  closeViewerDialog();
  renderViewerLayout();
  showNotice(
    reviewState.disk
      ? "Details saved locally."
      : "Details saved for this session.",
  );
}
function proposals() {
  const rows = [];
  for (const [key, label] of reviewState.labels) {
    if (!label.confirmed || !label.name) continue;
    const [id, clip] = key.split("/"),
      [bank, entry, segment] = id.split("-");
    rows.push({
      type: clip ? "animation" : "model",
      bank,
      entry,
      segment,
      ...(clip ? { clip } : {}),
      name: label.name,
      tags: label.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      description: label.description,
    });
  }
  return rows;
}
function showReviewDialog() {
  const rows = proposals();
  openViewerDialog(
    "Name proposals",
    `<p>Review confirmed names, IDs, tags and descriptions before exporting. This JSON is a proposal for the decomp team. Source files stay unchanged.</p>
 <div class="proposalList">${rows.length ? rows.map((row) => `<div><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml([row.bank, row.entry, row.segment].join(" / ") + (row.clip ? " · " + row.clip : ""))}</small>${row.tags.length ? "<span>" + escapeHtml(row.tags.join(", ")) + "</span>" : ""}${row.description ? "<p>" + escapeHtml(row.description) + "</p>" : ""}</div>`).join("") : "<p>There are no confirmed names yet. Mark an entry as confirmed and save its details first.</p>"}</div>
 <div class="formActions">${viewerButton("close", "", "Close", "soft", "", "Close") + viewerButton("downloadReview", "export", "Export confirmed names as JSON", "primary", rows.length ? "" : "disabled", "Export " + rows.length + " as JSON")}</div>`,
    "editDialog",
  );
}
function downloadReview() {
  const rows = proposals();
  if (!rows.length) return;
  const data = JSON.stringify(
    { format: "name-review", version: 1, proposals: rows },
    null,
    2,
  );
  window.nativeViewer.save(data).catch((error) => showNotice(String(error)));
}

export { showLabelDialog, showReviewDialog, downloadReview, saveLabel };
