"""Generate only the reviewed US image layout descriptors, or check every PNG.

Run with a matching decompilation checkout (same revision as layout.py) containing
its own roms/baserom.us.z64. No compressor, compiler or game build is required.
"""
import argparse
from collections import defaultdict
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
from types import SimpleNamespace

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("decomp", type=Path)
parser.add_argument("--check", type=Path, help="verify PNGs from a built Studio executable")
args = parser.parse_args()
root = args.decomp.resolve()
rev = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()
if rev != "38f3c3348cf5dbeeb0a0b191f3f4576c85a97bc7":
    parser.error("Use the pinned US reference revision from layout.py")
sys.path.insert(0, str(root))
from scripts import font_assets, sprite_build, sprite_codec, texture_build, texture_catalog

path = root / "roms/baserom.us.z64"
rom, rows = texture_build.reviewed_textures(root)
layout, entries, _ = texture_catalog.runtime_context(path, rom)
# Subtitles draw these too, but the reference leaves them out: the last frame of
# each sign for a swear word, and the L button. Each has another picture's layout.
rows = list(rows)
by_index = {entries[texture.flat_index].index: (expected, texture) for expected, texture in rows}
for index, like in {0xB7D: 0x50D, 0xC00: 0xBFF, 0x1003: 0x1002, 0x108E: 0x108D, 0x10E3: 0x10E2}.items():
    assert index not in by_index
    expected, before = by_index[like]
    entry = next(entry for entry in entries if entry.index == index)
    assert len(entry.data) == len(before.payload)
    rows.append((expected, SimpleNamespace(
        flat_index=entries.index(entry), payload=entry.data,
        rom_start=entry.start + layout["flat_assets_start"])))
groups = defaultdict(list)
for expected, texture in rows:
    entry = entries[texture.flat_index]
    assert entry.start + layout["flat_assets_start"] == texture.rom_start
    assert entry.data == texture.payload
    planes, _ = texture_build.source_images(expected)
    for level, (_, plane, offset, size) in enumerate(planes):
        contract = plane.get("source_contract", {})
        fmt = contract.get("format", "ci4")
        palette = len(texture.payload) - {"ci4": 32, "ci8": 512}.get(fmt, 0)
        key = (contract.get("family", "square"), fmt.upper(), contract.get("width", 64),
               contract.get("height", 64), offset, palette if fmt.startswith("ci") else 0,
               plane["row_layout"] != "linear", contract.get("source_origin") != "top-left", level)
        groups[key].append(entry.index)
descriptors = [[*key, ids] for key, ids in groups.items()]
output = Path(__file__).resolve().parents[1] / "src-tauri/src/native/pictures.json"
data = json.dumps([descriptors, list(sprite_build.ENCODERS)], separators=(",", ":")) + "\n"

if not args.check:
    output.write_text(data)
    sys.exit()

from PIL import Image
assert output.read_text() == data, "stale picture layout"
reader = subprocess.Popen([args.check.resolve(), "--catalogue", path],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE)


def receive():
    length, = struct.unpack("<I", reader.stdout.read(4))
    return reader.stdout.read(length)


def compare(key, reference):
    reader.stdin.write((key + "\n").encode())
    reader.stdin.flush()
    actual = Image.open(io.BytesIO(receive())).convert("RGBA")
    assert actual.size == reference.size, key
    assert actual.tobytes() == reference.convert("RGBA").tobytes(), key
    remaining.remove(key)


try:
    receive()
    remaining = {row["image"] for row in json.loads(receive())["pictures"]}
    count = len(remaining)
    for expected, texture in rows:
        idx = entries[texture.flat_index].index
        planes, palette_size = texture_build.source_images(expected)
        for level, (_, plane, offset, size) in enumerate(planes):
            payload = texture.payload[offset:offset+size]
            if palette_size and plane["source_contract"]["format"].startswith("ci"):
                payload += texture.payload[-palette_size:]
            png = texture_build.source_png(payload, plane)
            compare(f"flat-{idx}-{level}.png", Image.open(io.BytesIO(png)))

    archive = sprite_build.rzip_archive
    game = archive.game_archive(rom, layout["game_start"], layout["game_end"])
    sprite_build.verify_consumers(game, layout)
    bank = next(candidate for candidate in archive.parse_asset_banks(rom, layout["asset_table"])
                if candidate.index == 0)
    for entry in archive.parse_asset_entries(rom, bank):
        if entry.index not in sprite_build.ENCODERS:
            continue
        start = 0x80095CE0 - layout["game_data_vram"] + 10 * entry.index
        _, frames, length, _, _, width, _ = struct.unpack_from(">BBHhhBB", game.data, start)
        height = length * 2 // (width * 5)
        payload = rom[entry.start:entry.end]
        if entry.compressed:
            payload = archive.decode_rzip_chunk(payload).data
        for frame in range(frames):
            raw = payload[frame * length : (frame+1) * length]
            for fmt, png in sprite_codec.decode_frame(raw, width, height).items():
                # The reference keeps rows in storage order, which starts at the bottom of
                # the sprite. Studio shows sprites upright.
                reference = Image.open(io.BytesIO(png)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
                compare(f"sprite-{entry.index}-{frame}-{fmt.upper()}.png", reference)
    glyphs, _ = font_assets.parse_font_table(rom, layout["font_start"], layout["font_count"],
                                             layout["font_storage_end"])
    for glyph in glyphs:
        reference = Image.frombytes("L", (glyph.width, glyph.height), glyph.pixels)
        compare(f"glyph-{glyph.codepoint}.png", reference)
    assert not remaining
    print(f"{count} source planes, sprite frames and glyphs match the reference pixel for pixel")
finally:
    reader.stdin.close()
    assert reader.wait() == 0
