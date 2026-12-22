import { pageSize } from "../catalog/ModelLibrary.ts";
import { modelLabel, modelName } from "../catalog/modelLabels.ts";
import {
  displayMotion,
  motionFiltersForModel,
  motionQuery,
  motionStatus,
} from "../playback/motionSearch.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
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
import { sharedCount } from "./SharedMotionDialog.ts";
import { animationInspection } from "./animationInspection.ts";
import {
  clipSearchText,
  parseClipSource,
  searchShared,
  sharedLibrary,
  sharedMotionIndex,
  sharedSearchRows,
} from "./sharedMotionIndex.ts";

function animationSearchField(
  id: string,
  value: string,
  label: string,
  placeholder: string,
) {
  return `<div class="search">${viewerIcon("search", 16)}<input type="search" autocorrect="off" autocapitalize="off" id="${id}" autocomplete="off" spellcheck="false"
    aria-label="${label}" placeholder="${placeholder}" value="${escapeHtml(value)}">
    ${viewerButton("animClear:" + id, "close", "Clear search", "", value ? "" : "hidden")}</div>`;
}

function animationBrowser() {
  const { scope, queries } = animationInspection;
  return `<header><div class="line"><h2>Clips <span class="count" id="animCount"></span></h2>
    ${viewerButton("choose", "gallery", "Choose a model", "soft", "", "Models")}</div>
    ${segmentedOptions("Clip library", "clipScope", scope, [
      ["local", "This model"],
      ["shared", "Shared", "link"],
    ])}
    ${animationSearchField("findMotion", queries[scope], scope === "local" ? "Search this model’s clips" : "Search shared clips across characters", scope === "local" ? "Name, clip or pair" : "Character, clip or pair")}</header>
    <div class="animationClipList" role="group" aria-label="Matching clips"></div>
    <div class="animationPagination"></div><div class="activeSharing"></div>`;
}

function animationResult(
  { n = 0, group, route }: (typeof animationInspection.hits)[number],
  index: number,
) {
  const m = route?.m ?? viewerModel();
  n = route?.n ?? n;
  const key = m.clips[n],
    src = parseClipSource(key);
  const name = displayMotion(m, n),
    status = motionStatus(m, n);
  const on = group
    ? group.file === viewerModel().rec.clips[viewerState.clip?.n ?? -1]
    : n === viewerState.clip?.n;
  const detail = src
    ? [src.logical && "Clip " + src.logical, "Pair " + src.pair]
        .filter(Boolean)
        .join(" · ")
    : key;
  const meta = group
    ? modelName(m.id)
    : src && !status
      ? "Archive " + src.archive + " · Pair " + src.pair
      : detail;
  const command = group ? "sharedMotion:" + index : "anim:" + n;
  const tooltip = [
    name,
    status,
    modelLabel(m.id),
    src && "Archive " + src.archive,
    detail,
    group && sharedCount(group),
    motionFiltersForModel(m).info[n]?.evidence,
  ]
    .filter(Boolean)
    .join(" · ");
  return `<button class="animationResult" data-do="${command}" ${pressedAttribute(on)} ${accessibleLabel(tooltip)}>
    <span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(meta)}</small>${group ? "<small>" + escapeHtml(detail) + "</small>" : ""}</span>
    ${group ? '<span class="linksCount">' + viewerIcon("link", 14) + group.playable + viewerIcon("right", 14) + "</span>" : on ? viewerIcon("play", 15) : ""}
    </button>`;
}

// Clip selection repaints the entire desk. Restore each rail independently
// after its rows exist, including the asynchronous shared-clip results.
function captureAnimationScroll(desk: HTMLElement) {
  function capture(selector: string) {
    const list = $(selector, desk);
    if (list)
      return {
        key: list.dataset.listKey,
        top: list.scrollTop,
        selected: list.querySelector<HTMLElement>('[aria-pressed="true"]')
          ?.dataset.do,
      };
  }
  return {
    clips: capture(".animationClipList"),
    joints: capture(".jointList"),
  };
}
function restoreRail(
  root: HTMLElement,
  key: string,
  previous: ReturnType<typeof captureAnimationScroll>["clips"],
  reveal: boolean,
) {
  root.dataset.listKey = key;
  const same = previous?.key === key;
  root.scrollTop = same ? previous.top : 0;
  const active = $('[aria-pressed="true"]', root);
  if (reveal && (!same || previous.selected !== active?.dataset.do))
    active?.scrollIntoView({ block: "nearest" });
}

function listMotions(
  reveal = false,
  previous?: ReturnType<typeof captureAnimationScroll>["clips"],
) {
  const a = animationInspection,
    root = $(".animationClipList");
  if (!root) return;
  const shared = a.scope === "shared",
    query = a.queries[a.scope];
  if (shared && !a.sharedRows) return;
  if (shared) a.hits = searchShared(a.sharedRows!, query);
  else {
    const matches = motionQuery(query);
    a.hits = viewerModel().clips.flatMap((key, n) =>
      !query || matches(key, clipSearchText(viewerModel(), n)) ? [{ n }] : [],
    );
  }
  const file = viewerModel().rec.clips[viewerState.clip?.n ?? -1];
  const index = a.hits.findIndex((hit) =>
    shared ? hit.group!.file === file : hit.n === viewerState.clip?.n,
  );
  if (reveal && index >= 0) a.offset = Math.floor(index / pageSize) * pageSize;
  if (a.offset >= a.hits.length) a.offset = 0;
  const end = Math.min(a.offset + pageSize, a.hits.length);
  $("#animCount").textContent = formatNumber(a.hits.length);
  root.innerHTML =
    a.hits
      .slice(a.offset, end)
      .map((hit, i) => animationResult(hit, a.offset + i))
      .join("") ||
    `<div class="animationEmptyState">${escapeHtml(query ? "No matching clips" : "No clips for this model")}
    ${
      query
        ? viewerButton(
            "animClear:findMotion",
            "",
            "Clear clip search",
            "link",
            "",
            "Clear search",
          )
        : viewerButton(
            "clipScope:shared",
            "link",
            "Search shared clips",
            "link",
            "",
            "Shared clips",
          )
    }</div>`;

  const active = $('[aria-pressed="true"]', root);
  for (const el of $$(".animationResult", root))
    el.tabIndex = el === (active || root.firstElementChild) ? 0 : -1;

  $(".animationPagination").innerHTML =
    a.hits.length <= pageSize
      ? ""
      : viewerButton(
          "motionPage:-1",
          "left",
          "Previous clips",
          "soft",
          a.offset ? "" : "disabled",
        ) +
        `<span>${formatNumber(a.offset + 1)}–${formatNumber(end)} of ${formatNumber(a.hits.length)}</span>` +
        viewerButton(
          "motionPage:1",
          "right",
          "Next clips",
          "soft",
          end === a.hits.length ? "disabled" : "",
        );
  restoreRail(
    root,
    JSON.stringify([shared ? null : viewerState.id, a.scope, query, a.offset]),
    previous,
    reveal,
  );
}

async function mountClips(
  previous?: ReturnType<typeof captureAnimationScroll>["clips"],
) {
  const a = animationInspection,
    root = $(".animationClipList"),
    lib = modelCatalog;
  if (!root) return;
  const file = viewerModel().rec.clips[viewerState.clip?.n ?? -1];
  const shared = a.scope === "shared";
  a.sharedRows = null;
  if (!shared) listMotions(true, previous);
  const footer = $(".activeSharing");
  if (shared || sharedLibrary(lib).files.has(file)) {
    if (shared)
      root.innerHTML =
        '<div class="animationEmptyState" role="status">Finding shared clips…</div>';
    try {
      const groups = await sharedMotionIndex(lib);
      if (!root.isConnected || modelCatalog !== lib) return;
      if (shared) {
        const cache = sharedLibrary(lib);
        a.sharedRows = cache.rows ??= sharedSearchRows(groups);
        listMotions(true, previous);
      }
      const current = groups.get(file);
      if (current) {
        footer.innerHTML = viewerButton(
          "clipTargets",
          "link",
          "Show " + sharedCount(current) + " for the current clip",
          "soft",
          "",
          "Plays on " + sharedCount(current),
        );
        return;
      }
    } catch {
      if (!root.isConnected || modelCatalog !== lib) return;
      const retry = viewerButton(
        "reloadShared",
        "reset",
        "Retry shared clips",
        "link",
        "",
        "Retry",
      );
      (shared ? root : footer).innerHTML =
        '<div class="animationEmptyState">Could not read shared clips.' +
        retry +
        "</div>";
      return;
    }
  }
  footer.innerHTML = viewerState.clip ? "Only on this model" : "";
}

export {
  animationBrowser,
  captureAnimationScroll,
  mountClips,
  listMotions,
  animationSearchField,
  restoreRail,
};
