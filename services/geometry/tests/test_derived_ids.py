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
from geometry.features.sketch_solids import region_body_id
from geometry.kernel.face_lineage import digests_named_by

SOURCE = Path(geometry.__file__).parent
MAKERS = {"uuid1", "uuid3", "uuid4", "uuid5", "uuid7", "uuid8"}
#: Where geometry may make an id, and why that one is safe on a copy.
ALLOWED = {
    # From first_id(): what this rule asks for.
    ("features/sketch_solids.py", "region_body_id"),
    # From a part's key in one assembly request; never stored.
    ("assembly/evaluate.py", "_evaluate_unique_parts"),
    # From a slot's place in one 3MF file; never stored.
    ("kernel/export.py", "_canonicalise_3mf_ids"),
}


def _makers() -> set[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for path in sorted(SOURCE.rglob("*.py")):
        tree = ast.parse(path.read_text())
        # The innermost function around each call: later (nested) ones win.
        owner: dict[ast.AST, str] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                owner.update(dict.fromkeys(ast.walk(node), node.name))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            called = node.func
            name = getattr(called, "attr", getattr(called, "id", None))
            raw = name == "UUID" and any(
                word.arg in {"bytes", "int", "bytes_le", "fields"}
                for word in node.keywords
            )
            if name in MAKERS or raw:
                where = path.relative_to(SOURCE).as_posix()
                found.add((where, owner.get(node, "<module>")))
    return found


def test_every_derived_id_is_known() -> None:
    assert _makers() == ALLOWED, (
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
