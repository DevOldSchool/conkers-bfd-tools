// Output and project file safety. Uses temporary folders, not a ROM.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { atomic, output, save } from "../mcp/files.ts";

const { signal } = new AbortController();
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-files-"));
const file = (name: string) => path.join(dir, name);
const data = Uint8Array.of(1, 2, 3);
try {
  const pack = file("Textures.rtz");
  await fs.writeFile(pack, "source pack");
  const options = { pack, output: dir };
  const build = (name: string) =>
    output(options, name, "rtz", data, true, signal);
  await fs.link(pack, file("linked.rtz"));
  await assert.rejects(build("linked.rtz"), { code: "DENIED" });
  // On a case-insensitive disk this name reaches the source pack itself.
  const sameFile = await fs.access(file("textures.rtz")).then(
    () => true,
    () => false,
  );
  if (sameFile) await assert.rejects(build("textures.rtz"), { code: "DENIED" });
  assert.equal(await fs.readFile(pack, "utf8"), "source pack");
  await build("build.rtz");
  assert.deepEqual([...(await fs.readFile(file("build.rtz")))], [...data]);

  if (process.platform !== "win32") {
    await fs.chmod(file("build.rtz"), 0o644);
    await build("build.rtz");
    assert.equal((await fs.stat(file("build.rtz"))).mode & 0o777, 0o644);
  }

  const taken = file("taken.bin");
  await fs.writeFile(taken, "keep");
  const link = fs.link;
  // Repeat without hard links, as on exFAT.
  for (const linking of [true, false]) {
    if (!linking)
      fs.link = async () => {
        throw Object.assign(Error("Not supported"), { code: "ENOTSUP" });
      };
    try {
      await assert.rejects(atomic(taken, data, false, signal), {
        code: "EXISTS",
      });
      assert.equal(await fs.readFile(taken, "utf8"), "keep");
      const fresh = file("fresh-" + linking + ".bin");
      await atomic(fresh, data, false, signal);
      assert.deepEqual([...(await fs.readFile(fresh))], [...data]);
      // Only a taken name may be reported as one.
      await assert.rejects(
        atomic(file("absent/new.bin"), data, false, signal),
        { code: "ENOENT" },
      );
    } finally {
      fs.link = link;
    }
  }
  assert(!(await fs.readdir(dir)).some((name) => name.endsWith(".tmp")));

  // Windows folders and the root user ignore these permission bits.
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const locked = file("locked");
    await fs.mkdir(locked, { mode: 0o555 });
    await assert.rejects(
      save({ project: path.join(locked, "a.cstudio") }, {}, null, signal),
      { code: "IO_ERROR", message: /folder is not writable/ },
    );
  }
  console.log("Source protection, file modes and exclusive creation passed");
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
