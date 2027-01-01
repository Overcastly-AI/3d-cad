"""Tiers 1 and 2 measure only the faces that lie in the stored plane
(:class:`geometry.kernel.faces.PlanarCandidates`), and answers as if it had measured
them all."""

# pyright: reportPrivateUsage=false, reportUnknownMemberType=false
# pyright: reportMissingTypeStubs=false, reportAttributeAccessIssue=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import random
from collections.abc import Callable

import pytest
from build123d import (
    CenterOf,
    Compound,
    Face,
    GeomType,
    Location,
    Plane,
    Pos,
    Rot,
    Solid,
)
from geometry.kernel import faces
from geometry.kernel.faces import (
    PlanarCandidates,
    match_face_records_tiered,
    planar_face_signature,
    planar_faces,
    planar_signatures_match,
)
from geometry.kernel.naming import FaceName
from geometry.kernel.types import BodyShape
from loft_wire.features import PlanarFaceSignature
from OCP.BRep import BRep_Tool
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeFace
from OCP.Geom import Geom_RectangularTrimmedSurface


def _stepped() -> BodyShape:
    """A block with two pads of one height, a hole, and a cone's sloped side."""
    body = Solid.make_box(40.0, 30.0, 10.0) - Solid.make_cylinder(4.0, 30.0)
    for x in (12.0, 26.0):
        body += Pos(x, 12.0, 10.0) * Solid.make_box(8.0, 8.0, 5.0)
    body = body - Pos(20.0, 5.0, 6.0) * Solid.make_cone(3.0, 1.0, 4.0)
    assert isinstance(body, Solid | Compound)
    return body


PLACES = [
    Location(),
    Pos(1e4, -3e3, 7.0) * Rot(13.0, 47.0, 81.0),
    Rot(0.0, 180.0, 0.0),
]


def _as_before(face: Face) -> tuple[object, ...] | None:
    """The signature as build123d reads it: the centroid projected on the plane."""
    if face.geom_type != GeomType.PLANE:
        return None
    centroid = face.center(CenterOf.MASS)
    return (*face.normal_at(centroid), *centroid, face.area)


def _bits(face: Face) -> str:
    made = planar_face_signature(face)
    return repr(None if made is None else (*made[0], *made[1], made[2]))


@pytest.mark.parametrize("place", PLACES)
@pytest.mark.parametrize("mirrored", [False, True])
def test_a_signature_is_the_same_to_the_last_bit(
    place: Location, mirrored: bool
) -> None:
    body = place * _stepped()
    if mirrored:
        body = body.mirror(Plane.YZ)
    for face in body.faces():
        assert _bits(face) == repr(_as_before(face))


def test_a_trimmed_plane_is_planar_too() -> None:
    whole = Rot(20.0, 0.0, 0.0) * Face.make_rect(10.0, 6.0)
    trimmed = Geom_RectangularTrimmedSurface(
        BRep_Tool.Surface_s(whole.wrapped), -1.0, 2.0, -1.0, 1.0
    )
    face = Face(BRepBuilderAPI_MakeFace(trimmed, 1e-7).Face())
    assert planar_face_signature(face) is not None
    assert _bits(face) == repr(_as_before(face))


def _near_misses(sig: PlanarFaceSignature) -> list[PlanarFaceSignature]:
    """*sig*, and it moved to either side of each limit of the strict tier."""
    n, c = sig.normal, sig.centroid
    out = [sig]
    for step in (0.9e-6, 1.1e-6, 0.9e-4, 1.1e-4, 5.0):
        for sign in (1.0, -1.0):
            d = step * sign
            along = {"x": c.x + n.x * d, "y": c.y + n.y * d, "z": c.z + n.z * d}
            out.append(sig.model_copy(update={"centroid": c.model_copy(update=along)}))
            aside = {"x": c.x + n.y * d, "y": c.y + n.z * d, "z": c.z + n.x * d}
            out.append(sig.model_copy(update={"centroid": c.model_copy(update=aside)}))
    for tilt in (3e-5, 6e-5):
        turned = n.model_copy(update={"x": n.x + tilt * n.y, "y": n.y - tilt * n.x})
        out.append(sig.model_copy(update={"normal": turned}))
        # Turned, and in the same plane by its own normal: 0.4 mm off by the face's.
        gap = (n.x - turned.x) * c.x + (n.y - turned.y) * c.y
        along = {"x": c.x + n.x * gap, "y": c.y + n.y * gap, "z": c.z + n.z * gap}
        moved = {"normal": turned, "centroid": c.model_copy(update=along)}
        out.append(sig.model_copy(update=moved))
    back = n.model_copy(update={"x": -n.x, "y": -n.y, "z": -n.z})
    out.append(sig.model_copy(update={"normal": back}))
    out.append(sig.model_copy(update={"area_mm2": sig.area_mm2 * (1 + 2e-6)}))
    return out


@pytest.mark.parametrize("place", PLACES)
def test_it_answers_as_if_every_face_were_measured(place: Location) -> None:
    body = place * _stepped()
    names: list[str | None] = [f"f{i}" for i in range(len(body.faces()))]
    records = planar_faces(body, names)
    exact, tiers = 0, set[str]()
    for sig in [record.signature for record in records]:
        for target in _near_misses(sig):
            for name in (None, "f0", "f3", "gone"):
                wanted = target.model_copy(update={"topo_name": name})
                got = PlanarCandidates(body, names)
                strict = [
                    r for r in records if planar_signatures_match(r.signature, wanted)
                ]
                assert got.strict(wanted) == strict
                answer = match_face_records_tiered(records, wanted)
                assert got.match(wanted) == answer
                exact += answer[1] == "exact"
                tiers.add(answer[1])
    assert exact > 100
    assert tiers == {"exact", "named", "durable"}


@pytest.mark.parametrize("place", PLACES)
@pytest.mark.parametrize("seed", range(4))
def test_it_answers_as_if_every_face_were_measured_whatever_they_are_called(
    place: Location, seed: int
) -> None:
    """Pieces of split faces, faces without a name and ones that outlived theirs: the
    name can turn down every face in the stored plane, and a later tier answers."""
    body = place * _stepped()
    draw = random.Random(seed)
    piece = ["/" + digit * 32 for digit in "abc"]
    kinds: list[Callable[[], str | None]] = [
        lambda: None,
        lambda: "f0" + draw.choice(piece),
        lambda: "f1" + draw.choice(piece),
        lambda: FaceName("f2", frozenset(), former="f0"),
        lambda: "f1",
    ]
    names = [draw.choice(kinds)() for _ in body.faces()]
    records, tiers = planar_faces(body, names), set[str]()
    for sig in [record.signature for record in records]:
        for target in _near_misses(sig):
            for name in ("f0", "f1", "f0" + piece[0], "gone"):
                wanted = target.model_copy(update={"topo_name": name})
                answer = match_face_records_tiered(records, wanted)
                assert PlanarCandidates(body, names).match(wanted) == answer
                tiers.add(answer[1])
    assert tiers == {"exact", "named", "durable"}


def test_only_the_faces_in_the_stored_plane_are_measured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = _stepped()
    top = max(planar_faces(body), key=lambda r: r.signature.centroid.z)
    measured: list[Face] = []
    real = faces._measured

    def spy(face: Face, plane: faces._Plane) -> object:
        measured.append(face)
        return real(face, plane)

    monkeypatch.setattr(faces, "_measured", spy)
    assert len(planar_faces(body)) > 12
    measured.clear()
    matches, tier = PlanarCandidates(body, None).match(top.signature)
    assert (len(matches), tier) == (1, "exact")
    assert len(measured) == 2, "the two pads' tops"
    # The face's area changed, as after an edit: tier 2 answers, as cheaply.
    measured.clear()
    changed = top.signature.model_copy(update={"area_mm2": 1.0})
    matches, tier = PlanarCandidates(body, None).match(changed)
    assert (len(matches), tier) == (2, "durable")
    assert len(measured) == 2
