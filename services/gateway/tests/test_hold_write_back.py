"""gateway.in_context: where held components stand now reaches documents, in one
write for the assembly, from committed evaluations only."""

import uuid

import pytest
from gateway.in_context import held_places, structure_of
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    EvaluatedInstance,
    MateFaceRef,
    Placement,
)
from loft_wire.component_hold import ComponentHold, HoldStatus
from loft_wire.geometry import Vec3
from loft_wire.signatures import PlanarFaceSignature

ASSEMBLY = uuid.UUID(int=1)
BRACKET = uuid.UUID(int=2)
PLATE = uuid.UUID(int=3)


def _at(x: float) -> Placement:
    return Placement(position=Vec3(x=x, y=0.0, z=0.0))


def _request(
    place: float = 8.0, stands: float = 108.0, bracket: float = 100.0, gap: float = 0.0
) -> EvaluateAssemblyRequest:
    face = MateFaceRef(
        instance_id=BRACKET,
        signature=PlanarFaceSignature(
            surface="plane",
            normal=Vec3(x=1.0, y=0.0, z=0.0),
            centroid=Vec3(x=8.0, y=0.0, z=0.0),
            area_mm2=10.0,
        ),
    )
    hold = ComponentHold(
        face=face, host_part_id=uuid.UUID(int=4), place=_at(place), gap_mm=gap
    )
    return EvaluateAssemblyRequest(
        assembly_id=ASSEMBLY,
        version=4,
        instances=[
            EvaluatedInstance(
                instance_id=BRACKET,
                part_key="bracket@tip",
                features=[],
                grounded=True,
                placement=_at(bracket),
            ),
            EvaluatedInstance(
                instance_id=PLATE,
                part_key="plate@tip",
                features=[],
                placement=_at(stands),
                hold=hold,
            ),
        ],
    )


def _result(
    place: float, stands: float, *, changed: bool, lost: bool = False
) -> EvaluateAssemblyResult:
    status = HoldStatus(
        instance_id=PLATE,
        host_instance_id=BRACKET,
        state="error" if lost else "ok",
        reason="face_missing" if lost else None,
        message="The face is gone." if lost else None,
        place=_at(place),
        placement=_at(stands),
        changed=changed,
    )
    return EvaluateAssemblyResult(
        assembly_id=ASSEMBLY,
        version=4,
        instances=[],
        status="well_constrained",
        holds=[status],
    )


def test_a_place_that_moved_with_its_face_is_written() -> None:
    write = held_places(_request(), _result(12.0, 112.0, changed=True))
    assert write is not None
    (item,) = write.items
    assert item.hold.place == _at(12.0)
    assert item.placement == _at(112.0)
    sent = _request().instances[1].hold
    assert sent is not None
    assert item.hold.face == sent.face


def test_so_is_one_whose_host_moved_as_a_whole() -> None:
    write = held_places(_request(bracket=50.0), _result(8.0, 58.0, changed=False))
    assert write is not None
    assert write.items[0].placement == _at(58.0)


@pytest.mark.parametrize("lost", [False, True])
def test_nothing_is_written_where_it_stood(lost: bool) -> None:
    result = _result(8.0, 108.0, changed=False, lost=lost)
    assert held_places(_request(), result) is None


def test_one_whose_face_is_lost_still_goes_with_its_host() -> None:
    result = _result(8.0, 58.0, changed=False, lost=True)
    write = held_places(_request(bracket=50.0), result)
    assert write is not None
    assert write.items[0].hold.place == _at(8.0)
    assert write.items[0].placement == _at(58.0)


def test_an_older_place_is_still_the_stored_assembly() -> None:
    stored = _request(place=12.0, stands=112.0)
    assert structure_of(_request()) == structure_of(stored)
    assert structure_of(_request(gap=1.0)) != structure_of(stored)
    assert structure_of(_request(bracket=99.0)) != structure_of(stored)
