"""Adapt ROM decoder output to the viewer mesh and clip schema."""

import json
from pathlib import Path
import re
import shutil
import struct


def save(path, data):
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))


def convert(path, target):
    gltf = json.loads(path.read_text())
    if not gltf.get("meshes"):
        return
    blob = path.with_suffix(".bin").read_bytes()

    def read(index):
        accessor = gltf["accessors"][index]
        view = gltf["bufferViews"][accessor["bufferView"]]
        offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        count = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[accessor["type"]]
        code = {5121: "B", 5123: "H", 5125: "I", 5126: "f"}[accessor["componentType"]]
        item = struct.Struct(f"<{count}{code}")
        stride = view.get("byteStride", item.size)
        return [item.unpack_from(blob, offset + i * stride) for i in range(accessor["count"])]

    parts = []
    for primitive in gltf["meshes"][0]["primitives"]:
        attr = primitive["attributes"]
        mat = gltf["materials"][primitive["material"]]
        image = mat["pbrMetallicRoughness"].get("baseColorTexture")
        name, wrap = "", [33071, 33071]
        if image:
            texture = gltf["textures"][image["index"]]
            name = Path(gltf["images"][texture["source"]]["uri"]).name
            sampler = gltf["samplers"][texture["sampler"]]
            wrap = [sampler["wrapS"], sampler["wrapT"]]
            shutil.copyfile(path.parents[1] / "textures" / name, target.parent / name)
        positions = read(attr["POSITION"])
        uv = (
            read(attr["TEXCOORD_0"])
            if "TEXCOORD_0" in attr
            else [(0, 0)] * len(positions)
        )
        colors = (
            read(attr["COLOR_0"])
            if "COLOR_0" in attr
            else [(255,) * 4] * len(positions)
        )
        # Material runs can span several display matrices. The export uses
        # rigid skinning with the matrix index in the first joint slot.
        joints = [0] * len(positions)
        if "JOINTS_0" in attr:
            assert all(weights[0] == 1 for weights in read(attr["WEIGHTS_0"]))
            joints = [slots[0] for slots in read(attr["JOINTS_0"])]
        verts = [
            pos + tex + color[:3] + (joint,)
            for pos, tex, color, joint in zip(
                positions, uv, colors, joints, strict=True
            )
        ]
        match = re.match(r"flat_(\d+)", mat["name"])
        parts.append(
            dict(
                vertices=verts,
                indices=[index for index, in read(primitive["indices"])],
                image=name,
                wrap=wrap,
                texture=int(match[1]) if match else -1,
            )
        )

    joints = []
    inverse = read(gltf["skins"][0]["inverseBindMatrices"]) if gltf.get("skins") else []
    for node in gltf["nodes"]:
        if "skin" in node or "mesh" in node:
            continue
        info = node["extras"]
        assert info["matrixIndex"] == len(joints)
        matrix = inverse[len(joints)]
        assert matrix[:12] == (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0)
        joints.append(
            [
                info["parentMatrixIndex"],
                node["translation"],
                [-value for value in matrix[12:15]],
            ]
        )
    clips = []
    for i, anim in enumerate(gltf.get("animations", [])):
        tracks = []
        for channel in anim["channels"]:
            sampler = anim["samplers"][channel["sampler"]]
            assert sampler["interpolation"] == "LINEAR"
            node = channel["target"]
            tracks.append(
                [
                    node["node"],
                    node["path"],
                    [time for time, in read(sampler["input"])],
                    read(sampler["output"]),
                ]
            )
        save(target.with_suffix(f".{i}.json"), tracks)
        clips.append(anim["name"])
    save(target.with_suffix(".json"), dict(parts=parts, joints=joints, clips=clips))
