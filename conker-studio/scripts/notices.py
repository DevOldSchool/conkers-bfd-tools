"""Rebuild desktop notices from npm ci and cargo fetch --locked (all targets)."""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
EXTRA = ROOT / "scripts/licenses"
OUTPUT = ROOT / "src-tauri/THIRD-PARTY-NOTICES.txt"
LICENSE = re.compile(r"^(licen[cs]e|copying|notice|copyright|unlicense)", re.I)
VERSION = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text())["version"]
HEADER = f"""Conker Studio | Third-party notices

This inventory covers desktop JavaScript dependencies, bundled components and
the full Cargo lockfile. It includes build tools and platform-specific crates
that may be absent from your installation. Identical texts are grouped below.

Rust sources, including MPL components, are available by name and version at
https://crates.io/crates/NAME/VERSION (use Download). The source distribution
includes Cargo.lock. Run cargo fetch --locked from conker-studio/src-tauri
to obtain the original crates for all targets.

Audio decoder
Studio uses mpg123 via mpg123-decoder. The wrapper uses the MIT license.
mpg123 is copyright (c) 1995-2020 by Michael Hipp and others, free software
under the terms of the LGPL v2.1. This library and its use in Studio are
covered by that license. The full license is included below.

You may modify Studio for your own use, replace or relink mpg123 and reverse
engineer Studio to debug those modifications. No warranty is provided.
Download the matching Studio and mpg123 source, including build scripts and
relinking instructions in conker-studio/MPG123.md, from this release:
https://github.com/DevOldSchool/conkers-bfd-tools/releases/download/v{VERSION}/Conker-Studio-{VERSION}-source.tar.gz

Wrapper and build scripts:
https://github.com/eshaz/wasm-audio-decoders/tree/8f2428c1cd96b54dab74836c8471ff75fe35cbee
mpg123 source:
https://github.com/madebr/mpg123/tree/08247b317163175e62035893af3ff9e71a5dfefd
"""


def read(path):
    return path.read_text(encoding="utf-8-sig")


def texts(folder):
    return [read(file) for file in sorted(folder.iterdir()) if file.is_file() and LICENSE.match(file.name)]


def rust_texts(name, folder):
    if name == "r-efi":
        # Both locked versions put the actual license and copyrights in AUTHORS.
        terms, marker, contacts = read(folder / "AUTHORS").partition(
            "\nAUTHORS: (ordered alphabetically)\n"
        )
        if (
            not marker
            or "COPYRIGHT:" not in terms
            or "copyright" in contacts.lower()
            or any(line.strip() and "@" not in line for line in contacts.splitlines())
        ):
            raise ValueError("Review r-efi AUTHORS before updating notices")
        return [terms, *texts(folder)]

    licenses = texts(folder)
    # Only remove optional contact fields from reviewed attributions. New
    # addresses elsewhere must remain visible to the repository privacy check.
    if name in {"adler2", "dbus", "libdbus-sys", "strsim", "webkit2gtk", "webkit2gtk-sys"}:
        return [
            re.sub(r"(?m)^([ \t]*Copyright [^\n<>]+) <[^<>\s]+@[^<>\s]+>", r"\1", text)
            for text in licenses
        ]
    if name == "cesu8":
        # Two addresses wrap onto the line after the credited name.
        return [
            re.sub(r"(Rich Geldreich|Jason Evans)\n +<[^<>\s]+@[^<>\s]+>", r"\1", text)
            for text in licenses
        ]
    return licenses


def javascript():
    packages = json.loads(read(ROOT / "package-lock.json"))["packages"]
    # The optional stdio server is run from source, outside the desktop bundle.
    pending = set(packages[""]["dependencies"]) - {"@modelcontextprotocol/sdk"}
    seen = set()
    while pending:
        name = pending.pop()
        if name in seen:
            continue
        seen.add(name)
        folder = ROOT / "node_modules" / name
        meta = json.loads(read(folder / "package.json"))
        version = meta["version"]
        if version != packages["node_modules/" + name]["version"]:
            raise ValueError(f"Run npm ci before generating notices for {name}")
        for dep in meta.get("dependencies", {}):
            if (folder / "node_modules" / dep).exists():
                raise ValueError(f"Review nested dependency {name}/{dep}")
            if dep not in seen:
                pending.add(dep)
        licenses = texts(folder)
        if name in {"mpg123-decoder", "@wasm-audio-decoders/common"}:
            if version != {"mpg123-decoder": "1.0.3", "@wasm-audio-decoders/common": "9.0.7"}[name]:
                raise ValueError("Review embedded audio sources and update their notices")
            licenses.append("Copyright (c) Ethan Halsall and contributors\n\n" + read(EXTRA / "MIT.txt"))
        yield f"npm: {name} {version} ({meta['license']})", licenses


def rust():
    metadata = subprocess.check_output(
        ["cargo", "metadata", "--locked", "--offline", "--format-version", "1"],
        cwd=ROOT / "src-tauri",
    )
    crates = json.loads(metadata)["packages"]
    folders = {package["name"]: Path(package["manifest_path"]).parent for package in crates}
    # These subcrates omit the workspace's license files from their archives.
    siblings = {
        "alloc-stdlib": "alloc-no-stdlib",
        "jni-sys-macros": "jni-sys",
        "libappindicator-sys": "libappindicator",
        "selectors": "cssparser",  # standard MPL 2.0 text
        "winapi-i686-pc-windows-gnu": "winapi",
        "winapi-x86_64-pc-windows-gnu": "winapi",
    }
    for package in crates:
        name = package["name"]
        if name == "conker-studio":
            continue
        licenses = rust_texts(name, Path(package["manifest_path"]).parent)
        if not licenses:
            if name in siblings:
                licenses = texts(folders[siblings[name]])
            elif name in {"dlopen2", "dlopen2_derive"}:
                licenses = [read(EXTRA / "dlopen2-LICENSE.txt")]
            elif name.startswith("webview2-com"):
                licenses = [read(EXTRA / "webview2-rs-LICENSE.txt")]
            elif name.startswith("objc2") or name in {"block2", "dispatch2"}:
                licenses = ["Copyright (c) Mads Marquart and objc2 contributors\n\n" + read(EXTRA / "MIT.txt")]
            elif name in {"ndk", "ndk-context", "ndk-sys"}:
                licenses = [read(EXTRA / "MIT.txt")]
        yield f"Rust: {name} {package['version']} ({package['license']})", licenses


def generate():
    puff = read(ROOT / "node_modules/@wasm-audio-decoders/common/src/puff/puff.h")
    # The final contact line follows all three zlib conditions. The original
    # puff.h in the corresponding source archive stays byte-for-byte intact.
    puff_notice = re.sub(
        r"\n\n  Mark Adler +[^@\s]+@\S+\n \*/\Z", "\n */", puff[:puff.index("*/") + 2]
    )
    groups = defaultdict(set)
    for component, licenses in [
        ("Lucide icons (ISC and MIT)", [read(ROOT / "src/components/Icon/lucide-license.txt")]),
        ("mpg123 (LGPL-2.1)", [read(EXTRA / "mpg-COPYING.txt")]),
        ("Emscripten runtime", [read(EXTRA / "emscripten.txt")]),
        ("puff (zlib)", [puff_notice]),
        *javascript(), *rust(),
    ]:
        if not licenses or not all(text.strip() for text in licenses):
            raise ValueError(f"Missing license for {component}")
        for text in licenses:
            normalized = "\n".join(line.rstrip() for line in text.splitlines()).strip()
            groups[normalized].add(component)
    sections = [HEADER]
    for text, names in sorted(groups.items(), key=lambda item: (sorted(item[1]), item[0])):
        sections.append("\n".join(sorted(names)) + "\n\n" + text + "\n")
    return ("\n" + "=" * 76 + "\n\n").join(sections).encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    expected = generate()
    if parser.parse_args().check:
        if OUTPUT.read_bytes() != expected:
            raise SystemExit("Stale third-party notices. Run python3 scripts/notices.py")
    else:
        OUTPUT.write_bytes(expected)
