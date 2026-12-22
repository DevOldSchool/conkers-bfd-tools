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
        width, height = src.size
        image = src.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    keys = []

    def add(raw, size, fmt, lut=0, palette=b"", second=b""):
        stride = len(raw) // height
        if len(raw) > (2048 if second or lut else 4096):
            return
        data = swizzle(raw, stride)
        if second:
            data += swizzle(second, stride)
        data += palette + struct.pack(
            "<HHIHBB", width, height, lut, (stride + 7) // 8, size, fmt
        )
        keys.append(xxh3_64_hexdigest(data))

    if image.mode == "P":
        indices = image.tobytes()
        rgb = image.getpalette()
        alpha = image.info.get("transparency", b"")
        if isinstance(alpha, int):
            alpha = bytes(0 if index == alpha else 255 for index in range(256))
        palette_words = b"".join(
            word(*rgb[index * 3 : index * 3 + 3], alpha[index] if index < len(alpha) else 255) * 4
            for index in sorted(set(indices))
        )
        size = int(len(rgb) > 48)
        raw = (
            indices
            if size
            else bytes((high << 4) | low for high, low in zip(indices[::2], indices[1::2]))
        )
        # The same indexed data can be drawn through RGBA or CI tiles with TLUT enabled.
        for fmt in [0, 2]:
            add(raw, size, fmt, 2 << 14, palette_words)
    else:
        rgba = image.tobytes()
        pixels = list(struct.iter_unpack("BBBB", rgba))
        if all(a in (0, 255) for r, g, b, a in pixels):
            add(b"".join(word(*pixel) for pixel in pixels), 2, 0)
        add(
            b"".join(rgba[i : i + 2] for i in range(0, len(rgba), 4)),
            3,
            0,
            second=b"".join(rgba[i + 2 : i + 4] for i in range(0, len(rgba), 4)),
        )
        if all(r == g == b for r, g, b, a in pixels):
            add(bytes(value for r, g, b, a in pixels for value in (r, a)), 2, 3)
            add(bytes((r & 240) | (a >> 4) for r, g, b, a in pixels), 1, 3)
            if width % 2 == 0:
                intensity_alpha = [(r >> 5) * 2 + (a >> 7) for r, g, b, a in pixels]
                add(
                    bytes(
                        high * 16 + low
                        for high, low in zip(intensity_alpha[::2], intensity_alpha[1::2])
                    ),
                    0,
                    3,
                )
            if all(r == a for r, g, b, a in pixels):
                add(rgba[::4], 1, 4)
                add(rgba[::4], 1, 0)
                add(
                    bytes((high & 240) | (low >> 4) for high, low in zip(rgba[::8], rgba[4::8])),
                    0,
                    4,
                )
    return keys


def odd_ci4(meta, payload):
    """Odd widths can't be encoded losslessly by the preview's RGBA expansion."""
    full_width, height = meta["width"], meta["height"]
    width = full_width // 2
    stride = (width + 7) // 8 * 8
    start = meta.get("pixel_byte_offset") or 0
    palette = meta.get("palette_byte_offset")
    if palette is None:
        palette = len(payload) - 32
    if start + stride * height > palette or palette + 32 > len(payload):
        return []
    rows = []
    for y in range(height):
        offset = start + y * stride
        row = payload[offset : offset + stride]
        if y % 2 and width % 8:
            aligned = width // 8 * 8
            row = (
                row[:aligned]
                + row[aligned : aligned + max(0, width % 8 - 4)]
                + row[aligned + 4 : aligned + 8]
            )
        rows.append(row[:width])
    raw = b"".join(rows)
    used = {index for byte in raw for index in (byte >> 4, byte & 15)}
    lut = b"".join(payload[palette + 2 * index : palette + 2 * index + 2] * 4 for index in sorted(used))
    return [
        xxh3_64_hexdigest(
            raw + lut + struct.pack("<HHIHBB", full_width, height, 32768, stride // 8, 0, fmt)
        )
        for fmt in (0, 2)
    ]
