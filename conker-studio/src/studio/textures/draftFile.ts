import type { Catalog } from "../types.ts";
import { requireThat } from "../catalog.ts";
import { maxEditSize } from "./pixelEdits.ts";
import { TextureDraft } from "./textureDraft.ts";

// A recovery copy is a four-byte length, that many bytes of JSON and then the
// raw RGBA pixels. Skipping compression keeps saving fast on large textures.
interface DraftHeader {
  format: number;
  /** The ROM the texture belongs to. */
  rom: string;
  id: string;
  source: string;
  hashes: string[];
  width: number;
  height: number;
  startedWithAlpha: boolean;
}

export function encodeDraft(
  catalog: Pick<Catalog, "source">,
  draft: TextureDraft,
) {
  const { id, source, hashes, width, height, startedWithAlpha } = draft;
  const header: DraftHeader = {
    format: 1,
    rom: catalog.source,
    id,
    source,
    hashes,
    width,
    height,
    startedWithAlpha,
  };
  const text = new TextEncoder().encode(JSON.stringify(header));
  const bytes = new Uint8Array(4 + text.length + draft.data.length);
  new DataView(bytes.buffer).setUint32(0, text.length, true);
  bytes.set(text, 4);
  bytes.set(draft.data, 4 + text.length);
  return bytes;
}

export function decodeDraft(
  catalog: Pick<Catalog, "source" | "get">,
  bytes: Uint8Array,
) {
  const damaged = "A saved texture edit is damaged";
  requireThat(bytes.length > 4, damaged);
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
    0,
    true,
  );
  requireThat(length <= 65536 && bytes.length > 4 + length, damaged);
  let header: DraftHeader;
  try {
    header = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(4, 4 + length),
      ),
    );
  } catch (cause) {
    throw Error(damaged, { cause });
  }
  requireThat(header?.format === 1, "Unsupported saved texture edit");
  requireThat(
    header.rom === catalog.source,
    "A saved texture edit belongs to another ROM",
    "SOURCE_MISMATCH",
  );
  const { width, height, hashes } = header;
  const row = catalog.get(header.id);
  requireThat(
    row.kind === "texture" &&
      ["Project", "HD", "Original"].includes(header.source) &&
      [width, height].every(
        (size) => Number.isInteger(size) && size > 0 && size <= maxEditSize,
      ) &&
      width % row.w === 0 &&
      width / row.w === height / row.h &&
      Array.isArray(hashes) &&
      hashes.length > 0 &&
      new Set(hashes).size === hashes.length &&
      hashes.every((hash) => row.hashes.includes(hash)) &&
      bytes.length === 4 + length + width * height * 4,
    damaged,
  );
  const data = new Uint8ClampedArray(bytes.slice(4 + length).buffer);
  const draft = new TextureDraft(
    header.id,
    header.source,
    { width, height, data },
    hashes,
    !!header.startedWithAlpha,
  );
  draft.wasRecovered = true;
  return draft;
}
