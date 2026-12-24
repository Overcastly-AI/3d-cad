"""What a view no longer draws, traced back to the body (SEAM-EDGES).

A view loses the lines down its seams and nothing else. The trace reads the
body, not the hidden-line code: every point of a line that went missing must
lie on a seam, and never on a real edge or an outline unless that is still
drawn there. ``test_goldens_{a,b}.py`` runs it over every golden.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import math
from typing import Any

import numpy as np
from build123d import Edge, Face
from geometry.drawings.project import (
    ProjectedEdge,
    ViewDirection,
    ViewProjection,
    project_view,
    view_frame_axes,
)
from geometry.kernel.seams import seam_flags, with_seams_unlined
from geometry.kernel.types import BodyShape
from OCP.BRepAdaptor import (
    BRepAdaptor_Curve,  # pyright: ignore[reportAttributeAccessIssue]
)

VIEWS: tuple[ViewDirection, ...] = ("front", "top", "right", "iso")

#: Two curves drawn this close (mm) are one line on the sheet.
_SAME_MM = 2e-3
#: A face standing this square to the page (cosine) is at its outline.
_OUTLINE = 1e-3
#: How far (mm, and in neighbouring samples) a line must run along an edge or an
#: outline to be it: a seam CROSSES both, and leaves slivers of a few microns.
_RUN_MM = 0.02
_RUN = 3

_Array = Any


def views_lose_only_seam_lines(body: BodyShape) -> tuple[int, list[str]]:
    """How many lines *body*'s views lost with their seams, and what is wrong."""
    if with_seams_unlined(body) is body.wrapped:
        return 0, []  # the views are computed from the very same shape
    lost, faults = 0, []
    for view in VIEWS:
        before = project_view(body, view, keep_seam=lambda _: True)
        after = project_view(body, view)
        lost += len(_missing(before, after))
        faults += seam_line_faults(body, before, after)
    return lost, faults


def _missing(before: ViewProjection, after: ViewProjection) -> list[ProjectedEdge]:
    kept = {line.sort_key() for line in after.edges}
    return [line for line in before.edges if line.sort_key() not in kept]


def seam_line_faults(
    body: BodyShape, before: ViewProjection, after: ViewProjection
) -> list[str]:
    """Every way *after* differs from *before* by more than lines down a seam."""
    view = before.view
    had = {line.sort_key() for line in before.edges}
    faults = [
        f"{view}: a new {line.primitive} at {line.midpoint}"
        for line in after.edges
        if line.sort_key() not in had
    ]
    missing = _missing(before, after)
    if not missing:
        return faults
    normal, x_dir, y_dir = (np.array(axis) for axis in view_frame_axes(view))
    edges = body.edges()
    flags = seam_flags(body)
    solid = [_curve(edge) for edge in edges]
    flat = [np.c_[points @ x_dir, points @ y_dir] for points in solid]
    drawn = [_ink(line) for line in after.edges]
    for line in missing:
        ink = _ink(line)[1:-1]
        still = np.zeros(len(ink), dtype=bool)
        for other in drawn:
            still |= _near(ink, other)[0] < _SAME_MM
        on_seam = np.zeros(len(ink), dtype=bool)
        where = f"{view}: the {line.primitive} at {line.midpoint}"
        for index, seam in enumerate(flags):
            off, at = _near(ink, flat[index])
            here = off < _SAME_MM
            if not here.any():
                continue
            if not seam:
                if _runs(ink, here & ~still):
                    faults.append(f"{where} was real edge {index}")
                continue
            on_seam |= here
            [face] = [
                f
                for f in body.faces()
                if any(edges[index].wrapped.IsSame(e.wrapped) for e in f.edges())
            ]
            turned = np.array(
                [
                    ok and _facing(face, solid[index][k], normal) < _OUTLINE
                    for ok, k in zip(here, at, strict=True)
                ]
            )
            if _runs(ink, turned & ~still):
                faults.append(f"{where} was the outline along seam {index}")
        if not on_seam.all():
            faults.append(f"{where} lies on no seam")
    return faults


def _facing(face: Face, point: _Array, normal: _Array) -> float:
    """How squarely *face* looks at the viewer at *point*; 0 at its outline."""
    return abs(float(np.dot(normal, tuple(face.normal_at(tuple(point))))))


def _runs(ink: _Array, flags: _Array) -> bool:
    """Whether *flags* hold over one stretch of *ink* long enough to be seen."""
    first = None
    for at, held in enumerate([*flags, False]):
        if held and first is None:
            first = at
        elif not held and first is not None:
            stretch = ink[first:at]
            length = np.linalg.norm(np.diff(stretch, axis=0), axis=1).sum()
            if len(stretch) >= _RUN and length > _RUN_MM:
                return True
            first = None
    return False


def _curve(edge: Edge, count: int = 401) -> _Array:
    curve = BRepAdaptor_Curve(edge.wrapped)
    first, last = curve.FirstParameter(), curve.LastParameter()
    at = (curve.Value(first + (last - first) * i / (count - 1)) for i in range(count))
    return np.array([(p.X(), p.Y(), p.Z()) for p in at])


def _near(points: _Array, polyline: _Array) -> tuple[_Array, _Array]:
    """Each point's distance to *polyline*, and the vertex nearest its foot."""
    low, high = polyline.min(0) - _SAME_MM, polyline.max(0) + _SAME_MM
    if (points.max(0) < low).any() or (points.min(0) > high).any():
        return np.full(len(points), np.inf), np.zeros(len(points), dtype=int)
    start, along = polyline[:-1], np.diff(polyline, axis=0)
    square = (along**2).sum(1)
    share = ((points[:, None] - start) * along).sum(2) / np.where(square, square, 1)
    share = np.clip(share, 0, 1)
    off = np.linalg.norm(points[:, None] - start - share[..., None] * along, axis=2)
    best = off.argmin(1)
    rows = np.arange(len(points))
    return off[rows, best], best + np.rint(share[rows, best]).astype(int)


def _ink(line: ProjectedEdge) -> _Array:
    """Points along *line* as it is drawn."""
    if line.points:
        return np.array([(p.x, p.y) for p in line.points])
    ends = [(p.x, p.y) for p in (line.start, line.midpoint, line.end)]
    start, middle, end = (np.array(p) for p in ends)
    if line.center is None or line.radius is None:
        return start + (end - start) * np.linspace(0, 1, 33)[:, None]
    centre = np.array((line.center.x, line.center.y))
    if line.primitive == "circle":
        angles = np.linspace(0, 2 * math.pi, 361)
    else:
        first, half, last = (
            math.atan2(p[1] - centre[1], p[0] - centre[0]) for p in (start, middle, end)
        )
        turn = (last - first) % (2 * math.pi)
        if (half - first) % (2 * math.pi) > turn:
            turn -= 2 * math.pi
        angles = np.linspace(first, first + turn, 181)
    return centre + line.radius * np.c_[np.cos(angles), np.sin(angles)]
