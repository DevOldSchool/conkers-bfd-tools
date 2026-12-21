import type { CachedModel } from "./playback.ts";
import { motionInfo } from "../src/models/animationNames.ts";
import { playback } from "./playback.ts";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { validateBytes } from "gltf-validator";
import { glb } from "../src/models/export.ts";
const [base, out] = process.argv.slice(2);
const read = (k: string) => readFileSync(join(base, k));
const named = new Set(),
  specific = new Set();
let labeledModels = 0,
  labeledClips = 0;
let total = 0,
  models = 0;
for (const name of readdirSync(base).filter((f) =>
  /^\d\d-\d{4}-\d\d\.json$/.test(f),
)) {
  const m: CachedModel = JSON.parse(read(name).toString());
  if (!m.clips.length) continue;
  m.id = name.slice(0, -5);
  const play = playback(m, read);
  if (m.shared) {
    const source: CachedModel = JSON.parse(
      read(
        `01-${String(m.shared.archive).padStart(4, "0")}-00.json`,
      ).toString(),
    );
    assert.deepEqual(
      m.shared.bind,
      source.joints.map((j) => j[1]),
    );
    assert.equal(new Set(m.clips).size, m.clips.length);
    for (const [i, name] of m.clips.entries()) {
      const pair = source.clips[m.shared.slots[i]].match(/pair_\d+/)![0];
      assert(name.includes(pair));
    }
  }
  if (m.id === "01-0059-00") {
    assert(m.shared);
    assert.equal(m.clips.length, 855);
    assert.equal(new Set(m.shared.slots).size, 764);
    assert.deepEqual(m.shared.slots.slice(0, 3), [0, 3, 2]);
    assert(m.clips[569].endsWith("anim_0570"));
    assert(m.clips[845].endsWith("anim_0847"));
    assert.notDeepEqual(
      m.shared.bind,
      m.joints.map((j) => j[1]),
    );
  }
  if (m.id === "01-0122-00") {
    assert.equal(m.clips.length, 70);
    assert(m.clips.every((name) => name.endsWith("_preview")));
  }
  const labels = new Map();
  for (const key of m.clips) {
    const info = motionInfo(m.id, key);
    if (!info) continue;
    assert.ok(info.evidence && info.group);
    const pair = key.split("_anim_")[0];
    named.add(pair);
    if (info.detail === "Specific") specific.add(pair);
    if (m.id !== "01-0000-00") assert.equal(info.confidence, "Inferred");
    labels.set(key, info);
  }
  if (labels.size) labeledModels++;
  labeledClips += labels.size;
  const first = m.id === "01-0000-00";
  if (first || m.id === "01-0059-00") {
    const values = [...labels.values()];
    assert.equal(labels.size, first ? 250 : 312);
    assert.equal(
      values.filter((row) => row.detail === "Specific").length,
      first ? 146 : 192,
    );
    assert.equal(
      values.filter((row) => row.confidence === "Confirmed").length,
      first ? 13 : 0,
    );
    assert.equal(
      labels.get(m.clips.find((k) => k.endsWith("anim_0015"))).name,
      "Standing idle",
    );
  }
  if (m.id === "01-0122-00") assert.equal(labels.size, 0);
  const all = m.clips.map((_, n) => n);
  const groups = first ? [[2, 17, 763], [], all] : [all];
  for (const group of groups) {
    async function* tracks() {
      for (const n of group) yield await play(n);
    }
    const reviewed = first && group.length === 3;
    const model = reviewed
      ? { ...m, reviewedNames: [undefined, undefined, "Local test"] }
      : m;
    const bytes = await glb(model, tracks(), false, read);
    const doc: {
      animations?: { name: string; extras: Record<string, string> }[];
    } = JSON.parse(
      Buffer.from(
        bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true)),
      ).toString(),
    );
    assert.deepEqual(
      (doc.animations ?? []).map((x) => x.extras?.source ?? x.name),
      group.map((n) => m.clips[n]),
    );
    for (const [index, animation] of (doc.animations ?? []).entries()) {
      const source = m.clips[group[index]];
      const info = motionInfo(m.id, source);
      if (reviewed && group[index] === 2) {
        assert.equal(animation.name, "Local test · " + source);
        assert.equal(animation.extras.confidence, "Reviewed");
        assert.equal(animation.extras.evidence, undefined);
        assert.equal(animation.extras.detail, undefined);
      } else if (!info) assert.equal(animation.name, source);
      else {
        assert.equal(
          animation.name,
          info.name +
            (info.confidence === "Inferred" ? " (inferred)" : "") +
            " · " +
            source,
        );
        assert.equal(animation.extras.confidence, info.confidence);
        assert.equal(animation.extras.group, info.group);
        assert.equal(animation.extras.evidence, info.evidence);
        assert.equal(animation.extras.detail, info.detail);
      }
    }
    const result = await validateBytes(bytes, { maxIssues: 10 });
    assert.equal(
      result.issues.numErrors,
      0,
      JSON.stringify([m.id, result.issues.messages.slice(0, 2)]),
    );
    if (result.issues.numWarnings)
      console.log(m.id, result.issues.numWarnings, result.issues.messages[0]);
    if (first) {
      console.log(group.length, bytes.length);
      if (out && group.length)
        writeFileSync(join(out, "clips-" + group.length + ".glb"), bytes);
    }
  }
  total += all.length;
  models++;
}
console.log({
  models,
  total,
  labeledModels,
  labeledClips,
  named: named.size,
  specific: specific.size,
});
assert.equal(labeledModels, 98);
assert.equal(labeledClips, 6890);
assert.equal(named.size, 539);
assert.equal(specific.size, 157);
assert.equal(models, 155);
assert.equal(total, 20291);
