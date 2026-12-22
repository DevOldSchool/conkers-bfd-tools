// Several windows share one local storage. A save in one must keep what the
// others saved. Another window is simulated by editing the stored entry.
import assert from "node:assert/strict";

const store = new Map<string, string>();
let isFull = false;
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (isFull) {
        throw Error("Quota exceeded");
      }

      store.set(key, value);
    },
  },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  ResizeObserver: class {
    observe() {}
  },
  document: {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  },
});

const { reviewState, storeKey } =
  await import("../src/viewer/reviews/reviewState.ts");
const { viewerState } = await import("../src/viewer/state/viewerState.ts");
const { loadLocalReviews, updateLocalReviews } =
  await import("../src/viewer/reviews/reviewStorage.ts");
const { readStoredList, readStoredRecord, updateStoredList } =
  await import("../src/studio/storedList.ts");

const conker = "01-0000-00",
  wasp = "01-0007-00";
const note = (name: string) => ({
  name,
  tags: "",
  description: "",
  confirmed: false,
});
const stored = () => JSON.parse(store.get(storeKey)!);

updateLocalReviews(() => viewerState.stars.add(conker));
// Another window stars a model, names it and marks a clip.
store.set(
  storeKey,
  JSON.stringify({
    ...stored(),
    stars: [conker, wasp],
    labels: [[wasp, note("Wasp")]],
    fav: [wasp + "/clip"],
  }),
);
updateLocalReviews(() => reviewState.labels.set(conker, note("Conker")));
assert.deepEqual(stored().stars, [conker, wasp]);
assert.deepEqual(
  stored().labels.map(([id]: [string]) => id),
  [wasp, conker],
);
assert.deepEqual(stored().fav, [wasp + "/clip"]);

// A removal elsewhere must not come back with the next save here.
store.set(storeKey, JSON.stringify({ ...stored(), labels: [], stars: [wasp] }));
updateLocalReviews(() => reviewState.fav.clear());
assert.deepEqual(stored().labels, []);
assert.deepEqual(stored().stars, [wasp]);

// When storage is full, edits stay in memory through later changes.
isFull = true;
updateLocalReviews(() => viewerState.stars.add(conker));
assert.equal(reviewState.disk, false);
updateLocalReviews(() => reviewState.labels.set(wasp, note("Wasp")));
assert.ok(viewerState.stars.has(conker));
isFull = false;
updateLocalReviews(() => {});
assert.deepEqual(stored().stars, [wasp, conker]);
assert.equal(stored().labels.length, 1);
loadLocalReviews();
assert.equal(reviewState.labels.get(wasp)?.name, "Wasp");

const key = "studio-stars";
updateStoredList<string>(key, (ids) => [...ids, "model:a"]);
store.set(key, JSON.stringify(["model:a", "model:b"]));
updateStoredList<string>(key, (ids) => ids.filter((id) => id !== "model:a"));
assert.deepEqual(readStoredList(key), ["model:b"]);

// Damaged settings fall back to defaults and can be written again.
console.warn = () => {};
for (const damaged of ["{broken", "null", "7", '"text"']) {
  store.set(key, damaged);
  assert.deepEqual(readStoredList(key), []);
  assert.deepEqual(readStoredRecord(key), {});
}
store.set(key, '{"1":{"left":200},"2":null}');
assert.deepEqual(readStoredRecord(key), { 1: { left: 200 } });
store.set(key, "{broken");
assert.deepEqual(
  updateStoredList<string>(key, (ids) => [...ids, "model:c"]),
  ["model:c"],
);
console.log("Shared review and list storage passed.");
