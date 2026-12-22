"""Compare a reference US import with a native import using the same archive."""

from collections import Counter
import json
from pathlib import Path
import sys

from PIL import Image


def compare(before, after):
    assert {path.name for path in before.iterdir()} == {path.name for path in after.iterdir()}
    counts = Counter()
    for src in before.iterdir():
        dst = after / src.name
        if src.suffix == ".png":
            with Image.open(src) as expected, Image.open(dst) as actual:
                assert expected.size == actual.size, src.name
                assert (
                    expected.convert("RGBA").tobytes() == actual.convert("RGBA").tobytes()
                ), src.name
            counts["images"] += 1
        else:
            record = json.loads(src.read_bytes())
            current = json.loads(dst.read_bytes())
            if isinstance(current, dict) and "shared" in current:
                shared = current.pop("shared")
                assert not record["clips"]
                assert len(current["clips"]) == len(shared["slots"]) > 0
                counts["shared"] += 1
                current["clips"] = []
            assert record == current, src.name
            if isinstance(record, list):
                counts["tracks"] += 1
            elif "parts" in record:
                counts["models"] += 1
                counts["animated"] += bool(record["clips"])
            else:
                counts[src.name] = len(record)
    print(dict(counts))
    return counts


if __name__ == "__main__":
    old, new, archive = sys.argv[1:]
    rom = "4cbadd3c4e0729dec46af64ad018050eada4f47a"
    base = compare(Path(old) / rom, Path(new) / rom)
    assert (base["models"], base["animated"], base["tracks"], base["images"]) == (
        1485,
        123,
        2621,
        3613,
    )
    assert base["shared"] == 32
    candidate = Path(new) / archive
    if not candidate.exists():
        candidate = Path(new) / "hd"
    hd = compare(Path(old) / archive, candidate)
    assert hd["images"] == hd["matches.json"] == hd["selected.json"] > 0
