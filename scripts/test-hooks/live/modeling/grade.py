"""Measures one deliverable against its task's hidden checks, as tasks/README.md defines them.

    uv run --no-project --python 3.12 --with numpy==2.5.5 --with scipy==1.18.1 \
      --with trimesh==5.2.6 --with libigl==2.6.3 python -I grade.py \
      --task tasks/3-hinge --file bodies.json --out score.json [--reference REF] [--seconds 300]

--file is a .glb, or for a STEP task the .json that plasticity.mjs wrote of its
bodies. The arm is not an argument and nothing here can learn it. It uses no
code of the plugin, whose own checker is part of what is being tested.

Exit 0: a score was written, whatever it is. Exit 3: the time ran out, and the
file says so instead of scoring: that is this program's limit and not a fault
of the model. Any other exit: the grader itself broke.

igl does two things, exact point-to-triangle distance and the generalized
winding number. Both are what the README asks for, without the pruning a slow
version needs.
"""
import argparse
import json
import math
import os
import struct
import sys
import threading
import time
from collections import Counter

import igl
import numpy as np
import trimesh
from scipy.optimize import linear_sum_assignment
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

AXES = {"x": 0, "y": 1, "z": 2}
# "Above 0.5", past rounding: a point in the plane of a missing end cap has exactly half a winding, and is not inside.
INSIDE = 0.5 + 1e-6
HEIGHTS = (0.05, 0.25, 0.5, 0.75, 0.95)
COMPONENT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
# Decoding these is a library of its own, and the README lets a grader refuse them as long as every arm is refused alike.
COMPRESSED = {"KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_meshopt_compression"}


class Unreadable(Exception):
    """The file is no model: every check fails."""


# ---- a part --------------------------------------------------------------------------------------

class Part:
    """Triangles of one part, welded. `tri` and `f` leave the collapsed triangles out; `raw` counts them."""

    def __init__(self, points, faces, weld, name="", world=None, solid=None):
        points = np.asarray(points, float).reshape(-1, 3)
        faces = np.asarray(faces, np.int64).reshape(-1, 3)
        if not np.isfinite(points).all():
            raise Unreadable("a corner is not a finite number")
        if len(faces) and (faces.min() < 0 or faces.max() >= len(points)):
            raise Unreadable("a triangle names a corner that is not there")
        self.name, self.world, self.solid, self.weld, self.raw = name, np.eye(4) if world is None else world, solid, weld, len(faces)
        self.source = (points, faces)
        # Corners at one place are merged first: every exporter repeats them, and pairs among copies grow with the square.
        unique, first, back = np.unique(points, axis=0, return_index=True, return_inverse=True)
        n = len(unique)
        pairs = cKDTree(unique).query_pairs(weld, output_type="ndarray") if n else np.zeros((0, 2), int)
        label = connected_components(coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(n, n)), directed=False)[1] if n else np.zeros(0, int)
        order = np.argsort(first, kind="stable")
        _, lead = np.unique(label[order], return_index=True)  # the group's earliest corner in the file stands for it
        self.v = unique[order][lead]
        f = label[back.ravel()][faces]
        self.collapsed = (f[:, 0] == f[:, 1]) | (f[:, 1] == f[:, 2]) | (f[:, 2] == f[:, 0])
        self._set(self.v, f[~self.collapsed].astype(np.int64))

    def _set(self, v, f):
        self.v, self.f, self.tri, self._samples, self._pieces = np.ascontiguousarray(v), np.ascontiguousarray(f), v[f], {}, None

    def moved(self, matrix):
        """A rigid copy. The weld is kept, since a rigid move changes no distance."""
        copy = object.__new__(Part)
        copy.__dict__.update(self.__dict__)
        copy._set(self.v @ matrix[:3, :3].T + matrix[:3, 3], self.f)
        return copy

    def needs_surface(self):
        if not len(self.f):
            raise ValueError(f"the part {self.name} has no surface")
        return self

    def corners(self):
        return self.v[np.unique(self.needs_surface().f)]

    def bounds(self):
        if self.solid and self.solid.get("bounds"):
            return tuple(np.array(b, float) for b in self.solid["bounds"])
        c = self.corners()
        return c.min(0), c.max(0)

    def areas(self):
        return np.linalg.norm(np.cross(self.tri[:, 1] - self.tri[:, 0], self.tri[:, 2] - self.tri[:, 0]), axis=1) / 2

    def volume(self):
        if self.solid:
            if self.solid.get("kind") != "solid" or self.solid.get("volume") is None:
                raise ValueError("the body has no volume: it is no solid")
            return float(self.solid["volume"])
        self.needs_surface()
        return float(np.einsum("ij,ij->i", self.tri[:, 0], np.cross(self.tri[:, 1], self.tri[:, 2])).sum() / 6)

    def pieces(self):
        """Which connected piece each triangle is in, and how many there are."""
        if self._pieces is None:
            m, n = len(self.f), len(self.v)
            a, b = np.r_[self.f[:, 0], self.f[:, 1]], np.r_[self.f[:, 1], self.f[:, 2]]
            label = connected_components(coo_matrix((np.ones(2 * m), (a, b)), shape=(n, n)), directed=False)[1]
            found, piece = np.unique(label[self.f[:, 0]], return_inverse=True)
            self._pieces = (piece.ravel(), len(found))
        return self._pieces

    def edges(self):
        """Welded edges: ends, the edge of each triangle side, uses, whether a side runs low to high, and its triangle."""
        side = np.vstack([self.f[:, [0, 1]], self.f[:, [1, 2]], self.f[:, [2, 0]]])
        ends, which, uses = np.unique(np.sort(side, 1), axis=0, return_inverse=True, return_counts=True)
        return ends, which.ravel(), uses, side[:, 0] < side[:, 1], np.tile(np.arange(len(self.f)), 3)

    def inside(self, points):
        return np.abs(igl.winding_number(self.v, self.needs_surface().f, np.ascontiguousarray(np.asarray(points, float).reshape(-1, 3)))) > INSIDE

    def distance(self, points):
        return np.sqrt(np.maximum(igl.point_mesh_squared_distance(np.ascontiguousarray(points), self.v, self.needs_surface().f)[0], 0))

    def samples(self, spacing):
        """
        Every corner, and points no surface point is further than the spacing from. Triangles are halved until no side
        is over h/2, so a surface point is within 0.29 h of a corner of one; one corner is then kept per cell of h/3,
        whose diagonal is 0.58 h. Together 0.87 h.
        """
        corners = self.corners()
        h = max(spacing, float(np.linalg.norm(corners.max(0) - corners.min(0))) / 100)
        if h not in self._samples:
            t, found = self.tri, []
            while len(t):
                sides = np.stack([np.linalg.norm(t[:, (k + 1) % 3] - t[:, k], axis=1) for k in range(3)], 1)
                k, longest = sides.argmax(1), sides.max(1)
                t, k = t[longest > h / 2], k[longest > h / 2]
                row = np.arange(len(t))
                a, b, c = t[row, k], t[row, (k + 1) % 3], t[row, (k + 2) % 3]
                middle = (a + b) / 2
                found.append(middle)
                t = np.concatenate([np.stack([a, middle, c], 1), np.stack([middle, b, c], 1)])
                if sum(map(len, found)) > 4_000_000:  # thin as it goes, so a huge file fits in memory
                    found = [thin(np.vstack(found), h / 3)]
            self._samples[h] = np.vstack([corners, thin(np.vstack(found), h / 3)]) if found else corners
        return self._samples[h]


def thin(points, cell):
    if not len(points):
        return points
    return points[np.unique(np.floor(points / cell).astype(np.int64), axis=0, return_index=True)[1]]


def signed_gap(a, b, spacing):
    """Positive apart, 0 touching, negative how deep one is in the other."""
    deepest, nearest = 0.0, math.inf
    for one, other in ((a, b), (b, a)):
        points = one.samples(spacing)
        distance, inside = other.distance(points), other.inside(points)
        nearest = min(nearest, float(distance.min()))
        if inside.any():
            deepest = max(deepest, float(distance[inside].max()))
    # A point on the other's surface has half a winding, and rounding puts it on either side: that is touching.
    return -deepest if deepest > 1e-9 else nearest


# ---- reading a file ------------------------------------------------------------------------------

def local_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"], float).reshape(4, 4).T
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(node.get("scale", [1, 1, 1]))
    m[:3, 3] = node.get("translation", [0, 0, 0])
    return m


Z_UP = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])


def read_glb(path):
    """Every node in world space, Z up: name, parent, points, faces and world transform."""
    with open(path, "rb") as file:
        data = file.read()
    if data[:4] != b"glTF":
        raise Unreadable("it is not a GLB")
    doc, binary, at = None, b"", 12
    while at + 8 <= len(data):
        size, kind = struct.unpack_from("<II", data, at)
        chunk = data[at + 8:at + 8 + size]
        if kind == 0x4E4F534A and doc is None:
            doc = json.loads(chunk)
        elif kind == 0x004E4942 and not binary:
            binary = chunk
        at += 8 + size
    if doc is None:
        raise Unreadable("it has no JSON chunk")
    packed = COMPRESSED & set(doc.get("extensionsRequired", []))
    if packed:
        raise Unreadable(f"its geometry is compressed ({', '.join(sorted(packed))})")

    def accessor(index):
        a = doc["accessors"][index]
        if "sparse" in a or "bufferView" not in a:
            raise Unreadable("it has a sparse accessor")
        view = doc["bufferViews"][a["bufferView"]]
        if doc["buffers"][view.get("buffer", 0)].get("uri"):
            raise Unreadable("its data is in another file")
        kind, width = np.dtype(COMPONENT[a["componentType"]]), WIDTH[a["type"]]
        start, stride = view.get("byteOffset", 0) + a.get("byteOffset", 0), view.get("byteStride") or kind.itemsize * width
        rows = np.ndarray((a["count"], width), kind, binary, start, (stride, kind.itemsize)).copy()
        if a.get("normalized") and kind.kind in "iu":
            rows = np.maximum(rows / np.iinfo(kind).max, -1.0)
        return rows

    nodes, seen = [], set()

    def walk(index, world, parent):
        if index in seen:
            raise Unreadable("its nodes run in a circle")
        seen.add(index)
        node, me = doc["nodes"][index], len(nodes)
        world = world @ local_matrix(node)
        points, faces, count = [np.zeros((0, 3))], [np.zeros((0, 3), np.int64)], 0
        for shape in doc["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
            if shape.get("mode", 4) != 4 or "POSITION" not in shape["attributes"]:
                continue
            p = accessor(shape["attributes"]["POSITION"]).astype(float)
            f = accessor(shape["indices"]).reshape(-1, 3).astype(np.int64) if "indices" in shape else np.arange(len(p)).reshape(-1, 3)
            points.append(p)
            faces.append(f + count)
            count += len(p)
        place = Z_UP @ world
        points, faces = np.vstack(points) @ place[:3, :3].T + place[:3, 3], np.vstack(faces)
        if np.linalg.det(world[:3, :3]) < 0:
            faces = faces[:, ::-1]
        nodes.append({"name": node.get("name") or "", "parent": parent, "points": points, "faces": faces, "world": Z_UP @ world @ np.linalg.inv(Z_UP)})
        for child in node.get("children", []):
            walk(child, world, me)

    children = {c for n in doc.get("nodes", []) for c in n.get("children", [])}
    scenes = doc.get("scenes") or [{"nodes": [i for i in range(len(doc.get("nodes", []))) if i not in children]}]
    for root in scenes[doc.get("scene", 0)].get("nodes", []):
        walk(root, np.eye(4), None)
    return nodes


def joined(pieces):
    points, faces, count = [], [], 0
    for p, f in pieces:
        points.append(p)
        faces.append(f + count)
        count += len(p)
    return np.vstack(points), np.vstack(faces)


class Model:
    """`parts` is everything in the file; `named` maps the ids the checks use to what was found for them."""

    def __init__(self, parts, named):
        self.parts, self.named = parts, named
        if not any(len(p.f) for p in parts):
            raise Unreadable("it holds no surface")

    def pick(self, which):
        if which == "all":
            return self.parts
        return [self.one(name) for name in ([which] if isinstance(which, str) else which)]

    def one(self, name):
        if name not in self.named:
            raise ValueError(f"there is no part {name}")
        return self.named[name]


def load_glb(path, hidden):
    nodes, wanted = read_glb(path), {name.lower(): name for name in hidden["names"]}
    owner, groups, extra = [], {}, []
    for i, node in enumerate(nodes):
        key = node["name"].strip().lower()
        owner.append(i if key in wanted else owner[node["parent"]] if node["parent"] is not None else None)
        if len(node["faces"]):
            (extra if owner[i] is None else groups.setdefault(owner[i], [])).append(node)
    parts, named = [], {}
    for i, members in groups.items():
        points, faces = joined([(n["points"], n["faces"]) for n in members])
        part = Part(points, faces, hidden["weld"], wanted[nodes[i]["name"].strip().lower()], nodes[i]["world"])
        parts.append(part)
        named.setdefault(part.name, part)
    # An extra is marked, so that no name it has can pass for a wanted one.
    parts += [Part(n["points"], n["faces"], hidden["weld"], f"extra: {n['name']}", n["world"]) for n in extra]
    if len(hidden["names"]) == 1 and len(parts) == 1:
        named = {hidden["names"][0]: parts[0]}
    return Model(parts, named)


def load_bodies(bodies, hidden):
    """Bodies read from a STEP file, paired with the wanted parts by where they are."""
    parts = [Part(b["positions"], b["indices"], hidden["weld"], f"body {i + 1}", None, {k: b.get(k) for k in ("kind", "volume", "faults", "checked", "bounds")}) for i, b in enumerate(bodies)]
    ids, named = list(hidden["bodies"]), {}
    boxes = [np.ravel(p.bounds()) if len(p.f) or p.solid["bounds"] else np.full(6, 1e12) for p in parts]
    if parts:
        cost = np.array([[np.abs(np.ravel(hidden["bodies"][i]) - box).sum() for box in boxes] for i in ids])
        rows, columns = linear_sum_assignment(cost)
        named = {ids[r]: parts[c] for r, c in zip(rows, columns)}
    free = [k for k, p in enumerate(parts) if not any(p is q for q in named.values())]
    for i in ids:
        low, high = (np.array(b, float) for b in hidden["bodies"][i])
        own = [k for k in free if np.all(boxes[k][:3] >= low - 1) and np.all(boxes[k][3:] <= high + 1)] if i in named else []
        if own:
            free = [k for k in free if k not in own]
            named[i] = together([named[i], *(parts[k] for k in own)], hidden["weld"])
    return Model(parts, named)


def together(parts, weld):
    """One part out of several bodies: a sum of volumes, and a solid only where each of them is one."""
    points, faces = joined([p.source for p in parts])
    kinds, boxes = [p.solid["kind"] for p in parts], [p.bounds() for p in parts]
    sound = all(k == "solid" for k in kinds)
    solid = {"kind": "solid" if sound else "sheet", "volume": sum(p.solid["volume"] for p in parts) if sound else None, "faults": [f for p in parts for f in p.solid["faults"] or []],
             "checked": all(p.solid["checked"] is not False for p in parts), "bounds": [np.min([b[0] for b in boxes], 0), np.max([b[1] for b in boxes], 0)]}
    return Part(points, faces, weld, parts[0].name, None, solid)


def load(path, hidden):
    if not path or not os.path.isfile(path) or not os.path.getsize(path):
        raise Unreadable("there is no deliverable")
    try:
        if path.lower().endswith(".json"):
            with open(path, encoding="utf8") as file:
                doc = json.load(file)
            if doc.get("unreadable"):
                raise Unreadable(doc["unreadable"])
            return load_bodies(doc["bodies"], hidden)
        return load_glb(path, hidden)
    except (Unreadable, MemoryError):
        raise
    except Exception as e:
        raise Unreadable(f"it does not read: {type(e).__name__}: {e}") from e


# ---- the checks ----------------------------------------------------------------------------------
# Each takes (params, expect, tol, model, spacing, reference) and returns (passed, what was measured).

def check_parts(p, e, tol, m, h, ref):
    if "count" in e:
        return len(m.parts) == e["count"], len(m.parts)
    names = [q.name for q in m.parts]
    return Counter(names) == Counter(e["names"]), sorted(names)


def check_bounds(p, e, tol, m, h, ref):
    boxes = [q.bounds() for q in m.pick(p["parts"])]
    if not p.get("each"):
        boxes = [(np.min([b[0] for b in boxes], 0), np.max([b[1] for b in boxes], 0))]
    ok = all(want is None or abs(have - want) <= tol for low, high in boxes for have, want in zip([*low, *high], [*e["min"], *e["max"]]))
    return ok, [[np.round(b, 6).tolist() for b in box] for box in boxes]


def check_volume(p, e, tol, m, h, ref):
    v = m.one(p["part"]).volume()
    return abs(v - e) <= tol * abs(e), v


def check_closed(p, e, tol, m, h, ref):
    found = []
    for q in m.pick(p["parts"]):
        if q.solid:
            found.append("sound" if q.solid["kind"] == "solid" and not q.solid["faults"] and q.solid["checked"] is not False else f"{q.solid['kind']}, faults {q.solid['faults']}")
        else:
            found.append(int((q.needs_surface().edges()[2] % 2).sum()))
    return all(x in ("sound", 0) for x in found), found


def check_outward(p, e, tol, m, h, ref):
    found = []
    for q in m.pick(p["parts"]):
        _, which, uses, forward, _ = q.needs_surface().edges()
        turn = np.bincount(which, np.where(forward, 1, -1), len(uses))
        bad = int(((uses == 2) & (turn != 0)).sum())
        piece, count = q.pieces()
        for k in range(count):
            t = q.tri[piece == k]
            centre = t.mean((0, 1))
            volume = np.einsum("ij,ij->i", t[:, 0] - centre, np.cross(t[:, 1] - centre, t[:, 2] - centre)).sum() / 6
            if volume > 0:
                continue
            rest = q.f[piece != k]
            cavity = volume < 0 and len(rest) and abs(igl.winding_number(q.v, np.ascontiguousarray(rest), t[0].mean(0)[None])[0]) > INSIDE
            bad += not cavity
        found.append(bad)
    return not any(found), found


def check_clean(p, e, tol, m, h, ref):
    found = []
    for q in m.pick(p["parts"]):
        corners = np.sort(q.needs_surface().f, 1)
        found.append([int(q.collapsed.sum()), int((q.areas() <= q.weld ** 2 / 100).sum()), len(corners) - len(np.unique(corners, axis=0))])
    return not np.any(found), found


def check_shells(p, e, tol, m, h, ref):
    found = [q.needs_surface().pieces()[1] for q in m.pick(p["parts"])]
    return all(n == e for n in found), found


def check_triangles(p, e, tol, m, h, ref):
    n = sum(q.raw for q in m.pick(p["parts"]))
    return e["min"] <= n <= e["max"], n


def inside_any(m, which, points):
    return np.any([q.inside(points) for q in m.pick(which)], axis=0)


def check_probe(p, e, tol, m, h, ref):
    wrong = []
    for want, key in ((True, "solid"), (False, "empty")):
        if p.get(key):
            wrong += [[key, point] for point, got in zip(p[key], inside_any(m, p["part"], p[key])) if got != want]
    return not wrong, wrong[:6]


def check_cylinder(p, e, tol, m, h, ref):
    k = AXES[p["axis"]]
    u, v = (k + 1) % 3, (k + 2) % 3
    start, end = p.get("arc", [0, 360])
    angles = np.radians(start + (end - start) * (np.arange(24) + 0.5) / 24)
    wrong = {}
    for side, radius in (("inside", p["radius"] - tol), ("outside", p["radius"] + tol)):
        if p[side] == "any":
            continue
        points = np.zeros((len(HEIGHTS), 24, 3))
        points[:, :, k] = (p["from"] + np.array(HEIGHTS) * (p["to"] - p["from"]))[:, None]
        points[:, :, u] = p["center"][u] + radius * np.cos(angles)
        points[:, :, v] = p["center"][v] + radius * np.sin(angles)
        n = int((inside_any(m, p["part"], points.reshape(-1, 3)) != (p[side] == "solid")).sum())
        if n:
            wrong[side] = n
    return not wrong, wrong


def pose_matrix(pose):
    if "rotate" in pose:
        r = pose["rotate"]
        return trimesh.transformations.rotation_matrix(math.radians(r["degrees"]), r["axis"], r["point"])
    return trimesh.transformations.translation_matrix(pose["translate"])


def check_gap(p, e, tol, m, h, ref):
    shift = pose_matrix({"translate": p["move_b"]}) if "move_b" in p else None
    found = [signed_gap(a, b if shift is None else b.moved(shift), h) for a in m.pick(p["a"]) for b in m.pick(p["b"])]
    return all(e["min"] - tol <= g <= e["max"] + tol for g in found), found


def check_move(p, e, tol, m, h, ref):
    part, against = m.one(p["part"]), m.one(p["against"])
    found = [signed_gap(part.moved(pose_matrix(pose)), against, h) for pose in p["poses"]]
    return all(g >= tol if e == "clear" else g <= -tol for g in found), found


def check_seam(p, e, tol, m, h, ref):
    k, step = AXES[p["axis"]], p["step"]
    u, v = (k + 1) % 3, (k + 2) % 3
    (u0, v0), (u1, v1) = p["region"]
    us, vs = np.meshgrid(np.arange(u0 + step / 2, u1, step), np.arange(v0 + step / 2, v1, step))
    ends = []
    for at in (p["a"], p["b"]):
        points = np.zeros((us.size, 3))
        points[:, k], points[:, u], points[:, v] = at, us.ravel(), vs.ravel()
        ends.append(inside_any(m, p["part"], points))
    either = int((ends[0] | ends[1]).sum())
    share = int((ends[0] & ends[1]).sum()) / either if either else 0.0
    return either > 0 and share >= e - tol, share


def check_sharp_edges(p, e, tol, m, h, ref):
    total = 0.0
    for q in m.pick(p["parts"]):
        ends, which, uses, _, owner = q.needs_surface().edges()
        normals = np.cross(q.tri[:, 1] - q.tri[:, 0], q.tri[:, 2] - q.tri[:, 0])
        size = np.linalg.norm(normals, axis=1)
        normals = normals / np.maximum(size, 1e-300)[:, None]
        order = np.argsort(which, kind="stable")
        first = np.r_[0, np.cumsum(uses)[:-1]]
        two = np.flatnonzero(uses == 2)
        a, b = owner[order[first[two]]], owner[order[first[two] + 1]]
        big = (size[a] / 2 >= q.weld ** 2) & (size[b] / 2 >= q.weld ** 2)
        turn = np.degrees(np.arccos(np.clip((normals[a] * normals[b]).sum(1), -1, 1)))
        convex = ((q.tri[b].mean(1) - q.tri[a].mean(1)) * normals[a]).sum(1) < 0
        sharp = ends[two[big & convex & (turn > p["angle"])]]
        total += float(np.linalg.norm(q.v[sharp[:, 0]] - q.v[sharp[:, 1]], axis=1).sum())
    return total <= e + tol, total


def check_transform(p, e, tol, m, h, ref):
    world = m.one(p["part"]).world
    off, turn = np.abs(world[:3, 3] - e["origin"]).max(), np.abs(world[:3, :3] - np.eye(3)).max()
    return bool(off <= tol and turn <= 1e-3), {"origin": world[:3, 3].tolist(), "off_identity": float(turn)}


def check_matches(p, e, tol, m, h, ref):
    if ref is None:
        raise GraderError("this task needs --reference")
    mine, theirs, worst = m.one(p["part"]), ref.one(p["part"]), 0.0
    for one, other in ((mine, theirs), (theirs, mine)):
        points = one.samples(h)
        for low, high in p.get("ignore", []):
            points = points[~np.all((points >= low) & (points <= high), axis=1)]
        if len(points):
            worst = max(worst, float(other.distance(points).max()))
    return worst <= tol, worst


class GraderError(Exception):
    """This program was used wrongly: nothing is scored."""


CHECKS = {name[6:]: fn for name, fn in list(globals().items()) if name.startswith("check_")}


def evaluate(hidden, model, reference=None):
    rows = []
    for c in hidden["checks"]:
        row = {"id": c["id"], "type": c["type"], "weight": c["weight"], "passed": False}
        try:
            ok, row["measured"] = CHECKS[c["type"]](c["params"], c["expect"], c["tol"], model, hidden["spacing"], reference)
            row["passed"] = bool(ok)
        except GraderError:
            raise
        except Exception as e:  # README: a check that throws has failed
            row["error"] = f"{type(e).__name__}: {e}"
        rows.append(row)
    return rows


def grade(hidden, file, reference_file=None):
    # A reference that does not read is this lane's fault and never the model's, so it is not caught.
    reference = load(reference_file, hidden) if reference_file else None
    try:
        rows, problem = evaluate(hidden, load(file, hidden), reference), None
    except Unreadable as e:
        rows, problem = [{"id": c["id"], "type": c["type"], "weight": c["weight"], "passed": False} for c in hidden["checks"]], str(e)
    weight = sum(r["weight"] for r in rows)
    return {"task": hidden["id"], "score": sum(r["weight"] for r in rows if r["passed"]) / weight, "passed": sum(r["passed"] for r in rows), "total": len(rows), "problem": problem, "checks": rows}


def plain(value):
    if isinstance(value, np.generic):
        return value.item()
    if isinstance(value, np.ndarray):
        return value.tolist()
    raise TypeError(type(value).__name__)


def main():
    args = argparse.ArgumentParser(description="Grade one deliverable against its task's hidden checks.")
    args.add_argument("--task", required=True)
    args.add_argument("--file", required=True)
    args.add_argument("--reference")
    args.add_argument("--out", required=True)
    args.add_argument("--seconds", type=float, default=300)
    a = args.parse_args()
    started = time.time()

    def save(doc):
        temp = f"{a.out}.{os.getpid()}.tmp"
        with open(temp, "w", encoding="utf8") as file:
            json.dump({**doc, "seconds": round(time.time() - started, 2)}, file, default=plain, indent=1)
        os.replace(temp, a.out)

    def expired():
        save({"timeout": True, "limit": a.seconds})
        os._exit(3)  # the main thread may be deep in a native call, which nothing else ends

    clock = threading.Timer(a.seconds, expired)
    clock.daemon = True
    clock.start()
    with open(os.path.join(a.task, "hidden.json"), encoding="utf8") as file:
        hidden = json.load(file)
    if any(c["type"] == "matches" for c in hidden["checks"]) and not a.reference:
        raise GraderError("this task needs --reference")
    doc = grade(hidden, a.file, a.reference)
    clock.cancel()
    save(doc)
    print(f"{doc['task']}: {doc['passed']}/{doc['total']}{' (' + doc['problem'] + ')' if doc['problem'] else ''}")


if __name__ == "__main__":
    sys.exit(main())
