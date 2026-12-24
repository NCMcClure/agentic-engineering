# debt: stays Python while Blender's only scripting interface is its embedded Python, move to Node if that changes
"""One modeling job inside Blender: run a script, measure, export or draw.

Run by the modeling area's Blender adapter (lib/blender/adapter.mjs), from the
plugin, never copied into a project:

    blender --disable-autoexec --background --factory-startup [file.blend] \\
        --python-exit-code 1 --python model_blender.py -- --job J --result R

The result file is written last and is the only proof that a job finished.
What an export and a picture hold is what the scene shows in the viewport:
every evaluated mesh, modifiers and instances applied, in metres. Those are
baked into plain meshes after the .blend is saved, so the .blend keeps its
modifiers and no exporter setting decides what is left out.

A SCRIPT run by `run` finds two names already there, `bpy` and `mdl`:

    mdl.param(name, default)  a --set or --params value, else the default; one of another type is refused
    mdl.params                all of them, as a dict
    mdl.mm(v)                 millimetres to metres: a scene unit is one metre and Z is up
    mdl.part(name, thing)     name what was made. `thing` is an object, a mesh or a bmesh; it is put in the scene
                              under exactly this name, and the object is returned
    mdl.helper(obj)           a cutter or a guide: kept in the .blend, left out of the export and the pictures
    mdl.input                 True when the script works on an --input file

Without --input the scene starts empty. The script has to reach its end: one
that raises, exits early or leaves nothing to export is a failed run.
"""
import json
import linecache
import math
import os
import re
import sys
import traceback

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

SCHEMA = 1
OLDEST = (5, 0, 0)
HELPER = "mdl_helper"
SURFACES = {'MESH', 'CURVE', 'SURFACE', 'FONT', 'META'}
# Above this the pairs a BVH returns for one part no longer fit in memory with room to spare.
MOST_TRIANGLES = 400000
# Modifiers with a length among their settings. Blender works them out before the object's scale, so the scale
# multiplies that length; a setting that is a share or a count, or is off, is ruled out in _sized.
SIZED = {'BEVEL', 'SOLIDIFY', 'SCREW', 'DISPLACE', 'REMESH', 'WELD', 'WIREFRAME', 'SKIN', 'ARRAY', 'CAST', 'WAVE'}
DEFAULT_NAME = re.compile(r"^(Cube|Cylinder|Sphere|Icosphere|Cone|Torus|Plane|Circle|Grid|Suzanne|Text|BezierCurve|BezierCircle|NurbsPath|Mball|Mesh|Object)(\.\d+)?$")


class JobError(Exception):
    """A failure whose message is the whole story: no traceback of this file is worth showing."""


# ---- what a script is given ------------------------------------------------------------------

class Params(dict):
    """The parameters, remembering which were read, so a misspelt --set can be said."""

    def __init__(self, values):
        super().__init__(values)
        self.read = set()

    def __getitem__(self, key):
        self.read.add(key)
        return super().__getitem__(key)

    def get(self, key, default=None):
        self.read.add(key)
        return super().get(key, default)

    def __iter__(self):
        self.read.update(super().keys())
        return super().__iter__()

    def keys(self):
        self.read.update(super().keys())
        return super().keys()

    def items(self):
        self.read.update(super().keys())
        return super().items()

    def values(self):
        self.read.update(super().keys())
        return super().values()


class Mdl:
    """The helper surface; the module's docstring is its documentation."""

    def __init__(self, params, has_input):
        self.params = Params(params)
        self.input = has_input

    def param(self, name, default):
        value = self.params.get(name, default)
        number = (int, float)
        same = isinstance(value, bool) == isinstance(default, bool) and (isinstance(value, type(default)) or (isinstance(value, number) and isinstance(default, number)))
        if default is not None and not same:
            raise TypeError("the parameter %s is %r, and the script wants a %s like %r" % (name, value, type(default).__name__, default))
        return value

    @staticmethod
    def mm(value):
        return value / 1000.0

    @staticmethod
    def part(name, thing):
        if isinstance(thing, bmesh.types.BMesh):
            data = bpy.data.meshes.new(name)
            thing.to_mesh(data)
            thing = data
        other = bpy.data.objects.get(name)
        if other is not None and other is not thing:
            raise ValueError("there is already an object named %r; every part needs its own name" % name)
        obj = thing if isinstance(thing, bpy.types.Object) else bpy.data.objects.new(name, thing)
        obj.name = name
        if obj.data is not None and obj.data.users == 1:
            obj.data.name = name
        if obj.name != name:
            raise ValueError("Blender will not take the name %r; it made it %r" % (name, obj.name))
        if bpy.context.scene.objects.get(name) is None:
            bpy.context.scene.collection.objects.link(obj)
        return obj

    @staticmethod
    def helper(obj):
        obj[HELPER] = True
        obj.hide_render = True
        obj.display_type = 'WIRE'
        return obj


def _run_script(job, result, mdl):
    """The script's own text, with its own path for tracebacks. Whatever stops it short is a failed run, an exit with code 0 too."""
    path, text = job["script"]["path"], job["script"]["text"]
    # What ran is the text in the job; a traceback must not quote a file edited since.
    linecache.cache[path] = (len(text), None, text.splitlines(True), path)
    argv, sys.argv = sys.argv, [path]
    try:
        exec(compile(text, path, "exec"), {"__name__": "__main__", "__file__": path, "bpy": bpy, "mdl": mdl})
    except BaseException as e:
        frames = [f for f in traceback.extract_tb(e.__traceback__) if f.filename != __file__]
        line = next((f.lineno for f in reversed(frames) if f.filename == path), getattr(e, "lineno", None))
        where = "%s%s" % (os.path.basename(path), ", line %s" % line if line else "")
        result["trace"] = "".join(["Traceback (most recent call last):\n"] + traceback.format_list(frames) + traceback.format_exception_only(type(e), e))
        if isinstance(e, SystemExit):
            raise JobError("the script called sys.exit (code %r) before its end (%s): what it had made by then is not taken as finished" % (e.code, where))
        raise JobError("the script raised %s: %s (%s)" % (type(e).__name__, (e.msg if isinstance(e, SyntaxError) else str(e)).strip(), where))
    finally:
        sys.argv = argv


# ---- the scene -------------------------------------------------------------------------------

def _empty_scene():
    """Start-up has a cube, a camera and a light, which would be exported as the script's own work."""
    bpy.data.batch_remove([*bpy.data.objects, *bpy.data.meshes, *bpy.data.cameras, *bpy.data.lights, *bpy.data.materials])
    unit = bpy.context.scene.unit_settings
    unit.system, unit.scale_length = 'METRIC', 1.0


def _load(spec, result):
    """The --input file: a .blend is already open, from the command line, with its scripts off; a mesh file is imported."""
    path = spec["path"]
    kind = os.path.splitext(path)[1].lower()
    if kind == ".blend":
        if not bpy.data.filepath or not os.path.samefile(bpy.data.filepath, path):
            raise JobError("Blender did not open %s" % path)
        if bpy.app.autoexec_fail:
            result["warnings"].append("scripts inside the .blend were not run, which is this command's rule; what depends on one is not shown: %s" % bpy.app.autoexec_fail_message[:200])
        return
    _empty_scene()
    if kind in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        up = {"+": "", "-": "NEGATIVE_"}[spec["up"][0]] + spec["up"][1]
        axes = {"global_scale": spec["metres"], "up_axis": up, "forward_axis": {"X": 'Y', "Y": 'NEGATIVE_Z', "Z": 'Y'}[spec["up"][1]]}
        if kind == ".stl":
            bpy.ops.wm.stl_import(filepath=path, use_scene_unit=False, **axes)
        else:
            bpy.ops.wm.obj_import(filepath=path, **axes)
    if not any(o.type == 'MESH' for o in bpy.data.objects):
        raise JobError("Blender read no mesh from %s" % path)


def _object_mode():
    if bpy.context.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()


def _shown(warnings=None):
    """What the viewport shows: [(object, its name, its parent's, world matrix)], instances of objects included."""
    dg = bpy.context.evaluated_depsgraph_get()
    rows, seen, used = [], set(), set()
    for inst in dg.object_instances:
        ob = inst.object.original
        source = inst.parent.original if inst.is_instance and inst.parent else None
        if ob.type not in SURFACES or not inst.show_self or ob.hide_render or (source is not None and source.hide_render):
            continue
        if source is ob or bpy.data.objects.get(ob.name) is not ob:
            continue  # geometry a node group instances: realised inside its own object, see _realise
        name = ob.name if source is None else "%s.%s" % (source.name, ob.name)
        n = 1
        while name in used:
            n += 1
            name = "%s.%s.%d" % (source.name if source else "", ob.name, n)
        used.add(name)
        seen.add(ob.name)
        rows.append((ob, name, source, inst.matrix_world.copy()))
    if warnings is not None:
        left = sorted(o.name for o in bpy.context.scene.objects if o.type in SURFACES and o.name not in seen and not o.get(HELPER))
        if left:
            warnings.append("left out because it is hidden: %s" % ", ".join(left[:12]) + (" and %d more" % (len(left) - 12) if len(left) > 12 else ""))
    # The depsgraph lists in its own order; a report and a file read the same each run in this one.
    return sorted(rows, key=lambda r: r[1])


def _realise():
    """Instances a node group makes are no part of an evaluated mesh, so each such stack gets a node that makes them real."""
    group = None
    for ob in bpy.context.scene.objects:
        if ob.type in SURFACES - {'META'} and any(m.type == 'NODES' and m.show_viewport for m in ob.modifiers):
            if group is None:
                group = bpy.data.node_groups.new("mdl realise", 'GeometryNodeTree')
                group.interface.new_socket("Geometry", in_out='INPUT', socket_type='NodeSocketGeometry')
                group.interface.new_socket("Geometry", in_out='OUTPUT', socket_type='NodeSocketGeometry')
                a, b, c = (group.nodes.new(k) for k in ("NodeGroupInput", "GeometryNodeRealizeInstances", "NodeGroupOutput"))
                group.links.new(a.outputs[0], b.inputs[0])
                group.links.new(b.outputs[0], c.inputs[0])
            ob.modifiers.new("mdl realise", 'NODES').node_group = group
    bpy.context.view_layer.update()


def _bake(warnings):
    """Replace the scene by plain meshes of what it shows, in metres: names, origins and rotations kept. Returns the objects."""
    _realise()
    scale = bpy.context.scene.unit_settings.scale_length or 1.0
    rows, dg, cache, made, empty = _shown(warnings), bpy.context.evaluated_depsgraph_get(), {}, [], []
    names = {ob.name: name for ob, name, source, _ in rows if source is None}
    for ob, name, source, world in rows:
        plain = ob.type == 'MESH' and not ob.modifiers and ob.data.shape_keys is None and all(s.link == 'DATA' for s in ob.material_slots)
        key = ("data", ob.data.name_full) if plain else ("object", ob.name_full)
        if key not in cache:
            cache[key] = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        mesh = cache[key]
        if not len(mesh.polygons):
            empty.append(name)
            continue
        up = ob.parent if source is None else None
        while up is not None and up.name not in names:
            up = up.parent
        made.append({"name": name, "mesh": mesh, "parent": names[up.name] if up else None, "world": Matrix.Scale(scale, 4) @ world})
    if empty:
        warnings.append("left out because it has no faces: %s" % ", ".join(empty))
    bpy.data.batch_remove(list(bpy.data.objects))
    sheet, baked, lost = bpy.context.scene.collection, {}, {e for e in empty}
    for m in made:
        m["mesh"].name = m["name"]
        ob = baked[m["name"]] = bpy.data.objects.new(m["name"], m["mesh"])
        sheet.objects.link(ob)
    worlds = {m["name"]: m["world"] for m in made}
    for m in made:
        ob, up = baked[m["name"]], m["parent"] if m["parent"] not in lost else None
        ob.parent = baked[up] if up else None
        ob.matrix_basis = worlds[up].inverted_safe() @ m["world"] if up else m["world"]
    bpy.context.view_layer.update()
    skewed = [m for m in made if _far(baked[m["name"]].matrix_world, m["world"])]
    # An object holds a move, a turn and a scale, never a skew; one that is skewed keeps its place through its points.
    for m in skewed:
        ob = baked[m["name"]]
        ob.data = ob.data.copy()
        ob.data.transform(m["world"].to_3x3().to_4x4())
        if m["world"].determinant() < 0:
            ob.data.flip_normals()
        ob.parent, ob.matrix_basis = None, Matrix.Translation(m["world"].translation)
    if skewed:
        for m in made:
            ob = baked[m["name"]]
            if ob.parent is not None and _far(ob.matrix_world, m["world"]) or (ob.parent and any(ob.parent is baked[s["name"]] for s in skewed)):
                ob.parent, ob.matrix_basis = None, m["world"]
        bpy.context.view_layer.update()
        warnings.append("a parent's uneven scale skews %s; the skew was put into its points" % ", ".join(m["name"] for m in skewed))
    return [baked[m["name"]] for m in made]


def _far(a, b):
    size = max(1e-9, max(abs(v) for row in b for v in row))
    return any(abs(a[i][j] - b[i][j]) > 1e-5 * size for i in range(4) for j in range(4))


# ---- measuring -------------------------------------------------------------------------------

def _read(collection, field, width, kind):
    out = np.empty(len(collection) * width, dtype=kind)
    collection.foreach_get(field, out)
    return out.reshape(-1, width) if width > 1 else out


def _points(ob):
    """An object's points in the world, in metres."""
    m = np.array(ob.matrix_world, dtype=np.float64)
    return _read(ob.data.vertices, "co", 3, np.float32).astype(np.float64) @ m[:3, :3].T + m[:3, 3]


def _bounds(objects):
    clouds = [_points(o) for o in objects]
    for o, c in zip(objects, clouds):
        if not np.isfinite(c).all():
            raise JobError("%s has a point that is not a finite number" % o.name)
    return np.min([c.min(0) for c in clouds], 0), np.max([c.max(0) for c in clouds], 0)


def _round(v):
    return float("%.6g" % v) + 0.0


def _mm(low, high):
    w, d, h = (_round(1000 * v) for v in high - low)
    return {"width": w, "depth": d, "height": h}


def _polygons(mesh):
    sides = _read(mesh.polygons, "loop_total", 1, np.int32)
    return {"tri": int((sides == 3).sum()), "quad": int((sides == 4).sum()), "ngon": int((sides > 4).sum())}


def _valence(mesh):
    """How many edges meet at each point that is on no open edge, as the checker counts it."""
    uses = np.bincount(_read(mesh.loops, "edge_index", 1, np.int32), minlength=len(mesh.edges))
    ends = _read(mesh.edges, "vertices", 2, np.int32)
    degree = np.bincount(ends[uses > 0].ravel(), minlength=len(mesh.vertices))
    degree[np.unique(ends[uses == 1])] = 0
    found, count = np.unique(degree[degree > 0], return_counts=True)
    return {str(k): int(n) for k, n in zip(found.tolist(), count.tolist())}


def _sources():
    """What baking loses, by object: modifiers, creases, the scale nobody applied, the cage under the modifiers."""
    out = {}
    for ob in bpy.context.scene.objects:
        if ob.type not in SURFACES:
            continue
        row = {"modifiers": ["%s (%s)" % (m.type, m.name) for m in ob.modifiers], "scale": [_round(v) for v in ob.scale], "origin": [_round(1000 * v * bpy.context.scene.unit_settings.scale_length) for v in ob.matrix_world.translation]}
        row["scaleApplied"] = all(abs(v - 1) < 1e-5 for v in ob.scale)
        if ob.type == 'MESH':
            crease = ob.data.attributes.get("crease_edge")
            row["creases"] = int((_read(crease.data, "value", 1, np.float32) > 0).sum()) if crease else 0
            if ob.modifiers:
                row["cage"] = {"vertices": len(ob.data.vertices), "polygons": _polygons(ob.data)}
        out[ob.name] = row
    return out


def _sized(m):
    if m.type not in SIZED or not m.show_viewport:
        return False
    return {'BEVEL': lambda: m.offset_type != 'PERCENT', 'REMESH': lambda: m.mode == 'VOXEL', 'SCREW': lambda: m.screw_offset != 0, 'CAST': lambda: m.radius != 0 or m.size != 0,
            'ARRAY': lambda: m.use_constant_offset or m.use_merge_vertices, 'DISPLACE': lambda: m.space == 'LOCAL' or m.direction in {'NORMAL', 'CUSTOM_NORMAL'}}.get(m.type, lambda: True)()


def _scaled():
    """Objects whose scale, their own or a parent's, distorts what a modifier was told in lengths. A mirrored one is not."""
    out = []
    for ob in bpy.context.scene.objects:
        scale = [_round(ob.matrix_world.col[i].to_3d().length) for i in range(3)]
        found = [{"name": m.name, "type": m.type} for m in ob.modifiers if _sized(m)] if ob.type in SURFACES else []
        if found and any(abs(v - 1) > 1e-4 for v in scale):
            out.append({"name": ob.name, "scale": [float("%.4g" % v) for v in scale], "own": any(abs(abs(v) - 1) > 1e-4 for v in ob.scale), "modifiers": found})
    return out


def _operands():
    """Every object a Boolean works with, by name, and which Booleans those are."""
    out = {}
    for ob in bpy.context.scene.objects:
        for m in ob.modifiers:
            if m.type != 'BOOLEAN' or not m.show_viewport:
                continue
            used = [m.object] if m.operand_type == 'OBJECT' else list(m.collection.all_objects) if m.collection else []
            for other in used:
                if other is not None and other is not ob:
                    out.setdefault(other.name, []).append({"object": ob.name, "modifier": m.name, "operation": m.operation})
    return out


def _facts(baked, sources):
    low, high = _bounds(baked)
    total = {"vertices": 0, "triangles": 0, "polygons": {"tri": 0, "quad": 0, "ngon": 0}, "valence": {}, "creases": 0, "modifiers": []}
    parts = []
    for ob in baked:
        mesh, (a, b) = ob.data, _bounds([ob])
        part = {"name": ob.name, "vertices": len(mesh.vertices), "triangles": len(mesh.loops) - 2 * len(mesh.polygons), "polygons": _polygons(mesh), "valence": _valence(mesh), "size": _mm(a, b), **sources.get(ob.name, {})}
        parts.append(part)
        total["vertices"] += part["vertices"]
        total["triangles"] += part["triangles"]
        total["creases"] += part.get("creases", 0)
        total["modifiers"] += ["%s: %s" % (ob.name, m) for m in part.get("modifiers", [])]
        for key in ("polygons", "valence"):
            for k, n in part[key].items():
                total[key][k] = total[key].get(k, 0) + n
    total["valence"] = dict(sorted(total["valence"].items(), key=lambda kv: int(kv[0])))
    return {**total, "size": _mm(low, high), "parts": parts}


def _side(tris, base, normal):
    return np.einsum("nij,nj->ni", tris - base[:, None, :], normal)


def _span(tris, dist, line):
    """Where each triangle meets the other's plane, as an interval along the line both planes share."""
    along = np.einsum("nij,nj->ni", tris, line)
    lo, hi = np.full(len(tris), np.inf), np.full(len(tris), -np.inf)
    for i, j in ((0, 1), (1, 2), (2, 0)):
        cuts = (dist[:, i] > 0) != (dist[:, j] > 0)
        gap = np.where(cuts, dist[:, i] - dist[:, j], 1.0)
        at = along[:, i] + (along[:, j] - along[:, i]) * dist[:, i] / gap
        lo, hi = np.where(cuts, np.minimum(lo, at), lo), np.where(cuts, np.maximum(hi, at), hi)
    return lo, hi


def _edge_inside(p, q, tri, normal, eps):
    """How much of the segment p to q, which lies in the triangle's plane, is inside the triangle."""
    a, b = 0.0, 1.0
    for k in range(3):
        inward = np.cross(normal, tri[(k + 1) % 3] - tri[k])
        inward /= np.linalg.norm(inward) or 1.0
        dp, dq = np.dot(p - tri[k], inward) - eps, np.dot(q - tri[k], inward) - eps
        if dp <= 0 and dq <= 0:
            return 0.0
        if dp < 0:
            a = max(a, dp / (dp - dq))
        elif dq < 0:
            b = min(b, dp / (dp - dq))
    return max(0.0, b - a) * float(np.linalg.norm(q - p))


def _crossings(ob):
    """Pairs of triangles of one part that pass through each other: (count within one shell, count between shells, a point), or None when it is too big.

    A pair counts when each triangle reaches past the other's plane on both sides and they share a stretch of line,
    so faces that only touch, or lie flat on each other, do not. A surface that is cut exactly along one of its own
    edges has no triangle on both sides; there the two triangles of that edge are looked at together.
    """
    mesh = ob.data
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    if count > MOST_TRIANGLES:
        return None
    world = np.array(ob.matrix_world, dtype=np.float64)
    co = _read(mesh.vertices, "co", 3, np.float32).astype(np.float64) @ world[:3, :3].T
    tris = _read(mesh.loop_triangles, "vertices", 3, np.int32)
    # 32-bit points are good to about a ten-millionth of their size: twenty times that is noise, not a crossing.
    eps = 2e-6 * max(float(np.abs(co).max()), 1e-9)
    # An importer splits a point where its normals differ; one place is one point here.
    weld = np.unique(np.round(co / eps).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)[tris]
    corners = co[tris]
    normal = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    size = np.linalg.norm(normal, axis=1)
    normal = normal / np.where(size > 0, size, 1)[:, None]
    longest = np.max(np.linalg.norm(corners - np.roll(corners, 1, axis=1), axis=2), axis=1)
    solid = size > eps * longest
    tree = BVHTree.FromPolygons(co.tolist(), tris.tolist(), all_triangles=True, epsilon=eps)
    pairs = np.array(tree.overlap(tree), dtype=np.int64).reshape(-1, 2)
    pairs = pairs[pairs[:, 0] < pairs[:, 1]]
    pairs = pairs[solid[pairs[:, 0]] & solid[pairs[:, 1]]]
    pairs = pairs[~(weld[pairs[:, 0]][:, :, None] == weld[pairs[:, 1]][:, None, :]).any(axis=(1, 2))]
    if not len(pairs):
        return 0, 0, None
    a, b = pairs[:, 0], pairs[:, 1]
    da, db = _side(corners[a], corners[b][:, 0], normal[b]), _side(corners[b], corners[a][:, 0], normal[a])
    both = (da.min(1) < -eps) & (da.max(1) > eps) & (db.min(1) < -eps) & (db.max(1) > eps)
    line = np.cross(normal[a], normal[b])
    length = np.linalg.norm(line, axis=1)
    line = line / np.where(length > 0, length, 1)[:, None]
    (a0, a1), (b0, b1) = _span(corners[a], da, line), _span(corners[b], db, line)
    found = {(int(i), int(j)) for i, j in pairs[both & (length > 1e-9) & (np.minimum(a1, b1) - np.maximum(a0, b0) > eps)]}

    sharing = None
    for flat, other, dist in ((a, b, da), (b, a, db)):
        for k in np.nonzero(((np.abs(dist) <= eps).sum(1) == 2) & (np.abs(dist).max(1) > eps))[0]:
            t, o = int(flat[k]), int(other[k])
            if sharing is None:
                sharing = {}
                for i, row in enumerate(weld.tolist()):
                    for x, y in ((0, 1), (1, 2), (2, 0)):
                        sharing.setdefault((min(row[x], row[y]), max(row[x], row[y])), []).append(i)
            off = int(np.argmax(np.abs(dist[k])))
            x, y = (off + 1) % 3, (off + 2) % 3
            ends = sorted((int(weld[t][x]), int(weld[t][y])))
            for n in sharing[tuple(ends)]:
                far = [c for c in range(3) if weld[n][c] not in ends]
                if n == t or not far or not solid[n]:
                    continue
                beyond = float(np.dot(corners[n][far[0]] - corners[o][0], normal[o]))
                if beyond * dist[k][off] < 0 and abs(beyond) > eps and _edge_inside(corners[t][x], corners[t][y], corners[o], normal[o], eps) > eps:
                    found.add((min(t, o), max(t, o)))
    if not found:
        return 0, 0, None
    root = list(range(int(weld.max()) + 1))

    def top(v):
        while root[v] != v:
            root[v] = root[root[v]]
            v = root[v]
        return v
    for x, y, z in weld.tolist():
        root[top(x)] = root[top(y)] = top(z)
    found = sorted(found)
    own = [p for p in found if top(int(weld[p[0]][0])) == top(int(weld[p[1]][0]))]
    first = (own or found)[0]
    where = corners[min(first, key=lambda t: size[t])].mean(0) + world[:3, 3]
    return len(own), len(found) - len(own), [_round(1000 * v) for v in where]


def _intersections(baked):
    """Every part tested against itself. Two parts are never compared: one resting on another is an assembly, not a fault."""
    parts, big, cache = [], [], {}
    for ob in baked:
        key = (ob.data.name, tuple(round(v, 9) for row in ob.matrix_world.to_3x3() for v in row))
        if key in cache:
            continue
        cache[key] = found = _crossings(ob)
        if found is None:
            big.append(ob.name)
        elif found[0] or found[1]:
            parts.append({"name": ob.name, "within": found[0], "between": found[1], "at": found[2]})
    return {"parts": parts, "big": big, "most": MOST_TRIANGLES, "tested": len(baked) - len(big)}


# ---- writing ---------------------------------------------------------------------------------

def _export(fmt, path, baked):
    """The baked meshes and nothing else. Returns what the file ought to hold, for the adapter to read it back against."""
    if fmt == "glb":
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', check_existing=False, use_active_scene=True, export_yup=True, export_apply=False, export_animations=False, export_skins=False,
                                  export_morph=False, export_cameras=False, export_lights=False)
    elif fmt == "stl":
        bpy.ops.wm.stl_export(filepath=path, check_existing=False, global_scale=1000.0, use_scene_unit=False, forward_axis='Y', up_axis='Z', apply_modifiers=False, ascii_format=False)
    elif fmt == "obj":
        bpy.ops.wm.obj_export(filepath=path, check_existing=False, global_scale=1000.0, forward_axis='Y', up_axis='Z', apply_modifiers=False, export_triangulated_mesh=False, export_materials=False)
    else:
        raise JobError("no format %r" % fmt)
    if not os.path.isfile(path):
        raise JobError("Blender wrote no %s" % os.path.basename(path))
    low, high = _bounds(baked)
    return {"names": [o.name for o in baked], "low": [1000 * float(v) for v in low], "high": [1000 * float(v) for v in high]}


def _state():
    """Every object as plain values, to tell afterwards which ones a script made or altered."""
    dg, out = bpy.context.evaluated_depsgraph_get(), {}
    for ob in bpy.context.scene.objects:
        row = [ob.type, ob.parent.name if ob.parent else None, [round(v, 7) for r in ob.matrix_world for v in r], [(m.type, m.name) for m in ob.modifiers], ob.hide_render, ob.hide_viewport, [s.material.name if s.material else None for s in ob.material_slots]]
        if ob.type in SURFACES:
            ev = ob.evaluated_get(dg)
            mesh = ev.to_mesh()
            if mesh is not None:
                row += [_read(mesh.vertices, "co", 3, np.float32).tobytes(), _read(mesh.loops, "vertex_index", 1, np.int32).tobytes(), _read(mesh.polygons, "loop_total", 1, np.int32).tobytes(), _read(mesh.corner_normals, "vector", 3, np.float32).tobytes()]
                ev.to_mesh_clear()
        out[ob.name] = row
    return out


# ---- the jobs --------------------------------------------------------------------------------

def _exported(rows, baked):
    names = {o.name for o in baked}
    return [r for r in rows if r["name"] in names]


def _advise(result, baked, operands):
    unnamed = [o.name for o in baked if DEFAULT_NAME.match(o.name)]
    if unnamed:
        result["warnings"].append("still under Blender's own name: %s; mdl.part(name, obj) names a part" % ", ".join(unnamed[:8]))
    # The adapter words these: the sentence is tested where there is no Blender.
    result["operands"] = _exported([{"name": k, "by": v} for k, v in operands.items()], baked)


def _job_run(job, result):
    mdl, blend = Mdl(job["params"], bool(job["input"])), job["blend"]
    if job["input"]:
        # The original was only read. From here on the open file is the copy, so a save inside the script lands there too.
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=blend, check_existing=False, relative_remap=True)
        before = _state()
    else:
        _empty_scene()
        before = {}
    _run_script(job, result, mdl)
    _object_mode()
    unread = sorted(k for k in dict.keys(mdl.params) if k not in mdl.params.read)
    if unread:
        result["warnings"].append("the script never read the parameter(s) %s; is one misspelt?" % ", ".join(unread))
    after = _state()
    changed = sorted(k for k in after if after[k] != before.get(k))
    gone = sorted(k for k in before if k not in after)
    if job["input"] and not changed and not gone:
        raise JobError("the script reached its end and changed nothing in the input: no object's geometry, transform, modifiers, materials or visibility is different")
    if gone:
        result["warnings"].append("removed from the input: %s" % ", ".join(gone))
    operands, scaled, sources = _operands(), _scaled(), _sources()
    result["metres"] = bpy.context.scene.unit_settings.scale_length
    bpy.context.preferences.filepaths.save_version = 0
    # Baking is this command's own step and comes after the save: the .blend keeps the script's modifiers.
    bpy.ops.wm.save_as_mainfile(filepath=blend, check_existing=False, relative_remap=True)
    baked = _measured(result, sources, "the script reached its end and made no mesh to export: every part has to be an object in the scene, with faces, and not hidden")
    # Lights and empties are in the .blend and no part of the model, so on a new file only what was exported counts.
    result["changed"] = changed if job["input"] else [o.name for o in baked]
    _advise(result, baked, operands)
    result["scaled"] = _exported(scaled, baked)
    result["written"] = _export("glb", job["model"], baked)


def _measured(result, sources, nothing):
    baked = _bake(result["warnings"])
    if not baked:
        raise JobError(nothing)
    result["facts"] = _facts(baked, sources)
    result["intersections"] = _intersections(baked)
    return baked


NOTHING = "the file shows no mesh: every one is hidden, empty or left out of rendering"


def _job_stats(job, result):
    _object_mode()
    scaled = _scaled()
    baked = _measured(result, _sources(), NOTHING)
    result["scaled"] = _exported(scaled, baked)


def _job_export(job, result):
    _object_mode()
    baked = _measured(result, _sources(), NOTHING)
    result["written"] = _export(job["format"], job["model"], baked)


CLAY, CUT_CLAY, SHEET, INK = (0.80, 0.76, 0.71), (0.62, 0.20, 0.12), (0.84, 0.85, 0.87), (0.02, 0.02, 0.02)
# Far apart in hue and in lightness, so two parts differ to someone who does not see every hue.
PARTS = [(0.80, 0.30, 0.08), (0.05, 0.28, 0.55), (0.75, 0.62, 0.12), (0.10, 0.42, 0.25), (0.55, 0.20, 0.42), (0.25, 0.62, 0.80), (0.30, 0.18, 0.10), (0.60, 0.60, 0.58)]


WORDS = ["orange", "blue", "yellow", "green", "purple", "light blue", "brown", "grey"]


# What Workbench's studio light leaves of a colour on a face turned to the camera: 0.42 to 0.58, measured on 5.0.0 and
# 5.2.2, since its cavity shading counts in metres and so depends on the model's size.
FACING = 0.5


def _hex(colour):
    """A linear colour as a picture's file has it."""
    return "#" + "".join("%02x" % round(255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055)) for c in colour)


def _cut_tint(colour, style):
    """What a cut face looks like in the picture: paler than any light on its part's own surface makes it, and still that part's hue."""
    if style == "silhouette":
        return colour
    return CUT_CLAY if style != "parts" else tuple(c + (1 - c) * 0.25 for c in colour)


def _light(faces, turn):
    """Light every cut face alike in this view, by normals turned to the camera: the light stands at the camera's left, and would leave a cut that faces right too dark to tell whose it is."""
    back = np.array(turn.col[2], dtype=np.float64)
    for ob, n, _ in faces:
        # A little of the face's own way is kept, so that the two faces of a wedge differ.
        to = back + 0.15 * n
        _set_normals(ob.data, np.repeat((to / np.linalg.norm(to))[None], len(ob.data.loops), axis=0))


def _studio(job, baked):
    """Workbench, set by hand: no light, material or colour setting of the file reaches a picture."""
    scene, style = bpy.context.scene, job["style"]
    r = scene.render
    r.engine = 'BLENDER_WORKBENCH'
    r.resolution_x, r.resolution_y, r.resolution_percentage = job["size"][0], job["size"][1], 100
    r.pixel_aspect_x = r.pixel_aspect_y = 1.0
    r.use_border = r.use_compositing = r.use_sequencer = r.film_transparent = False
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'PNG', 'RGB', '8'
    for p in r.bl_rna.properties:
        # A date or a render time inside the PNG would make two equal pictures differ.
        if p.identifier.startswith("use_stamp"):
            setattr(r, p.identifier, False)
    view = scene.view_settings
    view.view_transform, view.look, view.exposure, view.gamma = 'Standard', 'None', 0.0, 1.0
    view.use_curve_mapping = False
    scene.world = bpy.data.worlds.new("mdl sheet")
    scene.world.color = (1, 1, 1) if style == "silhouette" else SHEET
    scene.display.render_aa = '16'
    s = scene.display.shading
    flat = style == "silhouette"
    s.light = 'FLAT' if flat else 'STUDIO'
    s.color_type = 'OBJECT'
    s.show_cavity = s.show_object_outline = not flat
    s.cavity_type = 'BOTH'
    s.object_outline_color = INK
    s.show_shadows = s.show_xray = s.use_dof = s.show_backface_culling = False
    s.show_specular_highlight = False
    for i, ob in enumerate(baked):
        ob.color = (*(INK if flat else PARTS[i % len(PARTS)] if style == "parts" else CLAY), 1.0)


def _wires(baked, thickness):
    """The polygons' own edges, as thin bars over the clay: Workbench draws no wire overlay in a render."""
    for ob in baked:
        # A bar is as thick in the world whatever the object's scale, so it is made from points already in the world.
        mesh = ob.data.copy()
        mesh.transform(ob.matrix_world)
        wire = bpy.data.objects.new(ob.name + " wire", mesh)
        bpy.context.scene.collection.objects.link(wire)
        wire.color = (*INK, 1.0)
        m = wire.modifiers.new("wire", 'WIREFRAME')
        m.thickness, m.offset, m.use_even_offset, m.use_boundary, m.use_replace = thickness, 0.0, False, True, True


def _border(path, size, fill):
    """Read the picture back: is anything drawn, and does it reach the edge?"""
    image = bpy.data.images.load(path)
    px = np.empty(size[0] * size[1] * image.channels, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(size[1], size[0], image.channels)[:, :, :3]
    ink = np.abs(px - px[0, 0]).max(2) > 0.02
    bpy.data.images.remove(image)
    if not ink.any():
        raise JobError("the %s picture is blank" % fill)
    if ink[0].any() or ink[-1].any() or ink[:, 0].any() or ink[:, -1].any():
        raise JobError("the model runs off the edge of the %s picture" % fill)
    return px


def _scatter(ob, count):
    """Points spread evenly over an object's faces, the same each run, and the way out at each."""
    ob.data.calc_loop_triangles()
    t = _points(ob)[_read(ob.data.loop_triangles, "vertices", 3, np.int32)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    if ob.matrix_world.determinant() < 0:
        n = -n
    area = np.linalg.norm(n, axis=1)
    if not area.sum() > 0:
        return np.empty((0, 3)), np.empty((0, 3))
    some = np.random.default_rng(1)
    pick, a, b = some.choice(len(area), count, p=area / area.sum()), np.sqrt(some.random(count))[:, None], some.random(count)[:, None]
    t = t[pick]
    return t[:, 0] * (1 - a) + t[:, 1] * a * (1 - b) + t[:, 2] * a * b, n[pick] / area[pick][:, None]


def _unhidden(points, normals, to, tree, size):
    """Which points a camera far off in the direction `to` sees; one on a face seen nearly edge on is not."""
    facing = normals @ to > math.sin(math.radians(10))
    return np.array([bool(f) and tree.ray_cast(Vector(p + n * size * 1e-3), Vector(to))[0] is None for f, p, n in zip(facing, points, normals)], dtype=bool)


class Seen:
    """The colour each part comes out in: the pictures are read where a point of the part is in plain view."""

    def __init__(self, baked, faces, size):
        self.tree, self.size = _tree([*baked, *[ob for ob, *_ in faces]]), size
        self.points = [((o.name, "hex"), _scatter(o, 100)) for o in baked] + [((part, "cut"), _scatter(ob, 100)) for ob, _, part in faces]
        self.found = {key: [] for key, _ in self.points}

    def read(self, px, turn, at, scale):
        height, width = px.shape[:2]
        turn = np.array(turn, dtype=np.float64)
        for key, (points, normals) in self.points:
            flat = (points[_unhidden(points, normals, turn[:, 2], self.tree, self.size)] - at) @ turn
            x, y = (flat[:, 0] / scale * width + width / 2).astype(int), (flat[:, 1] / scale * width + height / 2).astype(int)
            self.found[key].append(px[y.clip(0, height - 1), x.clip(0, width - 1)])

    def hex(self, *key):
        got = np.concatenate(self.found.get(key) or [np.empty((0, 3))])
        return "#" + "".join("%02x" % round(255 * float(v)) for v in np.median(got, axis=0)) if len(got) else None


# ---- cutting open and spreading out -----------------------------------------------------------

def _free(baked):
    """Every part on its own: no parent, and the same place in the world."""
    worlds = [ob.matrix_world.copy() for ob in baked]
    for ob, world in zip(baked, worlds):
        ob.parent, ob.matrix_basis = None, world
    bpy.context.view_layer.update()
    for ob, world in zip(baked, worlds):
        if _far(ob.matrix_world, world):
            ob.data = ob.data.copy()
            ob.data.transform(world)
            if world.determinant() < 0:
                ob.data.flip_normals()
            ob.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def _taken(cut):
    """What a cut removes: the half spaces dot(n, p) > d, each (n, d), and whether a point has to be in all of them or in any."""
    axis = cut["axis"]
    if cut["kind"] == "plane":
        n = np.zeros(3)
        n[axis] = -1.0 if cut["below"] else 1.0
        return [(n, n[axis] * cut["at"])], True
    u, v = (axis + 1) % 3, (axis + 2) % 3
    # The two numbers come in x, y, z order, which for the Y axis is not the order its angles turn in.
    at = np.zeros(3)
    at[[k for k in range(3) if k != axis]] = cut["through"]
    out = []
    for angle, side in ((cut["from"], 1.0), (cut["from"] + cut["sweep"], -1.0)):
        n = np.zeros(3)
        # Rounded so that a quarter turn lies exactly in its plane.
        n[u], n[v] = round(-side * math.sin(math.radians(angle)), 15), round(side * math.cos(math.radians(angle)), 15)
        out.append((n, float(n @ at)))
    return out, cut["sweep"] <= 180


def _cutter(cut, low, high):
    """The removed space as a closed prism that ends far outside the model."""
    axis, (u, v) = cut["axis"], ((cut["axis"] + 1) % 3, (cut["axis"] + 2) % 3)
    mid, far = (low + high) / 2, 4 * float(np.linalg.norm(high - low))
    if cut["kind"] == "plane":
        # The prism stands along v; its outline is in the cut's own axis and u.
        out, at, side = [], cut["at"], -1.0 if cut["below"] else 1.0
        reach = abs(at - mid[axis]) + far
        for a, b in ((at, -far), (at + side * reach, -far), (at + side * reach, far), (at, far)):
            p = np.zeros(3)
            p[axis], p[u] = a, mid[u] + b
            out.append(p)
        along = v
    else:
        at = np.zeros(3)
        at[[k for k in range(3) if k != axis]] = cut["through"]
        reach = 2 * (float(np.linalg.norm((mid - at)[[u, v]])) + far)
        steps, out = max(2, math.ceil(cut["sweep"] / 45)), [at]
        for i in range(steps + 1):
            angle, p = math.radians(cut["from"] + cut["sweep"] * i / steps), at.copy()
            p[u] += reach * round(math.cos(angle), 15)
            p[v] += reach * round(math.sin(angle), 15)
            out.append(p)
        along = axis
    bm = bmesh.new()
    ends = []
    for z in (mid[along] - far, mid[along] + far):
        ring = []
        for p in out:
            q = p.copy()
            q[along] = z
            ring.append(bm.verts.new(q))
        ends.append(ring)
    n = len(out)
    bm.faces.new(ends[0])
    bm.faces.new(ends[1])
    for i in range(n):
        bm.faces.new((ends[0][i], ends[0][(i + 1) % n], ends[1][(i + 1) % n], ends[1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _to_mesh(bm, "mdl cutter")


def _to_mesh(bm, name):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def _joins(mesh):
    """How the faces meet: "closed" when each edge is walked as often one way as the other, "turned" when only the ways are wrong, else "open"."""
    if not len(mesh.polygons):
        return "open"
    at, start = _read(mesh.loops, "edge_index", 1, np.int32), _read(mesh.loops, "vertex_index", 1, np.int32)
    ahead = _read(mesh.edges, "vertices", 2, np.int32)[at, 0] == start
    uses, forward = np.bincount(at, minlength=len(mesh.edges)), np.bincount(at, weights=ahead, minlength=len(mesh.edges))
    if (uses == 2 * forward).all():
        return "closed"
    return "turned" if (uses % 2 == 0).all() else "open"


NORMAL = "mdl_normal"


def _welded(ob, eps):
    """A part's mesh in the world, one point where an importer split it, each corner's normal kept as plain data. Returns (bmesh, how it joins)."""
    world = np.array(ob.matrix_world, dtype=np.float64)
    normals = _read(ob.data.corner_normals, "vector", 3, np.float32).astype(np.float64) @ np.linalg.inv(world[:3, :3])
    normals /= np.maximum(np.linalg.norm(normals, axis=1), 1e-30)[:, None]
    mesh = ob.data.copy()
    mesh.materials.clear()
    mesh.attributes.new(NORMAL, 'FLOAT_VECTOR', 'CORNER').data.foreach_set("vector", normals.astype(np.float32).ravel())
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bpy.data.meshes.remove(mesh)
    bm.transform(ob.matrix_world)
    if ob.matrix_world.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=eps)
    for f in bm.faces:
        f.material_index = 0
    mesh = bpy.data.meshes.new("mdl try")
    bm.to_mesh(mesh)
    how = _joins(mesh)
    bpy.data.meshes.remove(mesh)
    if how == "turned":
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if how != "open" and bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm, how


def _set_normals(mesh, normals):
    """A normal for each corner, as plain vectors: normals_split_custom_set measures them from the faces, and thin triangles throw it off."""
    if "custom_normal" in mesh.attributes:
        mesh.attributes.remove(mesh.attributes["custom_normal"])
    mesh.attributes.new("custom_normal", 'FLOAT_VECTOR', 'CORNER').data.foreach_set("vector", np.asarray(normals, dtype=np.float32).ravel())
    mesh.update()


def _shade(mesh):
    """Put the kept corner normals back, so a cut leaves the outer surface shaded as it was."""
    kept = _read(mesh.attributes[NORMAL].data, "vector", 3, np.float32)
    size = np.linalg.norm(kept, axis=1)
    flat = np.repeat(_read(mesh.polygon_normals, "vector", 3, np.float32), _read(mesh.polygons, "loop_total", 1, np.int32), axis=0)
    kept = np.where((size > 1e-6)[:, None], kept / np.maximum(size, 1e-6)[:, None], flat)
    mesh.attributes.remove(mesh.attributes[NORMAL])
    _set_normals(mesh, kept)


def _subtract(bm, cutter):
    """The welded mesh less the cutter, by Blender's exact Boolean: (the mesh, which of its faces the cutter made), or None when it came out open."""
    stuff, made = bpy.data.materials.new("mdl part"), bpy.data.materials.new("mdl cut")
    mesh = _to_mesh(bm.copy(), "mdl body")
    mesh.materials.append(stuff)
    cutter.materials.clear()
    cutter.materials.append(made)
    pair = [bpy.data.objects.new("mdl body", mesh), bpy.data.objects.new("mdl cutter", cutter)]
    for ob in pair:
        bpy.context.scene.collection.objects.link(ob)
    m = pair[0].modifiers.new("cut", 'BOOLEAN')
    # Exact, with each part's own shells taken into account: loose pieces pushed into each other and hollows both come out right.
    m.operation, m.solver, m.object, m.material_mode, m.use_self = 'DIFFERENCE', 'EXACT', pair[1], 'TRANSFER', True
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(pair[0].evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    slots = [k for k, x in enumerate(done.materials) if x is made]
    faces = np.isin(_read(done.polygons, "material_index", 1, np.int32), slots)
    bpy.data.batch_remove([*pair, mesh])
    done.materials.clear()
    bpy.data.batch_remove([stuff, made])
    return (done, faces) if not len(done.polygons) or _joins(done) == "closed" else None


def _some(mesh, keep):
    """A copy of a mesh with only the faces `keep` marks."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, keep) if not k], context='FACES')
    return _to_mesh(bm, mesh.name)


def _cut(job, result, baked, tints):
    """Take the removed space out of every part but the whole ones. Returns (the parts left, their cut faces as objects)."""
    cut, names = job["cut"], [o.name for o in baked]
    unknown = [n for n in job["whole"] if n not in names]
    if unknown:
        raise JobError("--whole names %s, and there is no such part; there is %s" % (", ".join(unknown), ", ".join(names[:20]) + (" and %d more" % (len(names) - 20) if len(names) > 20 else "")))
    low, high = _bounds(baked)
    halves, every = _taken(cut)
    said = {"parts": [], "whole": job["whole"], "removed": [], "open": [], "failed": [], "turned": []}
    size = float(np.linalg.norm(high - low))
    eps = 2e-6 * max(float(np.abs([low, high]).max()), 1e-9)
    cutter, left, caps, touched = _cutter(cut, low, high), [], [], False
    for ob in baked:
        if ob.name in job["whole"]:
            left.append(ob)
            continue
        depth = [_points(ob) @ n - d for n, d in halves]
        clear, gone = [d.max() <= eps for d in depth], [d.min() >= -eps for d in depth]
        if any(clear) if every else all(clear):
            left.append(ob)
            continue
        if all(gone) if every else any(gone):
            said["removed"].append(ob.name)
            bpy.data.objects.remove(ob)
            touched = True
            continue
        bm, how = _welded(ob, eps)
        for v in bm.verts:
            for n, d in halves:
                # A point a rounding away from the cut is on it; left there, it makes slivers no solver closes.
                if 0 < abs(off := float(n @ np.array(v.co)) - d) <= eps:
                    v.co -= Vector(n * off)
        done = None if how == "open" else _subtract(bm, cutter)
        if done is None:
            for n, d in halves:
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=n * d, plane_no=n, dist=eps)
        faced = done is not None and bool(done[1].any())
        # The faces whose middle the cut removes: all there is to go by where a loose piece goes whole and leaves no cut face.
        lost = [] if faced else [f for f in bm.faces if (all if every else any)(float(n @ np.array(f.calc_center_median())) > d + eps for n, d in halves)]
        if not lost and not faced:
            # A wedge can pass a part by without either of its planes doing so.
            bm.free()
            left.append(ob)
            continue
        if done is None:
            bmesh.ops.delete(bm, geom=lost, context='FACES')
            mesh, faces = _to_mesh(bm, ob.name), None
        else:
            bm.free()
            mesh, faces = done
        touched = True
        if not len(mesh.polygons):
            said["removed"].append(ob.name)
            bpy.data.objects.remove(ob)
            continue
        state = "open" if how == "open" else "failed" if done is None else how
        if state != "closed":
            said[state].append(ob.name)
        body = mesh if faces is None else _some(mesh, ~faces)
        _shade(body)
        ob.data, ob.matrix_basis = body, Matrix.Identity(4)
        left.append(ob)
        if faced:
            area = _read(mesh.polygons, "area", 1, np.float32) * faces
            side = np.argmax(_read(mesh.polygon_normals, "vector", 3, np.float32) @ np.array([n for n, _ in halves]).T, axis=1)
            said["parts"].append({"name": ob.name, "area": _round(1e6 * float(area.sum()))})
            for k, (n, _) in enumerate(halves):
                if (mine := faces & (side == k)).any():
                    caps.append({"part": ob, "mesh": _some(mesh, mine), "normal": n, "area": float(area[mine].sum())})
    span = "" if cut["kind"] != "plane" else "; it spans %g to %g mm along %s" % (_round(1000 * low[cut["axis"]]), _round(1000 * high[cut["axis"]]), "xyz"[cut["axis"]])
    if not touched:
        raise JobError("the cut %s meets nothing%s, so the pictures would show it as it was%s" % (cut["spec"], " but what --whole keeps" if job["whole"] else " of the model", span))
    if not left:
        raise JobError("the cut %s removes the whole model%s" % (cut["spec"], span))
    # Two parts that run into each other share a stretch of the cut: the smaller one's face is drawn in front, by less than a pixel.
    for rank, cap in enumerate(sorted(caps, key=lambda c: (-c["area"], c["part"].name))):
        mesh, n = cap["mesh"], cap["normal"]
        mesh.transform(Matrix.Translation(Vector(n * size * 5e-6 * min(rank, 100))))
        mesh.attributes.remove(mesh.attributes[NORMAL])
        cap["ob"] = bpy.data.objects.new(cap["part"].name + " cut", mesh)
        bpy.context.scene.collection.objects.link(cap["ob"])
        cap["ob"].color = (*[c if job["style"] == "silhouette" else c / FACING for c in tints[cap["part"].name]], 1.0)
    result["cut"] = said
    bpy.context.view_layer.update()
    return left, caps


def _tree(objects):
    points, faces, base = [], [], 0
    for ob in objects:
        ob.data.calc_loop_triangles()
        points.append(_points(ob))
        faces.append(_read(ob.data.loop_triangles, "vertices", 3, np.int32) + base)
        base += len(points[-1])
    return BVHTree.FromPolygons(np.concatenate(points).tolist(), np.concatenate(faces).tolist(), all_triangles=True)


def _turn(view):
    # A Blender camera looks down its own -Z with +Y up; tipped up a quarter turn it stands at -Y looking to +Y, the front.
    return Euler((math.radians(90 - view["elevation"]), 0.0, math.radians(view["azimuth"]))).to_matrix()


def _seen(caps, objects, angles, size):
    """For each view, the share of all cut faces that nothing hides from it, by rays from points spread evenly over them. A face seen nearly edge on counts as hidden."""
    if not caps:
        return {name: 0.0 for name in angles}
    area, tree, out = np.array([c["area"] for c in caps]), _tree(objects), {}
    spots = [_scatter(c["ob"], max(30, round(600 * c["area"] / area.sum()))) for c in caps]
    for name, view in angles.items():
        to = np.array(_turn(view).col[2], dtype=np.float64)
        out[name] = round(float(sum(a * _unhidden(p, np.repeat(c["normal"][None], len(p), axis=0), to, tree, size).mean() for a, c, (p, _) in zip(area, caps, spots) if len(p)) / area.sum()), 2)
    return out


def _order(baked, axis, sign):
    """The parts as rows, in the order they come apart along the axis: [[name]].

    Lines along the axis are sent through each pair of parts. Where one begins and ends before the other on most of
    them, it is in the other's way and goes first: a washer comes before the screw whose head holds it, a disc after the
    cup it lies in. Two parts no line orders, one closed inside the other for one, go by their middles, and by size at
    the same middle. Equal parts side by side at one height are one row.
    """
    across = [k for k in range(3) if k != axis]
    low, high = _bounds(baked)
    tol = 1e-4 * float(np.linalg.norm(high - low))
    rows = []
    for ob in baked:
        p = _points(ob)
        p[:, axis] *= sign
        box, tree = (p.min(0), p.max(0)), None
        for row in rows:
            if abs(row["low"] - box[0][axis]) <= tol and abs(row["high"] - box[1][axis]) <= tol and all(
                    any(box[0][k] > b[1][k] or box[1][k] < b[0][k] for k in across) for _, b in row["parts"]):
                row["parts"].append((ob, box))
                break
        else:
            rows.append({"parts": [(ob, box)], "low": box[0][axis], "high": box[1][axis]})
    trees, way = {ob.name: _tree([ob]) for ob in baked}, np.zeros(3)
    way[axis] = sign

    def ends(tree, x, a, b):
        x = x.copy()
        x[axis] = sign * a
        first = tree.ray_cast(Vector(x), Vector(way))[0]
        if first is None:
            return None
        x[axis] = sign * b
        last = tree.ray_cast(Vector(x), Vector(-way))[0]
        return None if last is None else (sign * first[axis], sign * last[axis])

    def before(one, two):
        """Lines on which `one` comes first, less those on which `two` does."""
        count = 0
        for ob, a in one["parts"]:
            for other, b in two["parts"]:
                lo, hi = np.maximum(a[0], b[0]), np.minimum(a[1], b[1])
                if any(hi[k] - lo[k] <= tol for k in across):
                    continue
                bottom, top = min(a[0][axis], b[0][axis]) - 10 * tol, max(a[1][axis], b[1][axis]) + 10 * tol
                for i in range(16):
                    for j in range(16):
                        x = np.zeros(3)
                        # Off the even steps, so that no line runs along a wall two parts share.
                        x[across[0]], x[across[1]] = lo[across[0]] + (hi - lo)[across[0]] * (i + 0.4871) / 16, lo[across[1]] + (hi - lo)[across[1]] * (j + 0.5237) / 16
                        p = ends(trees[ob.name], x, bottom, top)
                        q = p and ends(trees[other.name], x, bottom, top)
                        if q:
                            count += (p[0] < q[0] - tol and p[1] < q[1] - tol) - (p[0] > q[0] + tol and p[1] > q[1] + tol)
        return count

    n, first = len(rows), {}
    for i in range(n):
        for j in range(i + 1, n):
            c = before(rows[i], rows[j])
            if c:
                first.setdefault(j if c > 0 else i, set()).add(i if c > 0 else j)
    left, out = list(range(n)), []
    middle = [round((r["low"] + r["high"]) / 2 / (2 * tol)) for r in rows]
    size = [round(float(np.prod(r["parts"][0][1][1] - r["parts"][0][1][0])) / tol ** 3, -3) for r in rows]
    while left:
        # Hooked round each other, none is free: then the middles alone decide.
        free = [i for i in left if not first.get(i, set()) & set(left)] or left
        k = min(free, key=lambda i: (middle[i], -size[i], rows[i]["parts"][0][0].name))
        left.remove(k)
        out.append([ob.name for ob, _ in rows[k]["parts"]])
    return out


# How far a view has to be off the axis, as a sine, before it is asked to show the parts apart: 45 degrees.
OFF_AXIS = 0.7


def _explode(job, result, order, parts, caps, size):
    """Move each row along the axis by one gap, the smallest at which no drawn view that is off the axis shows a part over the next."""
    axis, sign, factor = (job["explode"][k] for k in ("axis", "sign", "factor"))
    way = np.zeros(3)
    way[axis] = sign
    things = [[*[o for o in parts if o.name in row], *[c["ob"] for c in caps if c["part"].name in row]] for row in order]
    clouds = [np.concatenate([_points(o) for o in row]) for row in things]
    ends, gap, clear, along = [((c @ way).min(), (c @ way).max()) for c in clouds], 0.03 * size, 0.03 * size, []
    for v in job["views"]:
        back = np.array(_turn(v).col[2], dtype=np.float64)
        flat = way - (way @ back) * back
        length = float(np.linalg.norm(flat))
        if length < OFF_AXIS:
            along.append(v["name"])
            continue
        spans = [((c @ flat / length).min(), (c @ flat / length).max()) for c in clouds]
        for i in range(len(clouds) - 1):
            gap = max(gap, (spans[i][1] - spans[i + 1][0] + clear) / length - ends[i][1] + ends[i + 1][0])
    gap *= factor
    said, top = [], None
    for row, objects, (a, b) in zip(order, things, ends):
        move = 0.0 if top is None else top + gap - a
        top = b + move
        for ob in objects:
            ob.matrix_basis = Matrix.Translation(Vector(way * move)) @ ob.matrix_basis
        said.append({"parts": row, "moved": _round(1000 * move)})
    bpy.context.view_layer.update()
    result["explode"] = {"gap": _round(1000 * gap), "order": said, "along": along}


def _open_up(job, result, baked):
    """Cut, then spread, as the job asks. Returns (the parts left, the cut faces as (object, the way it faces, its part))."""
    cut, explode, caps = job.get("cut"), job.get("explode"), []
    low, high = _bounds(baked)
    size = float(np.linalg.norm(high - low))
    _free(baked)
    order = _order(baked, explode["axis"], explode["sign"]) if explode else None
    if order and len(order) < 2:
        raise JobError("there is nothing to spread along %s: the file holds %s" % (explode["spec"][1], "one part (an STL is always one)" if len(baked) < 2 else "%d equal parts, all at one height" % len(baked)))
    if cut:
        tints = {o.name: _cut_tint(tuple(o.color)[:3], job["style"]) for o in baked}
        baked, caps = _cut(job, result, baked, tints)
        faced = {c["part"].name for c in caps}
        if "colours" in result:
            result["colours"] = [{**c, **({"cut": _hex(tints[c["part"]])} if c["part"] in faced else {})} for c in result["colours"] if c["part"] not in result["cut"]["removed"]]
    if explode:
        left = {o.name for o in baked}
        order = [[name for name in row if name in left] for row in order]
        _explode(job, result, [row for row in order if row], baked, caps, size)
    if cut:
        result["cut"]["seen"] = _seen(caps, [*baked, *[c["ob"] for c in caps]], job["angles"], size)
    return baked, [(c["ob"], c["normal"], c["part"].name) for c in caps]


def _job_capture(job, result):
    _object_mode()
    baked = _bake(result["warnings"])
    if not baked:
        raise JobError(NOTHING)
    if job.get("only"):
        names = [o.name for o in baked]
        unknown = [n for n in job["only"] if n not in names]
        if unknown:
            raise JobError("--only names %s, and there is no such part; there is %s" % (", ".join(unknown), ", ".join(names[:20]) + (" and %d more" % (len(names) - 20) if len(names) > 20 else "")))
        keep = [o for o in baked if o.name in job["only"]]
        _free(keep)
        bpy.data.batch_remove([o for o in baked if o.name not in job["only"]])
        baked = keep
    # Colours go on before a cut takes parts away, so a part has the same one in every picture of the model.
    _studio(job, baked)
    if job["style"] == "parts":
        result["colours"] = [{"part": o.name, "hex": _hex([c * FACING for c in PARTS[i % len(PARTS)]]), "colour": WORDS[i % len(PARTS)]} for i, o in enumerate(baked)]
    faces = []
    if job.get("cut") or job.get("explode"):
        baked, faces = _open_up(job, result, baked)
    drawn = [*baked, *[ob for ob, *_ in faces]]
    low, high = _bounds(drawn)
    scene, cloud, middle = bpy.context.scene, np.concatenate([_points(o) for o in drawn]), (low + high) / 2
    width, height = job["size"]
    radius = float(np.linalg.norm(high - low)) / 2 or 1.0
    data = bpy.data.cameras.new("mdl camera")
    cam = bpy.data.objects.new("mdl camera", data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    data.type, data.sensor_fit = 'ORTHO', 'HORIZONTAL'
    views = []
    for v in job["views"]:
        turn = _turn(v)
        flat = (cloud - middle) @ np.array(turn, dtype=np.float64)
        a, b = flat.min(0), flat.max(0)
        # The frame is fitted to this view's own outline, off the points themselves, with a margin for the outline and the wires.
        views.append((v, turn, (a + b) / 2, max(b[0] - a[0], (b[1] - a[1]) * width / height, radius * 1e-3) * 1.12))
    if job["style"] == "wire":
        _wires(baked, 1.6 * min(s for *_, s in views) / width)
    result["pictures"], seen = [], Seen(baked, faces, 2 * radius) if "colours" in result else None
    for v, turn, centre, scale in views:
        data.ortho_scale = scale
        data.clip_start, data.clip_end = radius * 0.5, radius * 5.5
        cam.matrix_world = Matrix.Translation(Vector(middle) + turn @ Vector((centre[0], centre[1], radius * 3))) @ turn.to_4x4()
        _light(faces, turn)
        path = v["path"]
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        if not os.path.isfile(path):
            raise JobError("Blender wrote no picture for %s" % v["name"])
        if width * height <= 4096 * 4096:
            px = _border(path, job["size"], v["name"])
            if seen:
                seen.read(px, turn, np.array(middle) + np.array(turn, dtype=np.float64) @ [centre[0], centre[1], 0], scale)
        result["pictures"].append({"view": v["name"], "path": path})
    for c in result.get("colours", []):
        # As drawn, where a picture shows the part; else about what it would have been.
        c.update({key: seen.hex(c["part"], key) or c[key] for key in ("hex", "cut") if key in c})


JOBS = {"run": _job_run, "stats": _job_stats, "export": _job_export, "capture": _job_capture}


def main(argv):
    args = dict(zip(argv[0::2], argv[1::2]))
    with open(args["--job"], "r", encoding="utf-8") as f:
        job = json.load(f)
    result = {"schema": SCHEMA, "tool": "blender", "ok": False, "job": job["id"], "version": bpy.app.version_string, "warnings": [], "error": None}
    try:
        if tuple(bpy.app.version) < OLDEST:
            raise JobError("Blender %s is too old: this needs 5.0 or later" % bpy.app.version_string)
        if job["input"]:
            _load(job["input"], result)
        JOBS[job["action"]](job, result)
        result["ok"] = True
    except JobError as e:
        result["error"] = str(e)
    except Exception as e:
        result["error"] = "%s: %s" % (type(e).__name__, str(e).strip())
        result["trace"] = traceback.format_exc()
    sys.stdout.flush()
    # Whole or not at all, and last: a reader never sees half a result.
    temp = args["--result"] + ".part"
    with open(temp, "w", encoding="utf-8") as f:
        json.dump(result, f)
    os.replace(temp, args["--result"])
    return result["ok"]


if "--" in sys.argv and "--job" in sys.argv[sys.argv.index("--") + 1:]:
    if not main(sys.argv[sys.argv.index("--") + 1:]):
        raise SystemExit(1)
