import { reviewSearchText, reviewState } from "../reviews/reviewState.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerState } from "../state/viewerState.ts";
import type { ModelCatalogItem } from "../viewerTypes.ts";
import { modelName } from "./modelLabels.ts";

function modelCoverage(r: ModelCatalogItem) {
  return !r.linked
    ? "none"
    : !r.hd
      ? "original"
      : r.hd === r.linked
        ? "complete"
        : "partial";
}
function inCoverage(r: ModelCatalogItem, k: string) {
  return (
    k === "all" ||
    modelCoverage(r) === k ||
    (k === "missing" && r.linked > r.hd)
  );
}

function allModelIds() {
  return Object.keys(modelCatalog.items);
}
function matchingModelIds(ignoreCoverage = false) {
  const q = viewerState.query.trim().toLowerCase(),
    match = Array.isArray(modelCatalog.index?.[q])
      ? modelCatalog.index[q]
      : null;
  const ids = allModelIds();
  // An exact historical label identifies a specific record. Do not match
  // the "4" in "Firearm 4" against unrelated texture or entry numbers.
  const historical =
    q &&
    ids.some((id) => {
      const rec = modelCatalog.items[id];
      return (
        rec.formerName?.toLowerCase() === q || rec.nameHint?.toLowerCase() === q
      );
    });
  return ids.filter((id) => {
    const rec = modelCatalog.items[id];
    if (!ignoreCoverage && !inCoverage(rec, reviewState.coverage)) return false;
    if (viewerState.filter === "stars" && !viewerState.stars.has(id))
      return false;
    if (viewerState.filter === "motion" && !rec.total) return false;
    if (viewerState.bank !== "all" && !id.startsWith(viewerState.bank + "-"))
      return false;
    if (match) return match.includes(id);
    const tex = q.match(/^(?:texture|tex)[:\s]+(\d+)$/);
    if (tex) return rec.tex?.includes(Number(tex[1]));
    if (!q) return true;
    const [b, e, s] = id.split("-");
    if (/^\d{1,2}\s*[\/:-]\s*\d{1,4}(?:\s*[\/:-]\s*\d{1,2})?$/.test(q)) {
      const [bank, en, sg] = q.split(/\s*[\/:-]\s*/);
      return +bank === +b && +en === +e && (sg == null || +sg === +s);
    }
    const labels = [modelName(id), rec.name, rec.nameHint, rec.formerName];
    if (historical) return labels.some((name) => name?.toLowerCase() === q);
    const tags = [
      id,
      ...labels,
      reviewSearchText(id),
      "bank " + b,
      "entry " + e,
      "segment " + s,
      b + " " + e,
      b + " / " + e,
      ...(rec.tex || []),
    ]
      .join(" ")
      .toLowerCase();
    return q.split(/\s+/).every((x) => tags.includes(x));
  });
}

export { modelCoverage, inCoverage, matchingModelIds, allModelIds };
