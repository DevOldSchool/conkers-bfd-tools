import type { ModelCatalogItem } from "../src/viewer/viewerTypes.ts";
import { catalogItem, viewerCatalog } from "./viewerFixtures.ts";
import { setCatalog } from "../src/viewer/state/viewerCatalog.ts";
import { viewerState } from "../src/viewer/state/viewerState.ts";
import { reviewState } from "../src/viewer/reviews/reviewState.ts";
import { matchingModelIds } from "../src/viewer/catalog/modelSearch.ts";
import {
  modelTitle,
  modelLabel,
  modelIdCaption,
  modelTooltip,
} from "../src/viewer/catalog/modelLabels.ts";
// Exercise the viewer's title and search logic without a ROM or DOM.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) =>
  readFileSync(new URL("../" + file, import.meta.url), "utf8");
const suggestions: Record<string, Partial<ModelCatalogItem>> = JSON.parse(
  read("src-tauri/src/model_suggestions.json"),
);
const items: Record<string, Partial<ModelCatalogItem>> = {
  "04-0000-06": { name: "Unnamed" },
};
for (const [id, suggestion] of Object.entries(suggestions)) {
  // Put a 4 in every texture ID to catch loose matches on "Firearm 4".
  items[id] = { name: "Unnamed", tex: [4123], ...suggestion };
}

setCatalog(
  viewerCatalog(
    Object.fromEntries(
      Object.entries(items).map(([id, item]) => [id, catalogItem(item)]),
    ),
  ),
);
function search(query: string) {
  viewerState.query = query;
  return matchingModelIds();
}
for (const [id, row] of Object.entries(items)) {
  assert.deepEqual(search(id), [id]);
  if (row.name === "Unnamed") {
    assert.equal(modelTitle(id), id);
    assert.equal(modelLabel(id), id);
    assert.equal(modelIdCaption(id), "");
    assert.equal(modelTooltip(id), id);
  }
  const old = row.formerName || row.nameHint;
  if (old) {
    const expected = Object.keys(items).filter((key) => {
      const item = items[key];
      return [item.name, item.formerName, item.nameHint].includes(old);
    });
    assert.deepEqual(search(old.toLowerCase()), expected, old);
  }
}
assert.deepEqual(search("Firearm 4"), ["03-0086-00"]);
assert.equal(modelTitle("03-0086-00"), "Sniper Rifle");
assert.deepEqual(search("Firearm attachment 4"), ["09-0146-00"]);
assert.deepEqual(search("Red arrow floor switch"), [
  "04-0000-04",
  "04-0002-24",
]);
assert.deepEqual(search("04 / 0002 / 24"), ["04-0002-24"]);
viewerState.bank = "09";
assert.deepEqual(search("Firearm 4"), []);
viewerState.bank = "all";
const key = "03-0036-00";
reviewState.labels.set(key, {
  name: "My title",
  tags: "",
  description: "",
  confirmed: false,
});
assert.equal(modelTitle(key), "My title");
assert.equal(modelLabel(key), "My title · " + key);
assert.deepEqual(search("My title"), [key]);
assert.deepEqual(search("Low square base"), [key]);
reviewState.labels.delete(key);
assert.equal(modelTitle(key), key);
