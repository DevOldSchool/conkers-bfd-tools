"""Add sources to the Studio release archive for the exact decoder shipped by Studio."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = "08247b317163175e62035893af3ff9e71a5dfefd"
WRAPPER = "8f2428c1cd96b54dab74836c8471ff75fe35cbee"
LIBRARY_SHA256 = "78d3d63e8786a232bd1a1658399baed52b043e1c7d6f57ae35406d0597308350"
WASM_JS_SHA256 = "8049f11cca486999538aa1b296ad18508d49d182a16cd6e1835f00148075db1a"


def checked(data, expected, name):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Unexpected decoder source or build: {name}")
    return data


def fetch(url, digest):
    data = subprocess.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location",
        "--proto", "=https", "--max-time", "60", "--retry", "3",
        "--max-filesize", "2097152", url,
    ])
    return checked(data, digest, url)


def wrapper_file(item):
    path, digest = item
    url = f"https://raw.githubusercontent.com/eshaz/wasm-audio-decoders/{WRAPPER}/{path}"
    return path, fetch(url, digest)


def verify_decoder():
    module = ROOT / "node_modules/mpg123-decoder/src/EmscriptenWasm.js"
    checked(module.read_bytes(), WASM_JS_SHA256, module.name)
    sources = json.loads((ROOT / "scripts/licenses/decoder-sources.json").read_text())
    for name in ("mpg123-decoder", "common"):
        npm = name if name != "common" else "@wasm-audio-decoders/common"
        for path, digest in sources.items():
            prefix = f"src/{name}/"
            if path.startswith(prefix) and path.endswith(".js"):
                file = ROOT / "node_modules" / npm / path.removeprefix(prefix)
                if path.endswith(("/emscripten-pre.js", "/emscripten-post.js")):
                    continue
                checked(file.read_bytes(), digest, path)
    return sources


def add_decoder(archive, prefix):
    sources = verify_decoder()
    library = fetch(f"https://codeload.github.com/madebr/mpg123/tar.gz/{LIBRARY}", LIBRARY_SHA256)
    prefix += "/mpg123-source"

    def add(path, data, mode=0o644):
        if Path(path).is_absolute() or ".." in Path(path).parts:
            raise ValueError(f"Unsafe source path: {path}")
        entry = tarfile.TarInfo(f"{prefix}/{path}")
        entry.size = len(data)
        entry.mode = mode
        archive.addfile(entry, io.BytesIO(data))

    # Keep the original sources and configuration scripts. Never unpack onto the host.
    with tarfile.open(fileobj=io.BytesIO(library), mode="r:gz") as upstream:
        for member in upstream:
            if member.isdir():
                continue
            path = Path(member.name).relative_to(f"mpg123-{LIBRARY}")
            if not member.isfile() or ".." in path.parts:
                raise ValueError(f"Unexpected mpg123 archive entry: {path}")
            add(f"modules/mpg123/{path}", upstream.extractfile(member).read(), member.mode & 0o755)
    # Exclude unrelated decoders, demos, recordings and compiled wrapper bundles.
    with ThreadPoolExecutor(max_workers=4) as pool:
        for path, data in pool.map(wrapper_file, sources.items()):
            add(path, data, 0o755 if path.endswith(".sh") else 0o644)
