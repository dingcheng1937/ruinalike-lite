"""Run in Blender 4.2 LTS with the repository's night-shift.blend open."""
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory

import bpy


def check_glb(path):
    with path.open("rb") as f:
        magic, version, size, length, kind = struct.unpack("<4sIII4s", f.read(20))
        if (magic, version, size, kind) != (b"glTF", 2, path.stat().st_size, b"JSON"):
            raise RuntimeError("Expected a binary glTF 2 scene")
        scene = json.loads(f.read(length))
    required = {"Breaker", "Pelvis", "Thorax", "Mask", "Fireaxe", "Operator", "SLS",
                "Slide", "Magazine", "Blade", "Tanto", "CombatBoot", "Freight",
                "Container_0", "Container_1", "CuffL", "CuffR", "Treadplate"}
    required.update(f"{part}_{side}" for side in "LR" for part in
                    ("Bicep", "Gauntlet", "Fist", "Trouser", "Greave", "Lug"))
    missing = required.difference(n.get("name") for n in scene["nodes"])
    if missing:
        raise RuntimeError(f"Missing rig nodes: {sorted(missing)}")
    images = scene.get("images", [])
    if len(images) != 1 or "bufferView" not in images[0]:
        raise RuntimeError("Expected one embedded texture atlas")
    for mesh in scene["meshes"]:
        for primitive in mesh["primitives"]:
            material = scene["materials"][primitive["material"]]
            if "baseColorTexture" not in material.get("pbrMetallicRoughness", {}):
                raise RuntimeError(f"{mesh['name']} needs the shared atlas")
            if not {"COLOR_0", "TEXCOORD_0"} <= primitive["attributes"].keys():
                raise RuntimeError(f"{mesh['name']} needs vertex paint and UVs")
    return len(scene["meshes"])


def export():
    if not bpy.data.filepath:
        raise RuntimeError("Open night-shift.blend before exporting")
    source = Path(bpy.data.filepath).resolve()
    if source.parts[-4:] != ("tools", "experiments", "sector04-blender", "night-shift.blend"):
        raise RuntimeError("Open tools/experiments/sector04-blender/night-shift.blend in the repository")
    dest = source.parents[3] / "apps/spectrum-breach/sector04/duel3d/night/night-shift.glb"
    if not (dest.parent / "index.ts").is_file():
        raise RuntimeError("Night Shift runtime not found")
    # A missing joint, material or UV must leave the last playable file intact.
    with TemporaryDirectory(dir=dest.parent) as tmp:
        draft = Path(tmp) / dest.name
        out = bpy.ops.export_scene.gltf(
            filepath=str(draft), export_format="GLB", export_yup=True,
            export_apply=True, export_animations=False, export_vertex_color="ACTIVE",
            export_all_vertex_colors=False, export_cameras=False, export_lights=False,
            export_image_format="JPEG", export_image_quality=92,
        )
        if "FINISHED" not in out:
            raise RuntimeError("glTF export failed")
        meshes = check_glb(draft)
        draft.replace(dest)
    print(f"{dest.name} · {meshes} meshes · {dest.stat().st_size} bytes")


if __name__ == "__main__":
    export()
