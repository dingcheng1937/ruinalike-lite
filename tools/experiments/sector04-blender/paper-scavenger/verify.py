"""S12. Compare every pose of the original and imported files. Run with Blender 4.2."""
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

DIR = Path(__file__).resolve().parent
CLIPS = {
    "01_Idle": 72, "02_Walk": 36, "03_Scavenge": 77, "04_Windup": 24,
    "05_Chop": 42, "06_Flinch": 29, "07_Torn": 24, "08_Ink_R": 24, "09_Ink_L": 24,
    "10_Ink_Torn": 24, "11_Drop": 32, "12_Split": 34, "13_Rise": 43,
    "14_Sweep": 41, "15_Hollow": 60,
}


def check_contacts(by_name, graph, clip, frame):
    """Only test separate surfaces. Joined clothing, fingers on the haft, etc. touch by design."""
    faces = ("Ricepaper.R", "Ricepaper.L")
    heads = (*faces, "Folded fringe.R", "Folded fringe.L")
    hands = ("Folded hand.R", "Folded hand.L")
    sleeves = ("Jacket sleeve.R", "Jacket sleeve.L")
    legs = ("Pleated trousers", "Cloth slipper.R", "Cloth slipper.L")
    window = "Vent sash • 55 x 25"
    coat = "Chang • oxblood jacket"
    bamboo = "Bamboo spring"
    pairs = {
        "Hatchet • 90 cm": (window, *heads, hands[1], *legs, coat, *sleeves, bamboo),
        window: (*heads, *hands, coat, *sleeves, bamboo),
        bamboo: sleeves,
        **{face: (*hands, legs[0], coat, *sleeves) for face in faces},
        **{hand: (*legs, coat) for hand in hands},
        **{sleeve: (legs[0],) for sleeve in sleeves},
    }
    cache = {}

    def tree(name):
        if name not in cache:
            cache[name] = BVHTree.FromObject(by_name[name], graph)
        return cache[name]

    for first, others in pairs.items():
        for other in others:
            assert not tree(first).overlap(tree(other)), (clip, frame, first, other)
    if clip == "03_Scavenge" and frame == 22:
        vertices = by_name[hands[1]].evaluated_get(graph).data.vertices
        gap = min(tree("Brass screw").find_nearest(v.co)[3] for v in vertices)
        assert gap < .005, ("reach screw", gap)


def check_face(rig, clip, frame):
    white_l, white_r, edge_l, edge_r = [
        rig.pose.bones[bone].scale.x for bone in ("Ivory.L", "Ivory.R", "Splinter.L", "Splinter.R")
    ]
    assert abs(white_l - white_r) < .0001, (clip, frame, "eyes out of sync")
    assert all(x < .001 or x > .99 for x in (white_l, white_r, edge_l, edge_r)), (clip, frame)
    # Each example is reset between hits. Only one eye rim should ever break.
    assert sum(x > .99 for x in (white_l, edge_l, edge_r)) == 1, (clip, frame, "eye rim")


def check_sequence(scene, rig, action, mesh, bounds):
    rig.animation_data.action = action
    markers = {m.name[:2]: m.frame for m in scene.timeline_markers}
    rows = []
    for f in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(f)
        check_face(rig, action.name, f)
        graph = bpy.context.evaluated_depsgraph_get()
        rows.append([np.array(obj.evaluated_get(graph).bound_box)[[0, 6]] for obj in mesh])
    for clip, segment in bounds.items():
        start = markers[clip[:2]] - scene.frame_start
        np.testing.assert_allclose(rows[start:start+len(segment)], segment, atol=.0001, err_msg=clip)
    print("Overview checked:", len(rows), "frames,", len(markers), "markers.")


def grip_center(rig):
    bones = rig.pose.bones
    return bones["Hand.R"].matrix.inverted() @ bones["Fireaxe"].head


def check_grip_between_keys(rig, actions, reference):
    scene = bpy.context.scene
    peak, samples = 0, 0
    for clip, end in CLIPS.items():
        if clip == "12_Split":
            continue
        action = actions[clip]
        rig.animation_data.action = action
        first = int(action.frame_range[0])
        # The axe is an independent prop between release and re-grasp.
        start = 23 if clip == "13_Rise" else 0
        stop = 6 if clip == "11_Drop" else end
        for frame in range(start, stop):
            for sub in (.2, .4, .6, .8):
                scene.frame_set(first + frame, subframe=sub)
                error = np.linalg.norm(reference - np.asarray(grip_center(rig)))
                assert error < .001, (clip, frame, sub, "subframe grip", error)
                peak = max(error, peak)
                samples += 1
    print(f"Subframe grip drift {1000 * peak:.4f} mm across {samples} samples.")


def sample(imported):
    scene = bpy.context.scene
    rig, = [obj for obj in scene.objects if obj.type == "ARMATURE"]
    assert len(rig.data.bones) == 50 and scene.render.fps == 24
    mesh = sorted((obj for obj in scene.objects if obj.type == "MESH"), key=lambda ob: ob.name)
    assert all(any(mod.type == "ARMATURE" and mod.object == rig for mod in ob.modifiers) for ob in mesh)
    assert all(ob.data.uv_layers and ob.data.color_attributes for ob in mesh)
    assert len(mesh) == 25
    names = [ob.name for ob in mesh]
    by_name = dict(zip(names, mesh))
    textures = [im for im in bpy.data.images if im.source == "FILE" and im.users]
    assert len(textures) == 1 and textures[0].packed_file and textures[0].size[:] == (1024, 1024)
    # The exported parts share the armature coordinate system, including the detached axe.
    for obj in mesh:
        np.testing.assert_allclose(obj.matrix_world, np.eye(4), atol=1e-6, err_msg=obj.name)
    actions = {a.name.removesuffix("_Scavenger"): a for a in bpy.data.actions}
    if not imported:
        show = actions.pop("00_Sequence")
        assert show.frame_range[:] == (1, scene.frame_end) and len(scene.timeline_markers) == 15
        assert rig.animation_data.action == show
    assert set(actions) == set(CLIPS), set(actions)
    feet = [names.index("Cloth slipper." + side) for side in ("L", "R")]
    bounds = {}
    grips = {}
    for clip, length in CLIPS.items():
        action = actions[clip]
        first, last = map(int, action.frame_range)
        assert last - first == length, (clip, first, last)
        rig.animation_data.action = action
        rows = []
        grip = []
        for f in range(first, last + 1):
            scene.frame_set(f)
            check_face(rig, clip, f)
            graph = bpy.context.evaluated_depsgraph_get()
            rows.append([np.array(obj.evaluated_get(graph).bound_box)[[0, 6]] for obj in mesh])
            if imported:
                check_contacts(by_name, graph, clip, f - first)
            # Measure the grip centre in hand space. During the drop the axe moves independently.
            grip.append(grip_center(rig))
        bounds[clip] = np.array(rows)
        grips[clip] = np.array(grip)
        assert np.isfinite(bounds[clip]).all()
        assert bounds[clip][:, :, 0, 2].min() > -0.0005, (clip, 'ground')
        assert bounds[clip][:, feet, 0, 2].min(axis=1).max() < .0005, (clip, "no foot on ground")
    if not imported:
        check_sequence(scene, rig, show, mesh, bounds)
    grip_origin = grips["01_Idle"][0]
    check_grip_between_keys(rig, actions, grip_origin)
    drift = {k: np.linalg.norm(v - grip_origin, axis=1) for k, v in grips.items()}
    assert drift["11_Drop"][-1] > .12
    assert drift["13_Rise"][22] > .001
    held = [d for k, d in drift.items() if k not in ("11_Drop", "12_Split", "13_Rise")]
    held.extend((drift["11_Drop"][:7], drift["13_Rise"][23:]))
    assert max(d.max() for d in held) < .0001
    left = names.index("Ricepaper.L")
    right = names.index("Ricepaper.R")
    split = bounds["15_Hollow"]
    # Check the air between the two face shells across the full idle cycle.
    gap = (split[:, left, 0, 0] - split[:, right, 1, 0]).min()
    assert gap > .20, ("face gap", gap)
    print(f"Grip drift {1000 * max(d.max() for d in held):.4f} mm, face gap {gap:.3f} m")
    for clip in ("01_Idle", "02_Walk", "15_Hollow"):
        np.testing.assert_allclose(bounds[clip][0], bounds[clip][-1], atol=0.0001, err_msg=clip)
    for a, b in [(4, 5), (5, 6), (7, 10), (8, 11), (11, 12), (12, 13), (13, 14), (14, 15)]:
        clips = list(CLIPS)
        np.testing.assert_allclose(bounds[clips[a-1]][-1], bounds[clips[b-1]][0],
                                   atol=0.0001, err_msg=f"join {a} to {b}")
    axe = next(i for i, n in enumerate(names) if n.startswith("Hatchet"))
    palm = names.index("Folded hand.L")
    sweep = bounds["14_Sweep"]
    assert 0 <= sweep[0, palm, 0, 2] < .006 and sweep[1, palm, 0, 2] > .015
    assert 0 < sweep[:11, axe, 0, 2].min() and sweep[:11, axe, 0, 2].max() < .04
    assert sweep[0, axe, 0, 0] < -1 and sweep[10, axe, 1, 0] > .65
    assert abs(bounds["11_Drop"][-1, axe, 0, 2]) < .001
    assert abs(bounds["13_Rise"][23, axe, 0, 2]) < .001
    assert bounds["13_Rise"][28, axe, 0, 2] > .01
    print("Sampled", len(bounds), "clips,", sum(len(arr) for arr in bounds.values()), "poses.")
    return names, bounds


def run():
    if not bpy.app.background:
        raise RuntimeError("Run in a separate Blender --background process")
    bpy.ops.wm.open_mainfile(filepath=str(DIR / "paper-scavenger.blend"), load_ui=False, use_scripts=False)
    names, source = sample(False)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24
    bpy.ops.import_scene.gltf(filepath=str(DIR / "paper-scavenger.glb"), guess_original_bind_pose=True,
                              disable_bone_shape=True)
    imported_names, target = sample(True)
    assert names == imported_names
    peak = 0
    for k in CLIPS:
        delta = np.abs(source[k] - target[k])
        frame, mesh, _, _ = np.unravel_index(delta.argmax(), delta.shape)
        assert delta.max() < .0005, (k, frame, names[mesh], delta.max())
        peak = max(peak, delta.max())
    print(f"S12 OK • largest mesh bounds delta {1000 * peak:.4f} mm")


if __name__ == "__main__":
    run()
