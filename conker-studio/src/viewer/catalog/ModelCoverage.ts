import { menuChoices, openViewerDialog } from "../dialogs/ViewerDialog.ts";
import { reviewState } from "../reviews/reviewState.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { formatNumber, pressedAttribute } from "../ui/viewerControls.ts";
import { inCoverage, matchingModelIds, modelCoverage } from "./modelSearch.ts";

const categories = [
  ["all", "All coverage"],
  ["missing", "Missing any HD"],
  ["complete", "Complete HD"],
  ["partial", "Partial HD"],
  ["original", "Original only"],
  ["none", "No textures"],
];
function coverageControl(gallery: boolean) {
  const tag =
    categories.find((category) => category[0] === reviewState.coverage)?.[1] ||
    "All coverage";
  if (!gallery && reviewState.coverage === "all") return "";
  if (!gallery)
    return (
      `<button class="clearCoverage" data-do="coverage:all" aria-label="Remove coverage filter">` +
      tag +
      viewerIcon("close", 15) +
      "</button>"
    );
  return `<button class="coverageFilterButton soft" data-do="cover" ${pressedAttribute(reviewState.coverage !== "all")} aria-label="Filter HD coverage, ${tag}">${viewerIcon("image", 16)}<span>${reviewState.coverage === "all" ? "HD coverage" : tag}</span>${viewerIcon("down", 15)}</button>`;
}
function coverageTag(id: string) {
  const item = modelCatalog.items[id],
    state = modelCoverage(item),
    text =
      state === "none"
        ? "No textures"
        : state === "original"
          ? "Original only"
          : item.hd + " / " + item.linked + " HD";
  return `<span class="coverageTag ${state}" title="${item.hd} of ${item.linked} textured parts in HD">${text}</span>`;
}
function showCoverageDialog() {
  const ids = matchingModelIds(true);
  openViewerDialog(
    "HD coverage",
    `<p class="supportingText">Count textured parts with an HD image in the current results.</p>${menuChoices(
      "coverage",
      categories.map(([coverage, label]) => [
        coverage,
        label,
        formatNumber(
          ids.filter((id) => inCoverage(modelCatalog.items[id], coverage))
            .length,
        ) + " models",
      ]),
      reviewState.coverage,
    )}`,
    "coverDialog",
  );
}

export { coverageControl, coverageTag, showCoverageDialog };
