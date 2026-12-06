# debt: stays Python while the Unreal editor's Python is the only route to weighted tangents, move to Node if a tool sets them
"""Apply a camera job inside the Unreal editor, read the sequence back, set a render up.

Run by pl.mjs camera, from the plugin, never copied into a project. Two ways in:

    editor closed   UnrealEditor-Cmd <uproject> -run=pythonscript
                        -script="<this file> --job <job.json> --result <result.json>"
    editor open     a tool that runs an editor Python file calls run({"job": ..., "result": ...})

With the editor closed an argument cannot hold a space, so the two paths arrive
percent-encoded and are decoded here. The process's exit code says nothing (the
commandlet returned 1 on success when this was measured), so this file never
ends the process itself: it writes the result file, and that file is the truth.
No file means the run failed.

The job holds every value already in Unreal's terms (centimetres, display
frames, tangents in value per tick, tangent weights), computed in Node. This
file only applies them and reads values back. Content paths travel in the job,
never on the command line.

The calls this script makes were measured on Unreal Engine 5.8.3 by two probes;
this script itself has not yet run in the editor, so its first apply is a test.
Four things in it no probe ran, and each is named in the result's warnings when
it matters: the engine version read, the playback range read, the arrive weight
read, and a key that ends a bezier and starts a linear or held segment. A
spawnable is built through a sequence player, measured only with the editor
closed; with the editor open the measured binding is a possessable.
"""
import json
import os
import sys
import time
import traceback
from urllib.parse import unquote

import unreal

SCHEMA = 1
MARKER = "CAMERA_RESULT"
MEASURED_ON = "5.8.3"
SCRIPT_NAME = "camera_unreal.py"
STATE = "_pl_camera_render"

FN = unreal.FrameNumber
DR = unreal.MovieSceneTimeUnit.DISPLAY_RATE
KI = unreal.MovieSceneKeyInterpolation
ADD_AS = {"linear": KI.LINEAR, "constant": KI.CONSTANT, "cubic": KI.BREAK}
INTERP = {"linear": unreal.RichCurveInterpMode.RCIM_LINEAR, "constant": unreal.RichCurveInterpMode.RCIM_CONSTANT, "cubic": unreal.RichCurveInterpMode.RCIM_CUBIC}
WEIGHTED = {"none": unreal.RichCurveTangentWeightMode.RCTWM_WEIGHTED_NONE, "leave": unreal.RichCurveTangentWeightMode.RCTWM_WEIGHTED_LEAVE,
            "arrive": unreal.RichCurveTangentWeightMode.RCTWM_WEIGHTED_ARRIVE, "both": unreal.RichCurveTangentWeightMode.RCTWM_WEIGHTED_BOTH}


def _args(argv):
    """--job FILE --result FILE, as --name value or --name=value, each percent-decoded."""
    words = [unquote(w) for w in argv]
    out = {}
    i = 0
    while i < len(words):
        word = words[i]
        if word.startswith("--") and "=" in word:
            name, value = word[2:].split("=", 1)
            out[name] = value
        elif word.startswith("--") and i + 1 < len(words):
            out[word[2:]] = words[i + 1]
            i += 1
        i += 1
    return out


def _enum(value):
    """RCIM_CUBIC from <RichCurveInterpMode.RCIM_CUBIC: 2>."""
    text = str(value)
    return text.split(".")[1].split(":")[0] if "." in text else text


def _split(content_path):
    folder, name = content_path.rsplit("/", 1)
    return folder, name


def _level(job):
    """The actor calls for this route, found once per job. Each route uses the calls it was measured with. With
    the editor closed the map is loaded first; an open editor keeps the level it has."""
    if "_level" not in job:
        target = job["target"]
        if target.get("route") == "editor":
            job["_level"] = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        else:
            unreal.EditorLoadingAndSavingUtils.load_map(target["map"])
            job["_level"] = unreal.EditorLevelLibrary
    return job["_level"]


def _world(job):
    """The editor world, asked for only by a step that needs one (a sequence player, saving the map). A possessable
    in an open editor never does, so the binding measured there makes no call that was measured only closed."""
    if "_world" not in job:
        _level(job)
        job["_world"] = unreal.EditorLevelLibrary.get_editor_world()
    return job["_world"]


def _named(result, call, fn, default=None):
    """A read no probe ran: its value, or `default` with a warning that names the call and what was skipped."""
    try:
        return fn()
    except Exception as e:
        result["warnings"].append("%s could not be read (%s: %s), so %s" % (call[0], type(e).__name__, e, call[1]))
        return default


def _jump(player, frame):
    p = unreal.MovieSceneSequencePlaybackParams()
    p.position_type = unreal.MovieScenePositionType.FRAME
    p.frame = unreal.FrameTime(FN(int(frame)), 0.0)
    p.update_method = unreal.UpdatePositionMethod.JUMP
    player.set_playback_position(p)


def _lens(comp, native):
    """Static lens set-up: the sensor, manual focus, and limits wide enough that no keyed value is clamped."""
    fb = comp.filmback
    fb.sensor_width, fb.sensor_height = native["sensor"][0], native["sensor"][1]
    comp.set_editor_property("filmback", fb)
    fs = comp.focus_settings
    fs.focus_method = unreal.CameraFocusMethod.MANUAL
    comp.set_editor_property("focus_settings", fs)
    ls = comp.lens_settings
    ls.min_focal_length, ls.max_focal_length = native["lens"]["focalRange"][0], native["lens"]["focalRange"][1]
    ls.min_f_stop, ls.max_f_stop = native["lens"]["fstopRange"][0], native["lens"]["fstopRange"][1]
    comp.set_editor_property("lens_settings", ls)


def _add_keys(channel, keys):
    """Keys exactly as the job gives them. A key that touches a bezier segment gets break tangents and its weights."""
    for k in keys:
        shaped = k["interp"] == "cubic" or k["weightMode"] != "none"
        key = channel.add_key(FN(int(k["frame"])), float(k["value"]), float(k["sub"]), DR, KI.BREAK if shaped else ADD_AS[k["interp"]])
        if not shaped:
            continue
        key.set_interpolation_mode(INTERP[k["interp"]])
        key.set_tangent_mode(unreal.RichCurveTangentMode.RCTM_BREAK)
        key.set_leave_tangent(k["leave"]["tangent"])
        key.set_leave_tangent_weight(k["leave"]["weight"])
        key.set_arrive_tangent(k["arrive"]["tangent"])
        key.set_arrive_tangent_weight(k["arrive"]["weight"])
        key.set_tangent_weight_mode(WEIGHTED[k["weightMode"]])


def _find_camera(lib, label):
    """The level's Cine Camera with this label, or None. One is never destroyed or respawned: see _apply."""
    for actor in lib.get_all_level_actors():
        if actor.get_actor_label() == label:
            if not isinstance(actor, unreal.CineCameraActor):
                raise RuntimeError("an actor named %s is in the level and is not a Cine Camera; give the camera another name" % label)
            return actor
    return None


def _apply(job, result):
    target, native = job["target"], job["native"]
    lib = _level(job)
    created = result["created"]
    created["camera"] = target["camera"]
    created["binding"] = target["binding"]
    folder, name = _split(target["sequence"])
    if unreal.EditorAssetLibrary.does_asset_exist(target["sequence"]):
        if not target.get("replace"):
            raise RuntimeError("the sequence %s is already in the project; --replace deletes it and builds it again" % target["sequence"])
        try:
            unreal.LevelSequenceEditorBlueprintLibrary.close_level_sequence()
        except Exception:
            pass
        unreal.EditorAssetLibrary.delete_asset(target["sequence"])
        created["replaced"] = True
    seq = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
    created["sequence"] = target["sequence"]
    start, end = int(native["playback"]["start"]), int(native["playback"]["end"])
    seq.set_display_rate(unreal.FrameRate(native["displayRate"][0], native["displayRate"][1]))
    seq.set_tick_resolution(unreal.FrameRate(native["tickResolution"], 1))
    seq.set_playback_start(start)
    seq.set_playback_end(end)

    if target["binding"] == "possessable":
        # A possessable is bound to one actor object. Destroying and respawning that actor leaves every earlier
        # sequence that possesses it bound to nothing, and its render then shows the default view and exits 0.
        # So a camera found by its label is reused, and none is ever respawned.
        cam = _find_camera(lib, target["camera"])
        created["cameraReused"] = cam is not None
        if cam is None:
            cam = lib.spawn_actor_from_class(unreal.CineCameraActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
            cam.set_actor_label(target["camera"])
        comp = cam.get_cine_camera_component()
        _lens(comp, native)
        cam_b = seq.add_possessable(cam)
        comp_b = seq.add_possessable(comp)
    else:
        cam_b = seq.add_spawnable_from_class(unreal.CineCameraActor)
        _lens(cam_b.get_object_template().get_editor_property("camera_component"), native)
        # The template has no component a track can bind, so the camera is spawned through a sequence player and
        # the spawned actor's component is bound, then moved under the spawnable.
        if target.get("route") == "editor":
            result["warnings"].append("the spawnable was built through a sequence player in an open editor, which was measured only with the editor closed: "
                                      "read the verify result, and look at the first rendered frame")
        player, player_actor = unreal.LevelSequencePlayer.create_level_sequence_player(_world(job), seq, unreal.MovieSceneSequencePlaybackSettings())
        _jump(player, start)
        spawned = player.get_bound_objects(seq.get_binding_id(cam_b))[0]
        comp_b = seq.add_possessable(spawned.get_cine_camera_component())
        comp_b.set_parent(cam_b)
        player.stop()
        lib.destroy_actor(player_actor)

    track = cam_b.add_track(unreal.MovieScene3DTransformTrack)
    section = track.add_section()
    section.set_range(start, end)
    channels = {str(c.get_editor_property("channel_name")): c for c in section.get_all_channels()}
    for channel_name, keys in native["transform"].items():
        if channel_name not in channels:
            raise RuntimeError("the transform section has no channel named %s (it has %s)" % (channel_name, ", ".join(sorted(channels))))
        _add_keys(channels[channel_name], keys)
    for spec in native["floats"]:
        path = spec["property"]
        float_track = comp_b.add_track(unreal.MovieSceneFloatTrack)
        float_track.set_property_name_and_path(path.split(".")[-1], path)
        float_section = float_track.add_section()
        float_section.set_range(start, end)
        _add_keys(float_section.get_all_channels()[0], spec["keys"])

    cut_track = seq.add_track(unreal.MovieSceneCameraCutTrack)
    cut = cut_track.add_section()
    cut.set_range(start, end)
    cut.set_camera_binding_id(seq.get_binding_id(cam_b))

    if target["binding"] == "spawnable":
        # named once every track and key is in, which is the order the probe measured
        cam_b.set_display_name(target["camera"])
        # without its spawn track the camera is never spawned, and the render shows the wrong view and exits 0
        kinds = [type(t).__name__ for t in cam_b.get_tracks()]
        if "MovieSceneSpawnTrack" not in kinds:
            raise RuntimeError("the spawnable camera has no spawn track (it has %s), so a render would not look through it" % ", ".join(kinds))
    elif target.get("saveMap", True):
        created["mapSaved"] = bool(unreal.EditorLoadingAndSavingUtils.save_map(_world(job), target["map"]))
        if not created["mapSaved"]:
            raise RuntimeError("the map %s could not be saved, so a render from the command line would not find the camera" % target["map"])
    else:
        result["warnings"].append("the camera is in the level and the map was not saved: save the map before rendering from the command line")
    if not unreal.EditorAssetLibrary.save_loaded_asset(seq):
        raise RuntimeError("the sequence %s could not be saved" % target["sequence"])


def _camera_bindings(seq, camera):
    """The camera's binding and the bindings under it (its component), by display name."""
    own, root = [], None
    for b in seq.get_bindings():
        if str(b.get_display_name()) == camera:
            own.append(b)
            root = b
        elif b.get_parent().is_valid() and str(b.get_parent().get_display_name()) == camera:
            own.append(b)
    return own, root


def _readback(job, result):
    """Every channel at every frame, straight from the saved keys, and the camera a sequence player resolves."""
    target = job["target"]
    seq = unreal.load_asset(target["sequence"])
    if seq is None:
        raise RuntimeError("the project has no sequence %s: apply the move first" % target["sequence"])
    own, root = _camera_bindings(seq, target["camera"])
    if root is None:
        raise RuntimeError("the sequence %s has no binding named %s" % (target["sequence"], target["camera"]))
    channels = {}
    for b in own:
        for t in b.get_tracks():
            track_name = str(t.get_display_name())
            for sec in t.get_sections():
                for c in sec.get_all_channels():
                    # only keyed channels: scale is left as the camera has it, and has no key to read
                    if hasattr(c, "evaluate_keys") and len(c.get_keys()) > 0:
                        channel_name = str(c.get_editor_property("channel_name"))
                        channels[track_name if channel_name == "None" else channel_name] = c
    rate = unreal.FrameRate(job["native"]["displayRate"][0], job["native"]["displayRate"][1])
    samples = []
    for f in job["readback"]["frames"]:
        samples.append({"frame": f, "values": {n: list(c.evaluate_keys(seq.make_range(int(f), 1), rate))[0] for n, c in channels.items()}})
    keys = {}
    arrive_weight = [True]

    def arrive_weight_of(k):
        # the one tangent read no probe ran (the leave weight was read back): on its first failure it is named, and the rest are left out
        if not arrive_weight[0]:
            return None
        try:
            return k.get_arrive_tangent_weight()
        except Exception as e:
            arrive_weight[0] = False
            result["warnings"].append("get_arrive_tangent_weight could not be read (%s: %s), so the stored arrive weights are not in the result; the sampled frames still check the curve" % (type(e).__name__, e))
            return None
    for n, c in channels.items():
        keys[n] = [{"frame": k.get_time().frame_number.value, "value": k.get_value(), "interp": _enum(k.get_interpolation_mode()),
                    "tangentMode": _enum(k.get_tangent_mode()), "weightMode": _enum(k.get_tangent_weight_mode()),
                    "arrive": k.get_arrive_tangent(), "leave": k.get_leave_tangent(),
                    "arriveWeight": arrive_weight_of(k), "leaveWeight": k.get_leave_tangent_weight()} for k in c.get_keys()]
    out = {"camera": target["camera"], "samples": samples, "keys": keys}
    out["cut"] = [[x.get_start_frame(), x.get_end_frame(), str(seq.find_binding_by_id(x.get_camera_binding_id().get_editor_property("guid")).get_display_name())]
                  for t in seq.find_tracks_by_type(unreal.MovieSceneCameraCutTrack) for x in t.get_sections()]
    playback = _named(result, ("the playback range (get_playback_start, get_playback_end)", "the check that the sequence plays the move's frames was skipped: confirm the range in Sequencer"),
                      lambda: {"start": seq.get_playback_start(), "end": seq.get_playback_end()})
    if playback is not None:
        out["playback"] = playback
    try:
        out["player"] = _player(job, seq, root)
    except Exception as e:
        result["warnings"].append("the camera could not be read through a sequence player (%s: %s), so only the keys were checked: look at the first rendered frame" % (type(e).__name__, e))
    result["readback"] = out


def _player(job, seq, root):
    """The bound camera at the first, middle and last frame. No object resolved means a render would show the default view."""
    lib = _level(job)
    frames = job["readback"]["frames"]
    picked = sorted({frames[0], frames[len(frames) // 2], frames[-1]}) if frames else []
    player, player_actor = unreal.LevelSequencePlayer.create_level_sequence_player(_world(job), seq, unreal.MovieSceneSequencePlaybackSettings())
    out = {"resolved": 0, "samples": []}
    try:
        for f in picked:
            _jump(player, f)
            cams = [o for o in player.get_bound_objects(seq.get_binding_id(root)) if isinstance(o, unreal.CineCameraActor)]
            out["resolved"] = max(out["resolved"], len(cams))
            if not cams:
                continue
            c = cams[0].get_cine_camera_component()
            loc, rot = cams[0].get_actor_location(), cams[0].get_actor_rotation()
            out["samples"].append({"frame": f, "location": [loc.x, loc.y, loc.z], "rotation": {"roll": rot.roll, "pitch": rot.pitch, "yaw": rot.yaw},
                                   "focal": c.current_focal_length, "focus": c.focus_settings.manual_focus_distance, "aperture": c.current_aperture,
                                   "sensor": [c.filmback.sensor_width, c.filmback.sensor_height]})
    finally:
        player.stop()
        lib.destroy_actor(player_actor)
    return out


def _configure(render_job, job):
    """One render job: the sequence, the map, where the files go, and every setting the job pins."""
    target, spec = job["target"], job["render"]
    s = spec["settings"]
    seq_name, map_name = _split(target["sequence"])[1], _split(target["map"])[1]
    render_job.job_name = spec["name"]
    render_job.sequence = unreal.SoftObjectPath(target["sequence"] + "." + seq_name)
    render_job.map = unreal.SoftObjectPath(target["map"] + "." + map_name)
    cfg = render_job.get_configuration()
    out = cfg.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
    out.output_directory = unreal.DirectoryPath(spec["out"])
    out.output_resolution = unreal.IntPoint(int(spec["size"][0]), int(spec["size"][1]))
    # a literal name: the sequence-name token came out empty on the command-line route
    out.file_name_format = spec["name"] + ".{frame_number}"
    out.override_existing_output = True
    cfg.find_or_add_setting_by_class(unreal.MoviePipelineDeferredPassBase)
    if s.get("output") == "mp4":
        cfg.find_or_add_setting_by_class(unreal.MoviePipelineMP4EncoderOutput)
    else:
        cfg.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
    aa = cfg.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
    aa.spatial_sample_count = int(s.get("spatialSamples", 1))
    aa.temporal_sample_count = int(s.get("temporalSamples", 1))
    variables = s.get("consoleVariables") or {}
    if variables:
        cv = cfg.find_or_add_setting_by_class(unreal.MoviePipelineConsoleVariableSetting)
        for variable, value in variables.items():
            cv.add_or_update_console_variable(variable, float(value))
    return cfg


def _own_queue():
    """A queue of this script's own. The editor's queue, which may hold the person's jobs, is never read or changed."""
    return unreal.new_object(unreal.MoviePipelineQueue, unreal.get_transient_package())


def _render(job, result):
    spec = job["render"]
    mode = spec["settings"].get("mode", "preset")
    sub = unreal.get_editor_subsystem(unreal.MoviePipelineQueueSubsystem)
    if mode == "status":
        out_dir = spec["out"]
        result["render"] = {"mode": mode, "rendering": bool(sub.is_rendering()), "files": sorted(os.listdir(out_dir)) if os.path.isdir(out_dir) else [], "seconds": 0}
        return
    queue = _own_queue()
    cfg = _configure(queue.allocate_new_job(unreal.MoviePipelineExecutorJob), job)
    if mode == "preset":
        # the command-line render names a saved preset asset; this writes it and Node starts the render
        preset = spec["settings"]["preset"]
        folder, name = _split(preset)
        asset = unreal.load_asset(preset) if unreal.EditorAssetLibrary.does_asset_exist(preset) else None
        if asset is None:
            asset = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, unreal.MoviePipelinePrimaryConfig, None)
        asset.copy_from(cfg)
        if not unreal.EditorAssetLibrary.save_loaded_asset(asset):
            raise RuntimeError("the render preset %s could not be saved" % preset)
        result["render"] = {"mode": mode, "preset": preset, "files": [], "seconds": 0}
    elif mode == "queue":
        # in the open editor: the render starts and this returns at once; the queue and executor are kept alive
        # on the module until a later status call sees the render finish
        executor = sub.render_queue_instance_with_executor(queue, unreal.MoviePipelinePIEExecutor)
        setattr(unreal, STATE, {"queue": queue, "executor": executor})
        result["render"] = {"mode": mode, "rendering": True, "files": [], "seconds": 0}
    else:
        raise RuntimeError("render.settings.mode must be preset, queue or status, got %r" % mode)


def _version(result):
    """The engine's version, or "unknown" with a warning that says the build check was skipped."""
    return _named(result, ("the engine version (SystemLibrary.get_engine_version)", "the check against the measured build was skipped: this may be another build than %s" % MEASURED_ON),
                  lambda: str(unreal.SystemLibrary.get_engine_version()), "unknown")


def run(args):
    """Do one job and return the result. `args` is {"job": path, "result": path}, that as JSON text, or a list of
    --job and --result words. Never raises and never ends the process: the result says what happened."""
    if isinstance(args, str):
        args = json.loads(args)
    if not isinstance(args, dict):
        args = _args(list(args))
    result = {"schema": SCHEMA, "ok": False, "tool": "unreal", "version": "unknown", "measuredOn": MEASURED_ON,
              "move": None, "created": {}, "readback": None, "render": None, "warnings": [], "error": None}
    version = result["version"] = _version(result)
    started = time.time()
    try:
        with open(args["job"], "r", encoding="utf-8") as f:
            job = json.load(f)
        result["move"] = job.get("move")
        if job.get("schema") != SCHEMA or job.get("tool") != "unreal":
            raise RuntimeError("this script reads schema %d jobs for unreal; the job is schema %r for %r" % (SCHEMA, job.get("schema"), job.get("tool")))
        if version != "unknown" and not version.startswith(MEASURED_ON):
            result["warnings"].append("this is Unreal %s; the calls this script makes were measured on %s, so check the read-back and the first render" % (version, MEASURED_ON))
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
    result["seconds"] = round(time.time() - started, 3)
    line = json.dumps(result)
    try:
        if args.get("result"):
            with open(args["result"], "w", encoding="utf-8") as f:
                f.write(line)
    except Exception as e:
        result["ok"] = False
        result["error"] = "the result file could not be written: %s" % e
        line = json.dumps(result)
    print(MARKER + " " + line)
    return result


def _fresh(argv):
    """Whether this process was started to run this file with a job that has no result yet. An open editor can
    still hold the arguments of an earlier console command; a job whose result is newer than it has been done."""
    if not argv or os.path.basename(argv[0].replace("\\", "/")) != SCRIPT_NAME:
        return False
    args = _args(argv[1:])
    if "job" not in args:
        return False
    if not os.path.isfile(args["job"]):
        return True
    done = args.get("result")
    return not (done and os.path.isfile(done) and os.path.getmtime(done) >= os.path.getmtime(args["job"]))


if _fresh(sys.argv):
    run(sys.argv[1:])
