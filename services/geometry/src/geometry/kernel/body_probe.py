"""Questions a rib asks of the body along a line: where is it metal?

A straight or curved probe is crossed with the body's faces and each stretch
between two crossings is told in or out by its middle, so the answer is exact
wherever the crossings are. See :mod:`geometry.kernel.rib`.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from collections.abc import Sequence
from itertools import pairwise

from build123d import Edge, Face, Vector, Vertex
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.gp import gp_Lin
from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector
from OCP.TopAbs import TopAbs_IN

from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape

#: Points along one column of :meth:`BodyProbe.lands`, about this far apart (mm).
_STEP = 0.5
_MOST_POINTS = 400


class BodyProbe:
    """The body, ready to be asked."""

    def __init__(self, body: BodyShape) -> None:
        self._body = body
        self._faces = IntCurvesFace_ShapeIntersector()
        self._faces.Load(body.wrapped, KERNEL_LINEAR_TOL_MM)
        self._solids = [BRepClass3d_SolidClassifier(s.wrapped) for s in body.solids()]

    def inside(self, point: Vector) -> bool:
        """Whether *point* is strictly within the metal."""
        for classifier in self._solids:
            classifier.Perform(point.to_pnt(), KERNEL_LINEAR_TOL_MM)
            if classifier.State() == TopAbs_IN:
                return True
        return False

    def touches(self, point: Vector) -> bool:
        """Whether *point* is in the metal or on its surface."""
        return self.inside(point) or self.on_surface(point)

    def on_surface(self, point: Vector) -> bool:
        vertex = Vertex(*point)
        return any(
            face.distance_to(vertex) <= KERNEL_LINEAR_TOL_MM
            for face in self._body.faces()
        )

    def spans(self, edge: Edge) -> list[tuple[float, float, bool]]:
        """*edge* cut up where it crosses the body: (from, to, in the metal),
        by length along it."""
        curve = BRepAdaptor_Curve(edge.wrapped)
        first, last = curve.FirstParameter(), curve.LastParameter()
        self._faces.Perform(curve, first, last)
        rate = edge.length / (last - first)  # lines and arcs: even in length
        cuts = [
            (self._faces.WParameter(i + 1) - first) * rate
            for i in range(self._faces.NbPnt())
        ]
        backward = (edge.position_at(0) - Vector(curve.Value(first))).length > (
            edge.position_at(1) - Vector(curve.Value(first))
        ).length
        if backward:
            cuts = [edge.length - c for c in cuts]
        marks = [0.0, *sorted(c for c in cuts if 0 < c < edge.length), edge.length]
        out: list[tuple[float, float, bool]] = []
        for a, b in pairwise(marks):
            if b - a <= 1e-9:
                continue
            metal = self.inside(edge.position_at((a + b) / 2 / edge.length))
            if out and out[-1][2] == metal:
                out[-1] = (out[-1][0], b, metal)
            else:
                out.append((a, b, metal))
        return out

    def ahead(self, point: Vector, way: Vector) -> bool:
        """Whether a ray from *point* meets the body."""
        line = gp_Lin(point.to_pnt(), way.to_dir())
        self._faces.Perform(line, 0.0, 1e6)
        return self._faces.NbPnt() > 0

    def lands(
        self, columns: Sequence[Sequence[Edge]], tops: Sequence[Face], way: Vector
    ) -> list[bool]:
        """For each column of curves lying on a rib's top: whether anything at
        all is under the part of it on *tops*, looking along *way*."""
        out: list[bool] = []
        for column in columns:
            found = False
            for edge in column:
                count = min(_MOST_POINTS, max(16, int(edge.length / _STEP)))
                for k in range(count):
                    at = edge.position_at((k + 0.5) / count)
                    vertex = Vertex(*at)
                    if any(
                        top.distance_to(vertex) <= KERNEL_LINEAR_TOL_MM for top in tops
                    ) and self.ahead(at + way * 1e-3, way):
                        found = True
                        break
                if found:
                    break
            out.append(found)
        return out
