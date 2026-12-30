"""Every body of a copy is the original's body (DUPLICATE-REGION-BODIES).

A body's material, name and colors are stored by the body's id, which geometry
makes from the id of the feature behind it. One part per feature type that makes
bodies, each part with several, each body with its own material, name, color and
one colored face. A type added to the product without a case here fails
:func:`test_every_type_that_makes_bodies_has_a_case`.
"""

from __future__ import annotations

import itertools
import uuid
from collections.abc import Callable, Iterator
from typing import Any

import loft
import pytest
from loft import _operations as ops
from loft_wire.appearance_resolve import ResolveAppearancesRequest, ResolvedAppearances
from loft_wire.appearances import BodyAppearance
from loft_wire.body_names import BodyName
from loft_wire.body_types import BASE_BODY_AFFECTING_FEATURE_TYPES
from loft_wire.face_appearances import FaceAppearance
from loft_wire.features import (
    AuthoredFeature,
    EvaluateTreeRequest,
    FeatureCreate,
    FeatureMutationResponse,
)
from loft_wire.materials import BodyMaterialAssignment, MaterialAssignment, MaterialKey
from loft_wire.parts import PartResponse, PartUpdate
from pydantic import TypeAdapter

from .conftest import Stack

_emails = (f"copy-bodies-{n}@example.com" for n in itertools.count())
_FEATURE: TypeAdapter[AuthoredFeature] = TypeAdapter(AuthoredFeature)
_MATERIALS: tuple[MaterialKey, ...] = (
    "aluminium_6061",
    "abs",
    "nylon_6",
    "pla",
    "brass_c360",
)

Json = dict[str, Any]


@pytest.fixture(scope="module")
def session(stack: Stack) -> Iterator[loft.Session]:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="copies-passphrase"
    ) as opened:
        yield opened


# --- building -----------------------------------------------------------------


class Builder:
    """Adds features to a new part by their stored JSON."""

    def __init__(self, session: loft.Session) -> None:
        self.part = session.new_part(f"Bodies {uuid.uuid4().hex[:6]}")

    def add(self, type_: str, /, **params: Any) -> str:
        made = self.part.session.transport.call(
            ops.POST_PARTS_PART_ID_FEATURES,
            FeatureMutationResponse,
            path_params={"part_id": self.part.id},
            body=FeatureCreate(
                name=f"{type_} {len(self.part.features()) + 1}",
                feature=_FEATURE.validate_python(
                    {"type": type_, "version": 1, "params": params}
                ),
                expected_tree_version=self.part.tree_version,
            ),
        )
        self.part.refresh()
        return str(made.feature.id)

    def sketch(self, entities: list[Json], plane: str = "XY", z: float = 0) -> Json:
        on: Json = {"kind": "datum_plane", "plane": plane}
        if z:
            on = _ref(self.add("datum", kind="offset", base=plane, offset_mm=z))
        return _ref(self.add("sketch", plane=on, entities=entities, constraints=[]))


def _ref(feature_id: str) -> Json:
    return {"kind": "feature", "feature_id": feature_id}


def _line(name: str, a: tuple[float, float], b: tuple[float, float]) -> Json:
    start, end = {"x": a[0], "y": a[1]}, {"x": b[0], "y": b[1]}
    return {"id": name, "kind": "line", "start": start, "end": end}


def _square(x: float, y: float = 0, size: float = 10) -> list[Json]:
    at = [(x, y), (x + size, y), (x + size, y + size), (x, y + size)]
    return [_line(f"x{x:g}y{y:g}e{n}", at[n], at[(n + 1) % 4]) for n in range(4)]


SQUARES = [*_square(0), *_square(20), *_square(40)]


def _extrude(b: Builder, profile: Json, distance: float = 10, **more: Any) -> str:
    params = {"distance_mm": distance, "operation": "add", "merge": False, **more}
    return b.add("extrude", profile=profile, **params)


def _extrudes(b: Builder) -> None:
    _extrude(b, b.sketch(SQUARES))
    # A second feature with the same entity names: its regions are its own.
    _extrude(b, b.sketch([*_square(0), *_square(20)], z=30))


def _revolves(b: Builder) -> None:
    b.add(
        "revolve",
        profile=b.sketch([*_square(5), *_square(20), *_square(35)]),
        axis={"kind": "origin_axis", "axis": "Y"},
        operation="add",
        merge=False,
    )


def _sweeps(b: Builder) -> None:
    path = b.sketch([_line("p1", (0, 0), (0, 15))], "XZ")
    for x in (0, 20):
        b.add(
            "sweep",
            profile=b.sketch(_square(x)),
            path=path,
            operation="add",
            merge=False,
        )


def _pipes(b: Builder) -> None:
    lines = b.sketch([_line("p1", (0, 0), (30, 0)), _line("p2", (0, 20), (30, 20))])
    for entity in ("p1", "p2"):
        b.add(
            "pipe",
            path=[{"kind": "sketch_curve", "sketch": lines, "entity": entity}],
            outer_diameter_mm=4,
            operation="add",
            merge=False,
        )


def _lofts(b: Builder) -> None:
    for x in (0, 20):
        ends = [b.sketch(_square(x)), b.sketch(_square(x, size=6), z=10)]
        b.add("loft", profiles=ends, operation="add", merge=False)


def _sheets(b: Builder) -> None:
    for x in (0, 20):
        b.add(
            "sheet_metal_base_flange",
            profile=b.sketch(_square(x)),
            thickness_mm=2,
            bend_radius_mm=2,
            k_factor=0.44,
            merge=False,
        )


def _imports(b: Builder) -> None:
    """A STEP file of two solids (one body), then two region bodies."""
    source = Builder(b.part.session)
    _extrude(source, source.sketch([*_square(0), *_square(20)]))
    b.add("import", data=source.part.export_bytes("step").decode())
    _extrude(b, b.sketch([*_square(0, 30), *_square(20, 30)]))


def _wall(length_mm: float) -> Json:
    return {
        "plugin_id": "loft.wall",
        "plugin_version": "1.1.0",
        "inputs": {"length_mm": length_mm},
    }


def _members(b: Builder) -> None:
    b.add("custom", **_wall(2438.4))


def _changed_regions(b: Builder) -> None:
    """Region bodies later cut in pieces, mirrored and combined."""
    pair = _extrude(b, b.sketch(SQUARES))
    slot = [
        _line("s1", (-5, 4), (55, 4)),
        _line("s2", (55, 4), (55, 6)),
        _line("s3", (55, 6), (-5, 6)),
        _line("s4", (-5, 6), (-5, 4)),
    ]
    b.add("extrude", profile=b.sketch(slot, z=5), distance_mm=9, operation="cut")
    b.add(
        "mirror",
        plane={"kind": "datum_plane", "plane": "YZ"},
        scope={"kind": "body"},
    )
    lid = _extrude(b, b.sketch(_square(0), z=8))
    b.add(
        "boolean",
        operation="union",
        target=_ref(pair),
        tool=_ref(lid),
        allow_disjoint=True,
    )


#: Feature type -> a part of several bodies it made.
CASES: dict[str, Callable[[Builder], None]] = {
    "extrude": _extrudes,
    "revolve": _revolves,
    "sweep": _sweeps,
    "pipe": _pipes,
    "loft": _lofts,
    "sheet_metal_base_flange": _sheets,
    "import": _imports,
}
#: Bodies made or changed another way.
MORE: dict[str, Callable[[Builder], None]] = {
    "custom": _members,
    "changed-regions": _changed_regions,
}


def test_every_type_that_makes_bodies_has_a_case() -> None:
    assert set(CASES) == BASE_BODY_AFFECTING_FEATURE_TYPES


# --- comparing ------------------------------------------------------------------


def _appearance(part: loft.Part, *, with_faces: bool = False) -> ResolvedAppearances:
    call = part.session.transport.call
    tree = call(
        ops.GET_PARTS_PART_ID_EVALUATION_REQUEST,
        EvaluateTreeRequest,
        path_params={"part_id": part.id},
    )
    held = part.refresh()
    return call(
        ops.POST_GEOMETRY_APPEARANCE,
        ResolvedAppearances,
        body=ResolveAppearancesRequest(
            tree=tree,
            appearances=held.appearances,
            face_appearances=held.face_appearances,
            with_faces=with_faces,
        ),
    )


def _dress(part: loft.Part) -> None:
    """Every body its own material, name and color, and one face another."""
    bodies = [b.base_feature_id for b in part.evaluate(strict=True).result.bodies]
    assert len(bodies) > 1
    faces: dict[uuid.UUID, FaceAppearance] = {}
    for face in _appearance(part, with_faces=True).faces:
        if face is not None and face.base_feature_id not in faces:
            faces[face.base_feature_id] = FaceAppearance(
                **face.model_dump(),
                finish="custom",
                color=f"#{0xC00000 + len(faces):06x}",
            )
    # A face joined from a consumed body is stored under that body still.
    assert set(faces) >= set(bodies)
    part.session.transport.call(
        ops.PATCH_PARTS_PART_ID,
        PartResponse,
        path_params={"part_id": part.id},
        body=PartUpdate(
            expected_tree_version=part.refresh().tree_version,
            materials=MaterialAssignment(
                default_material="steel_1018",
                bodies=[
                    BodyMaterialAssignment(
                        base_feature_id=body,
                        material=_MATERIALS[n % len(_MATERIALS)],
                    )
                    for n, body in enumerate(bodies)
                ],
            ),
            body_names=[
                BodyName(base_feature_id=body, name=f"Piece {n}")
                for n, body in enumerate(bodies)
            ],
            appearances=[
                BodyAppearance(
                    base_feature_id=body, finish="custom", color=f"#0000{n:02x}"
                )
                for n, body in enumerate(bodies)
            ],
            face_appearances=list(faces.values()),
        ),
    )
    part.refresh()


def _seen(part: loft.Part) -> Json:
    """What a person sees of each body, in tree order, without ids."""
    evaluation = part.evaluate(strict=True)
    assert evaluation.properties is not None
    names = {b.base_feature_id: b.name for b in part.refresh().body_names}
    looks = _appearance(part)
    assert {entry.state for entry in looks.entries} == {"shown"}
    return {
        "bodies": [
            (names.get(b.base_feature_id), b.material, b.mass_g, b.lumps)
            for b in evaluation.result.bodies
        ],
        "mass_g": evaluation.properties.mass_g,
        "colors": [None if c is None else looks.palette[c] for c in looks.face_colors],
    }


def _duplicate(part: loft.Part) -> loft.Part:
    made = part.session.transport.call(
        ops.POST_PARTS_PART_ID_DUPLICATE,
        PartResponse,
        path_params={"part_id": part.id},
    )
    return part.session.part(made.id)


def _loft_copy(part: loft.Part) -> loft.Part:
    return part.session.import_loft(part.loft_bytes())


@pytest.mark.parametrize("case", [*CASES, *MORE])
def test_a_copy_keeps_every_bodys_material_name_and_colors(
    session: loft.Session, case: str
) -> None:
    builder = Builder(session)
    (CASES | MORE)[case](builder)
    part = builder.part
    _dress(part)
    seen = _seen(part)
    masses = [mass for _name, _material, mass, _lumps in seen["bodies"]]
    assert None not in masses
    assert [name for name, *_rest in seen["bodies"]] == [
        f"Piece {n}" for n in range(len(masses))
    ]
    copy = _duplicate(part)
    assert _seen(copy) == seen
    assert _seen(_loft_copy(part)) == seen
    # A copy of a copy, either way.
    assert _seen(_loft_copy(_duplicate(copy))) == seen


def test_a_copys_second_region_weighs_what_the_original_does(
    session: loft.Session,
) -> None:
    """The reported part: two 10 mm cubes, steel and ABS, 8.91 g."""
    builder = Builder(session)
    _extrude(builder, builder.sketch([*_square(0), *_square(20)]))
    part = builder.part
    second = part.evaluate(strict=True).result.bodies[1].base_feature_id
    part.session.transport.call(
        ops.PATCH_PARTS_PART_ID,
        PartResponse,
        path_params={"part_id": part.id},
        body=PartUpdate(
            expected_tree_version=part.refresh().tree_version,
            materials=MaterialAssignment(
                default_material="steel_1018",
                bodies=[BodyMaterialAssignment(base_feature_id=second, material="abs")],
            ),
        ),
    )
    part.refresh()
    assert part.mass_properties().mass_g == pytest.approx(8.91, abs=0.005)
    for copy in (_duplicate(part), _loft_copy(part)):
        assert copy.mass_properties().mass_g == part.mass_properties().mass_g


def test_a_copys_bodies_survive_a_version_restored_and_an_edit(
    session: loft.Session,
) -> None:
    builder = Builder(session)
    profile = builder.sketch(SQUARES)
    extrude = _extrude(builder, profile)
    part = builder.part
    _dress(part)
    part.save_version("Low")
    low = _seen(part)
    part.set_extrude_distance(uuid.UUID(extrude), 20)
    high = _seen(part)
    assert high["mass_g"] == pytest.approx(2 * low["mass_g"])

    copy = _loft_copy(part)
    assert _seen(copy) == high
    copy.restore_version(1)
    assert _seen(copy) == low
    twin = _duplicate(copy)
    made = next(f.id for f in twin.features() if f.feature.type == "extrude")
    twin.set_extrude_distance(made, 20)
    assert _seen(twin) == high


def _resize_wall(part: loft.Part, length_mm: float) -> None:
    (wall,) = [f for f in part.features() if f.feature.type == "custom"]
    feature = _FEATURE.validate_python(
        {"type": "custom", "version": 1, "params": _wall(length_mm)}
    )
    part.update_feature(wall.id, feature=feature)  # type: ignore[arg-type]


COPIES: dict[str, Callable[[loft.Part], loft.Part]] = {
    "duplicate": _duplicate,
    "loft": _loft_copy,
    "duplicate-twice": lambda part: _duplicate(_duplicate(part)),
    "loft-of-duplicate": lambda part: _loft_copy(_duplicate(part)),
    "duplicate-of-loft": lambda part: _duplicate(_loft_copy(part)),
}


@pytest.mark.parametrize("copier", COPIES)
def test_a_member_that_comes_back_on_a_copy_is_what_it_was(
    session: loft.Session, copier: str
) -> None:
    """COPY-DORMANT-MEMBERS: dressed studs, gone while the wall is short."""
    copy = COPIES[copier]
    builder = Builder(session)
    _members(builder)
    part = builder.part
    _dress(part)
    full = _seen(part)
    _resize_wall(part, 1219.2)
    short = part.evaluate(strict=True).result.bodies
    assert len(short) < len(full["bodies"])
    twin = copy(part)
    assert len(twin.evaluate(strict=True).result.bodies) == len(short)
    _resize_wall(part, 2438.4)
    _resize_wall(twin, 2438.4)
    assert _seen(part) == full
    assert _seen(twin) == full
    # Away again on the copy, copied again, and back.
    _resize_wall(twin, 1219.2)
    third = copy(twin)
    _resize_wall(third, 2438.4)
    assert _seen(third) == full
