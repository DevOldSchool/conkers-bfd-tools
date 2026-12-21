"""Rebuild RT64 v5 tile keys from lossless, ROM-derived preview planes."""

import struct
from PIL import Image
from xxhash import xxh3_64_hexdigest


def word(r, g, b, a):
    return struct.pack(">H", (r >> 3) << 11 | (g >> 3) << 6 | (b >> 3) << 1 | (a >> 7))


def swizzle(data, stride):
    rows = []
    for i in range(0, len(data), stride):
        row = data[i : i + stride]
        if i // stride % 2:
            # RT64 v4+ hashes the visible tail of padded odd rows separately.
            row = b"".join(
                row[j + 4 : j + 8] + row[j : j + 4] for j in range(0, stride, 8)
            )
        rows.append(row)
    return b"".join(rows)


def hashes(path, meta=None):
    with Image.open(path) as src:
        w, h = src.size
        im = src.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    keys = []

    def add(raw, size, fmt, lut=0, palette=b"", second=b""):
        stride = len(raw) // h
        if len(raw) > (2048 if second or lut else 4096):
            return
        data = swizzle(raw, stride)
        if second:
            data += swizzle(second, stride)
        data += palette + struct.pack(
            "<HHIHBB", w, h, lut, (stride + 7) // 8, size, fmt
        )
        keys.append(xxh3_64_hexdigest(data))

    if im.mode == "P":
        indices = im.tobytes()
        rgb = im.getpalette()
        alpha = im.info.get("transparency", b"")
        if isinstance(alpha, int):
            alpha = bytes(0 if i == alpha else 255 for i in range(256))
        pal = b"".join(
            word(*rgb[i * 3 : i * 3 + 3], alpha[i] if i < len(alpha) else 255) * 4
            for i in sorted(set(indices))
        )
        size = int(len(rgb) > 48)
        raw = (
            indices
            if size
            else bytes((a << 4) | b for a, b in zip(indices[::2], indices[1::2]))
        )
        # The same indexed data can be drawn through RGBA or CI tiles with TLUT enabled.
        for fmt in [0, 2]:
            add(raw, size, fmt, 2 << 14, pal)
    else:
        rgba = im.tobytes()
        pixels = list(struct.iter_unpack("BBBB", rgba))
        if all(a in (0, 255) for r, g, b, a in pixels):
            add(b"".join(word(*v) for v in pixels), 2, 0)
        add(
            b"".join(rgba[i : i + 2] for i in range(0, len(rgba), 4)),
            3,
            0,
            second=b"".join(rgba[i + 2 : i + 4] for i in range(0, len(rgba), 4)),
        )
        if all(r == g == b for r, g, b, a in pixels):
            add(bytes(v for r, g, b, a in pixels for v in (r, a)), 2, 3)
            add(bytes((r & 240) | (a >> 4) for r, g, b, a in pixels), 1, 3)
            if w % 2 == 0:
                ia = [(r >> 5) * 2 + (a >> 7) for r, g, b, a in pixels]
                add(bytes(a * 16 + b for a, b in zip(ia[::2], ia[1::2])), 0, 3)
            if all(r == a for r, g, b, a in pixels):
                add(rgba[::4], 1, 4)
                add(rgba[::4], 1, 0)
                add(
                    bytes((a & 240) | (b >> 4) for a, b in zip(rgba[::8], rgba[4::8])),
                    0,
                    4,
                )
    return keys


def odd_ci4(meta, payload):
    """Odd widths can't be encoded losslessly by the preview's RGBA expansion."""
    w, h = meta["width"], meta["height"]
    width = w // 2
    stride = (width + 7) // 8 * 8
    start = meta.get("pixel_byte_offset") or 0
    pal = meta.get("palette_byte_offset")
    if pal is None:
        pal = len(payload) - 32
    if start + stride * h > pal or pal + 32 > len(payload):
        return []
    rows = []
    for y in range(h):
        offset = start + y * stride
        row = payload[offset : offset + stride]
        if y % 2 and width % 8:
            n = width // 8 * 8
            row = row[:n] + row[n : n + max(0, width % 8 - 4)] + row[n + 4 : n + 8]
        rows.append(row[:width])
    raw = b"".join(rows)
    used = {i for b in raw for i in (b >> 4, b & 15)}
    lut = b"".join(payload[pal + 2 * i : pal + 2 * i + 2] * 4 for i in sorted(used))
    return [
        xxh3_64_hexdigest(
            raw + lut + struct.pack("<HHIHBB", w, h, 32768, stride // 8, 0, fmt)
        )
        for fmt in (0, 2)
    ]
