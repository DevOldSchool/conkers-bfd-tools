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
with tempfile.TemporaryDirectory() as tmp:
    w = Path(tmp)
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
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        for path in z.namelist():
            if path.endswith((".py", ".json")):
                z.extract(path, w)
    sys.path.insert(0, tmp)
    import reader
    from scripts import model_assets as m

    records = []
    orig = m.encode_gltf

    def trace(*a, **k):
        b = inspect.signature(orig).bind(*a, **k)
        b.apply_defaults()
        kw = b.arguments
        g = kw["geometry"]
        res = orig(*a, **k)
        gl = json.loads(res[0])
        if gl.get("meshes"):
            runs = []
            for r in g.material_runs:
                uv = None
                if r.texture_enabled and r.texture_coordinates_proven:
                    if r.preview_coordinate_state:
                        t, d, s = r.preview_coordinate_state
                        r = replace(
                            r,
                            render_tile=t,
                            tile_bounds=d,
                            texture_dimensions=s,
                            preview_coordinate_state=None,
                        )
                    st = m.texture_coordinate_state(r)
                    uv = [
                        st[x]
                        for x in "scale_s scale_t shift_s shift_t uls ult width height".split()
                    ]
                runs.append([r.first_face, r.face_count, uv, r.matrix_index])
            ps = []
            for p in gl["meshes"][0]["primitives"]:
                mat = gl["materials"][p["material"]]
                ps.append(
                    [
                        p["extras"]["firstFace"],
                        p["extras"]["faceCount"],
                        "COLOR_0" in p["attributes"],
                        mat["name"],
                    ]
                )
            clips = [
                [c.pair_index, len(c.frames), c.keyframe_step, c.duration_ticks]
                for c in kw["character_animation_clips"]
            ]
            records.append(
                [
                    kw["bank_index"],
                    a[0],
                    a[1],
                    g.display_list_offset,
                    g.display_list_size,
                    runs,
                    ps,
                    clips,
                ]
            )
        return res

    m.encode_gltf = trace
    reader.decode(rom, w, w, 75, layout_only=True)
    data = json.loads((w / "config/model-semantic-names.json").read_text())
    names = {
        "%02d-%04d-%02d" % (v["bank"], v["entry"], v["segment"]): v["name"]
        for v in data["models"]
    }
    (out / "names.json").write_text(json.dumps(names))
    effects = {
        b.index: b.segments[0].effect_source.geometry_entry
        for b in m.load_model_bundles("us", rom, 9)[3]
        if b.segments[0].effect_source
    }
    textures = {}
    for bank in [1, 3, 4, 9]:
        a = json.load(open(w / f"bank{bank}/manifest.json"))
        for model in a["models"]:
            for r in model["material_runs"]:
                t = r.get("texture")
                if not t:
                    continue
                name = Path(t["file"]).name
                loads = [
                    [
                        l["flat_index"],
                        l["tmem_byte_offset"],
                        l["loaded_bytes"],
                        l.get("transfer_bits", 16),
                    ]
                    for l in t.get("tmem_source_loads", [])
                ]

                opaque = False
                if t["format"] == 4:
                    with Image.open(w / f"bank{bank}" / t["file"]) as im:
                        opaque = im.getchannel("A").getextrema() == (255, 255)
                textures[name] = [
                    name,
                    t["flat_index"],
                    t["format"],
                    t["size"],
                    t["width"],
                    t["height"],
                    t["pixel_byte_offset"] or 0,
                    t["palette_byte_offset"],
                    loads,
                    opaque,
                ]
    # A state-consensus binding can name a different flat ID from its source.
    for v in textures.values():
        if v[1] == 1698 and v[0].endswith("-0cb6998e0bc0.png"):
            v[1] = 1697
    ids = {n: i for i, n in enumerate(sorted(textures))}
    models = {}
    for b, e, s, start, size, runs, ps, clips in records:
        key = f"{b:02}-{e:04}-{s:02}"
        if key in models:
            continue
        g = json.load(open(w / f"bank{b}/geometry/{key[3:]}.gltf"))
        parts = []
        for (first, count, color, mat), p in zip(
            ps, g["meshes"][0]["primitives"], strict=True
        ):
            image = g["materials"][p["material"]]["pbrMetallicRoughness"].get(
                "baseColorTexture"
            )
            tex = None
            wrap = [33071] * 2
            if image:
                t = g["textures"][image["index"]]
                tex = ids[Path(g["images"][t["source"]]["uri"]).name]
                sampler = g["samplers"][t["sampler"]]
                wrap = [sampler["wrapS"], sampler["wrapT"]]
            match = re.match(r"flat_(\d+)", mat)
            parts.append([count, color, tex, wrap, int(match[1]) if match else -1])
        for c, anim in zip(clips, g.get("animations", []), strict=True):
            c.append(anim["name"])
        models[key] = [
            b,
            e,
            s,
            start,
            size,
            effects.get(e) if b == 9 else None,
            [[n, uv] for _, n, uv, _ in runs],
            parts,
            clips,
        ]
    assert (len(models), len(ids), sum(len(v[-1]) for v in models.values())) == (
        1485,
        3613,
        2621,
    )
    json.dump(
        [list(models.values()), [textures[n] for n in sorted(ids)]],
        open(out / "us.json", "w"),
        separators=(",", ":"),
    )
