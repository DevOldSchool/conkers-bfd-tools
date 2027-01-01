import assert from "node:assert/strict";
import { unzipSync } from "fflate";

export const checksum = (bytes: Uint8Array) =>
  bytes.reduce((total, byte) => (Math.imul(total, 31) + byte) >>> 0, 0);

/** Does what integrations/recomp/script-loader/loader.c does in the game. */
export function load(mod: Uint8Array, id: number, stored: Uint8Array) {
  const code = unzipSync(mod)["mod_binary.bin"],
    view = new DataView(code.buffer, code.byteOffset);
  let at = Buffer.from(code).indexOf("CST1") + 4;
  let left = view.getUint32(at);
  at += 4;
  for (; left > 0; left--) {
    const [entry, oldSize] = [view.getUint16(at), view.getUint16(at + 2)];
    const newSize = view.getUint16(at + 8),
      runs = view.getUint16(at + 10);
    if (entry === id) {
      if (
        oldSize !== stored.length ||
        view.getUint32(at + 4) !== checksum(stored)
      )
        return stored;
      const out: number[] = [];
      at += 16;
      for (let i = 0; i < runs; i++) {
        const [from, size, added] = [0, 2, 4].map((n) =>
          view.getUint16(at + n),
        );
        out.push(...stored.slice(from, from + size));
        out.push(...code.slice(at + 8, at + 8 + added));
        at += 8 + ((added + 3) & ~3);
      }
      assert.equal(out.length, newSize);
      return Uint8Array.from(out);
    }
    at += 16 + view.getUint32(at + 12);
  }
  return stored;
}
