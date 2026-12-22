import { fitCamera } from "../rendering/cameraProjection.ts";
import { computeMeshPose } from "../rendering/meshPose.ts";
import {
  loadAnimationClip,
  loadViewerModel,
} from "../rendering/modelLoader.ts";
import { drawSoftwareMesh } from "../rendering/softwareRenderer.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { panelLayout } from "../shell/ResizablePanels.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerRequests, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { announce } from "../ui/ViewerNotice.ts";
import {
  $,
  $$,
  accessibleLabel,
  escapeHtml,
  formatNumber,
  pressedAttribute,
  segmentedOptions,
  viewerButton,
} from "../ui/viewerControls.ts";
import { preset } from "../viewport/CameraControls.ts";
import { coverageControl, coverageTag } from "./ModelCoverage.ts";
import {
  formattedModelId,
  modelLabel,
  modelName,
  modelTitle,
  modelTooltip,
  modelVariant,
} from "./modelLabels.ts";
import { allModelIds, matchingModelIds } from "./modelSearch.ts";

function modelSearchBox() {
  return `<div class="search">${viewerIcon("search", 17)}<input id="query" type="search" autocorrect="off" autocapitalize="off" placeholder="Name, ID or hash" aria-label="Search by name, ID or texture hash" autocomplete="off" spellcheck="false" value="${escapeHtml(viewerState.query)}"><kbd ${viewerState.query ? "hidden" : ""}>/</kbd><button data-do="clear" class="iconButton" ${accessibleLabel("Clear search")} ${viewerState.query ? "" : "hidden"}>${viewerIcon("close", 16)}</button></div>`;
}
function modelFilters() {
  return segmentedOptions(
    "Filter models",
    "filter",
    viewerState.filter,
    [
      ["all", "All"],
      ["stars", "Starred", "star"],
      ["motion", "Animated"],
    ],
    "filterTabs",
  );
}
function modelLibrary(gallery = false) {
  const n = allModelIds().length;
  return `<section class="catalog ${gallery ? "browse" : ""}" aria-label="Model library">
  <div class="catalogHead">
   <div class="line"><h2>${gallery ? "Model gallery" : "Library"}<span class="count" id="count">${matchingModelIds().length}</span></h2>
   <div class="filterGroup">${coverageControl(gallery)}${viewerButton("banks", "filter", "Filter by bank", "bankFilterButton", pressedAttribute(viewerState.bank !== "all"), viewerState.bank === "all" ? (gallery ? "All banks" : "") : "Bank " + viewerState.bank)}</div>
   </div>
   ${modelSearchBox()}${modelFilters()}
  </div>
  <div class="results" role="region" aria-label="Search results" tabindex="-1"></div>
  <div class="catalogFoot">${viewerIcon("folder", 16)}<span>${escapeHtml(modelCatalog.source || "Local library")}</span><span>${formatNumber(n)} ${n === 1 ? "model" : "models"}</span></div>
 </section>`;
}
function modelResult(id: string, gallery: boolean) {
  const on = id === viewerState.id,
    fav = viewerState.stars.has(id);
  const sub = modelVariant(id);
  return `<div class="asset ${on ? "chosen" : ""} ${fav ? "isFavorite" : ""}" data-id="${id}">
 <button class="row" data-do="select:${id}" ${pressedAttribute(on)} aria-label="${escapeHtml(modelLabel(id))}" title="${escapeHtml(modelTooltip(id))}">
   <span class="thumb" data-thumb="${id}"></span>
   <span class="rowCopy"><strong>${escapeHtml(modelTitle(id))}</strong>
   ${sub ? '<span class="variant">' + escapeHtml(sub) + "</span>" : ""}
   ${modelName(id) === id ? "" : '<span class="code">' + formattedModelId(id) + "</span>"}${gallery ? coverageTag(id) : ""}</span>
   ${on && gallery ? '<span class="chosenMark">' + viewerIcon("check", 14) + "</span>" : ""}
 </button>
 ${viewerButton("star:" + id, "star", (fav ? "Unstar " : "Star ") + modelTitle(id), "star", pressedAttribute(fav))}</div>`;
}
let thumbnailObserver: IntersectionObserver;
const pageSize = 60;
let pageOffset = 0,
  listingKey = "";
const thumbnailCache = new Map<string, Promise<string>>();
async function renderModelThumbnail(el: HTMLElement) {
  const id = el.dataset.thumb,
    token = viewerRequests.thumbnail;
  if (!id || !el.isConnected) return;
  if (thumbnailCache.size >= 240 && !thumbnailCache.has(id))
    thumbnailCache.delete(thumbnailCache.keys().next().value!);
  if (!thumbnailCache.has(id))
    thumbnailCache.set(
      id,
      (async () => {
        const lib = modelCatalog,
          m = await loadViewerModel(id);
        if (lib !== modelCatalog) return "";
        const [yaw, pitch, n = 0, f = 4] = preset(id);
        const clip = m.rec.clips.length
          ? await loadAnimationClip(
              m,
              Math.min(n, m.rec.clips.length - 1),
            ).catch(() => null)
          : null;

        if (lib !== modelCatalog) return "";
        const g = computeMeshPose(
            m,
            clip,
            clip ? Math.min(f, clip.frames - 1) : 0,
          ),
          c = document.createElement("canvas");
        c.width = 350;
        c.height = 310;
        drawSoftwareMesh(c, g, fitCamera(g, { yaw, pitch }), {
          hd: false,
          margin: 0.92,
        });
        return c.toDataURL();
      })(),
    );
  try {
    const url = await thumbnailCache.get(id);
    if (el.isConnected && url && viewerRequests.thumbnail === token)
      el.innerHTML = `<img alt="" src="${url}" draggable="false">`;
  } catch {
    if (el.isConnected) el.innerHTML = viewerIcon("cube", 22);
  }
}
function renderModelResults(preserve = true) {
  const el = $(".catalog .results");
  if (!el) return;
  const gallery = el.closest(".browse") !== null;
  const y = preserve ? el.scrollTop : 0;
  const ids = matchingModelIds();
  $("#count").textContent = formatNumber(ids.length);
  const key = [
    viewerState.query,
    viewerState.filter,
    viewerState.bank,
    reviewState.coverage,
    viewerState.id,
  ].join("|");
  if (key !== listingKey) {
    listingKey = key;
    pageOffset =
      Math.floor(Math.max(0, ids.indexOf(viewerState.id)) / pageSize) *
      pageSize;
  }
  pageOffset = Math.min(
    pageOffset,
    Math.max(0, Math.ceil(ids.length / pageSize) - 1) * pageSize,
  );
  const end = Math.min(ids.length, pageOffset + pageSize);
  el.parentElement!.querySelector(".paging")?.remove();
  if (ids.length > pageSize)
    el.insertAdjacentHTML(
      "afterend",
      `<nav class="paging" aria-label="Model pages">
 ${viewerButton("page:-1", "", "Previous models", "soft", pageOffset ? "" : "disabled", "‹")}
 <span>${formatNumber(pageOffset + 1)}–${formatNumber(end)} of ${formatNumber(ids.length)}</span>
 ${viewerButton("page:1", "", "Next models", "soft", end === ids.length ? "disabled" : "", "›")}</nav>`,
    );
  el.innerHTML = ids.length
    ? ids
        .slice(pageOffset, end)
        .map((id) => modelResult(id, gallery))
        .join("")
    : `<div class="empty">${viewerIcon(viewerState.filter === "stars" ? "star" : "search", 26)}<strong>${viewerState.filter === "stars" && !viewerState.stars.size ? "No starred models" : "No matches"}</strong><p>${viewerState.filter === "stars" && !viewerState.stars.size ? "Use the star beside a model to save it here." : "Try a different name, bank or entry."}</p>${viewerButton("clearAll", "", "Show all models", "soft", "", "Show all models")}</div>`;
  el.scrollTop = y;
  updateModelTabStops(el);
  thumbnailObserver?.disconnect();
  thumbnailObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          thumbnailObserver.unobserve(e.target);
          renderModelThumbnail(e.target as HTMLElement);
        }
    },
    { root: el, rootMargin: "180px 0px" },
  );
  $$(".thumb", el).forEach((t) => thumbnailObserver.observe(t));
  announce(ids.length + " matching models");
}
function updateModelTabStops(el: HTMLElement) {
  const items = $$(".asset", el);
  const current = items.find((x) => x.classList.contains("chosen")) || items[0];
  for (const row of items)
    for (const b of row.children as HTMLCollectionOf<HTMLElement>)
      b.tabIndex = row === current ? 0 : -1;
}

function changeCatalogPage(delta: number) {
  pageOffset = Math.max(0, pageOffset + delta * pageSize);
  renderModelResults(false);
}
function redrawCatalog() {
  const el = $(".catalog"),
    active = (document.activeElement as HTMLElement | null)?.dataset.do;
  if (!el) return;
  el.outerHTML = modelLibrary(el.classList.contains("browse"));
  renderModelResults(false);
  if (panelLayout.axes.library && $("#desk .catalog"))
    $("#desk .catalog").id = "pane-library";
  if (active)
    $$(".catalog button")
      .find((b) => b.dataset.do === active)
      ?.focus({ preventScroll: true });
}

export {
  renderModelThumbnail,
  pageSize,
  modelLibrary,
  thumbnailCache,
  renderModelResults,
  changeCatalogPage,
  redrawCatalog,
};
