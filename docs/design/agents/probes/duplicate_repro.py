"""Repro: a duplicated part loses features its original keeps (loft-script only).

    python duplicate_repro.py http://127.0.0.1:8000

Box 60x40x30, shell 2 mm with the top open, a 4 mm hole in the inside floor.
The original builds; its duplicate reports `subshape_unresolved` on the hole.
"""

import sys
import uuid

import loft
from loft import _operations as ops
from loft_wire.features import (
    EvaluateTreeRequest,
    FaceSelector,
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


def up_face(part, z):
    call, ids = part.session.transport.call, {"part_id": part.id}
    tree = call(
        ops.GET_PARTS_PART_ID_EVALUATION_REQUEST, EvaluateTreeRequest, path_params=ids
    )
    faces = call(
        ops.POST_GEOMETRY_OVERLAY, OverlayResult, body=OverlayRequest(tree=tree)
    ).faces
    sig = next(
        f.signature
        for f in faces
        if f.signature
        and f.signature.normal.z > 0.99
        and abs(f.signature.centroid.z - z) < 1e-6
    )
    return SubshapeRef(
        kind="subshape",
        feature_id=part.features()[-1].id,
        subshape_type="face",
        selector=SelectorV1(signature=sig),
    )


def report(label, part):
    ev = part.evaluate()
    errors = [f.error.code for f in ev.result.features if f.error]
    print(f"{label:10} volume {ev.properties.volume:.3f} errors {errors}")


session = loft.register(
    sys.argv[1],
    email=f"probe-{uuid.uuid4().hex[:8]}@example.com",
    password="probe-pw-12345",
)
part = session.new_part("Tray")
sketch = part.sketch(on="XY")
sketch.rect(60, 40)
part.extrude(sketch, 30)
top = FaceSelector(kind="faces", refs=[up_face(part, 30)])
part.create_feature(
    "Shell",
    ShellFeature(
        type="shell", version=1, params=ShellParamsV1(thickness_mm=2, faces=top)
    ),
)
part.create_feature(
    "Hole",
    HoleFeature(
        type="hole",
        version=1,
        params=HoleParamsV1(
            face=up_face(part, 2),
            position=HolePoint(x=30, y=20, z=2),
            diameter_mm=4,
            depth=HoleThroughAll(),
        ),
    ),
)
report("original", part)
t = session.transport
reply = t._client.post(
    f"{t.base_url}/api/v1/parts/{part.id}/duplicate", headers=t._headers()
).json()
report("duplicate", session.part((reply.get("part") or reply)["id"]))
report(".loft copy", session.import_loft(part.loft_bytes()))
