"""Regenerate US model descriptions from the pinned decomp inspection gallery."""

import argparse
import json
import math
import re
import subprocess
from itertools import permutations
from pathlib import Path

REVISION = "7d5503e1c5938a8ac81412df579ce3479a0cec7b"
SOURCE = Path(__file__).resolve().parents[1] / "src-tauri" / "src"
OUTPUT = SOURCE / "model_suggestions.json"
MODEL_PATH = re.compile(r"/us-bank-(\d{2})-preview/geometry/(\d{4})-(\d{2})\.gltf$")
ROM_SUFFIX = re.compile(r" — ROM (?:bank )?(\d{2}) / (\d{4})(?: / (\d{2}))?$")
EQUIVALENT = re.compile(
    r"Same exported geometry, textures and glTF presentation as ([\w-]+),"
)

# Describe the visible model without claiming the animal's identity or in-game use.
DESCRIPTIONS = {
    "01-0038-00": "Rib cage and tail",
    "01-0182-00": "Rib cage and tail",
    "01-0170-00": "Pikachu tail",
    "09-0153-00": "Military laptop — first screen frame",
}

# These descriptions identify a colour, loose fragment or uncertain object
# rather than the model. Keep them as search hints, including on exact copies.
# Review by full ID so e.g. a clearly identifiable broken part keeps its name.
HINT_ONLY = {
    # Character fragments and unidentified mechanisms.
    "01-0009-00",
    "01-0027-00",
    "01-0037-00",
    "01-0039-00",
    "01-0051-00",
    "01-0096-00",
    "01-0115-00",
    "01-0126-00",
    "01-0148-00",
    "01-0149-00",
    "01-0172-00",
    # Loose props and bases.
    "03-0036-00",
    "03-0037-00",
    "03-0053-00",
    "03-0070-00",
    "03-0112-00",
    # Scene layers, unnamed rooms and mechanisms.
    "04-0004-07",
    "04-0004-08",
    "04-0006-05",
    "04-0006-08",
    "04-0007-08",
    "04-0010-09",
    "04-0012-29",
    "04-0019-17",
    "04-0035-08",
    "04-0035-10",
    "04-0035-11",
    "04-0035-12",
    "04-0035-13",
    "04-0035-14",
    "04-0036-00",
    "04-0040-08",
    "04-0052-00",
    "04-0058-08",
    "04-0063-00",
    # Unresolved attachments, effect layers and debris.
    "09-0021-00",
    "09-0040-00",
    "09-0045-00",
    "09-0049-00",
    "09-0060-00",
    "09-0074-00",
    "09-0086-00",
    "09-0087-00",
    "09-0098-00",
    "09-0115-00",
    "09-0128-00",
    "09-0140-00",
    "09-0149-00",
    "09-0160-00",
    "09-0183-00",
    "09-0191-00",
    "09-0194-00",
    "09-0198-00",
    "09-0199-00",
    "09-0200-00",
    "09-0203-00",
    "09-0204-00",
    "09-0205-00",
    "09-0206-00",
    "09-0207-00",
    "09-0210-00",
    "09-0211-00",
    "09-0212-00",
    "09-0213-00",
    "09-0214-00",
    "09-0215-00",
    "09-0216-00",
    "09-0217-00",
    "09-0218-00",
    "09-0219-00",
    "09-0229-00",
    "09-0269-00",
    "09-0270-00",
    "09-0273-00",
    "09-0275-00",
    "09-0304-00",
    "09-0305-00",
    "09-0316-00",
    "09-0343-00",
    "09-0369-00",
    "09-0381-00",
    "09-0384-00",
    "09-0385-00",
    "09-0386-00",
    "09-0387-00",
    "09-0388-00",
    "09-0389-00",
    "09-0390-00",
    "09-0391-00",
    "09-0393-00",
    "09-0427-00",
}

# Rechecked from additional views in the viewer. Describe what is visible
# without inferring an owner, game action or exact weapon from texture IDs.
VISUAL_LABELS = {
    "01-0081-00": "Hazard-striped base with exposed wires",
    "01-0099-00": "Mechanical hand with exposed wires",
    "01-0124-00": "Yellow pigtails and blue dress",
    "01-0167-00": "Coiled rope with trainers",
    "09-0063-00": "Green cylinder with hazard stripes",
    "09-0132-00": "Pair of blue eyes",
    "09-0145-00": "Wooden shaft with diamond-shaped point",
    "09-0147-00": "Rifle with bayonet — first texture preset",
    "09-0344-00": "Orange fire swirl",
}

# Attachments whose bodies also align with a reviewed gallery weapon.
# The compact rifle sling has six extra triangles in the attachment.
SHAPE_MATCHES = {
    "09-0102-00": ("Shotgun attachment", "03-0094-00", 57, None),
    "09-0146-00": ("Rifle attachment — compact model", "03-0054-00", 79, 3111),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def config(decomp, name):
    path = f"{REVISION}:config/model-{name}.json"
    return json.loads(subprocess.check_output(["git", "-C", decomp, "show", path]))


def centered_faces(cache, key, exclude):
    faces = []
    for part in json.loads((cache / f"{key}.json").read_bytes())["parts"]:
        if part["texture"] == exclude:
            continue
        indices = part["indices"]
        for i in range(0, len(indices), 3):
            xyz = [part["vertices"][index][:3] for index in indices[i : i + 3]]
            faces.append((part["texture"], xyz))
    vertices = [vertex for _, face in faces for vertex in face]
    center = [sum(axis) / len(axis) for axis in zip(*vertices)]
    return [
        (tex, [tuple(value - middle for value, middle in zip(vertex, center)) for vertex in face])
        for tex, face in faces
    ]


def check_shape(cache, key, reference, count, exclude):
    # Fixed bind-space alignments for these two reviewed pairs only. The
    # attachments are twice the scale, with rounded integer vertex positions.
    def align(x, y, z):
        if reference == "03-0054-00":
            return -2 * z, -2 * x, 2 * y
        return 2 * x, 0.945 * y - 1.763 * z, 1.763 * y + 0.945 * z

    source = centered_faces(cache, reference, exclude)
    target = centered_faces(cache, key, exclude)
    require(len(source) == len(target) == count, f"Unexpected face count: {key}")
    for texture, face in source:
        aligned = [align(*vertex) for vertex in face]
        matches = [
            i
            for i, (tex, candidate) in enumerate(target)
            if tex == texture
            and any(
                all(math.dist(left, right) <= 2.5 for left, right in zip(aligned, order))
                for order in permutations(candidate)
            )
        ]
        require(len(matches) == 1, f"Ambiguous or missing weapon face: {key}")
        target.pop(matches[0])


def supersedes(card, previous):
    # The decomp retains historical registry wording even after a reviewed
    # gallery correction. A differing label alone may just be a style change.
    return card.get("identification", {}).get("basis") == "visual-reference" and any(
        ROM_SUFFIX.sub("", alias)
        == "Former label: " + previous.removesuffix(" (UI model)")
        for alias in card.get("aliases", [])
    )


def generate(decomp, cache):
    layout = json.loads((SOURCE / "native/us.json").read_bytes())[0]
    ids = {f"{bank:02d}-{entry:04d}-{segment:02d}" for bank, entry, segment, *_ in layout}
    registry = json.loads((SOURCE / "native/names.json").read_bytes())
    require(
        len(ids) == len(layout) == 1485 and registry.keys() <= ids,
        "Unexpected US library",
    )
    cases = config(decomp, "validation")["render_cases"]
    paths = {case["id"]: case["source"] for case in cases}
    require(len(paths) == len(cases), "Duplicate render case")
    cards = {}
    available = ids.copy()
    suggestions = {}
    updated = set()
    for card in config(decomp, "inspection")["models"]:
        # The inspection slug can differ from the actual render case. Only a
        # single-model glTF path identifies a bank, entry and segment.
        path = paths[card["render_case"]]
        if "/rom-scene-assemblies/" in path:
            continue
        match = MODEL_PATH.search(path)
        require(match, f"Unknown model path: {path}")
        key = "-".join(match.groups())
        require(
            key in available and card["name"] not in cards,
            f"Invalid gallery key: {key}",
        )
        available.remove(key)
        cards[card["name"]] = key
        previous = registry.get(key)
        if previous and supersedes(card, previous):
            updated.add(key)
        elif previous and key not in HINT_ONLY:
            continue
        label = card["label"]
        if re.fullmatch(r"Scene \d+ / \d+|Attachment bank \d+ / \d+", label):
            continue
        suffix = ROM_SUFFIX.search(label)
        if suffix:
            require("-".join(suffix.groups("00")) == key, f"Label mismatch: {key}")
            label = label[: suffix.start()]
        label = DESCRIPTIONS.get(key, label)
        require(label.strip() and label != "Unnamed", f"Missing description: {key}")
        if key in HINT_ONLY:
            suggestions[key] = {"nameHint": previous or label}
        elif key in SHAPE_MATCHES:
            name, reference, count, exclude = SHAPE_MATCHES[key]
            if cache:
                check_shape(cache, key, reference, count, exclude)
            suggestions[key] = {
                "name": name,
                "visualId": reference,
                "formerName": label,
            }
        elif key in VISUAL_LABELS:
            suggestions[key] = {
                "name": VISUAL_LABELS[key],
                "visualId": key,
                "formerName": label,
            }
        else:
            suggestions[key] = {"name": label, "galleryId": key}
            if previous:
                suggestions[key]["formerName"] = previous

    require(len(updated) == 45, "Review the superseded registry names")
    require(
        len(suggestions.keys() - registry.keys()) == 607, "Unexpected gallery coverage"
    )
    require(
        HINT_ONLY <= suggestions.keys() and HINT_ONLY.isdisjoint(updated),
        "Review uncertain descriptions",
    )
    require(
        VISUAL_LABELS.keys() | SHAPE_MATCHES.keys()
        == {key for key, suggestion in suggestions.items() if "visualId" in suggestion},
        "Review visual descriptions",
    )
    # Only the review's explicit appearance equivalences qualify. Do not
    # infer other matches from shared textures or chains of similar meshes.
    for raw, review in config(decomp, "batch-reviews")["models"].items():
        match = EQUIVALENT.match(review["reason"])
        if not match or review["decision"] != "review-deferred":
            continue
        key = raw.replace(":", "-")
        original = cards[match[1]]
        require(
            key in available and key not in registry,
            f"Conflicting match: {key}",
        )
        available.remove(key)
        if cache:
            require(
                (cache / f"{key}.json").read_bytes()
                == (cache / f"{original}.json").read_bytes(),
                f"Different viewer models: {key}, {original}",
            )
        source = suggestions.get(original, {})
        if "nameHint" in source:
            suggestions[key] = {"nameHint": source["nameHint"]}
        else:
            suggestions[key] = {
                "name": source.get("name") or registry[original],
                "galleryId": original,
            }

    require(
        len(suggestions.keys() | registry.keys()) == 905 and len(registry) == 267,
        "Review the model coverage",
    )
    return suggestions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("decomp", type=Path)
    parser.add_argument(
        "--cache", type=Path, help="Also check identical exports and weapon geometry"
    )
    parser.add_argument("--check", action="store_true", help="Verify without writing")
    args = parser.parse_args()
    suggestions = generate(args.decomp, args.cache)
    rows = [
        f'  "{key}": {json.dumps(row, ensure_ascii=False)}'
        for key, row in sorted(suggestions.items())
    ]
    data = "{\n" + ",\n".join(rows) + "\n}\n"
    if args.check:
        require(
            OUTPUT.read_text(encoding="utf-8") == data, f"Out of date: {OUTPUT.name}"
        )
    else:
        OUTPUT.write_text(data, encoding="utf-8")
    hints = sum("nameHint" in row for row in suggestions.values())
    print(
        f"{905 - hints} built-in titles, {580 + hints} ID titles ({hints} with search hints)"
    )


if __name__ == "__main__":
    main()
