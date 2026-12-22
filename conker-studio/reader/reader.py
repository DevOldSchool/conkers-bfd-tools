"""Offline ROM importer. Only generated cache entries survive the temporary workspace."""

import sys, json, hashlib, tempfile, zipfile, shutil, re
from pathlib import Path
from collections import defaultdict
from io import BytesIO
from scripts import (
    rzip_archive,
    texture_assets,
    texture_native,
    texture_ci8,
    texture_rgba16,
    model_assets,
)
from scripts.rzip_extract import load_layout
from mesh import convert, save
from tiles import hashes, odd_ci4
from PIL import Image


# Weights are estimated seconds on the reference Mac. Counts come from the decoder.
def progress(text, done, total):
    print(f"{done:.3f}|{total}|{text}", flush=True)


def decode(rom, root, tmp, total, *, layout_only=False):
    # Bound raw-deflate lookahead instead of copying the archive remainder for every entry.
    def stream(blob):
        offset = index = 0
        while offset < len(blob):
            size = 65536
            while True:
                try:
                    chunk = rzip_archive.decode_rzip_chunk(blob[offset : offset + size])
                    break
                except ValueError:
                    if offset + size >= len(blob):
                        raise
                    size *= 2
            end = offset + chunk.consumed
            yield rzip_archive.FlatRzipEntry(index, offset, end, chunk.data)
            offset = end
            index += 1

    texture_assets.iter_flat_rzip_entries = stream
    tex = tmp / "textures"
    for i, (family, extract) in enumerate(
        [
            ("us", texture_assets.extract_textures),
            ("us-1056-proven", texture_assets.extract_rectangular_textures),
            ("us-ci8-proven", texture_ci8.extract),
            ("us-rgba16-proven", texture_rgba16.extract),
            ("us-native-proven", texture_native.extract),
            ("us-tiled-views", texture_assets.extract_tiled_views),
        ]
    ):
        progress(f"Reading ROM textures · {i+1} of 6", 1 + i * 1.5, total)
        extract("us", rom, tex / family, False)
    payloads = None
    index = defaultdict(set)
    mapping = {}
    encode = model_assets.encode_gltf
    for bank, start, split, end, count in [
        (1, 10, 37, 43, 183),
        (3, 43, 44.6, 45, 77),
        (4, 45, 54, 58, 765),
        (9, 58, 62, 63, 462),
    ]:
        stage = f"Decoding models · Bank {bank:02}"
        progress(stage, start, total)
        seen = set()

        def track(entry, segment, *args, **kwargs):
            result = encode(entry, segment, *args, **kwargs)
            seen.add((entry, segment))
            completed = min(count, len(seen))
            progress(
                f"{stage} · {completed} of {count}", start + (split - start) * completed / count, total
            )
            return result

        model_assets.encode_gltf = track
        dest = tmp / f"bank{bank}"
        manifest = model_assets.extract_model_preview(
            "us", rom, tex, dest, False, bank, rom_defaults=bank == 1
        )
        if layout_only:
            continue
        for texture in manifest["textures"]:
            if texture["size"] == 0 and texture["width"] % 2 and texture["format"] in (0, 2):
                if payloads is None:
                    payloads = model_assets.load_flat_asset_payloads(
                        "us", rom, load_layout("us")["normalized_sha1"][0]
                    )
                keys = odd_ci4(texture, payloads[texture["flat_index"]])
                if keys:
                    mapping[Path(texture["file"]).name] = keys
        paths = sorted((dest / "geometry").glob("????-??.gltf"))
        for i, path in enumerate(paths):
            progress(
                f"Caching models · Bank {bank:02} · {i+1} of {len(paths)}",
                split + (end - split) * i / len(paths),
                total,
            )
            out = root / f"{bank:02}-{path.stem}.json"
            convert(path, out)
            if not out.exists():
                continue
            for part in json.loads(out.read_bytes())["parts"]:
                name = part["image"]
                if not name:
                    continue
                if name not in mapping:
                    mapping[name] = hashes(root / name)
                for key in mapping[name]:
                    index[key].add(out.stem)
    if layout_only:
        return
    save(root / "imageHashes.json", mapping)
    save(root / "textures.json", {key: sorted(ids) for key, ids in index.items()})
    shutil.copyfile(Path(__file__).with_name("names.json"), root / "names.json")
    if len(list(root.glob("??-????-??.json"))) != 1485:
        raise ValueError("Incomplete model library")


def replacements(pack, base, out, offset, total):
    archive = None
    try:
        if pack.is_dir():

            def read(name):
                path = (pack / name).resolve()
                if not path.is_relative_to(pack) or path.stat().st_size > 67108864:
                    raise ValueError("Invalid pack path or size")
                return path.read_bytes()

        else:
            archive = zipfile.ZipFile(pack)
            files = [
                file
                for file in archive.namelist()
                if file == "rt64.json" or file.endswith("/rt64.json")
            ]
            if not files:
                raise ValueError("Missing rt64.json")
            prefix = min(files, key=len)[:-9]

            def read(name):
                info = archive.getinfo(prefix + name)
                if info.file_size > 67108864:
                    raise ValueError("Oversized pack entry")
                return archive.read(info)

        database = json.loads(read("rt64.json"))
        if database.get("configuration", {}).get("hashVersion", 5) != 5:
            raise ValueError("Select an RT64 v5 pack")
        entries = {}
        for texture in database["textures"]:
            key = texture.get("hashes", {}).get("rt64", "").lower()
            path = texture.get("path") or key + ".png"
            if path.lower().endswith(".png") and re.fullmatch("[a-f0-9]{16}", key):
                entries[key] = path
        order = {key: index for index, key in enumerate(entries)}
        mapping = json.loads((base / "imageHashes.json").read_bytes())
        selected = {}
        for i, (name, keys) in enumerate(mapping.items()):
            if i % 12 == 0:
                progress(
                    f"Matching HD textures · {i:,} of {len(mapping):,}",
                    offset + 9 * i / len(mapping),
                    total,
                )
            if Path(name).name != name or not name.endswith(".png"):
                raise ValueError("Invalid image key")
            for key in sorted(
                (key for key in keys if key in entries), key=order.get, reverse=True
            ):
                try:
                    with Image.open(
                        BytesIO(read(entries[key])), formats=["PNG"]
                    ) as image:
                        if image.width * image.height > 16777216:
                            continue
                        image.convert("RGBA").transpose(
                            Image.Transpose.FLIP_TOP_BOTTOM
                        ).save(out / name, compress_level=1)
                    selected[name] = key
                    break
                except (KeyError, OSError):
                    continue
        if not selected:
            raise ValueError("No matching RT64 v5 PNG replacements")
        save(out / "selected.json", selected)
        save(
            out / "matches.json",
            {
                name: [key for key in keys if key in entries]
                for name, keys in mapping.items()
                if name in selected
            },
        )
        progress(f"Matched {len(selected):,} HD images", offset + 9, total)
    finally:
        if archive:
            archive.close()


def run(rom, cache, pack):
    if rom.stat().st_size != 67108864:
        raise ValueError("Select a US retail ROM")
    data, kind = rzip_archive.normalize_rom(rom.read_bytes())
    digest = hashlib.sha1(data).hexdigest()
    if digest not in load_layout("us")["normalized_sha1"]:
        raise ValueError("Select a US retail ROM")
    cache.mkdir(parents=True, exist_ok=True)
    base = cache / digest
    with tempfile.TemporaryDirectory(dir=cache) as scratch:
        tmp = Path(scratch)
        offset = 1 if base.exists() else 63
        total = offset + (10 if pack else 0) + 2
        if not base.exists():
            if kind != "z64":
                rom = tmp / "normalized.z64"
                rom.write_bytes(data)
            del data
            out = tmp / "models"
            out.mkdir()
            decode(rom, out, tmp, total)
            out.rename(base)
        hd = None
        if pack:
            pack = pack.resolve()
            progress("Checking HD texture pack", offset, total)
            fingerprint = hashlib.sha256()
            if pack.is_dir():
                for file in sorted(pack.rglob("*")):
                    if file.suffix.lower() in (".json", ".png") and not file.is_symlink():
                        stat = file.stat()
                        fingerprint.update(
                            str(
                                (file.relative_to(pack), stat.st_size, stat.st_mtime_ns)
                            ).encode()
                        )
                fingerprint.update(str(pack).encode())
            else:
                with pack.open("rb") as file:
                    for chunk in iter(lambda: file.read(1048576), b""):
                        fingerprint.update(chunk)
            hd = cache / fingerprint.hexdigest()
            if not hd.exists():
                output = tmp / "hd"
                output.mkdir()
                replacements(pack, base, output, offset + 1, total)
                output.rename(hd)
        progress("Opening models", total - 1, total)
        print(json.dumps([base.name, hd.name if hd else None]), flush=True)


if __name__ == "__main__":
    run(
        Path(sys.argv[1]),
        Path(sys.argv[2]),
        Path(sys.argv[3]) if len(sys.argv) > 3 else None,
    )
