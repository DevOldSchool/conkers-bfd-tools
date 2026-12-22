import { reviewSearchText, reviewState } from "../reviews/reviewState.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerState } from "../state/viewerState.ts";
import type { ModelCatalogItem } from "../viewerTypes.ts";
import { modelName } from "./modelLabels.ts";

function modelCoverage(item: ModelCatalogItem) {
  return !item.linked
    ? "none"
    : !item.hd
      ? "original"
      : item.hd === item.linked
        ? "complete"
        : "partial";
}
function inCoverage(item: ModelCatalogItem, coverage: string) {
  return (
    coverage === "all" ||
    modelCoverage(item) === coverage ||
    (coverage === "missing" && item.linked > item.hd)
  );
}

function allModelIds() {
  return Object.keys(modelCatalog.items);
}
function matchingModelIds(ignoreCoverage = false) {
  const query = viewerState.query.trim().toLowerCase(),
    match = Array.isArray(modelCatalog.index?.[query])
      ? modelCatalog.index[query]
      : null;
  const ids = allModelIds();
  // An exact historical label identifies a specific record. Do not match
  // the "4" in "Firearm 4" against unrelated texture or entry numbers.
  const historical =
    query &&
    ids.some((id) => {
      const item = modelCatalog.items[id];
      return (
        item.formerName?.toLowerCase() === query ||
        item.nameHint?.toLowerCase() === query
      );
    });
  return ids.filter((id) => {
    const item = modelCatalog.items[id];
    if (!ignoreCoverage && !inCoverage(item, reviewState.coverage))
      return false;
    if (viewerState.filter === "stars" && !viewerState.stars.has(id))
      return false;
    if (viewerState.filter === "motion" && !item.total) return false;
    if (viewerState.bank !== "all" && !id.startsWith(viewerState.bank + "-"))
      return false;
    if (match) return match.includes(id);
    const textureQuery = query.match(/^(?:texture|tex)[:\s]+(\d+)$/);
    if (textureQuery) return item.tex?.includes(Number(textureQuery[1]));
    if (!query) return true;
    const [bankId, entryId, segmentId] = id.split("-");
    if (/^\d{1,2}\s*[\/:-]\s*\d{1,4}(?:\s*[\/:-]\s*\d{1,2})?$/.test(query)) {
      const [bank, entry, segment] = query.split(/\s*[\/:-]\s*/);
      return (
        +bank === +bankId &&
        +entry === +entryId &&
        (segment == null || +segment === +segmentId)
      );
    }
    const labels = [modelName(id), item.name, item.nameHint, item.formerName];
    if (historical) return labels.some((name) => name?.toLowerCase() === query);
    const tags = [
      id,
      ...labels,
      reviewSearchText(id),
      "bank " + bankId,
      "entry " + entryId,
      "segment " + segmentId,
      bankId + " " + entryId,
      bankId + " / " + entryId,
      ...(item.tex || []),
    ]
      .join(" ")
      .toLowerCase();
    return query.split(/\s+/).every((word) => tags.includes(word));
  });
}

export { modelCoverage, inCoverage, matchingModelIds, allModelIds };
