import { defaultClipName } from "../catalog/modelLabels.ts";
import {
  closeViewerDialog,
  openViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import { clamp } from "../rendering/cameraProjection.ts";
import { clipReviewKey, reviewState } from "../reviews/reviewState.ts";
import { updateLocalReviews } from "../reviews/reviewStorage.ts";
import { renderViewerLayout } from "../shell/ViewerLayout.ts";
import { executeViewerCommand } from "../shell/viewerCommands.ts";
import { viewerClip, viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce } from "../ui/ViewerNotice.ts";
import {
  $,
  $$,
  accessibleLabel,
  escapeHtml,
  formatNumber,
  padNumber,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import type { ModelRoutes } from "../viewerTypes.ts";
import {
  showPlaybackLoopDialog,
  updateLoopPreview,
} from "./PlaybackLoopDialog.ts";
import { selectAnimationClip } from "./clipPlayback.ts";
import { markLoopBoundary, setPlaybackRange } from "./frameNavigation.ts";
import {
  clipName,
  matchingMotionIndices,
  motionFiltersForModel,
  motionHint,
  motionStatus,
} from "./motionSearch.ts";
import {
  playMotionThumbnail,
  clearMotionThumbnails,
  stopThumbnailPlayback,
  observeMotionThumbnails,
} from "./motionThumbnails.ts";

function motionTools(m: ModelRoutes) {
  const { aliases, category, unique, info } = motionFiltersForModel(m);
  const categories = [
    "All",
    "Named",
    ...new Set(
      info.filter((row) => row !== undefined).map((row) => row.detail),
    ),
    ...new Set(
      info.filter((row) => row !== undefined).map((row) => row.confidence),
    ),
    ...new Set(info.filter((row) => row !== undefined).map((row) => row.group)),
  ];
  const choices = info.some(Boolean)
    ? '<select id="motionCategory" aria-label="Animation category">' +
      categories
        .map(
          (group) =>
            "<option " +
            (category === group ? "selected" : "") +
            ">" +
            group +
            "</option>",
        )
        .join("") +
      "</select>"
    : "";
  const toggle = aliases.some((group) => group.length > 1)
    ? '<label class="uniqueClips" title="Show one matching clip per archive pair"><input id="uniqueClips" type="checkbox" ' +
      (unique ? "checked" : "") +
      ">Unique</label>"
    : "";
  return choices + toggle;
}

const compactFilmstrip = matchMedia("(max-width: 750px), (max-height: 680px)");
function isFilmstripOpen() {
  return (
    reviewState.drawer &&
    !compactFilmstrip.matches &&
    !viewerState.focus &&
    viewerState.page !== "gallery" &&
    viewerState.page !== "animation" &&
    viewerModel().rec.clips.length
  );
}
function motionFilmstrip(modal = false) {
  return `<section class="filmstrip" aria-label="Animation browser">
 <div class="filmBar">
 ${modal ? "" : '<h2>Animations <span id="filmN" class="count"></span></h2>'}
 <div class="search">${viewerIcon("search", 16)}<input id="clipSearch" type="search" autocorrect="off" autocapitalize="off" placeholder="Name, clip or pair" value="${escapeHtml(reviewState.search)}" aria-label="Find animations by name, clip, pair or tag" autocomplete="off">
 ${viewerButton("clearClips", "close", "Clear clip search", "", "" + (reviewState.search ? "" : "hidden"))}</div>
 ${motionTools(viewerModel())}
 ${viewerButton("clipStars", "star", "Show starred animations", "star soft", pressedAttribute(reviewState.onlyStars), "Starred")}
 ${viewerButton("bind", "", "Show the bind pose", "soft", pressedAttribute(!viewerState.clip), "Bind pose")}
 ${modal ? (viewerState.clip ? viewerButton("details:clip", "pen", "Edit animation details", "modalEdit") : "") : viewerButton("clips", "close", "Close animation browser")}
 </div>
 <div class="filmCards" role="region" aria-label="Animation results" tabindex="-1"></div>
 </section>`;
}
// A qualified number addresses one ID, even when an unrelated pair
// has that number. Bare numbers still match either field or a note.

function clipCard(m: ModelRoutes, n: number) {
  const key = clipReviewKey(m, n),
    on = viewerState.clip?.n === n,
    fav = reviewState.fav.has(key),
    name = clipName(m, n),
    id = defaultClipName(m, n);
  const pair =
      "Pair " + (m.clips[n]?.match(/pair_(\d+)/)?.[1] || padNumber(n, 4)),
    hint = motionHint(m, n);
  const renamed = id !== name;
  const status = motionStatus(m, n);
  const aliases = motionFiltersForModel(m).aliases[n];
  const info = motionFiltersForModel(m).info[n];
  const related =
    aliases.length > 1
      ? "Same motion: " + aliases.map((i) => defaultClipName(m, i)).join(", ")
      : "";
  const caption = status
    ? status + " · " + id.replace("Clip ", "")
    : renamed
      ? id
      : hint || pair;
  return `<div class="filmCard ${on ? "now" : ""} ${fav ? "isFavorite" : ""}" data-clip="${n}">
 <button class="filmPick" data-do="anim:${n}" ${pressedAttribute(on)} ${accessibleLabel([name, status, renamed ? id : "", pair, info?.detail, info?.evidence, related, hint ? "Pose hint · " + hint : ""].filter(Boolean).join(" · "))}>
 <span class="filmThumb" data-tile="${n}"><span class="length"></span>${on ? '<span class="filmCheck">' + viewerIcon("check", 13) + "</span>" : ""}</span>
 <span class="filmText"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(caption)}</small></span></button>
 ${viewerButton("clipStar:" + n, "star", (fav ? "Unstar " : "Star ") + name, "star", pressedAttribute(fav))}
 </div>`;
}
function mountMotionFilmstrip(scroll = reviewState.scroll) {
  clearMotionThumbnails();
  const root = $(".filmCards");
  if (!root) return;
  const m = viewerModel(),
    hits = matchingMotionIndices(m);
  root.dataset.model = m.id;
  if ($("#filmN")) $("#filmN").textContent = formatNumber(hits.length);
  if (viewerDialog.open && viewerDialog.classList.contains("motionDialog"))
    $("#dialogTitle").textContent = "Animations · " + formatNumber(hits.length);
  root.innerHTML = hits.length
    ? hits.map((n) => clipCard(m, n)).join("")
    : `<div class="empty">${viewerIcon(reviewState.onlyStars ? "star" : "search", 24)}<strong>${reviewState.onlyStars ? "No starred clips here" : "No matching animations"}</strong>${viewerButton("showClips", "", "Show all clips", "soft", "", "Show all clips")}</div>`;
  root.scrollTop = scroll;
  const active = $(".filmCard.now", root) || $(".filmCard", root);
  for (const b of $$("button", root))
    if (b.closest(".filmCard"))
      b.tabIndex = b.closest(".filmCard") === active ? 0 : -1;
  if (!scroll && active) active.scrollIntoView({ block: "nearest" });
  observeMotionThumbnails(root);
  announce(hits.length + " matching animations");
}
function toggleMotionFilmstrip() {
  if (!viewerModel().rec.clips.length) return;
  if (
    compactFilmstrip.matches ||
    viewerState.focus ||
    viewerState.page === "animation"
  ) {
    if (viewerState.page !== "animation") reviewState.drawer = false;
    openViewerDialog("Animations", motionFilmstrip(true), "motionDialog");
    mountMotionFilmstrip();
  } else {
    reviewState.drawer = !reviewState.drawer;
    renderViewerLayout();
    if (!reviewState.drawer)
      $("[data-do=clips]")?.focus({ preventScroll: true });
  }
}

function handleMotionAction(a: string, n: number) {
  switch (a) {
    case "clips":
      toggleMotionFilmstrip();
      break;
    case "clipStars":
      reviewState.onlyStars = !reviewState.onlyStars;
      $("[data-do=clipStars]").setAttribute(
        "aria-pressed",
        String(reviewState.onlyStars),
      );
      mountMotionFilmstrip(0);
      break;
    case "clearClips":
    case "showClips":
      if (a === "showClips") {
        const filters = motionFiltersForModel(viewerModel());
        filters.category = "All";
        filters.unique = false;
        if ($("#motionCategory")) $("#motionCategory").value = "All";
        if ($("#uniqueClips")) $("#uniqueClips").checked = false;
        reviewState.onlyStars = false;
        $("[data-do=clipStars]").setAttribute("aria-pressed", String(false));
      }
      reviewState.search = $("#clipSearch").value = "";
      $("[data-do=clearClips]").hidden = true;
      mountMotionFilmstrip(0);
      $("#clipSearch").focus();
      break;
    case "clipStar": {
      const key = clipReviewKey(viewerModel(), n),
        y = $(".filmCards").scrollTop;
      const yes = !reviewState.fav.has(key);
      updateLocalReviews(() => {
        if (yes) {
          reviewState.fav.add(key);
        } else {
          reviewState.fav.delete(key);
        }
      });
      const el = $('[data-do="clipStar:' + n + '"]');
      if (reviewState.onlyStars && !yes) {
        mountMotionFilmstrip(y);
        ($(".filmPick") || $("[data-do=showClips]"))?.focus();
      } else {
        el.setAttribute("aria-pressed", String(yes));
        el.setAttribute(
          "aria-label",
          (el.title = (yes ? "Unstar " : "Star ") + clipName(viewerModel(), n)),
        );
        el.closest(".filmCard")!.classList.toggle("isFavorite", yes);
      }
      announce(clipName(viewerModel(), n) + (yes ? " starred" : " unstarred"));
      break;
    }
    case "bind":
    case "anim": {
      const modal = viewerDialog.open,
        choice = a === "bind" ? -1 : n;
      if (modal) closeViewerDialog();
      if (choice === (viewerState.clip?.n ?? -1)) {
        if (!modal && choice >= 0) executeViewerCommand("play");
        return true;
      }
      selectAnimationClip(choice).then((ok) => {
        if (ok && !modal)
          $('[data-do="anim:' + choice + '"]')?.focus({ preventScroll: true });
      });
      break;
    }
    case "range":
      showPlaybackLoopDialog();
      break;
    case "fromFrame":
      ($("#mark" + n) as HTMLInputElement).value = String(
        viewerState.frame + 1,
      );
      $("#mark1").setCustomValidity("");
      updateLoopPreview();
      break;
    case "allFrames":
      setPlaybackRange(0, viewerClip().frames - 1);
      break;
    default:
      return false;
  }
  return true;
}
function handleFilmstripKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
  const t = e.target as HTMLInputElement,
    k = e.key.toLowerCase();
  if (t.matches("#motionCategory")) return false;
  if (t.closest(".filmstrip")) {
    if (k === "escape" && !viewerDialog.open) {
      e.preventDefault();
      if (reviewState.search) executeViewerCommand("clearClips");
      else executeViewerCommand("clips");
      return true;
    }
    const tiles = $$(".filmPick");
    if (t.id === "clipSearch" && ["arrowdown", "enter"].includes(k)) {
      e.preventDefault();
      if (k === "arrowdown") tiles[0]?.focus();
      else tiles[0]?.click();
      return true;
    }
    if (
      t.matches(".filmPick,.filmCard .star") &&
      [
        "arrowleft",
        "arrowright",
        "arrowup",
        "arrowdown",
        "home",
        "end",
      ].includes(k)
    ) {
      e.preventDefault();
      const i = tiles.indexOf($(".filmPick", t.closest(".filmCard")!)),
        cols = getComputedStyle($(".filmCards")).gridTemplateColumns.split(
          " ",
        ).length;
      const next = {
        arrowleft: i - 1,
        arrowright: i + 1,
        arrowup: i - cols,
        arrowdown: i + cols,
        home: 0,
        end: tiles.length - 1,
      }[k];
      if (next! < 0 && k === "arrowup") $("#clipSearch").focus();
      else tiles[clamp(next!, 0, tiles.length - 1)]?.focus();
      return true;
    }
  }
  if (
    !viewerDialog.open &&
    t.matches(".scene canvas,body") &&
    viewerState.page !== "gallery" &&
    viewerState.clip &&
    (k === "[" || k === "]")
  ) {
    e.preventDefault();
    markLoopBoundary(k === "[");
    $(".scene canvas")?.focus();
    return true;
  }
  return false;
}
function bindMotionEvents() {
  document.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement;
    if (target.id === "motionCategory")
      motionFiltersForModel(viewerModel()).category = target.value;
    else if (target.id === "uniqueClips")
      motionFiltersForModel(viewerModel()).unique = target.checked;
    else return;
    mountMotionFilmstrip(0);
  });
  document.addEventListener("input", (e) => {
    if ((e.target as HTMLElement).id === "clipSearch") {
      reviewState.search = (e.target as HTMLInputElement).value;
      $("[data-do=clearClips]").hidden = !reviewState.search;
      mountMotionFilmstrip(0);
    }
    if ((e.target as HTMLElement).matches("#mark0,#mark1")) {
      $("#mark1").setCustomValidity("");
      updateLoopPreview();
    }
  });
  document.addEventListener("pointerover", (e) => {
    const card = (e.target as HTMLElement).closest(".filmCard");
    if (
      e.pointerType === "mouse" &&
      card &&
      !card.contains(e.relatedTarget as Node | null)
    )
      playMotionThumbnail($(".filmThumb", card));
  });
  document.addEventListener("pointerout", (e) => {
    const card = (e.target as HTMLElement).closest(".filmCard");
    if (card && !card.contains(e.relatedTarget as Node | null))
      stopThumbnailPlayback();
  });
  document.addEventListener("focusin", (e) => {
    const card = (e.target as HTMLElement).closest(".filmCard");
    if (!card) return;
    for (const b of $$('.filmCard button[tabindex="0"]')) b.tabIndex = -1;
    for (const b of $$("button", card)) b.tabIndex = 0;
    if ((e.target as HTMLElement).matches(":focus-visible"))
      playMotionThumbnail($(".filmThumb", card));
  });
  document.addEventListener("focusout", (e) => {
    const card = (e.target as HTMLElement).closest(".filmCard");
    if (card && !card.contains(e.relatedTarget as Node | null))
      stopThumbnailPlayback();
  });
  compactFilmstrip.addEventListener("change", () => {
    if (reviewState.drawer) {
      reviewState.drawer = false;
      renderViewerLayout();
    }
  });
}

export {
  isFilmstripOpen,
  motionFilmstrip,
  compactFilmstrip,
  mountMotionFilmstrip,
  handleFilmstripKey,
  handleMotionAction,
  bindMotionEvents,
};
