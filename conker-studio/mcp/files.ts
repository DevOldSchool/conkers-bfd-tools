import type { Options } from "./options.ts";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
export const binary = fileURLToPath(
  new URL(
    "../src-tauri/target/release/conker-studio" +
      (process.platform === "win32" ? ".exe" : ""),
    import.meta.url,
  ),
);
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { requireThat } from "../src/studio/catalog.ts";
export const hash = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export async function scoped(
  root: string | undefined,
  name: string,
  ext: string,
) {
  requireThat(
    root &&
      /^[a-z0-9][a-z0-9_.-]{0,119}$/i.test(name) &&
      name.toLowerCase().endsWith("." + ext),
    "Choose a file name inside the configured directory",
    "DENIED",
    name,
  );
  return path.join(await fs.realpath(root), name);
}
export async function existing(
  file: string | undefined,
  limit = 128 * 1024 * 1024,
) {
  requireThat(file, "Choose a file", "DENIED");
  const stat = await fs.lstat(file);
  requireThat(
    stat.isFile() && stat.size <= limit,
    "Choose a regular file within the size limit",
    "DENIED",
  );
  return fs.readFile(file);
}
export async function atomic(
  file: string,
  data: Uint8Array,
  overwrite: boolean,
  signal: AbortSignal,
) {
  const temp = path.join(path.dirname(file), "." + randomUUID() + ".tmp");
  const fd = await fs.open(temp, "wx", 0o600);
  try {
    try {
      await fd.writeFile(data);
      await fd.sync();
    } finally {
      await fd.close();
    }
    requireThat(
      hash(await fs.readFile(temp)) === hash(data),
      "Output verification failed",
      "IO_ERROR",
    );
    signal.throwIfAborted();
    if (overwrite) await fs.rename(temp, file);
    else await fs.link(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
export async function output(
  options: Options,
  name: string,
  ext: string,
  bytes: Uint8Array,
  overwrite: boolean,
  signal: AbortSignal,
) {
  const file = await scoped(options.output, name, ext);
  const target = await fs.lstat(file).catch((e) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (target)
    requireThat(
      target.isFile() && overwrite,
      "Choose a new name or explicitly allow overwrite",
      "EXISTS",
    );
  await protectSources(options, file, options.project);
  await atomic(file, bytes, overwrite, signal);
  return { file: name, bytes: bytes.length, sha256: hash(bytes) };
}
// Resolve even the parent of a new file. A configured project or output
// directory may be a symlink into an unpacked texture source.
async function protectSources(
  options: Options,
  file: string,
  project?: string,
) {
  const dest = path.join(
    await fs.realpath(path.dirname(file)),
    path.basename(file),
  );
  for (const input of [
    options.rom,
    options.pack,
    ...(options.layer || []),
    project,
  ].filter((path) => path !== undefined)) {
    const source = await fs.realpath(input).catch((e) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    if (source)
      requireThat(
        source !== dest && !dest.startsWith(source + path.sep),
        "Choose a destination outside the source files and texture packs",
        "DENIED",
      );
  }
}
export async function save(
  options: Options,
  project: object,
  expected: string | null | undefined,
  signal: AbortSignal,
) {
  const pathname = options.project;
  requireThat(
    pathname && pathname.endsWith(".cstudio"),
    "Choose a .cstudio path",
    "DENIED",
  );
  await protectSources(options, pathname);
  const data = JSON.stringify(project);
  requireThat(
    Buffer.byteLength(data) <= 128 * 1024 * 1024,
    "Project too large",
  );
  // Once the native writer starts publishing there is no cancellation point.
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      binary,
      ["--save-project", pathname, expected || "new"],
      { stdio: ["pipe", "ignore", "pipe"], windowsHide: true },
    );
    let code = "";
    child.stderr.on("data", (b) => (code += b));
    child.once("error", reject);
    child.stdin.on("error", () => {});
    child.once("close", (status) => {
      if (status === 0) return resolve();
      const errors: Record<string, string> = {
        BUSY: "Another editor holds this project. Attach to it or close it first.",
        STALE: "The file changed. Reopen before saving.",
        EXISTS: "Use a new project file.",
        RECOVERY:
          "Open the project in the desktop and resolve pending recovery.",
        DENIED: "Choose a regular project file.",
      };
      code = code.trim();
      if (!Object.hasOwn(errors, code)) code = "IO_ERROR";
      reject(
        Object.assign(
          Error(
            errors[code] || "Check project permissions and available space",
          ),
          { code },
        ),
      );
    });
    child.stdin.end(data);
  });
  return hash(data);
}
