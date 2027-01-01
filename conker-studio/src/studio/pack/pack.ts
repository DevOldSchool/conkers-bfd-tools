import type { Asset, Catalog, Project } from "../types.ts";
import { decode, encode, convertIndexedToRgb } from "fast-png";
import { Unzlib, unzlibSync, zipSync, unzipSync, strToU8 } from "fflate";
import { requireThat } from "../catalog.ts";
import { overrideKeys } from "../textures/textureKeys.ts";
import { isScript, isScriptEdit } from "../scripts/scriptPatch.ts";
import { buildScriptMod } from "./scriptMod.ts";

type Texture = Pick<Asset, "kind" | "hashes" | "label" | "w" | "h">;
type Progress = (progress: number, total: number) => void;
export const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
export async function digest(bytes: Uint8Array) {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
    ),
  );
}
export function base64(data: Uint8Array) {
  let out = "";
  for (let i = 0; i < data.length; i += 24576)
    out += btoa(String.fromCharCode(...data.subarray(i, i + 24576)));
  return out;
}
export function unbase64(text: string) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const raw = atob(text),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let i = 0; i < 8; i++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});
function nativePixels(
  bytes: Uint8Array,
  view: DataView,
  width: number,
  height: number,
) {
  if (
    bytes.length < 57 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452 ||
    view.getUint32(24) !== 0x08060000 ||
    bytes[28] !== 0 ||
    view.getUint32(37) !== 0x49444154 ||
    view.getUint32(33) !== bytes.length - 57 ||
    view.getUint32(bytes.length - 12) !== 0 ||
    view.getUint32(bytes.length - 8) !== 0x49454e44
  )
    return;
  for (const offset of [8, 33, bytes.length - 12]) {
    const end = offset + 8 + view.getUint32(offset);
    let crc = -1;
    for (let i = offset + 4; i < end; i++)
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    requireThat(~crc >>> 0 === view.getUint32(end), "Invalid PNG CRC");
  }
  const stride = width * 4 + 1;
  const raw = unzlibSync(bytes.subarray(41, -16), {
    out: new Uint8Array(stride * height + 1),
  });
  requireThat(raw.length === stride * height, "Invalid PNG data length");
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    if (raw[y * stride] !== 0) return;
    data.set(raw.subarray(y * stride + 1, (y + 1) * stride), y * width * 4);
  }
  return { width, height, data, depth: 8 as const };
}
const damagedPng = "This PNG is damaged or incomplete. Export it again.";
const inflateStep = 64 * 1024;
// A small file can expand to gigabytes. Studio only needs the pixel chunks, so
// drop the rest and stop once the image data exceeds what its header allows.
function boundedPng(bytes: Uint8Array, view: DataView) {
  const chunks = [bytes.subarray(0, 8)];
  const [depth, colorType] = [bytes[24], bytes[25]];
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  requireThat(channels, damagedPng);
  const rowBytes = Math.ceil((view.getUint32(16) * channels * depth) / 8);
  // Interlaced images have more, shorter rows, but never twice the bytes.
  const limit = 2 * (rowBytes + 1) * view.getUint32(20);
  let inflated = 0;
  const inflate = new Unzlib((chunk) => {
    inflated += chunk.length;
    requireThat(inflated <= limit, damagedPng);
  });
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset),
      end = offset + 12 + length;
    requireThat(end <= bytes.length, damagedPng);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (["IHDR", "PLTE", "tRNS", "IDAT", "IEND"].includes(type))
      chunks.push(bytes.subarray(offset, end));
    if (type === "IDAT")
      for (let from = offset + 8; from < end - 4; from += inflateStep)
        inflate.push(
          bytes.subarray(from, Math.min(from + inflateStep, end - 4)),
        );
    offset = end;
  }

  const output = new Uint8Array(
    chunks.reduce((total, chunk) => total + chunk.length, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }

  return output;
}
function decodePng(bytes: Uint8Array, view: DataView) {
  try {
    return decode(boundedPng(bytes, view), { checkCrc: true });
  } catch (cause) {
    throw Object.assign(Error(damagedPng, { cause }), {
      code: "INVALID_INPUT",
    });
  }
}
export function pixels(bytes: Uint8Array) {
  requireThat(bytes.length <= 24 * 1024 * 1024, "Choose a PNG up to 24 MiB");
  requireThat(
    pngSignature.every((value, i) => bytes[i] === value),
    "This file is not a PNG. Choose a PNG image.",
  );
  requireThat(bytes.length >= 33, damagedPng);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16),
    height = view.getUint32(20);
  requireThat(
    width > 0 &&
      height > 0 &&
      width * height <= 16777216 &&
      width <= 16384 &&
      height <= 16384,
    "Invalid dimensions or over 16 megapixels",
  );
  // Native PNGs have a single RGBA8 IDAT and unfiltered rows. Streaming
  // inflate in fast-png can truncate the final row even on a successful
  // decode. Use bounded one-shot inflate for this layout.
  const png =
    nativePixels(bytes, view, width, height) ?? decodePng(bytes, view);
  requireThat(
    png.width === width &&
      png.height === height &&
      (("palette" in png && png.palette) || png.depth === 8),
    "Use an 8-bit or indexed PNG",
  );
  const raw =
      "palette" in png && png.palette ? convertIndexedToRgb(png) : png.data,
    channels = raw.length / (width * height);
  // Greyscale and RGB images can mark one color as transparent.
  const colorKey =
    "transparency" in png && png.transparency?.length === channels
      ? png.transparency
      : undefined;
  const rgba = new Uint8Array(width * height * 4);
  let alpha = false;
  for (let i = 0, j = 0; i < raw.length; i += channels, j += 4) {
    rgba[j] = raw[i];
    rgba[j + 1] = channels >= 3 ? raw[i + 1] : raw[i];
    rgba[j + 2] = channels >= 3 ? raw[i + 2] : raw[i];
    rgba[j + 3] =
      channels === 4 || channels === 2 ? raw[i + channels - 1] : 255;
    if (colorKey?.every((value, channel) => raw[i + channel] === value))
      rgba[j + 3] = 0;
    if (rgba[j + 3] < 255) alpha = true;
  }
  return {
    width,
    height,
    data: rgba,
    alpha,
    channels: 4 as const,
    depth: 8 as const,
  };
}
export const flip = (bytes: Uint8Array) => flipImage(pixels(bytes));
function flipImage(image: ReturnType<typeof pixels>) {
  const stride = image.width * 4,
    data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y++)
    data.set(
      image.data.subarray(y * stride, (y + 1) * stride),
      (image.height - y - 1) * stride,
    );
  return encode({ ...image, data });
}
function readTexture(texture: Texture, bytes: Uint8Array, hashes: string[]) {
  requireThat(texture?.kind === "texture", "Select a texture");
  requireThat(
    hashes.length > 0 &&
      new Set(hashes).size === hashes.length &&
      hashes.every(
        (hash) => /^[a-f0-9]{16}$/.test(hash) && texture.hashes.includes(hash),
      ),
    "Choose a verified RT64 hash for " + texture.label,
  );
  const image = pixels(bytes);
  requireThat(
    image.width % texture.w === 0 &&
      image.width / texture.w === image.height / texture.h,
    `This image is ${image.width} × ${image.height}. Use a whole-number scale of ${texture.w} × ${texture.h}, such as ${texture.w * 2} × ${texture.h * 2}`,
  );
  return image;
}
export function validateTexture(
  texture: Texture,
  bytes: Uint8Array,
  hashes: string[],
) {
  const { width, height, alpha } = readTexture(texture, bytes, hashes);
  return { width, height, alpha };
}
export async function replacement(
  texture: Texture & { hd?: string },
  input: Uint8Array,
  orientation = "preview",
  hashes = [texture.hd || texture.hashes[0]],
) {
  requireThat(
    ["pack", "preview"].includes(orientation),
    "Choose pack or preview orientation",
  );
  const bytes = orientation === "pack" ? flip(input) : input;
  const details = validateTexture(texture, bytes, hashes);
  const [hash, ...otherHashes] = hashes;
  return {
    hash,
    ...(otherHashes.length ? { otherHashes } : {}),
    orientation,
    ...details,
    sha256: await digest(bytes),
    png: base64(bytes),
  };
}
export function plan(catalog: Catalog, project: Project, name: string) {
  const config = project.configs[name];
  requireThat(
    config && Object.hasOwn(project.configs, name),
    "Unknown build configuration",
  );
  const isScripts = config.target === "nrm";
  const files: {
      id: string;
      path: string;
      /** The RT64 key of a texture. */
      hash?: string;
      sha256: string;
      packSha256?: string;
    }[] = [],
    errors: string[] = [],
    targets = new Map<string, string>(),
    seen = new Set<string>(),
    stack = new Set<string>(),
    inputs = new Set<string>();
  function visit(key: string) {
    if (stack.has(key)) {
      errors.push("Dependency cycle through " + key);
      return;
    }
    if (seen.has(key)) return;
    const config = project.configs[key];
    if (!config || !Object.hasOwn(project.configs, key)) {
      errors.push("Missing configuration " + key);
      return;
    }
    if (config.target === "scene")
      errors.push(key + " needs a verified scene loader");
    else if (config.target !== project.configs[name].target)
      errors.push(
        `${name} cannot include ${key}. Texture packs and script mods are separate files.`,
      );
    if (!/^\d+\.\d+\.\d+$/.test(config.version))
      errors.push("Use a numeric major.minor.patch version");
    stack.add(key);
    config.dependencies.forEach(visit);
    stack.delete(key);
    seen.add(key);
    config.inputs.forEach((id) => inputs.add(id));
  }
  visit(name);
  for (const id of inputs) {
    const value = project.edits[id],
      row = catalog.records.get(id);
    if (!value || !row) {
      errors.push("Missing input " + id);
      continue;
    }
    if (isScripts) {
      if (isScript(row) && isScriptEdit(value))
        files.push({ id, path: id.replaceAll(":", "-"), sha256: "" });
      else errors.push(`Script mods cannot hold ${id}. Use an RT64 pack.`);
      continue;
    }
    if (row.kind !== "texture" || !value.png) {
      errors.push(
        isScriptEdit(value)
          ? `Texture packs cannot hold ${id}. Use a script mod.`
          : "No RT64 loader for " + id,
      );
      continue;
    }
    for (const hash of overrideKeys(value)) {
      if (targets.has(hash))
        errors.push(
          "Duplicate RT64 target " +
            hash +
            " in " +
            targets.get(hash) +
            " and " +
            id,
        );
      targets.set(hash, id);
      files.push({ id, path: hash + ".png", hash, sha256: value.sha256 });
    }
  }
  if (!files.length)
    errors.push(
      isScripts
        ? "Select at least one edited script"
        : "Select at least one staged texture",
    );
  const resolved = [...seen].map((key) => ({
    configuration: key,
    version: project.configs[key].version,
  }));
  return {
    project: project.id,
    revision: project.revision,
    source: project.source,
    configuration: name,
    target: config.target,
    version: config.version,
    dependencies: config.dependencies,
    resolved,
    files,
    errors,
    entries: isScripts
      ? ["mod.json", "mod_syms.bin", "mod_binary.bin"]
      : ["rt64.json", "manifest.json", ...files.map((file) => file.path)],
  };
}
// Snapshot only selected PNGs and their validation metadata. No file paths,
// projects, editor state or catalogue indexes are sent to the worker.
export function preparePack(
  catalog: Catalog,
  project: Project,
  preview: ReturnType<typeof plan>,
) {
  const images = preview.files.map(({ id }) => {
    const { kind, label, w: width, h: height, hashes } = catalog.get(id);
    return {
      kind,
      label,
      w: width,
      h: height,
      hashes,
      png: project.edits[id].png!,
    };
  });
  return { preview, images };
}
export async function renderPack(
  { preview, images }: ReturnType<typeof preparePack>,
  signal?: AbortSignal | null,
  progress: Progress = () => {},
) {
  const files: Record<string, Uint8Array> = {},
    textures: { hashes: { rt64: string }; path: string }[] = [];
  const settings = { configuration: { hashVersion: 5 }, textures };
  for (const file of preview.files) {
    signal?.throwIfAborted();
    const item = images[textures.length],
      bytes = unbase64(item.png);
    const image = readTexture(item, bytes, [file.hash!]);
    requireThat(
      (await digest(bytes)) === file.sha256,
      "Replacement changed",
      "STALE",
    );
    files[file.path] = flipImage(image);
    file.packSha256 = await digest(files[file.path]);
    textures.push({ hashes: { rt64: file.hash! }, path: file.path });
    progress(textures.length, preview.files.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  files["rt64.json"] = strToU8(JSON.stringify(settings));
  files["manifest.json"] = strToU8(JSON.stringify(preview));
  signal?.throwIfAborted();
  const bytes = zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) });
  const check = unzipSync(bytes);
  requireThat(
    Object.keys(check).length === preview.entries.length,
    "Incorrect archive entry count",
  );
  for (const entry of preview.entries)
    requireThat(
      check[entry] &&
        (await digest(check[entry])) === (await digest(files[entry])),
      "Archive mismatch " + entry,
    );
  signal?.throwIfAborted();
  return { preview, bytes, sha256: await digest(bytes) };
}

// The writer uses fixed entry order, timestamps and orientation. Regenerating
// the expected bytes lets us verify the entire container, including metadata
// and unexpected extra entries, without extracting data from an untrusted ZIP.
async function verifyWith(
  build: (
    catalog: Catalog,
    project: Project,
    name: string,
    signal?: AbortSignal,
    progress?: Progress,
  ) => ReturnType<typeof renderPack>,
  catalog: Catalog,
  project: Project,
  configuration: string,
  input: Uint8Array,
  signal?: AbortSignal,
  progress?: Progress,
) {
  const actual = await digest(input);
  const result = await build(catalog, project, configuration, signal, progress);
  signal?.throwIfAborted();
  requireThat(
    actual === result.sha256 && input.length === result.bytes.length,
    "Archive differs from " +
      configuration +
      " at revision " +
      project.revision +
      ". Check the configuration, source and revision.",
    "ARTIFACT_MISMATCH",
  );
  return { sha256: actual, bytes: input.length, manifest: result.preview };
}

export function packTools(render: typeof renderPack) {
  async function buildPack(
    catalog: Catalog,
    project: Project,
    name: string,
    signal?: AbortSignal,
    progress?: Progress,
  ) {
    signal?.throwIfAborted();
    const preview = plan(catalog, project, name);
    requireThat(
      !preview.errors.length,
      preview.errors.join(" • "),
      "BUILD_BLOCKED",
    );
    // Script mods are small, so they need no worker.
    return preview.target === "nrm"
      ? buildScriptMod(catalog, project, preview, signal, progress)
      : render(preparePack(catalog, project, preview), signal, progress);
  }
  return { buildPack, verifyPack: verifyWith.bind(null, buildPack) };
}
// The direct path is the reference used for byte parity in unit tests.
export const { buildPack, verifyPack } = packTools(renderPack);
export const packageType = (project: Project, config: string) =>
  project.configs[config]?.target === "nrm" ? "nrm" : "rtz";
// Recomp loads packs in byte order of their file names and the last one wins.
// The prefix keeps a mod above packs such as conkers-hd.rtz.
export function packageName(project: Project, config: string) {
  const stem =
    project.name
      .replace(/[^\w.-]+/g, "-")
      .replace(/^[.-]+|[.-]+$/g, "")
      .slice(0, 50) || "Project";
  const type = packageType(project, config);
  const prefix = type === "rtz" ? "zz-" : "";
  const suffix =
    "-" +
    config.replace(/ /g, "-") +
    "-" +
    project.configs[config].version.replace(/[^\w.-]/g, "-") +
    "." +
    type;
  return prefix + stem.slice(0, 128 - prefix.length - suffix.length) + suffix;
}
