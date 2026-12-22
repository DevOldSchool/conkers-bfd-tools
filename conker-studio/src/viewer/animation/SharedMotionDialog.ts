import { modelLabel, modelName, modelTooltip } from "../catalog/modelLabels.ts";
import { selectModel } from "../catalog/modelSelection.ts";
import {
  closeViewerDialog,
  openViewerDialog,
  viewerDialog,
} from "../dialogs/ViewerDialog.ts";
import {
  pausePlayback,
  selectAnimationClip,
} from "../playback/clipPlayback.ts";
import {
  displayMotion,
  motionFiltersForModel,
  motionStatus,
} from "../playback/motionSearch.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import {
  $,
  $$,
  accessibleLabel,
  escapeHtml,
  formatNumber,
  padNumber,
  pressedAttribute,
} from "../ui/viewerControls.ts";
import type {
  MotionCharacter,
  MotionRoute,
  SharedMotion,
} from "../viewerTypes.ts";
import { sharedLibrary } from "./sharedMotionIndex.ts";

function sharedCount(group: SharedMotion) {
  const n = group.playable;
  return formatNumber(n) + (n === 1 ? " character" : " characters");
}

function routeChoices(
  { id, routes, preview, table }: MotionCharacter,
  match?: MotionRoute,
) {
  const source =
    table != null
      ? "Bank 0F · Table " + padNumber(table, 4)
      : preview
        ? "Preview only"
        : id === "01-" + routes[0].archive + "-00"
          ? "Archive source"
          : "Shared archive";
  return `<h3>${escapeHtml(modelName(id))}</h3><small>${escapeHtml(id)} · ${source}</small>
    ${preview ? "<p>The rig can preview this archive. No route table was found for this model.</p>" : ""}
    ${routes
      .map(({ m, n, logical, preview: only, key }) => {
        const selected = id === viewerState.id && viewerState.clip?.n === n;
        const found = match?.m.id === id && match.key === key;
        const name = displayMotion(m, n);
        const number = only
          ? "Preview"
          : logical
            ? "Clip " + logical
            : "Direct";
        const info = motionFiltersForModel(m).info[n];
        return `<button data-do="route:${id}/${n}" ${pressedAttribute(selected)}
        ${accessibleLabel([modelLabel(id), number, name, motionStatus(m, n), info?.evidence].filter(Boolean).join(" · "))}
        class="routeChoice${found ? " matchedRoute" : ""}">
        <span>${number}${name === number ? "" : "<strong>" + escapeHtml(name) + "</strong>"}</span>
        ${selected ? viewerIcon("check", 16) : viewerIcon("arrow", 16)}</button>`;
      })
      .join("")}`;
}

function showCharacters(group: SharedMotion, match?: MotionRoute) {
  pausePlayback();
  const previews = group.characters.length - group.playable;
  openViewerDialog(
    "Shared clip",
    `<div class="routeTitle"><strong>Archive ${group.archive} · Pair ${group.pair}</strong>
    <span>${sharedCount(group)}${previews ? " + " + previews + (previews === 1 ? " preview" : " previews") : ""}</span></div>
    <p>Choose a character, then a clip ID. Names apply to that selection. Gameplay use may differ.</p>
    <div class="routePicker">
      <div class="chooseCharacter">
        <label class="search">${viewerIcon("search", 16)}<input type="search" autocorrect="off" autocapitalize="off" aria-label="Filter characters" placeholder="Character or model ID" autocomplete="off"></label>
        <div class="routeList" role="group" aria-label="Characters"></div>
      </div>
      <section class="routeDetails" aria-label="Available clips"></section>
    </div>`,
    "routeDialog",
  );
  const search = $(".routePicker input", viewerDialog),
    list = $(".routeList", viewerDialog),
    choices = $(".routeDetails", viewerDialog);
  let active = match?.m.id || viewerState.id;
  function choose(id: string) {
    active = id;
    for (const el of list.children as HTMLCollectionOf<HTMLElement>) {
      el.setAttribute("aria-pressed", String(el.dataset.character === id));
      el.tabIndex = el.dataset.character === id ? 0 : -1;
    }
    const target = group.characters.find((c) => c.id === id);
    choices.innerHTML = target ? routeChoices(target, match) : "";
    choices.scrollTop = 0;
    if (target)
      $(".matchedRoute", choices)?.scrollIntoView({ block: "nearest" });
  }
  function filter() {
    const query = search.value.trim().toLowerCase();
    const hits = group.characters.filter((c) =>
      modelLabel(c.id).toLowerCase().includes(query),
    );
    list.innerHTML = hits
      .map(
        ({ id, preview, routes }) =>
          `<button data-character="${id}" title="${escapeHtml(modelTooltip(id))}">
        <span><strong>${escapeHtml(modelName(id))}</strong><small>${escapeHtml(id)} · ${preview ? "Preview only" : routes.length === 1 ? "1 clip" : formatNumber(routes.length) + " clips"}</small></span>
        ${viewerIcon("right", 15)}</button>`,
      )
      .join("");
    if (hits.length) {
      choose(hits.some((c) => c.id === active) ? active : hits[0].id);
      $('[aria-pressed="true"]', list).scrollIntoView({ block: "nearest" });
    } else {
      list.textContent = "No matching characters";
      choices.innerHTML = "";
    }
  }
  search.addEventListener("input", filter);
  list.addEventListener("click", (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-character]",
    );
    if (button) choose(button.dataset.character!);
  });
  $(".chooseCharacter", viewerDialog).addEventListener("keydown", (e) => {
    if (!["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
    const buttons = $$("button", list);
    if (!buttons.length) return;
    e.preventDefault();
    if (e.key === "Enter") {
      ($(".matchedRoute", choices) || $("button", choices)).focus();
      return;
    }
    const index =
      buttons.indexOf(e.target as HTMLButtonElement) +
      (e.key === "ArrowDown" ? 1 : -1);
    if (index < 0) return search.focus();
    const next = buttons[Math.min(index, buttons.length - 1)];
    choose(next.dataset.character!);
    next.focus();
  });
  filter();
}

function openRoute(value: string) {
  const [id, index] = value.split("/"),
    n = Number(index);
  const file = modelCatalog.items[id]?.clips[n];
  const group = sharedLibrary(modelCatalog).groups?.get(file);
  const route = group?.characters
    .find((c) => c.id === id)
    ?.routes.find((r) => r.n === n);
  if (!route) return;
  closeViewerDialog();
  if (id === viewerState.id) {
    if (viewerState.clip?.n !== n) selectAnimationClip(n);
    return;
  }
  selectModel(id, false, { file, key: route.key });
}

export { sharedCount, showCharacters, openRoute };
