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
  const handle = await fs.open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    requireThat(
      hash(await fs.readFile(temp)) === hash(data),
      "Output verification failed",
      "IO_ERROR",
    );
    if (overwrite) await copyMode(file, temp);
    signal.throwIfAborted();
    if (overwrite) await fs.rename(temp, file);
    else await publishNew(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
// The temporary file is private. Replacing a file must not change who can
// read it.
async function copyMode(from: string, to: string) {
  const target = await statOrNull(from);
  if (!target) return;
  const mode = Number(target.mode) & 0o777;
  const { mode: current } = await fs.stat(to);
  // Some file systems have fixed modes and reject every change.
  if ((current & 0o777) !== mode) await fs.chmod(to, mode);
}
// A hard link publishes complete content and never replaces a file. exFAT has
// no hard links, so there reserve the name first and then replace only that
// reservation.
async function publishNew(temp: string, file: string) {
  try {
    try {
      return await fs.link(temp, file);
    } catch (error) {
      if (errorCode(error) === "EEXIST") throw error;
    }
    await (await fs.open(file, "wx", 0o600)).close();
  } catch (error) {
    requireThat(errorCode(error) !== "EEXIST", nameTaken, "EXISTS");
    throw error;
  }
  try {
    await fs.rename(temp, file);
  } catch (error) {
    await fs.unlink(file).catch(() => {});
    throw error;
  }
}
const nameTaken = "Choose a new name or explicitly allow overwrite";
const errorCode = (error: unknown) =>
  error instanceof Error && "code" in error ? error.code : undefined;
// Inode numbers can exceed the safe integer range on Windows.
async function statOrNull(file: string) {
  try {
    return await fs.stat(file, { bigint: true });
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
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
  const target = await fs.lstat(file).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (target) requireThat(target.isFile() && overwrite, nameTaken, "EXISTS");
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
  const destination = path.join(
    await fs.realpath(path.dirname(file)),
    path.basename(file),
  );
  // The same file can have several names: another letter case on a
  // case-insensitive disk, or a hard link.
  const target = await statOrNull(destination);
  const canonical = target ? await fs.realpath(destination) : destination;
  for (const input of [
    options.rom,
    options.pack,
    ...(options.layer || []),
    project,
  ].filter((path) => path !== undefined)) {
    const source = await fs.realpath(input).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!source) continue;
    const { dev, ino } = await fs.stat(source, { bigint: true });
    requireThat(
      source !== canonical &&
        !canonical.startsWith(source + path.sep) &&
        !(target && target.dev === dev && target.ino === ino),
      "Choose a destination outside the source files and texture packs",
      "DENIED",
    );
  }
}
// Name the permission problem before starting the native writer, whose own
// message covers only the lock file.
async function requireWritable(project: string) {
  for (const file of [path.dirname(project), project + ".session"])
    await fs.access(file, fs.constants.W_OK).catch((error: unknown) => {
      requireThat(
        errorCode(error) === "ENOENT",
        "The project folder is not writable. Check its permissions.",
        "IO_ERROR",
      );
    });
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
  await requireWritable(pathname);
  // Once the native writer starts publishing there is no cancellation point.
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      binary,
      ["--save-project", pathname, expected || "new"],
      { stdio: ["pipe", "ignore", "pipe"], windowsHide: true },
    );
    let code = "";
    child.stderr.on("data", (chunk) => (code += chunk));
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
