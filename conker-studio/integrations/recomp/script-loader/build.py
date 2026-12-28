"""Rebuild the script loader that Studio puts in every script mod.

Needs clang and ld.lld with MIPS support, plus a Conker Recomp checkout whose
RecompModTool is built. Studio itself never runs these.
"""

import argparse
import base64
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[2] / "src/studio/pack/scriptLoader.json"
MAGIC = b"CST1"
EDIT_BYTES = int(
    re.search(r"EDIT_BYTES (\w+)", (HERE / "loader.c").read_text())[1], 0
)
CFLAGS = """-target mips -mips2 -mabi=32 -O2 -G0 -mno-abicalls -mno-odd-spreg
-mno-check-zero-division -fno-pic -fomit-frame-pointer -ffreestanding
-fno-builtin -nostdinc -Wall -Wextra -Werror""".split()
LDFLAGS = """-nostdlib --unresolved-symbols=ignore-all --emit-relocs -e 0
--no-nmagic""".split()


def build(recomp, clang, lld, *defines):
    tool = recomp / "build/N64Recomp/RecompModTool"
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        (work / "build").mkdir()
        manifest = (HERE / "mod.toml").read_text()
        (work / "mod.toml").write_text(manifest.replace("@REPO@", str(recomp)))
        for command in (
            [clang, *CFLAGS, *defines, "-c", HERE / "loader.c", "-o", "build/loader.o"],
            [lld, *LDFLAGS, "-T", recomp / "mods/mod.ld", "build/loader.o",
             "-o", "build/mod.elf"],
            [tool, "mod.toml", "build"],
        ):
            subprocess.run(command, cwd=work, check=True)
        code = (work / "build/mod_binary.bin").read_bytes()
        symbols = (work / "build/mod_syms.bin").read_bytes()
    start = code.index(MAGIC)
    # The magic word and the count come before the edits.
    end = start + 8 + EDIT_BYTES
    if code.count(MAGIC) != 1 or any(code[start + 4:end]):
        raise SystemExit("The edit table is not empty or not unique")
    return {
        "before": base64.b64encode(code[:start + 4]).decode(),
        "after": base64.b64encode(code[end:]).decode(),
        "symbols": base64.b64encode(symbols).decode(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recomp", type=Path, help="Conker Recomp checkout")
    parser.add_argument("--clang", default=shutil.which("clang"))
    parser.add_argument("--lld", default=shutil.which("ld.lld"))
    parser.add_argument("--check", action="store_true", help="only compare")
    options = parser.parse_args()
    tools = options.recomp.resolve(), options.clang, options.lld
    built = {
        "editBytes": EDIT_BYTES,
        "mod": build(*tools),
        "playtest": build(*tools, "-DPLAYTEST"),
    }
    text = json.dumps(built, indent=2) + "\n"
    if not options.check:
        OUTPUT.write_text(text)
    elif OUTPUT.read_text() != text:
        raise SystemExit(f"{OUTPUT.name} is out of date")


if __name__ == "__main__":
    main()
