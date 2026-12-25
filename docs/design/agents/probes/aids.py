"""Prototypes of three aids, outside the app, used to measure whether they help.

describe(part)        one short line per feature and per named face
find(part, "...")     a face by intent ("end of Base"), from its history name
check(before, after)  what changed, and what looks wrong though all is "ok"
"""

import math
import re
from collections import Counter

from loft import _operations as ops
from loft_wire.features import EvaluateTreeRequest
from loft_wire.overlay import OverlayRequest, OverlayResult

UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def raw_tree(part):
    return part.session.transport.call(
        ops.GET_PARTS_PART_ID_EVALUATION_REQUEST,
        EvaluateTreeRequest,
        path_params={"part_id": part.id},
    )


def raw_overlay(part):
    return part.session.transport.call(
        ops.POST_GEOMETRY_OVERLAY,
        OverlayResult,
        body=OverlayRequest(tree=raw_tree(part)),
    )


def g(x):
    return f"{x + 0.0:.4g}" if abs(x) > 1e-9 else "0"


def label(face, names):
    """'<id>:side:e4' reads 'Upright side e4'; a split face's digest is dropped."""
    sig = face.signature or face.cylinder
    if sig is None or not sig.topo_name:
        return None
    text = UUID.sub(lambda m: names.get(m.group(0), "?"), sig.topo_name)
    text = re.sub(r"/[0-9a-f]{32}", " piece", text)
    return text.replace(":", " ")


def faces(part):
    names = {str(f.id): f.name for f in part.features()}
    return [(label(f, names), f) for f in raw_overlay(part).faces]


def describe(part):
    ev = part.evaluate()
    p = ev.properties
    lo, hi = p.bounding_box.min, p.bounding_box.max
    size = " x ".join(g(getattr(hi, a) - getattr(lo, a)) for a in "xyz")
    out = [
        f"{part.name}: {size} mm, {p.volume:.1f} mm3, mass {p.mass_g or 'no material'}"
    ]
    state = {r.feature_id: r for r in ev.result.features}
    for f in part.features():
        d = f.feature.params.model_dump(exclude_defaults=True, mode="json")
        d = {k: v for k, v in d.items() if isinstance(v, (int, float, str))}
        r = state[f.id]
        note = (r.error or r.warning).code if (r.error or r.warning) else ""
        out.append(f"{f.name} [{f.feature.type}] {d} {r.status} {note}".rstrip())
    for name, f in faces(part):
        if f.cylinder:
            c, o = f.cylinder, f.cylinder.axis_origin
            what = f"{'bore' if c.concave else 'round'} dia {g(2 * c.radius_mm)}"
            out.append(f"{name}: {what} axis at ({g(o.x)}, {g(o.y)}, {g(o.z)})")
        elif f.signature:
            n, c = f.signature.normal, f.signature.centroid
            axis = max("xyz", key=lambda a: abs(getattr(n, a)))
            if abs(getattr(n, axis)) > 0.9999:
                way = ("+" if getattr(n, axis) > 0 else "-") + axis.upper()
                out.append(f"{name}: faces {way} at {axis}={g(getattr(c, axis))}")
            else:
                out.append(f"{name}: slanted")
    return "\n".join(out)


def find(part, words):
    want = words.lower().replace("the ", "").split(" of ")
    hits = [
        (n, f)
        for n, f in faces(part)
        if n and all(w.lower() in n.lower().split(" piece")[0] for w in want)
    ]
    return hits


def snapshot(part):
    ev = part.evaluate()
    warn = [
        f"{r.status}: {(r.error or r.warning).code}"
        for r in ev.result.features
        if r.error or r.warning
    ]
    return ev.properties, [f for _, f in faces(part)], warn


def walls(fs):
    """Thinnest metal between parallel bores, and from a bore to an outside plane."""
    out = []
    bores = [f.cylinder for f in fs if f.cylinder and f.cylinder.concave]
    seen = []
    for c in bores:
        d, o = c.axis_dir, c.axis_origin
        for c2 in seen:
            d2, o2 = c2.axis_dir, c2.axis_origin
            if abs(d.x * d2.x + d.y * d2.y + d.z * d2.z) < 0.9999:
                continue
            v = (o2.x - o.x, o2.y - o.y, o2.z - o.z)
            t = v[0] * d.x + v[1] * d.y + v[2] * d.z
            gap = math.dist(v, (t * d.x, t * d.y, t * d.z))
            if gap > 1e-6:
                out.append((gap - c.radius_mm - c2.radius_mm, "bore to bore"))
        seen.append(c)
        for f in fs:
            s = f.signature
            if s and abs(s.normal.x * d.x + s.normal.y * d.y + s.normal.z * d.z) < 1e-6:
                w = sum(
                    getattr(s.normal, a) * (getattr(s.centroid, a) - getattr(o, a))
                    for a in "xyz"
                )
                if w > 0:
                    out.append((w - c.radius_mm, "bore to face"))
                elif w > -c.radius_mm:
                    out.append((w - c.radius_mm, "bore cuts through a face"))
    return min(out, default=(math.inf, ""))


def check(before, after, min_wall=1.0):
    (p0, f0, _), (p1, f1, w1) = before, after

    def kinds(fs):
        return Counter(
            f"{'bore' if f.cylinder.concave else 'round'} "
            f"dia {2 * f.cylinder.radius_mm:.4g}"
            if f.cylinder
            else "flat"
            if f.planar
            else "curved"
            for f in fs
        )

    k0, k1 = kinds(f0), kinds(f1)
    out = [
        f"volume {p0.volume:.1f} -> {p1.volume:.1f} "
        f"({(p1.volume / p0.volume - 1) * 100:+.1f}%)"
    ]
    out += [f"gone: {n} x {k}" for k, n in (k0 - k1).items()]
    out += [f"new: {n} x {k}" for k, n in (k1 - k0).items()]
    out += [f"SAYS {w}" for w in w1]
    wall, where = walls(f1)
    if wall < min_wall:
        out.append(f"THIN: {wall:.2f} mm, {where}")
    return out
