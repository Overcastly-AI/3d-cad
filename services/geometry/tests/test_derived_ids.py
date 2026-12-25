"""An id made from a feature's id must be made from its FIRST id.

Documents stores such an id (a body's material, name, color) and a copy of the
part gives the feature a new one (DUPLICATE-REGION-BODIES). The behavior is
pinned per feature type in ``packages/loft-script/tests/test_copy_bodies.py``;
this finds a new derivation the day it is written.
"""

import ast
import uuid
from pathlib import Path

import geometry
import pytest
from geometry.features.sketch_solids import region_body_id
from geometry.kernel.face_lineage import digests_named_by

SOURCE = Path(geometry.__file__).parent
#: What makes an id: the uuid module's makers, ``UUID`` of anything but a literal
#: (a hash, say), and the plugin members' own maker.
MAKERS = {
    *("uuid1", "uuid3", "uuid4", "uuid5", "uuid6", "uuid7", "uuid8"),
    *("UUID", "member_id", "member_key"),
}
#: Where geometry may call one, and why that is safe on a copy.
ALLOWED = {
    # From first_id(): what this rule asks for.
    ("features/sketch_solids.py", "region_body_id"),
    # The first id itself, as the request gives it.
    ("kernel/face_lineage.py", "first_id"),
    # From a part's key in one assembly request; never stored.
    ("assembly/evaluate.py", "_evaluate_unique_parts"),
    # From a slot's place in one 3MF file; never stored.
    ("kernel/export.py", "_canonicalise_3mf_ids"),
    # An id that is written in a key or a face's name, read back.
    ("assembly/in_context.py", "part_id_of"),
    ("appearance.py", "_references"),
    ("drawings/measure_holes.py", "_hole_feature"),
    ("drawings/measure_holes.py", "_recess_rim"),
    ("drawings/measure_holes.py", "_recess_without_bore"),
}


def _makers(source: str) -> set[str]:
    """The functions of *source* that call a maker, under whatever name it was
    imported."""
    tree = ast.parse(source)
    alias = {name: name for name in MAKERS}
    # The innermost function around each call: later (nested) ones win.
    owner: dict[ast.AST, str] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            alias |= {
                name.asname: name.name
                for name in node.names
                if name.asname and name.name in MAKERS
            }
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            owner.update(dict.fromkeys(ast.walk(node), node.name))
        # maker = uuid.uuid5
        if isinstance(node, ast.Assign) and (
            getattr(node.value, "attr", getattr(node.value, "id", None)) in MAKERS
        ):
            alias |= {
                target.id: "uuid5"
                for target in node.targets
                if isinstance(target, ast.Name)
            }
    found: set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        called = node.func
        name = alias.get(getattr(called, "attr", getattr(called, "id", "")))
        given = [*node.args, *(word.value for word in node.keywords)]
        literal = name == "UUID" and all(isinstance(a, ast.Constant) for a in given)
        if name is not None and not literal:
            found.add(owner.get(node, "<module>"))
    return found


@pytest.mark.parametrize(
    "line",
    [
        "uuid.uuid5(feature_id, 'a')",
        "made(feature_id, 'a')",
        "again(feature_id, 'a')",
        "uuid.UUID(hashlib.md5(b'a').hexdigest())",
        "uuid.UUID(bytes=digest[:16])",
        "Id(text)",
        "member_id(feature_id, 'stud', 0)",
        "plugins.member_id(feature_id, 'stud', 0)",
    ],
)
def test_every_way_to_make_an_id_is_seen(line: str) -> None:
    source = f"""
import hashlib, uuid
from uuid import UUID as Id, uuid5 as made
from loft_wire.plugins import member_id
again = uuid.uuid5

def body_id(feature_id):
    return {line}
"""
    assert _makers(source) == {"body_id"}
    assert _makers("import uuid\nNS = uuid.UUID('6f6c')\n") == set()


def test_every_derived_id_is_known() -> None:
    found = {
        (path.relative_to(SOURCE).as_posix(), function)
        for path in sorted(SOURCE.rglob("*.py"))
        for function in _makers(path.read_text())
    }
    assert found == ALLOWED, (
        "Geometry makes an id somewhere new. If it comes from a feature's id, "
        "derive it from geometry.kernel.face_lineage.first_id(feature_id), add a "
        "case to test_copy_bodies.py, then list it here."
    )


def test_a_region_body_keeps_its_id_on_a_copy() -> None:
    original, copy = uuid.UUID(int=1), uuid.UUID(int=2)
    held = region_body_id(original, "e5", 1)
    assert region_body_id(copy, "e5", 1) != held
    with digests_named_by({str(copy): str(original)}):
        assert region_body_id(copy, "e5", 1) == held
        assert region_body_id(copy, None, 1) == region_body_id(original, None, 1)
