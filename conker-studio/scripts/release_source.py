"""Validate release inputs and package the tracked Studio source at HEAD."""

import gzip
import json
import shutil
import tempfile
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tomllib


def release_version(studio: Path, ref: str, draft: bool) -> str:
    native = studio / "src-tauri"
    version = json.loads((native / "tauri.conf.json").read_bytes())["version"]
    cargo = tomllib.loads((native / "Cargo.toml").read_text(encoding="utf-8"))
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version):
        raise ValueError("Expected a numeric major.minor.patch version")
    if cargo["package"]["version"] != version:
        raise ValueError("Cargo.toml and tauri.conf.json versions differ")
    if ref.startswith("refs/tags/") and ref != f"refs/tags/v{version}":
        raise ValueError(f"The release tag must be v{version}")
    if draft and ref != "refs/heads/main":
        raise ValueError("Manual drafts must be built from main")
    return version


def archive_source(studio: Path, version: str, *, decoder) -> None:
    output = studio / "packages"
    output.mkdir()
    prefix = f"Conker-Studio-{version}"
    with tempfile.TemporaryDirectory(dir=output) as temp:
        archive = Path(temp) / "source.tar"
        tracked_source(studio, archive, prefix)
        with tarfile.open(archive, "a") as source:
            decoder(source, prefix)
        compressed = Path(temp) / "source.tar.gz"
        with archive.open("rb") as raw, gzip.open(compressed, "wb") as dest:
            shutil.copyfileobj(raw, dest)
        compressed.rename(output / f"{prefix}-source.tar.gz")


def tracked_source(studio, archive, prefix):
    subprocess.run(
        [
            "git", "archive", "--format=tar", f"--prefix={prefix}/",
            f"--output={archive}", "HEAD", "--", "LICENSE", "README.md",
            ".gitignore", ".gitattributes", "SECURITY.md", ".github/scripts/check_tree.py",
            ".github/workflows/ci.yml", ".github/workflows/release.yml", "AGENTS.md", "conker-studio",
        ],
        cwd=studio.parent,
        check=True,
    )
    # Reject local data even if someone force-added it to Git.
    with tarfile.open(archive) as source:
        for member in source:
            if member.isdir():
                continue
            path = Path(member.name).relative_to(prefix)
            if not member.isfile() or set(path.parts) & {
                "target", "dist", "node_modules", ".idea", ".venv", "packages", "__pycache__"
            }:
                raise ValueError(f"Unexpected source archive entry: {path}")
            if path.as_posix() in {
                "conker-studio/src-tauri/icon.ico", "conker-studio/src-tauri/icon.png"
            }:
                continue
            if path.as_posix() in {
                "conker-studio/docs/screenshots/models.png",
                "conker-studio/docs/screenshots/animation.png",
                "conker-studio/docs/screenshots/scenes.png",
                "conker-studio/docs/screenshots/audio.png",
            }:
                if source.extractfile(member).read(8) != b"\x89PNG\r\n\x1a\n":
                    raise ValueError(f"Invalid screenshot: {path}")
                continue
            if path.name not in {"LICENSE", ".gitignore", ".gitattributes"} and path.suffix not in {
                ".c", ".html", ".json", ".lock", ".md", ".py", ".rs", ".scss",
                ".sh", ".toml", ".ts", ".tsx", ".txt", ".yml",
            }:
                raise ValueError(f"Unexpected source file: {path}")
            data = source.extractfile(member).read()
            if b"\0" in data:
                raise ValueError(f"Unexpected binary: {path}")
            data.decode("utf-8")


if __name__ == "__main__":
    from mpg123_source import add_decoder

    root = Path.cwd()
    version = release_version(root, os.environ["GITHUB_REF"], os.getenv("DRAFT") == "true")
    archive_source(root, version, decoder=add_decoder)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as outputs:
        print(f"version={version}", file=outputs)
