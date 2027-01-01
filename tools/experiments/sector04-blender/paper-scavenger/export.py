"""Export the S12 character from a disposable, background Blender 4.2 session."""
import bpy
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory


def prepare(path):
    data = path.read_bytes()
    tag, version, size, n, chunk = struct.unpack_from("<4sIII4s", data)
    if (tag, version, size, chunk) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Invalid GLB header")
    doc = json.loads(data[20:20+n])
    clips = {a["name"]: a for a in doc.get("animations", [])}
    if len(clips) != 15 or len(doc.get("skins", [])) != 1:
        raise ValueError("Expected 15 clips and one skeleton")
    if len(doc.get("images", [])) != 1 or "bufferView" not in doc["images"][0]:
        raise ValueError("The swatch atlas must be embedded")
    # Blender groups the meshes under the armature. A glTF skin is already transformed
    # by its joints. Keep skinned nodes at scene level for importers that ignore their parent.
    roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
    container, = (doc["nodes"][i] for i in roots if doc["nodes"][i].get("name") == "Scavenger")
    if any(k in container for k in ("translation", "rotation", "scale", "matrix")):
        raise ValueError("Apply the Scavenger armature transform before exporting")
    children = container["children"]
    roots.extend(i for i in children if "skin" in doc["nodes"][i])
    container["children"] = [i for i in children if "skin" not in doc["nodes"][i]]

    # A half-size white cover would resemble a bright pupil between two frames.
    # Keep both sockets synchronized even when a player interpolates at 60 or 120 Hz.
    for clip in clips.values():
        for channel in clip["channels"]:
            target = channel["target"]
            node = doc["nodes"][target["node"]]
            if target["path"] == "scale" and node["name"].startswith(("Ivory.", "Splinter.")):
                clip["samplers"][channel["sampler"]]["interpolation"] = "STEP"

    # glTF's inverse bind matrices stay untouched. Non-playing viewers should open
    # on the uninjured character, not the bind pose with all variants exposed.
    idle = clips["01_Idle"]
    for channel in idle["channels"]:
        key = channel["target"]
        sampler = idle["samplers"][channel["sampler"]]
        acc = doc["accessors"][sampler["output"]]
        view = doc["bufferViews"][acc["bufferView"]]
        offset = 28 + n + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        if acc["componentType"] != 5126 or sampler.get("interpolation", "LINEAR") not in {"STEP", "LINEAR"}:
            raise ValueError("Expected baked float keys")
        fmt = "<4f" if key["path"] == "rotation" else "<3f"
        doc["nodes"][key["node"]][key["path"]] = struct.unpack_from(fmt, data, offset)
    header = json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    new_size = size + len(header) - n
    path.write_bytes(struct.pack("<4sIII4s", tag, version, new_size, len(header), chunk)
                     + header + data[20+n:])
    return new_size


def export():
    src = Path(bpy.data.filepath)
    if not bpy.app.background or src.name != "paper-scavenger.blend":
        raise RuntimeError("Open paper-scavenger.blend with Blender --background")
    dest = src.with_suffix(".glb")
    scene = bpy.context.scene
    arm = bpy.data.objects["Scavenger"]
    # Remove the stitched playback track from this process only. Never resave the master here.
    arm.animation_data.action = bpy.data.actions["01_Idle"]
    scene.frame_set(1)
    bpy.data.actions.remove(bpy.data.actions["00_Sequence"], do_unlink=True)
    # Keep the subframe keys that pin the shaft to the palm during fast swings.
    # The non-resampling exporter preserves the original first frame, so zero it here.
    for action in bpy.data.actions:
        start = action.frame_range[0]
        for fc in action.fcurves:
            for key in fc.keyframe_points:
                key.co_ui.x -= start
            fc.update()
    scene.frame_set(0)
    for obj in scene.objects:
        obj.select_set(obj is arm or obj.parent is arm)
    bpy.context.view_layer.objects.active = arm
    with TemporaryDirectory(dir=src.parent) as temp:
        draft = Path(temp) / dest.name
        result = bpy.ops.export_scene.gltf(
            filepath=str(draft), export_format="GLB", use_selection=True, export_yup=True,
            export_vertex_color="ACTIVE", export_all_vertex_colors=False,
            export_texcoords=True, export_normals=True, export_cameras=False, export_lights=False,
            export_image_format="AUTO", export_animations=True, export_animation_mode="ACTIONS",
            export_anim_single_armature=True,
            export_skins=True, export_force_sampling=False, export_reset_pose_bones=True,
            export_frame_range=False, export_anim_slide_to_zero=False,
            export_optimize_animation_size=True, export_extras=True,
        )
        if "FINISHED" not in result:
            raise RuntimeError("Export cancelled")
        size = prepare(draft)
        draft.replace(dest)
        print(f"{dest.name} • {size} bytes")


if __name__ == "__main__":
    export()
