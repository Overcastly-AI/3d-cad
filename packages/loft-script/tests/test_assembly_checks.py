"""An assembly solved and clash-checked from a script (SCRIPT-ASSEMBLY-CALLS).

A 10 mm plate bolted to a block with two M6 socket screws and washers. The block's
threaded holes are 15 mm deep and the washer is 1.6 mm, so an M6x25 reaches 13.4 mm
in and fits, and an M6x30 reaches 18.4 mm in and runs into the bottom.
"""

from __future__ import annotations

import itertools
import math
import uuid
from collections.abc import Iterator

import loft
import pytest
from loft import _operations as ops
from loft_wire.assemblies import (
    AssemblyCreate,
    AssemblyResponse,
    CoincidentMate,
    ConcentricMate,
    EvaluateAssemblyResult,
    InstanceCreate,
    InstanceMutationResponse,
    InterferenceResult,
    Mate,
    MateAxisRef,
    MateCreate,
    MateFaceRef,
    MateMutationResponse,
    Placement,
)
from loft_wire.fastener_insert import (
    FastenerHole,
    FastenerInsert,
    FastenerInsertResponse,
)
from loft_wire.fastener_stack import FastenerStack
from loft_wire.fasteners import FastenerSpec
from loft_wire.features import (
    EvaluateTreeRequest,
    HoleBlindDepth,
    HoleFeature,
    HoleParamsV1,
    HoleThroughAll,
    SelectorV1,
    SubshapeRef,
)
from loft_wire.geometry import Vec3
from loft_wire.hole_params import HolePoint, IsoMetricThread
from loft_wire.joints import JointOrigin
from loft_wire.overlay import OverlayRequest, OverlayResult
from loft_wire.signatures import EdgeSignature, PlanarFaceSignature

from .conftest import Stack

_emails = (f"assembly-checks-{n}@example.com" for n in itertools.count())
HOLES_X = (-20.0, 20.0)


@pytest.fixture(scope="module")
def session(stack: Stack) -> Iterator[loft.Session]:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="assembly-checks-pass"
    ) as opened:
        yield opened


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


def _face(part: loft.Part, up: float, z: float) -> PlanarFaceSignature:
    return next(
        face.signature
        for face in _overlay(part).faces
        if isinstance(face.signature, PlanarFaceSignature)
        and face.signature.normal.z == up
        and abs(face.signature.centroid.z - z) < 1e-6
    )


def _rim(part: loft.Part, x: float, z: float, radius: float) -> EdgeSignature:
    return next(
        edge.signature
        for edge in _overlay(part).edges
        if edge.signature.curve == "circle"
        and abs(edge.signature.end_a.z - z) < 1e-6
        and abs(edge.signature.length_mm - 2 * math.pi * radius) < 1e-6
        and abs(edge.signature.midpoint.x - x) < radius + 1
    )


def _drilled(
    session: loft.Session,
    name: str,
    height: float,
    diameter: float,
    depth: HoleThroughAll | HoleBlindDepth,
    thread: IsoMetricThread | None = None,
) -> loft.Part:
    part = session.new_part(name)
    sketch = part.sketch(on="XY")
    sketch.rect(60, 40, center=True)
    part.extrude(sketch, height)
    first, second = (HolePoint(x=x, y=0, z=height) for x in HOLES_X)
    top = SubshapeRef(
        kind="subshape",
        feature_id=part.features()[-1].id,
        subshape_type="face",
        selector=SelectorV1(signature=_face(part, 1, height)),
    )
    part.create_feature(
        "Holes",
        HoleFeature(
            type="hole",
            version=1,
            params=HoleParamsV1(
                face=top,
                position=first,
                extra_positions=[second],
                diameter_mm=diameter,
                depth=depth,
                thread=thread,
            ),
        ),
    )
    return part


def _bolted(session: loft.Session, length_mm: float) -> loft.Assembly:
    plate = _drilled(session, f"Plate {length_mm:g}", 10, 6.6, HoleThroughAll())
    block = _drilled(
        session,
        f"Block {length_mm:g}",
        20,
        5.0,
        HoleBlindDepth(kind="blind", depth_mm=15),
        IsoMetricThread(standard="iso_metric", nominal_diameter_mm=6, pitch_mm=1),
    )
    call = session.transport.call
    made = call(
        ops.POST_ASSEMBLIES,
        AssemblyResponse,
        body=AssemblyCreate(name=f"Bolted joint M6x{length_mm:g}"),
    )
    path, version = {"assembly_id": made.id}, made.doc_version

    def place(part: loft.Part, name: str, z: float, grounded: bool) -> uuid.UUID:
        nonlocal version
        added = call(
            ops.POST_ASSEMBLIES_ASSEMBLY_ID_INSTANCES,
            InstanceMutationResponse,
            path_params=path,
            body=InstanceCreate(
                expected_version=version,
                ref_document_id=part.id,
                ref_document_kind="part",
                name=name,
                placement=Placement(position=Vec3(x=0, y=0, z=z)),
                grounded=grounded,
            ),
        )
        version = added.doc_version
        return added.instance.id

    def mate(joint: Mate) -> None:
        nonlocal version
        version = call(
            ops.POST_ASSEMBLIES_ASSEMBLY_ID_MATES,
            MateMutationResponse,
            path_params=path,
            body=MateCreate(expected_version=version, mate=joint),
        ).doc_version

    below = place(block, "Block", 0, True)
    above = place(plate, "Plate", 35, False)
    mate(
        CoincidentMate(
            a=MateFaceRef(instance_id=below, signature=_face(block, 1, 20)),
            b=MateFaceRef(instance_id=above, signature=_face(plate, -1, 0)),
        )
    )
    for x in HOLES_X:
        mate(
            ConcentricMate(
                a=MateAxisRef(instance_id=below, signature=_rim(block, x, 20, 2.5)),
                b=MateAxisRef(instance_id=above, signature=_rim(plate, x, 0, 3.3)),
            )
        )
    call(
        ops.POST_ASSEMBLIES_ASSEMBLY_ID_FASTENERS,
        FastenerInsertResponse,
        path_params=path,
        body=FastenerInsert(
            expected_version=version,
            fastener=FastenerSpec(
                kind="socket_head_cap_screw", size="m6", length_mm=length_mm
            ),
            stack=FastenerStack(head_washer=True),
            holes=[
                FastenerHole(
                    origin=JointOrigin(
                        instance_id=above,
                        kind="circle_centre",
                        signature=_rim(plate, x, 10, 3.3),
                    )
                )
                for x in HOLES_X
            ],
        ),
    )
    return session.assembly(made.id)


@pytest.mark.parametrize(("length_mm", "clashes"), [(25, 0), (30, 2)])
def test_a_bolted_joint_is_solved_and_checked_for_clashes(
    session: loft.Session, length_mm: float, clashes: int
) -> None:
    request = _bolted(session, length_mm).evaluation_request()
    call = session.transport.call
    solved = call(
        ops.POST_GEOMETRY_ASSEMBLY_EVALUATE, EvaluateAssemblyResult, body=request
    )
    assert solved.mate_errors == []
    assert [instance.error for instance in solved.instances] == [None] * 6
    plate = solved.instances[1]
    assert plate.placement.position.z == pytest.approx(20, abs=1e-6)

    checked = call(
        ops.POST_GEOMETRY_ASSEMBLY_INTERFERENCE, InterferenceResult, body=request
    )
    assert len(checked.clashes) == clashes
    names = {instance.instance_id: instance.name for instance in request.instances}
    for clash in checked.clashes:
        pair = {names[clash.instance_a], names[clash.instance_b]}
        assert "Block" in pair
        assert any(name and name.startswith("ISO 4762 M6 x 30") for name in pair)
