"""Build-time only. Compile the pinned MIT ROM decoder into a self-contained helper."""

import json, subprocess, sys, tempfile, shutil
from pathlib import Path

here = Path(__file__).resolve().parent
decomp = Path(sys.argv[1]).resolve()
target = (
    subprocess.check_output(["rustc", "-vV"], text=True)
    .split("host: ")[1]
    .splitlines()[0]
)
out = here.parent / "src-tauri" / "binaries"
out.mkdir(exist_ok=True)
revision = "38f3c3348cf5dbeeb0a0b191f3f4576c85a97bc7"


def source(name):
    return subprocess.check_output(
        ["git", "-C", str(decomp), "show", revision + ":" + name]
    )


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    (root / "scripts").mkdir()
    (root / "scripts/__init__.py").touch()
    import zipfile, io

    archive = subprocess.check_output(
        ["git", "-C", str(decomp), "archive", "--format=zip", revision, "scripts"]
    )
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        for path in bundle.namelist():
            if path.endswith(".py") and path.count("/") == 1:
                (root / path).write_bytes(bundle.read(path))
    (root / "rzip_layouts.json").write_bytes(source("config/rzip_layouts.json"))
    data = json.loads(source("config/model-semantic-names.json"))
    names = {
        "%02d-%04d-%02d" % (model["bank"], model["entry"], model["segment"]): model["name"]
        for model in data["models"]
    }
    (root / "names.json").write_text(json.dumps(names))
    for name in ("reader.py", "mesh.py", "tiles.py"):
        shutil.copyfile(here / name, root / name)
    subprocess.run(
        [
            sys.executable,
            "-m",
            "PyInstaller",
            "--onefile",
            "--noupx",
            "--name",
            "rom-reader",
            "--add-data",
            "names.json:.",
            "--add-data",
            "rzip_layouts.json:config",
            "--exclude-module",
            "tkinter",
            "reader.py",
        ],
        cwd=root,
        check=True,
    )
    suffix = ".exe" if sys.platform == "win32" else ""
    shutil.copy2(
        root / "dist" / ("rom-reader" + suffix), out / ("rom-reader-" + target + suffix)
    )
