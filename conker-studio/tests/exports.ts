import type { CachedModel } from "./playback.ts";
import type { Mesh } from "../src/studio/types.ts";
import { compareGlb } from "../src/studio/models/mesh.ts";
import { playback } from "./playback.ts";
// Node 24+. Read a local viewer cache and validate in memory.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { unzipSync } from "fflate";
import { validateBytes } from "gltf-validator";
import { glb, pngZip } from "../src/models/export.ts";
import { reading } from "../src/sources/progress.ts";
const [base, hd] = process.argv.slice(2);
const read = (key: string) =>
  readFileSync(
    key.startsWith("hd/") ? join(hd, key.slice(3)) : join(base, key),
  );
const files = readdirSync(base).filter((name) =>
  /^\d\d-\d{4}-\d\d\.json$/.test(name),
);
assert.equal(files.length, 1485);
const testAll = process.env.ALL_MODELS;
let validated = 0,
  errors = 0,
  warnings = 0;
for (const name of files) {
  const id = name.slice(0, -5);
  if (!testAll && !["01-0000-00", "01-0112-00", "09-0113-00"].includes(id))
    continue;
  const model: CachedModel & Mesh = JSON.parse(read(name).toString());
  model.id = id;
  const clipIndex = id === "01-0000-00" ? 2 : 0;
  const clip = model.clips.length
    ? await playback(model, read)(clipIndex)
    : null;
  const parts = model.parts.map((part) => ({
    ...part,
    hd: !!(part.image && hd && existsSync(join(hd, part.image))),
  }));
  const data = await glb({ ...model, parts }, clip, true, read);
  const comparison = await compareGlb(model, data);
  assert.equal(comparison.changed, 0, id + " changed after GLB reimport");
  assert.equal(comparison.joints, model.joints.length);
  if (id === "01-0000-00") {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const length = view.getUint32(12, true);
    const doc = JSON.parse(
      new TextDecoder().decode(data.slice(20, 20 + length)),
    );
    const changed = data.slice();
    const position =
      doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION];
    const positionView = doc.bufferViews[position.bufferView];
    const offset =
      28 + length + (positionView.byteOffset || 0) + (position.byteOffset || 0);
    new DataView(changed.buffer).setFloat32(
      offset,
      view.getFloat32(offset, true) + 1,
      true,
    );
    assert((await compareGlb(model, changed)).changed > 0);
    doc.skins[0].joints.pop();
    const broken = data.slice();
    broken.fill(32, 20, 20 + length);
    broken.set(new TextEncoder().encode(JSON.stringify(doc)), 20);
    await assert.rejects(compareGlb(model, broken), { field: "joints" });
  }
  const result = await validateBytes(data, { maxIssues: 30 });
  if (result.issues.numErrors && errors++ < 5)
    console.error(
      id,
      result.issues.messages
        .filter((message) => message.severity === 0)
        .slice(0, 2),
    );
  warnings += result.issues.numWarnings;
  validated++;
  const zip = unzipSync(await pngZip({ ...model, parts }, read));
  for (const [path, bytes] of Object.entries(zip)) {
    if (path.endsWith(".png"))
      assert(Buffer.from(bytes).equals(read(path.replace(/^original\//, ""))));
  }
}
console.log({ validated, errors, warnings });
assert.equal(errors, 0);
assert.equal(reading("50|100|Halfway", 50).percent, 50);
assert.equal(reading("100|100|Ready", 80).percent, 100);
