import { reviewState } from "../src/viewer/reviews/reviewState.ts";
import {
  motionFiltersForModel,
  matchingMotionIndices,
  displayMotion,
} from "../src/viewer/playback/motionSearch.ts";
import assert from "node:assert/strict";

import { motionInfo } from "../src/models/animationNames.ts";

// No local assets needed. Three logical routes share archive pair 7.
const clips = [
  "0007_anim_0015",
  "0007_anim_0186",
  "0007_anim_0628",
  "0628_anim_0700",
].map((pair) => "bank02_entry_0000_pair_" + pair);
const model = { id: "01-0059-00", clips, rec: { clips } };
const filters = motionFiltersForModel(model);
const hits = (query: string) => {
  reviewState.search = query;
  return matchingMotionIndices(model);
};
assert.deepEqual(hits("standing idle"), [0, 1, 2]);
assert.deepEqual(hits("0628"), [2, 3]);
filters.unique = true;
assert.deepEqual(hits(""), [0, 3]);
assert.deepEqual(hits("clip 628 idle"), [2]);
assert.deepEqual(hits("pair 0628"), [3]);
filters.category = "Idle";
assert.deepEqual(hits(""), [0]);
assert.equal(displayMotion(model, 0), "Standing idle (inferred)");
assert.equal(displayMotion({ ...model, id: "01-0000-00" }, 0), "Standing idle");
reviewState.labels.set(model.id + "/" + clips[0], {
  name: "My label",
  tags: "",
  description: "",
  confirmed: true,
});
assert.equal(displayMotion(model, 0), "My label");

// Same archive pair, four distinct contexts. A prop name must never be
// copied simply because its motion is shared.
const key = (pair: number, id: number, archive = 0) =>
  "bank02_entry_" +
  String(archive).padStart(4, "0") +
  "_pair_" +
  String(pair).padStart(4, "0") +
  "_anim_" +
  String(id).padStart(4, "0");
const wise = "01-0059-00";
const conker = "01-0000-00";
const onWise = (pair: number, id: number) => motionInfo(wise, key(pair, id));
assert.equal(onWise(108, 73)?.name, "Take out drinks can");
assert.equal(onWise(108, 85)?.name, "Put on snorkel");
assert.equal(onWise(108, 714)?.name, "Draw knife");
assert.equal(onWise(108, 258), undefined);
assert.equal(onWise(418, 476)?.name, "Frying pan attack");
assert.equal(onWise(418, 852)?.detail, "Role only");
assert.equal(onWise(418, 853)?.name, "Brush attack");
assert.equal(onWise(91, 415)?.name, "Play Game Boy");
assert.match(
  onWise(91, 415)?.evidence ?? "",
  /sequence 20.*action 21.*unverified/,
);
assert.equal(onWise(91, 415)?.confidence, "Inferred");
assert.equal(motionInfo(conker, key(91, 415))?.detail, "Specific");
assert.equal(motionInfo(conker, key(108, 85)), undefined);
assert.equal(motionInfo(wise, key(108, 415)), undefined);
assert.equal(motionInfo(wise, key(108, 73, 1)), undefined);
assert.equal(motionInfo("01-0122-00", key(58, 70, 90)), undefined);
assert.equal(
  motionInfo("01-0122-00", "bank02_entry_0090_pair_0058_preview"),
  undefined,
);
assert.equal(
  motionInfo("01-0090-00", key(58, 70, 90))?.name,
  "Fire rocket launcher",
);
assert.equal(motionInfo("01-0005-00", key(0, 0, 5))?.name, "Approach target");
assert.equal(motionInfo("01-0005-00", key(3, 3, 5))?.group, "Impacts");
assert.equal(motionInfo("01-0005-00", key(3, 3, 5))?.detail, "Role only");
assert.equal(motionInfo("01-0005-00", key(0, 0)), undefined);
assert.equal(motionInfo("01-0059-01", key(7, 15)), undefined);
assert.equal(motionInfo(conker, key(7, 15))?.confidence, "Confirmed");

const shared = [73, 85, 258, 714]
  .map((i) => key(108, i))
  .concat([476, 852, 853].map((i) => key(418, i)));
const fixture = { id: wise, clips: shared, rec: { clips: shared } };
const filter = motionFiltersForModel(fixture);
const find = (category: string, query = "") => {
  filter.category = category;
  reviewState.search = query;
  return matchingMotionIndices(fixture);
};
assert.deepEqual(find("Specific"), [0, 1, 3, 4, 6]);
assert.deepEqual(find("Role only"), [5]);
assert.deepEqual(find("Named"), [0, 1, 3, 4, 5, 6]);
assert.deepEqual(find("Inferred", "pair 108"), [0, 1, 3]);
filter.unique = true;
assert.deepEqual(find("Specific", "knife"), [3]);
assert.deepEqual(find("Specific", "brush"), [6]);
assert.deepEqual(find("Named"), [0, 4]);

// A selector and a timed event must agree for the stronger weapon labels.
assert.equal(onWise(264, 296)?.name, "Katana follow-up");
assert.equal(onWise(265, 297)?.name, "Katana swing A");
assert.equal(onWise(266, 298)?.name, "Katana swing B");
assert.equal(onWise(315, 351)?.name, "Chainsaw attack");
assert.equal(onWise(188, 119)?.name, "Fire rocket launcher");
assert.equal(onWise(102, 124)?.name, "Fire Uzis");
assert.equal(onWise(106, 282)?.name, "Reload Uzis");
assert.equal(onWise(184, 119), undefined);
assert.equal(onWise(508, 569), undefined);
assert.equal(onWise(761, 846), undefined);
