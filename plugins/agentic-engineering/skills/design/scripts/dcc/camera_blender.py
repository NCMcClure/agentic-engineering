# debt: stays Python while Blender's only scripting interface is its embedded Python, move to Node if that changes
"""Apply a camera job inside Blender, read the camera back, render it.

Run by pl.mjs camera, from the plugin, never copied into a project:

    blender --background --factory-startup <file.blend> --python-exit-code 1 \
        --python camera_blender.py -- --job <job.json> --result <result.json>

The job holds every value already in Blender's terms (frames, radians, bezier
handles), computed in Node. This file only applies them and reads values back;
it holds no project state and decides nothing about the move. It prints one
line, CAMERA_RESULT and the result as JSON, and writes the same JSON to the
result file. The result file is the truth: no file means the run failed.

Written for the slotted actions of Blender 5.0 and later (an action holds
slots, one layer, one keyframe strip, and a channel bag per slot). The calls
this script makes were measured on Blender 5.2.2 LTS, one by one, by a probe;
this script itself has not yet run in Blender, so its first apply is a test.

Apply writes into the person's own file and saves it. Without `replace` in the
job's target it refuses a camera that already has animation or a parent, and a
scene whose frame rate or range it would change, and saves nothing.
"""
import json
import math
import os
import re
import sys
import time
import traceback

import bpy
from mathutils import Matrix

SCHEMA = 1
MARKER = "CAMERA_RESULT"
MEASURED_ON = "5.2.2 LTS"
MEASURED = (5, 2, 2)
OLDEST = (5, 0, 0)
DATA_SUFFIX = "Data"
AIM_SUFFIX = "_Aim"
ACTION_SUFFIX = {"camera": "Move", "data": "Move", "aim": "AimMove"}


def _args(argv):
    """--job FILE --result FILE, as --name value or --name=value."""
    out = {}
    i = 0
    while i < len(argv):
        word = argv[i]
        if word.startswith("--") and "=" in word:
            name, value = word[2:].split("=", 1)
            out[name] = value
        elif word.startswith("--") and i + 1 < len(argv):
            out[word[2:]] = argv[i + 1]
            i += 1
        i += 1
    return out


def _names(target):
    camera = target["camera"]
    return {"camera": camera, "data": camera + DATA_SUFFIX, "aim": camera + AIM_SUFFIX}


def _scene(name, created):
    scene = bpy.data.scenes.get(name)
    created.append({"kind": "scene", "name": name, "reused": scene is not None})
    if scene is None:
        scene = bpy.data.scenes.new(name)
    bpy.context.window.scene = scene
    return scene


def _keyed(block):
    """Whether a data-block already plays an action."""
    return block is not None and block.animation_data is not None and block.animation_data.action is not None


def _refusals(target, native, names):
    """What this apply would take over in a file that already holds it, each one sentence. Nothing is changed here."""
    found = []
    scene = bpy.data.scenes.get(target["scene"])
    if scene is not None:
        start, end = int(native["frameStart"]), int(native["frameEnd"])
        r = scene.render
        if r.fps != native["fps"] or abs(r.fps_base - native["fpsBase"]) > 1e-6:
            found.append("the scene %s runs at %s fps (base %s) and the move is at %s (base %s)" % (target["scene"], r.fps, r.fps_base, native["fps"], native["fpsBase"]))
        if scene.frame_start != start or scene.frame_end != end:
            found.append("the scene %s plays frames %d to %d and the move needs %d to %d" % (target["scene"], scene.frame_start, scene.frame_end, start, end))
    cam = bpy.data.objects.get(names["camera"])
    if cam is not None and cam.type == 'CAMERA':
        if _keyed(cam) or _keyed(cam.data):
            found.append("the camera %s already has animation, which would be cleared" % names["camera"])
        if cam.parent is not None:
            found.append("the camera %s is parented to %s, which would be undone" % (names["camera"], cam.parent.name))
    aim = bpy.data.objects.get(names["aim"])
    if aim is not None and aim.type == 'EMPTY' and _keyed(aim) and not (cam is not None and cam.parent is aim):
        found.append("the empty %s already has animation, which would be cleared" % names["aim"])
    return found


def _object(scene, name, kind, data, created):
    """The object of this name, made when it is not there. One of another kind is never taken over."""
    ob = bpy.data.objects.get(name)
    if ob is not None and ob.type != kind:
        raise RuntimeError("an object named %s is in the file and is not a %s; give the camera another name" % (name, kind.lower()))
    created.append({"kind": kind.lower(), "name": name, "reused": ob is not None})
    if ob is None:
        ob = bpy.data.objects.new(name, data)
    if scene.objects.get(name) is None:
        scene.collection.objects.link(ob)
    return ob


def _set_keys(fc, keys):
    """Keys with free handles, exactly as the job gives them: (frame, value) for the key and for each handle."""
    fc.keyframe_points.add(len(keys))
    for kp, k in zip(fc.keyframe_points, keys):
        kp.co = (k["frame"], k["value"])
        kp.interpolation = k["interp"]
        kp.handle_left_type = kp.handle_right_type = 'FREE'
        kp.handle_left = (k["left"][0], k["left"][1])
        kp.handle_right = (k["right"][0], k["right"][1])
    fc.update()


def _apply(job, result):
    target, native = job["target"], job["native"]
    names = _names(target)
    created = result["created"]
    # A file the person made is not taken over on the quiet: an apply that would clear a camera's animation or
    # its parent, or change a scene's rate or range, stops here unless the job says replace. Nothing was changed.
    refused = [] if target.get("replace") else _refusals(target, native, names)
    if refused:
        raise RuntimeError("%s. Nothing was changed. Pass --replace to take them over (a camera an earlier apply keyed counts too), or give --scene and --camera names of their own"
                           % "; ".join(refused))
    scene = _scene(target["scene"], created)
    r = scene.render
    r.fps = native["fps"]
    r.fps_base = native["fpsBase"]
    scene.frame_start, scene.frame_end = int(native["frameStart"]), int(native["frameEnd"])

    cam_existing = bpy.data.objects.get(names["camera"])
    cd = cam_existing.data if cam_existing is not None and cam_existing.type == 'CAMERA' else bpy.data.cameras.new(names["data"])
    cam = _object(scene, names["camera"], 'CAMERA', cd, created)
    cd = cam.data
    was = scene.camera
    if was is not None and was is not cam:
        result["warnings"].append("the scene's active camera was %s and is now %s" % (was.name, cam.name))
    scene.camera = cam
    cd.type, cd.lens_unit = 'PERSP', 'MILLIMETERS'
    cd.sensor_fit = 'HORIZONTAL'
    cd.sensor_width, cd.sensor_height = native["sensor"]
    cd.dof.use_dof = True

    blocks = {"camera": cam, "data": cd}
    specs = {o["role"]: o for o in native["objects"]}
    if "aim" in specs:
        blocks["aim"] = _object(scene, names["aim"], 'EMPTY', None, created)
    elif bpy.data.objects.get(names["aim"]) is not None:
        result["warnings"].append("the aim empty %s from an earlier apply is still in the file; this move does not use it" % names["aim"])

    # the earlier move of these data-blocks goes, so nothing of it plays under the new one
    for block in blocks.values():
        block.animation_data_clear()
    for action_name in sorted({names["camera"] + suffix for suffix in ACTION_SUFFIX.values()}):
        old = bpy.data.actions.get(action_name)
        if old is not None:
            bpy.data.actions.remove(old)

    for role in ("aim", "camera"):
        spec = specs.get(role)
        if spec is None:
            continue
        ob = blocks[role]
        ob.parent = blocks[spec["parent"]] if spec["parent"] else None
        ob.matrix_parent_inverse = Matrix.Identity(4)
        ob.rotation_mode = spec["rotationMode"]
        ob.location = spec["location"]
        ob.rotation_euler = spec["rotation"]
        ob.delta_rotation_euler = (0.0, 0.0, 0.0)

    actions = {}
    for slot_spec in native["slots"]:
        block = blocks[slot_spec["on"]]
        action_name = names["camera"] + ACTION_SUFFIX[slot_spec["on"]]
        if action_name not in actions:
            act = bpy.data.actions.new(action_name)
            actions[action_name] = (act, act.layers.new("Layer").strips.new(type='KEYFRAME'))
            created.append({"kind": "action", "name": act.name, "reused": False})
        act, strip = actions[action_name]
        slot = act.slots.new(id_type=slot_spec["idType"], name=block.name)
        bag = strip.channelbag(slot, ensure=True)
        block.animation_data_create()
        block.animation_data.action = act
        block.animation_data.action_slot = slot
        for curve in slot_spec["curves"]:
            if slot_spec["group"]:
                fc = bag.fcurves.new(curve["path"], index=curve["index"], group_name=slot_spec["group"])
            else:
                fc = bag.fcurves.new(curve["path"], index=curve["index"])
            _set_keys(fc, curve["keys"])

    scene.frame_set(int(native["frameStart"]))
    if bpy.data.filepath:
        bpy.ops.wm.save_mainfile()
    else:
        bpy.ops.wm.save_as_mainfile(filepath=target["file"])
    result["saved"] = bpy.data.filepath


def _find(job):
    target = job["target"]
    names = _names(target)
    scene = bpy.data.scenes.get(target["scene"])
    if scene is None:
        raise RuntimeError("the file has no scene named %s: apply the move first" % target["scene"])
    cam = bpy.data.objects.get(names["camera"])
    if cam is None or cam.type != 'CAMERA' or scene.objects.get(names["camera"]) is None:
        raise RuntimeError("the scene %s has no camera named %s: apply the move first" % (target["scene"], names["camera"]))
    bpy.context.window.scene = scene
    scene.camera = cam
    return scene, cam


def _readback(job, result):
    """Every frame through the evaluated dependency graph: the camera's world matrix and its lens values."""
    scene, cam = _find(job)
    samples = []
    for f in job["readback"]["frames"]:
        whole = int(math.floor(f))
        scene.frame_set(whole, subframe=f - whole)
        dg = bpy.context.evaluated_depsgraph_get()
        ce = cam.evaluated_get(dg)
        mw = ce.matrix_world
        samples.append({"frame": f, "matrix": [[mw[i][j] for j in range(4)] for i in range(4)],
                        "lens": ce.data.lens, "focus": ce.data.dof.focus_distance, "fstop": ce.data.dof.aperture_fstop})
    keys = {}
    for block in (cam, cam.data, cam.parent):
        if block is None or block.animation_data is None or block.animation_data.action is None:
            continue
        for bag in block.animation_data.action.layers[0].strips[0].channelbags:
            for fc in bag.fcurves:
                keys["%s:%s[%d]" % (bag.slot.identifier, fc.data_path, fc.array_index)] = [
                    {"co": list(k.co), "interp": k.interpolation, "left": list(k.handle_left), "right": list(k.handle_right)}
                    for k in fc.keyframe_points]
    result["readback"] = {"frameStart": scene.frame_start, "frameEnd": scene.frame_end, "fps": scene.render.fps, "fpsBase": scene.render.fps_base,
                          "sensor": [cam.data.sensor_width, cam.data.sensor_height, cam.data.sensor_fit], "samples": samples, "keys": keys}
    scene.frame_set(scene.frame_start)


def _render_settings(scene, s):
    """Every setting that changes the picture comes from the job, so two runs of one job are the same render."""
    r = scene.render
    r.engine = s["engine"]
    r.use_motion_blur = bool(s.get("motionBlur", False))
    r.motion_blur_shutter = s.get("shutter", 0.5)
    if r.engine == 'CYCLES':
        c = scene.cycles
        c.samples = s["samples"]
        c.use_adaptive_sampling = bool(s.get("adaptive", False))
        c.use_denoising = bool(s.get("denoise", False))
        c.seed = s.get("seed", 0)
        c.use_animated_seed = bool(s.get("animatedSeed", False))
        if s.get("device", "CPU") == "GPU":
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = s.get("gpuType", "OPTIX")
            prefs.get_devices()
            for d in prefs.devices:
                d.use = (d.type == prefs.compute_device_type)
            c.device = 'GPU'
        else:
            c.device = 'CPU'
    elif r.engine == 'BLENDER_EEVEE':
        scene.eevee.taa_render_samples = s["samples"]
        if "eeveeSteps" in s:
            scene.eevee.motion_blur_steps = s["eeveeSteps"]


def _render(job, result):
    scene, cam = _find(job)
    spec = job["render"]
    s = spec["settings"]
    out, name = spec["out"], spec["name"]
    os.makedirs(out, exist_ok=True)
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(spec["size"][0]), int(spec["size"][1]), 100
    _render_settings(scene, s)
    start, end = int(s["frames"][0]), int(s["frames"][1])
    scene.frame_start, scene.frame_end = start, end
    ims = r.image_settings
    r.use_file_extension = True
    r.use_overwrite = True
    r.use_placeholder = False
    files = []
    t0 = time.perf_counter()
    if s.get("video"):
        ims.media_type = 'VIDEO'
        r.ffmpeg.format = s.get("container", "MPEG4")
        r.ffmpeg.codec = s.get("codec", "H264")
        r.ffmpeg.constant_rate_factor = s.get("crf", "MEDIUM")
        r.ffmpeg.ffmpeg_preset = s.get("preset", "GOOD")
        r.ffmpeg.audio_codec = 'NONE'
        # Blender adds the frame range and the extension to a video's name, so it is rendered under a prefix and renamed
        prefix = name + ".render_"
        r.filepath = os.path.join(out, prefix)
        bpy.ops.render.render(animation=True)
        made = sorted(f for f in os.listdir(out) if re.fullmatch(re.escape(prefix) + r"\d+-\d+\.mp4", f))
        if not made:
            raise RuntimeError("the render wrote no video under %s" % out)
        final = os.path.join(out, name + ".mp4")
        os.replace(os.path.join(out, made[-1]), final)
        files.append(final)
    else:
        ims.media_type = 'IMAGE'
        ims.file_format = 'PNG'
        ims.color_mode = 'RGB'
        ims.color_depth = '8'
        ims.compression = 15
        for i, f in enumerate(range(start, end + 1)):
            scene.frame_set(f)
            stem = os.path.join(out, "%06d" % i)
            r.filepath = stem
            bpy.ops.render.render(write_still=True)
            if not os.path.isfile(stem + ".png"):
                raise RuntimeError("frame %d wrote no file at %s.png" % (f, stem))
            files.append(stem + ".png")
    result["render"] = {"files": files, "seconds": round(time.perf_counter() - t0, 3), "engine": r.engine, "frames": [start, end], "size": [r.resolution_x, r.resolution_y]}


def run(args):
    """Do one job. `args` is {"job": path, "result": path} or the same as a list of --job and --result words."""
    if not isinstance(args, dict):
        args = _args(list(args))
    result = {"schema": SCHEMA, "ok": False, "tool": "blender", "version": bpy.app.version_string, "measuredOn": MEASURED_ON,
              "move": None, "created": [], "readback": None, "render": None, "warnings": [], "error": None}
    try:
        with open(args["job"], "r", encoding="utf-8") as f:
            job = json.load(f)
        result["move"] = job.get("move")
        if job.get("schema") != SCHEMA or job.get("tool") != "blender":
            raise RuntimeError("this script reads schema %d jobs for blender; the job is schema %r for %r" % (SCHEMA, job.get("schema"), job.get("tool")))
        version = tuple(bpy.app.version)
        if version < OLDEST:
            raise RuntimeError("Blender %s is too old: this script needs the slotted actions of 5.0 and later" % bpy.app.version_string)
        if version != MEASURED:
            result["warnings"].append("this is Blender %s; the calls this script makes were measured on %s, so check the read-back and the first render" % (bpy.app.version_string, MEASURED_ON))
        for w in (job.get("native") or {}).get("warnings", []):
            result["warnings"].append(w)
        if "apply" in job["action"]:
            _apply(job, result)
        if "readback" in job["action"]:
            _readback(job, result)
        if "render" in job["action"]:
            _render(job, result)
        result["ok"] = True
    except Exception as e:
        result["error"] = "%s: %s" % (type(e).__name__, str(e).strip())
        result["trace"] = traceback.format_exc().splitlines()[-6:]
    line = json.dumps(result)
    if args.get("result"):
        with open(args["result"], "w", encoding="utf-8") as f:
            f.write(line)
    print(MARKER + " " + line)
    return result


if "--" in sys.argv and "--job" in sys.argv[sys.argv.index("--") + 1:]:
    if not run(sys.argv[sys.argv.index("--") + 1:])["ok"]:
        raise SystemExit(1)
