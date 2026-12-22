"""Maintainer tool. Reproduce the US format and material tables from the pinned reference.
Run in a separate process. No vertex, index, pixel or keyframe arrays are retained.
"""

import inspect, json, re, sys, subprocess, tempfile, zipfile, io
from dataclasses import replace
from pathlib import Path
from PIL import Image

revision = "38f3c3348cf5dbeeb0a0b191f3f4576c85a97bc7"
decomp, rom, out = map(Path, sys.argv[1:])
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as temporary:
    workspace = Path(temporary)
    archive = subprocess.check_output(
        [
            "git",
            "-C",
            str(decomp),
            "archive",
            "--format=zip",
            revision,
            "scripts",
            "config/rzip_layouts.json",
            "config/model-semantic-names.json",
        ]
    )
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        for path in bundle.namelist():
            if path.endswith((".py", ".json")):
                bundle.extract(path, workspace)
    sys.path.insert(0, temporary)
    import reader
    from scripts import model_assets

    records = []
    orig = model_assets.encode_gltf

    def trace(*args, **kwargs):
        bound = inspect.signature(orig).bind(*args, **kwargs)
        bound.apply_defaults()
        arguments = bound.arguments
        geometry = arguments["geometry"]
        result = orig(*args, **kwargs)
        gltf = json.loads(result[0])
        if gltf.get("meshes"):
            runs = []
            for run in geometry.material_runs:
                uv = None
                if run.texture_enabled and run.texture_coordinates_proven:
                    if run.preview_coordinate_state:
                        tile, bounds, dimensions = run.preview_coordinate_state
                        run = replace(
                            run,
                            render_tile=tile,
                            tile_bounds=bounds,
                            texture_dimensions=dimensions,
                            preview_coordinate_state=None,
                        )
                    state = model_assets.texture_coordinate_state(run)
                    uv = [
                        state[field]
                        for field in "scale_s scale_t shift_s shift_t uls ult width height".split()
                    ]
                runs.append([run.first_face, run.face_count, uv, run.matrix_index])
            primitives = []
            for primitive in gltf["meshes"][0]["primitives"]:
                material = gltf["materials"][primitive["material"]]
                primitives.append(
                    [
                        primitive["extras"]["firstFace"],
                        primitive["extras"]["faceCount"],
                        "COLOR_0" in primitive["attributes"],
                        material["name"],
                    ]
                )
            clips = [
                [clip.pair_index, len(clip.frames), clip.keyframe_step, clip.duration_ticks]
                for clip in arguments["character_animation_clips"]
            ]
            records.append(
                [
                    arguments["bank_index"],
                    args[0],
                    args[1],
                    geometry.display_list_offset,
                    geometry.display_list_size,
                    runs,
                    primitives,
                    clips,
                ]
            )
        return result

    model_assets.encode_gltf = trace
    reader.decode(rom, workspace, workspace, 75, layout_only=True)
    data = json.loads((workspace / "config/model-semantic-names.json").read_text())
    names = {
        "%02d-%04d-%02d" % (model["bank"], model["entry"], model["segment"]): model["name"]
        for model in data["models"]
    }
    (out / "names.json").write_text(json.dumps(names))
    effects = {
        bundle.index: bundle.segments[0].effect_source.geometry_entry
        for bundle in model_assets.load_model_bundles("us", rom, 9)[3]
        if bundle.segments[0].effect_source
    }
    textures = {}
    for bank in [1, 3, 4, 9]:
        manifest = json.load(open(workspace / f"bank{bank}/manifest.json"))
        for model in manifest["models"]:
            for run in model["material_runs"]:
                texture = run.get("texture")
                if not texture:
                    continue
                name = Path(texture["file"]).name
                loads = [
                    [
                        load["flat_index"],
                        load["tmem_byte_offset"],
                        load["loaded_bytes"],
                        load.get("transfer_bits", 16),
                    ]
                    for load in texture.get("tmem_source_loads", [])
                ]

                opaque = False
                if texture["format"] == 4:
                    with Image.open(workspace / f"bank{bank}" / texture["file"]) as image:
                        opaque = image.getchannel("A").getextrema() == (255, 255)
                textures[name] = [
                    name,
                    texture["flat_index"],
                    texture["format"],
                    texture["size"],
                    texture["width"],
                    texture["height"],
                    texture["pixel_byte_offset"] or 0,
                    texture["palette_byte_offset"],
                    loads,
                    opaque,
                ]
    # A state-consensus binding can name a different flat ID from its source.
    for texture in textures.values():
        if texture[1] == 1698 and texture[0].endswith("-0cb6998e0bc0.png"):
            texture[1] = 1697
    ids = {name: index for index, name in enumerate(sorted(textures))}
    models = {}
    for bank, entry, segment, start, size, runs, primitives, clips in records:
        key = f"{bank:02}-{entry:04}-{segment:02}"
        if key in models:
            continue
        gltf = json.load(open(workspace / f"bank{bank}/geometry/{key[3:]}.gltf"))
        parts = []
        for (first, count, color, material), primitive in zip(
            primitives, gltf["meshes"][0]["primitives"], strict=True
        ):
            image = gltf["materials"][primitive["material"]]["pbrMetallicRoughness"].get(
                "baseColorTexture"
            )
            texture = None
            wrap = [33071] * 2
            if image:
                reference = gltf["textures"][image["index"]]
                texture = ids[Path(gltf["images"][reference["source"]]["uri"]).name]
                sampler = gltf["samplers"][reference["sampler"]]
                wrap = [sampler["wrapS"], sampler["wrapT"]]
            match = re.match(r"flat_(\d+)", material)
            parts.append([count, color, texture, wrap, int(match[1]) if match else -1])
        for clip, animation in zip(clips, gltf.get("animations", []), strict=True):
            clip.append(animation["name"])
        models[key] = [
            bank,
            entry,
            segment,
            start,
            size,
            effects.get(entry) if bank == 9 else None,
            [[count, uv] for _, count, uv, _ in runs],
            parts,
            clips,
        ]
    assert (len(models), len(ids), sum(len(model[-1]) for model in models.values())) == (
        1485,
        3613,
        2621,
    )
    json.dump(
        [list(models.values()), [textures[name] for name in sorted(ids)]],
        open(out / "us.json", "w"),
        separators=(",", ":"),
    )
