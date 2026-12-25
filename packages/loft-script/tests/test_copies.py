"""A copy of a part is the same part (DUPLICATE-NESTED-UUIDS), real kernel.

Duplicate and a ``.loft`` import give every feature a new id. The names the
part's picks are stored by hold those ids: in front, nested inside, and inside
digests that nobody can read back. A copy that carries any of them over wrongly
builds another shape, at once or at its next edit.
"""

from __future__ import annotations

import itertools
import uuid
from collections.abc import Callable, Iterator

import loft
import pytest
from loft import _operations as ops
from loft_wire.edge_selectors import (
    BetweenEdgesSelector,
    EdgeRuleSide,
    PickedEdgesSelector,
)
from loft_wire.features import (
    EvaluateTreeRequest,
    FaceSelector,
    FeatureRef,
    FilletFeature,
    FilletParamsV1,
    HoleFeature,
    HoleParamsV1,
    HoleThroughAll,
    SelectorV1,
    ShellFeature,
    ShellParamsV1,
    SubshapeRef,
)
from loft_wire.hole_params import HolePoint
from loft_wire.overlay import OverlayRequest, OverlayResult
from loft_wire.parts import PartResponse
from loft_wire.signatures import (
    EdgeSelectorV1,
    EdgeSubshapeRef,
    PlanarFaceSignature,
)

from .conftest import Stack

_emails = (f"copies-{n}@example.com" for n in itertools.count())
RIBS_X = (15.0, 25.0, 35.0, 45.0)

Copier = Callable[[loft.Part], loft.Part]


@pytest.fixture(scope="module")
def session(stack: Stack) -> Iterator[loft.Session]:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="copies-passphrase"
    ) as opened:
        yield opened


def _duplicate(part: loft.Part) -> loft.Part:
    made = part.session.transport.call(
        ops.POST_PARTS_PART_ID_DUPLICATE,
        PartResponse,
        path_params={"part_id": part.id},
    )
    return part.session.part(made.id)


def _loft_copy(part: loft.Part) -> loft.Part:
    return part.session.import_loft(part.loft_bytes())


def _then(first: Copier, second: Copier) -> Copier:
    def both(part: loft.Part) -> loft.Part:
        return second(first(part))

    return both


COPIES = pytest.mark.parametrize(
    "copy",
    [
        pytest.param(_duplicate, id="duplicate"),
        pytest.param(_loft_copy, id="loft"),
        pytest.param(_then(_duplicate, _duplicate), id="duplicate-twice"),
        pytest.param(_then(_duplicate, _loft_copy), id="loft-of-duplicate"),
        pytest.param(_then(_loft_copy, _duplicate), id="duplicate-of-loft"),
    ],
)


def _overlay(part: loft.Part) -> OverlayResult:
    call = part.session.transport.call
    tree = call(
        ops.GET_PARTS_PART_ID_EVALUATION_REQUEST,
        EvaluateTreeRequest,
        path_params={"part_id": part.id},
    )
    return call(
        ops.POST_GEOMETRY_OVERLAY, OverlayResult, body=OverlayRequest(tree=tree)
    )


def _up_face(part: loft.Part, z: float) -> SubshapeRef:
    """The largest face that faces up at height *z*, as the browser picks it."""
    signatures = [
        face.signature
        for face in _overlay(part).faces
        if isinstance(face.signature, PlanarFaceSignature)
        and face.signature.normal.z > 0.99
        and abs(face.signature.centroid.z - z) < 1e-6
    ]
    return SubshapeRef(
        kind="subshape",
        feature_id=part.features()[-1].id,
        subshape_type="face",
        selector=SelectorV1(signature=max(signatures, key=lambda s: s.area_mm2)),
    )


def _tray(session: loft.Session) -> loft.Part:
    """60 x 40 x 30, open at the top, walls 2 mm."""
    part = session.new_part(f"Tray {uuid.uuid4().hex[:6]}")
    sketch = part.sketch(on="XY")
    sketch.rect(60, 40)
    part.extrude(sketch, 30)
    top = FaceSelector(kind="faces", refs=[_up_face(part, 30)])
    part.create_feature(
        "Shell",
        ShellFeature(
            type="shell", version=1, params=ShellParamsV1(thickness_mm=2, faces=top)
        ),
    )
    return part


def _ribbed(session: loft.Session) -> loft.Part:
    """The tray with four ribs across it, which split its floor in five."""
    part = _tray(session)
    sketch = part.sketch(on="XY", name="Rib sketch")
    for x in RIBS_X:
        sketch.rect(1.2, 40, at=(x, 0), dimension=False, ground=False)
    part.extrude(sketch, 12, name="Ribs")
    return part


def _fillet(part: loft.Part, edges: BetweenEdgesSelector | PickedEdgesSelector) -> None:
    part.create_feature(
        "Rib roots",
        FilletFeature(
            type="fillet",
            version=1,
            params=FilletParamsV1(radius_mm=0.5, edges=edges),
        ),
    )


def _by_rule(part: loft.Part) -> None:
    ribs = next(f.id for f in part.features() if f.name == "Ribs")
    floor = EdgeRuleSide(faces=[_up_face(part, 2)])
    side = EdgeRuleSide(features=[FeatureRef(kind="feature", feature_id=ribs)])
    _fillet(
        part,
        BetweenEdgesSelector(kind="between", a=side, b=floor, convexity="concave"),
    )


def _by_hand(part: loft.Part) -> None:
    picked = [
        edge.signature
        for edge in _overlay(part).edges
        if abs(edge.signature.midpoint.z - 2) < 1e-6
        and abs(edge.signature.end_a.x - edge.signature.end_b.x) < 1e-6
        and any(
            abs(abs(edge.signature.midpoint.x - x - 0.6) - 0.6) < 1e-6 for x in RIBS_X
        )
    ]
    assert len(picked) == 8
    _fillet(
        part,
        PickedEdgesSelector(
            kind="edges",
            refs=[
                EdgeSubshapeRef(
                    kind="subshape",
                    feature_id=part.features()[-1].id,
                    subshape_type="edge",
                    selector=EdgeSelectorV1(signature=signature),
                )
                for signature in picked
            ],
        ),
    )


def _hole(part: loft.Part, x: float) -> None:
    part.create_feature(
        "Hole",
        HoleFeature(
            type="hole",
            version=1,
            params=HoleParamsV1(
                face=_up_face(part, 2),
                position=HolePoint(x=x, y=20, z=2),
                diameter_mm=4,
                depth=HoleThroughAll(),
            ),
        ),
    )


def _rounds(part: loft.Part) -> int:
    return sum(
        1
        for face in _overlay(part).faces
        if face.cylinder is not None and abs(face.cylinder.radius_mm - 0.5) < 1e-6
    )


def _built(part: loft.Part) -> tuple[float, list[str]]:
    evaluation = part.evaluate()
    assert evaluation.properties is not None
    said = [
        note.code
        for feature in evaluation.result.features
        for note in (feature.error, feature.warning)
        if note is not None
    ]
    return evaluation.properties.volume, said


def _thicken(part: loft.Part) -> None:
    shell = next(f for f in part.features() if f.name == "Shell")
    assert isinstance(shell.feature, ShellFeature)
    params = shell.feature.params.model_copy(update={"thickness_mm": 3.0})
    part.update_feature(
        shell.id, feature=shell.feature.model_copy(update={"params": params})
    )


@COPIES
def test_a_copy_has_the_hole_in_its_inside_floor(
    session: loft.Session, copy: Copier
) -> None:
    part = _tray(session)
    _hole(part, 30)
    volume, said = _built(part)
    assert (round(volume, 3), said) == (15526.867, [])
    assert _built(copy(part)) == (volume, [])


@pytest.mark.parametrize(
    ("copy", "fillet"),
    [
        pytest.param(_duplicate, _by_rule, id="duplicate-rule"),
        pytest.param(_duplicate, _by_hand, id="duplicate-picked"),
        pytest.param(_loft_copy, _by_rule, id="loft-rule"),
        pytest.param(_loft_copy, _by_hand, id="loft-picked"),
        pytest.param(_then(_duplicate, _duplicate), _by_hand, id="duplicate-twice"),
    ],
)
def test_a_copy_keeps_its_eight_rib_root_rounds_when_the_wall_thickens(
    session: loft.Session, copy: Copier, fillet: Callable[[loft.Part], None]
) -> None:
    part = _ribbed(session)
    fillet(part)
    assert _rounds(part) == 8
    twin = copy(part)
    before = _built(part)
    assert before[1] == []
    assert _built(twin) == before
    _thicken(part)
    _thicken(twin)
    edited = _built(part)
    assert edited[1] == []
    assert _built(twin) == edited
    assert _rounds(part) == _rounds(twin) == 8


@COPIES
def test_a_copy_made_after_the_edit_is_the_same_part(
    session: loft.Session, copy: Copier
) -> None:
    """The picks no longer lie where they were picked: only their names find
    them, so a name the copy could not carry over would lose them at once."""
    part = _ribbed(session)
    _by_rule(part)
    _hole(part, 40)
    _thicken(part)
    built = _built(part)
    assert built[1] == []
    assert _built(copy(part)) == built


def test_a_loft_copy_of_a_version_keeps_the_picks(session: loft.Session) -> None:
    part = _ribbed(session)
    _by_rule(part)
    part.save_version("Thin")
    thin = _built(part)
    _thicken(part)
    thick = _built(part)
    twin = _loft_copy(part)
    assert _built(twin) == thick
    twin.restore_version(1)
    assert _built(twin) == thin
    _thicken(twin)
    assert _built(twin) == thick
    assert _rounds(twin) == 8
