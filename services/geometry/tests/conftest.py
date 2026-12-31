"""Shared fixtures for the geometry test suite.

The workspace runs pytest with ``--import-mode=importlib`` (root
pyproject.toml), so test modules cannot import from each other —
cross-suite constants and assertion helpers live here as fixtures instead
(single source of truth, CLAUDE.md DRY rule).
"""

import hashlib
import importlib
import inspect
import io
import json
import os
import re
import subprocess
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import ezdxf.recover
import httpx2 as httpx  # httpx is deprecated; httpx2 is the repo standard
import pytest

# Upstream signature carries a PathLike[Unknown] type param (same gap
# test_export.py documents) — scoped ignore only.
from build123d import (
    Compound,
    import_step,  # pyright: ignore[reportUnknownVariableType]
)
from ezdxf.document import Drawing
from fastapi.testclient import TestClient
from geometry.drawings import evaluate_drawing_views, place_sheet
from geometry.features.evaluate import reset_rebuild_cache
from geometry.harness import (
    build_model_solid,
    evaluate_model,
    golden_refusals,
    load_model_request,
)
from geometry.kernel import measure_shape
from geometry.kernel.export import STEP_MAGIC
from geometry.main import app
from geometry.schemas import ExportFormat, ShapeProperties
from geometry.warm import warm_scheduler
from loft_wire.assemblies import AssemblySolveDiagnosis
from loft_wire.drawings import (
    ComposeDrawingRequest,
    ComposedSheet,
    SheetLayout,
    SheetPoint,
    SheetViewPlacement,
    ViewScale,
)
from loft_wire.features import (
    EvaluateTreeRequest,
    ExportTreeRequest,
    FeatureError,
    export_tree_filename,
)
from loft_wire.geometry import EXPORT_MEDIA_TYPES
from loft_wire.sketch import SketchConstraintDiagnosis
from py_kit.errors import ValidationApiError


def _refuse_loops_from_the_service(module: str, name: str) -> None:
    """Make every Python loop in ``geometry`` over an OCCT list, the class *name* of
    *module*, fail: it costs 230 microseconds before the first item
    (``kernel/occt_lists.py``)."""
    kind: Any = getattr(importlib.import_module(module), name)
    walk = kind.__iter__

    def refuse(found: Any) -> Any:
        here = inspect.currentframe()
        caller = None if here is None else here.f_back
        assert caller is not None
        assert not caller.f_globals.get("__name__", "").startswith("geometry."), (
            f"{caller.f_code.co_filename}:{caller.f_lineno} loops over an OCCT "
            "list: use geometry.kernel.occt_lists.items_of"
        )
        return walk(found)

    kind.__iter__ = refuse


_refuse_loops_from_the_service("OCP.TopTools", "TopTools_ListOfShape")
_refuse_loops_from_the_service("OCP.BRepOffset", "BRepOffset_ListOfInterval")

#: Round-trip tolerance for mass properties: the CLAUDE.md kernel linear
#: tolerance (1e-7), NOT a fitted epsilon — the measured round-trip deviation
#: for the planar box is exactly 0.0 (docs/GEOMETRY-QA.md), so the bound is a
#: ceiling, not a fit. Shared by the kernel-level (test_step_roundtrip) and
#: endpoint-level (test_export) STEP round-trip gates. Loosening it is a
#: reviewed decision recorded in docs/GEOMETRY-QA.md, never a quick fix.
ROUNDTRIP_TOL = 1e-7

GOLDENS_DIR = Path(__file__).resolve().parent.parent / "goldens"

#: Round trips whose volume/area check is a known, filed defect: xfailed STRICTLY
#: at ROUNDTRIP_TOL (never loosened), while centroid, bounds and topology stay
#: enforced. Remove an entry when its round trip meets the bound (it then fails).
KNOWN_ROUNDTRIP_DEFECTS: dict[str, str] = {
    "revise-width-drafted-fillet-shell-130x80x35": (
        "SHELL-ROUND-ASYM: the shell leaves one inner R3 round 5.2e-8 mm^2 off "
        "its twins; STEP re-derives it, moving the volume 1.1e-6 mm^3"
    ),
    "revise-hub-d44-blade-root-fillet": (
        "FILLET-BLEND-ROUNDTRIP: the 14 R1 blends of a B-spline blade on the hub "
        "cylinder are fitted at 3.2e-5 mm; STEP re-reads each 4.2e-6 mm^2 off, "
        "moving the volume 2.0e-5 mm^3 (a pure build123d build does the same)"
    ),
    "revise-hub-d44-qa-blade-root-fillet": (
        "FILLET-BLEND-ROUNDTRIP: the QA blade's 14 R1 root blends move the volume "
        "2.5e-7 mm^3 across STEP; the body before the fillet holds to 2.8e-10"
    ),
}


def roundtrip_tolerance_for(name: str) -> float:
    """The round-trip bound for *name*: ``ROUNDTRIP_TOL``, unless *name* is a
    golden whose expected.json declares a reviewed ``roundtrip_tolerance``.

    For geometry whose own B-rep is defined more loosely than 1e-7 (the first
    was a shell's loosely fitted offset-wall edge, retired by GEOMETRY-QA
    2026-09-25 F1). It applies to the volume and area only: the centroid and
    bounds keep ROUNDTRIP_TOL (F5). Every such golden is listed in
    test_goldens.ROUNDTRIP_TOLERANCE_OVERRIDES, so an override cannot appear
    unreviewed; today there are none.
    """
    expected = GOLDENS_DIR / name / "expected.json"
    if not expected.is_file():
        return ROUNDTRIP_TOL
    return float(
        json.loads(expected.read_text()).get("roundtrip_tolerance", ROUNDTRIP_TOL)
    )


@pytest.fixture(autouse=True)
def _cold_rebuild_cache() -> None:
    """Every test starts with an EMPTY rebuild cache (docs/PERF.md fix #1).

    The rebuild cache (:mod:`geometry.rebuild_cache`) resumes any tree whose
    feature prefix hashes identically — which in production is exactly right,
    because the code that evaluates a feature does not change under a running
    worker. **A test suite breaks that assumption on purpose**: a test that
    monkeypatches a kernel op to fail, then evaluates a tree an earlier test
    already evaluated successfully, would be served the earlier (unpatched)
    answer and assert against a stale one. Measured, not imagined — it turned
    ``test_hem_kernel_failure_maps_to_typed_edge_flange_failed`` green-for-the-
    wrong-reason within minutes of the cache landing.

    So the cache is per-test cold. Tests that WANT a hit warm it themselves
    inside the test (``tests/test_rebuild_cache.py``), which also keeps every
    other gate — goldens, determinism, timings — measuring a real rebuild.

    A warm the last test declared may still be running on its own thread, and it
    would store into this test's cache; so let it finish first.
    """
    assert warm_scheduler().wait_idle(120.0), "the last test's warm never ended"
    reset_rebuild_cache()


#: What a message to an engineer never contains: the kernel and its libraries,
#: exception classes, modelling-kernel jargon, code (parameter names, section
#: marks) and raw ids. Each entry is (what it is, pattern).
_FORBIDDEN_IN_MESSAGES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (what, re.compile(pattern))
    for what, pattern in (
        (
            "a library or kernel name",
            r"(?i)\b(?:kernel|occt?|ocp|brep\w*|build123d|planegcs|ezdxf|hlr)\b",
        ),
        (
            "an exception or kernel class",
            r"\b\w+(?:Error|Exception)\b"
            r"|\b(?:Standard|StdFail|Geom\w*|TopoDS|BRep\w*|gp)_\w+",
        ),
        (
            "kernel jargon",
            r"(?i)\b(?:booleans?|lumps?|tessellat\w*|(?:non-)?manifold|topolog\w*"
            r"|degenerate|signatures?|re-anchors?|provenance)\b",
        ),
        ("a section mark or version tag", r"§|\bv1\b|\bphase \d"),
        (
            "a name from the code",
            r"\b[a-z][a-z0-9]*_[a-z0-9_]+\b|\b(?:None|True|False)\b",
        ),
        ("a raw id", r"[0-9a-f]{8}-[0-9a-f]{4}-|'[a-z]{1,3}\d+(?:\.\d+)?'"),
    )
)


#: The types whose ``message`` (and ``suggested_fix``) the app shows.
_USER_MESSAGES: tuple[type[Any], ...] = (
    FeatureError,
    AssemblySolveDiagnosis,
    SketchConstraintDiagnosis,
    ValidationApiError,
)


def _jargon_in(message: str) -> list[str]:
    """Every forbidden word of *message*, with what it is."""
    return [
        f"{match.group()!r} is {what}"
        for what, pattern in _FORBIDDEN_IN_MESSAGES
        for match in pattern.finditer(message)
    ]


@pytest.fixture(scope="session")
def jargon_in() -> Callable[[str], list[str]]:
    """:func:`_jargon_in` for test modules (importlib mode blocks imports)."""
    return _jargon_in


@pytest.fixture(autouse=True)
def _messages_are_plain(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Every message this suite makes a feature, drawing or assembly fail with is
    readable by an engineer, whatever the test itself is about.

    The suite drives almost every failure Loft can report, so watching the wire
    types here scans the messages that failing models really produce. A test that
    injects a failure gives it plain text too.
    """
    seen: dict[str, None] = {}

    def note(shown: Any) -> None:
        for text in (shown.message, getattr(shown, "suggested_fix", None)):
            if text:
                seen[str(text)] = None

    def watch(cls: type[Any]) -> None:
        original = cls.__init__

        def init(self: Any, *args: Any, **kwargs: Any) -> None:
            original(self, *args, **kwargs)
            note(self)

        monkeypatch.setattr(cls, "__init__", init)

    for cls in _USER_MESSAGES:
        watch(cls)
    copy_error = FeatureError.model_copy

    def model_copy(self: FeatureError, **kwargs: Any) -> FeatureError:
        copied = copy_error(self, **kwargs)
        note(copied)
        return copied

    monkeypatch.setattr(FeatureError, "model_copy", model_copy)
    yield
    problems = [
        f"{words}\n    in: {text}" for text in seen if (words := _jargon_in(text))
    ]
    assert not problems, "a message is not plain:\n" + "\n".join(problems)


@pytest.fixture(scope="session")
def roundtrip_tol() -> float:
    """``ROUNDTRIP_TOL`` as a fixture (importlib mode blocks cross-module imports).

    For gates that compare mass properties themselves rather than through
    :func:`assert_roundtrip_preserved` — e.g. the assembly-export round-trip,
    which matches re-imported solids to solved placements — so the one documented
    kernel bound stays the single source of truth (DRY), never re-hardcoded.
    """
    return ROUNDTRIP_TOL


@pytest.fixture(scope="session")
def assert_roundtrip_preserved() -> Callable[
    [str, ShapeProperties, ShapeProperties], None
]:
    """Assert re-imported geometry matches the original B-rep.

    Mass properties (volume, area, centroid, exact AABB) within
    ``ROUNDTRIP_TOL``; topology counts exactly. A deviation is a DEFECT to
    root-cause to export, import, or kernel — never tolerance noise to
    absorb (geometry-gates skill rules).
    """

    def check(
        name: str, reimported: ShapeProperties, original: ShapeProperties
    ) -> None:
        checks: list[tuple[str, float, float]] = [
            ("volume", reimported.volume, original.volume),
            ("surface_area", reimported.surface_area, original.surface_area),
            ("centroid.x", reimported.centroid.x, original.centroid.x),
            ("centroid.y", reimported.centroid.y, original.centroid.y),
            ("centroid.z", reimported.centroid.z, original.centroid.z),
            ("bbox.min.x", reimported.bounding_box.min.x, original.bounding_box.min.x),
            ("bbox.min.y", reimported.bounding_box.min.y, original.bounding_box.min.y),
            ("bbox.min.z", reimported.bounding_box.min.z, original.bounding_box.min.z),
            ("bbox.max.x", reimported.bounding_box.max.x, original.bounding_box.max.x),
            ("bbox.max.y", reimported.bounding_box.max.y, original.bounding_box.max.y),
            ("bbox.max.z", reimported.bounding_box.max.z, original.bounding_box.max.z),
        ]
        loosened = roundtrip_tolerance_for(name)
        known = KNOWN_ROUNDTRIP_DEFECTS.get(name)
        integrals_drifted = False
        for label, got, want in checks:
            # An override loosens only the integrals it was measured on (F5).
            integral = label in ("volume", "surface_area")
            tolerance = loosened if integral else ROUNDTRIP_TOL
            if known is not None and integral:
                integrals_drifted |= got != pytest.approx(want, abs=tolerance)
                continue
            assert got == pytest.approx(want, abs=tolerance), (
                f"{name}: round-trip {label} drifted — exported {want!r}, "
                f"re-imported {got!r} (tol {tolerance!r}). This is a defect "
                f"to root-cause (export/import/kernel), not noise."
            )

        assert reimported.topology == original.topology, (
            f"{name}: topology changed across round-trip — "
            f"exported {original.topology.model_dump()}, "
            f"re-imported {reimported.topology.model_dump()}"
        )
        if known is not None:
            # A STRICT xfail of the volume/area check alone, at the unloosened
            # bound: the day the defect is fixed this fails, forcing removal.
            if not integrals_drifted:
                pytest.fail(f"[XPASS(strict)] {name}: {known} — remove the entry.")
            pytest.xfail(known)

    return check


@pytest.fixture(scope="session")
def assert_validation_envelope() -> Callable[[dict[str, Any]], None]:
    """Assert a body is the py-kit error envelope with the validation code."""

    def check(body: dict[str, Any]) -> None:
        assert set(body) == {"error"}
        error: dict[str, Any] = body["error"]
        assert set(error) == {"code", "message", "details", "request_id"}
        assert error["code"] == "validation_error"
        assert error["details"]  # pydantic locates the offending field(s)

    return check


# --- part 21 read-back (STEPNAME-1 / STEPNAME-2) ---------------------------------

#: A part-21 string literal: any run of characters in which a literal quote
#: appears DOUBLED (the standard's own escape, which OCCT emits). Written out
#: rather than ``[^']*`` because the naive form stops at the first quote of an
#: escaped pair and silently truncates every name containing an apostrophe —
#: which reads exactly like "the name is missing from the file".
_STEP_LITERAL = r"'((?:[^']|'')*)'"
_STEP_PRODUCT_RE = re.compile(
    (r"PRODUCT\s*\(\s*" + _STEP_LITERAL + r"\s*,\s*" + _STEP_LITERAL).encode()
)
_STEP_NAUO_RE = re.compile(
    (
        r"NEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(\s*"
        + _STEP_LITERAL
        + r"\s*,\s*"
        + _STEP_LITERAL
    ).encode()
)
_STEP_FILE_NAME_RE = re.compile(rb"FILE_NAME\s*\((.*?)\)\s*;", re.S)
_STEP_DATA_RE = re.compile(rb"\bDATA\s*;(.*)\bENDSEC\s*;", re.S)

#: OCCT stamps its own translator PRODUCTs into every ASSEMBLY file; they are not
#: ours and asserting over them would make every name assertion vacuously pass.
_OCCT_PRODUCT_PREFIX = "Open CASCADE STEP translator"


def _step_unescape(literal: bytes) -> str:
    """A part-21 string literal's bytes as the string the writer meant.

    Part 21 gives a string two escapes, and BOTH have to be undone or a name that
    contains either reads as absent from the file: a literal quote is doubled
    (``''``), and a literal backslash is doubled (``\\\\``) because backslash
    introduces the standard's control directives. Measured, in that order —
    undoing the quote first cannot corrupt a backslash pair and vice versa, since
    neither escape can produce the other's marker.

    Then UTF-8, and **the UTF-8 decode is the assertion**, not a convenience:
    before the encoding fix the same bytes decoded to the mojibake rather than to
    the submitted name, so an oracle that compared latin-1 text would have passed
    against corrupted output.
    """
    return literal.replace(b"''", b"'").replace(b"\\\\", b"\\").decode("utf-8")


def _step_product_pairs(data: bytes) -> list[tuple[str, str]]:
    """OUR ``PRODUCT`` ``(id, name)`` pairs, in file order.

    OCCT stamps its own translator PRODUCTs into an assembly file; they are not
    ours, and including them would make every name assertion vacuously pass.
    """
    return [
        (_step_unescape(pid), name)
        for pid, raw in _STEP_PRODUCT_RE.findall(data)
        if not (name := _step_unescape(raw)).startswith(_OCCT_PRODUCT_PREFIX)
    ]


@pytest.fixture(scope="session")
def step_product_pairs() -> Callable[[bytes], list[tuple[str, str]]]:
    """OUR ``PRODUCT`` ``(id, name)`` pairs — the duplicate-id evidence."""
    return _step_product_pairs


@pytest.fixture(scope="session")
def step_product_names() -> Callable[[bytes], list[str]]:
    """OUR ``PRODUCT`` names, in file order (see :func:`_step_product_pairs`)."""

    def names(data: bytes) -> list[str]:
        return [name for _, name in _step_product_pairs(data)]

    return names


@pytest.fixture(scope="session")
def step_occurrence_names() -> Callable[[bytes], list[str]]:
    """Every NON-EMPTY ``NEXT_ASSEMBLY_USAGE_OCCURRENCE`` name, in file order.

    OCCT writes a second, unnamed NAUO level per component whose body is a
    compound (it becomes a sub-assembly); those carry ``''`` and are dropped. A
    SINGLE-BODY export has no occurrences at all, and the empty list is the
    assertion that owning its writer added none.
    """

    def names(data: bytes) -> list[str]:
        return [
            name
            for _, raw in _STEP_NAUO_RE.findall(data)
            if (name := _step_unescape(raw))
        ]

    return names


@pytest.fixture(scope="session")
def step_file_name_record() -> Callable[[bytes], str]:
    """The ``FILE_NAME`` header record's argument text (the provenance fields)."""

    def record(data: bytes) -> str:
        match = _STEP_FILE_NAME_RE.search(data)
        assert match is not None, "no FILE_NAME record in the exported STEP"
        return match.group(1).decode("utf-8")

    return record


@pytest.fixture(scope="session")
def step_data_section() -> Callable[[bytes], bytes]:
    """Everything between ``DATA;`` and ``ENDSEC;`` — the model, not the header.

    The discriminator for "did the file's SHAPE change": entity ids, product
    structure and geometry all live here, while provenance (timestamp,
    originating system) lives in the header. Comparing data sections is how
    ``test_step_names_part`` shows that owning the single-body writer added no
    assembly level, no ``PRODUCT`` and no occurrence.
    """

    def section(data: bytes) -> bytes:
        match = _STEP_DATA_RE.search(data)
        assert match is not None, "no DATA section in the exported STEP"
        return match.group(1)

    return section


# --- DXF read-back (AUDIT-PRODUCT F-3) -------------------------------------------

#: The sheet-metal golden trees the DXF fixtures compose from.
_GOLDENS_DIR = Path(__file__).resolve().parent.parent / "goldens-sheet-metal"


@pytest.fixture(scope="session")
def read_dxf() -> Callable[[bytes], Drawing]:
    """Reopen serialized DXF bytes the way a CONFORMING READER would.

    Every DXF assertion in this suite used to open the bytes as
    ``ezdxf.read(io.StringIO(raw.decode("utf-8")))`` — which is not a measurement of
    the file, it is a restatement of the serializer's own assumption. A pre-R2007 DXF
    declares its code page in ``$DWGCODEPAGE``; ours says ``ANSI_1252`` and the bytes
    said UTF-8, so ezdxf handed back ``'90.0Â°'`` for the bend angle (AUDIT-PRODUCT
    F-3) and every test agreed with the defect because every test decoded the same
    wrong way.

    ``ezdxf.recover.read`` takes a BINARY stream and derives the encoding from the
    file's OWN header, then decodes ``\\U+xxxx`` escapes. It therefore never consults
    :data:`geometry.drawings.DXF_ENCODING`: if the bytes and the declared code page
    disagree again, strings come back mangled here and the assertion fails. Get the
    second opinion from a different derivation, not a louder assertion of the first.
    """

    def read(raw: bytes) -> Drawing:
        doc, auditor = ezdxf.recover.read(io.BytesIO(raw))
        assert not auditor.errors, f"DXF did not reopen cleanly: {auditor.errors}"
        return doc

    return read


@pytest.fixture(scope="session")
def dxf_texts(
    read_dxf: Callable[[bytes], Drawing],
) -> Callable[..., list[str]]:
    """Every model-space TEXT string, in emitted order; optionally one layer only."""

    def texts(raw: bytes, *, layer: str | None = None) -> list[str]:
        return [
            entity.dxf.text
            for entity in read_dxf(raw).modelspace().query("TEXT")
            if layer is None or entity.dxf.layer == layer
        ]

    return texts


@pytest.fixture(scope="session")
def compose_flat_pattern() -> Callable[..., ComposedSheet]:
    """Compose one sheet-metal golden's ``flat_pattern`` onto an A4 sheet.

    The shared builder for the DXF suites (encoding, layers, profile-only export):
    one part, one view, scale 1:1 unless a case is deliberately varying it.
    """

    def compose(
        stem: str,
        title: str,
        *,
        numerator: int = 1,
        denominator: int = 1,
    ) -> ComposedSheet:
        tree = EvaluateTreeRequest.model_validate_json(
            (_GOLDENS_DIR / f"{stem}-flat-pattern-view" / "model.json").read_text(
                "utf-8"
            )
        )
        scale = ViewScale(numerator=numerator, denominator=denominator)
        request = ComposeDrawingRequest(
            part_id=tree.part_id,
            tree_version=tree.tree_version,
            features=tree.features,
            views=["flat_pattern"],
            scale=scale,
            dimensions=[],
            layout=SheetLayout(
                size="A4",
                orientation="landscape",
                title=title,
                views=[
                    SheetViewPlacement(
                        projection="flat_pattern",
                        position=SheetPoint(x_mm=0.0, y_mm=0.0),
                        scale=scale,
                    )
                ],
            ),
            format="dxf",
        )
        return place_sheet(
            evaluate_drawing_views(request), request.dimensions, request.layout
        )

    return compose


#: Lines the sketch-solver sweep (``test_sketch_solver_sweep.py``) wants a human
#: to see on a GREEN run. A passing test prints nothing under ``-q``, so
#: "generated 2000, solvable 1327, violated 0" — the numbers that say the sweep
#: exercised anything at all — would otherwise exist only in the source.
_SWEEP_CENSUS: list[str] = []


@pytest.fixture
def sweep_census() -> list[str]:
    """Collector for the sweep's census; printed by :func:`pytest_unconfigure`.

    A fixture rather than an import because ``--import-mode=importlib`` blocks
    test modules from importing each other (this file's docstring), and the
    census has to reach a hook that lives here.
    """
    return _SWEEP_CENSUS


def pytest_unconfigure() -> None:
    """Print the sweep census AFTER everything else pytest prints.

    Not ``pytest_terminal_summary``: that hook runs before the short test
    summary, so on a red run the census lands in the middle of the log where a
    fixed ``tail_lines`` read cannot reach it (measured — the trap CLAUDE.md
    records for the e2e shards and for the documents verdict). ``pytest_
    unconfigure`` runs after the reporter's final stats line.
    """
    if _SWEEP_CENSUS:
        print("\n== sketch solver sweep ==\n" + "\n".join(_SWEEP_CENSUS))


# --- Fresh-interpreter tree export (split across test_export_tree_restart_*) ------

#: Feature-tree goldens, the inventory the restart gate halves between its two
#: modules so neither outgrows a pytest shard (a shard packs whole files).
_TREE_GOLDENS = [
    path
    for path in sorted(
        (Path(__file__).resolve().parent.parent / "goldens").glob("*/model.json")
    )
    if "features" in json.loads(path.read_text(encoding="utf-8"))
]


#: Every golden, the inventory test_goldens_restart_{a,b}.py halve for the
#: fresh-interpreter rebuild gate (same discovery as test_goldens.py).
_ALL_GOLDENS = sorted(
    (Path(__file__).resolve().parent.parent / "goldens").glob("*/model.json")
)

#: Parametrized fixture name -> the inventory a module's part is taken from,
#: and how many modules share it. The tree-export sweeps are in THIRDS
#: (test_export_tree_{a,b,c}.py): a half had grown to 13.4 CI min with
#: b7-second-floor's five ~70 s cases, near a shard's 16 min target alone
#: (SECOND-FLOOR); the restart gates stay halved. The in-process golden gates
#: (test_goldens_{a,b}.py) are halved too: in one module they ran ~15 CI min
#: once b7-ceiling landed, and pushed their shard to 18 (run 41045307536).
_SPLIT_INVENTORIES = {
    "restart_tree_model": (_TREE_GOLDENS, 2),
    "restart_golden_model": (_ALL_GOLDENS, 2),
    "export_tree_model": (_TREE_GOLDENS, 3),
    "golden_case_model": (_ALL_GOLDENS, 2),
}


def pytest_generate_tests(metafunc: pytest.Metafunc) -> None:
    """Parametrize ``restart_tree_model`` / ``restart_golden_model`` /
    ``export_tree_model`` / ``golden_case_model`` over the module's part of
    the goldens.

    The module's name ends in ``_a``, ``_b`` (or ``_c``, for thirds) to pick
    its part; the parts interleave by sorted index, so a new golden lands in
    one of them and all stay even, and together they take every golden once.
    """
    for name, (inventory, parts) in _SPLIT_INVENTORIES.items():
        if name not in metafunc.fixturenames:
            continue
        part = "abc"[:parts].index(metafunc.definition.path.stem[-1])
        models = inventory[part::parts]
        metafunc.parametrize(name, models, ids=[path.parent.name for path in models])


#: Re-evaluates a feature-tree golden (EvaluateTreeRequest JSON on stdin) in a
#: pristine interpreter and reports both formats' digests through the SAME
#: evaluate-tree → export_solid path the endpoint uses, emulating a worker
#: restart. Multi-body goldens (§MB-0) export as a Compound assembled in fixed
#: base (tree) order; the parent runs this subprocess under a DIFFERENT
#: PYTHONHASHSEED so any accidental dict/set-iteration dependence in that
#: ordering — invisible to the in-process gate, which shares one hash seed —
#: reorders the compound and breaks the digest match.
_TREE_RESTART_PROBE = """\
import hashlib
import sys

from geometry.features import evaluate_tree
from geometry.kernel import export_solid
from loft_wire.features import EvaluateTreeRequest, ExportTreeRequest

request = ExportTreeRequest.model_validate_json(sys.stdin.read())
body = evaluate_tree(EvaluateTreeRequest.model_validate(request.model_dump())).body
assert body is not None, "tree evaluated to no body"
for fmt in ("step", "stl"):
    data = export_solid(
        body, fmt, request.linear_deflection, request.angular_deflection
    )
    print(fmt, hashlib.sha256(data).hexdigest())
"""


@pytest.fixture(scope="session")
def assert_tree_export_restart_stable() -> Callable[[Path], None]:
    """Fresh-interpreter tree export (worker-restart emulation, RESEARCH §9) →
    same STEP and STL bytes as this process, under a DIFFERENT hash seed.

    Closes the multi-body determinism gap the shape-golden restart gate cannot
    reach: a part with >1 body tessellates/exports a ``Compound`` assembled in
    fixed base order (``list(state.bodies.values())`` over an insertion-ordered
    dict). The in-process gate shares one PYTHONHASHSEED, so a latent dict/set
    ordering dependence would pass it; forcing a different seed in the child is
    what actually proves the base-order compound is hash-independent.
    """
    client = TestClient(app)

    def request_for(model_path: Path, fmt: str) -> ExportTreeRequest:
        tree = EvaluateTreeRequest.model_validate_json(
            model_path.read_text(encoding="utf-8")
        )
        return ExportTreeRequest.model_validate(
            {**tree.model_dump(mode="json"), "format": fmt}
        )

    def check(model_path: Path) -> None:
        name = model_path.parent.name
        digests = {
            fmt: hashlib.sha256(
                client.post(
                    "/api/v1/export/tree",
                    json=request_for(model_path, fmt).model_dump(mode="json"),
                ).content
            ).hexdigest()
            for fmt in ("step", "stl")
        }
        result = subprocess.run(
            [sys.executable, "-c", _TREE_RESTART_PROBE],
            input=request_for(model_path, "step").model_dump_json(),
            capture_output=True,
            text=True,
            timeout=120,
            env={**os.environ, "PYTHONHASHSEED": "0"},
        )
        assert result.returncode == 0, (
            f"{name}: tree restart probe failed:\n{result.stderr}"
        )
        remote = dict(line.split() for line in result.stdout.splitlines())
        for fmt, digest in digests.items():
            assert remote[fmt] == digest, (
                f"{name}: {fmt} tree-export bytes differ across interpreter restart "
                f"(base-order compound assembly is not hash-independent)"
            )

    return check


# --- Tree-export sweeps over the goldens (split across test_export_tree_*) --------


class TreeExportSweep:
    """The per-golden ``POST /api/v1/export/tree`` checks (docs/GEOMETRY-QA.md
    gap #8), shared by test_export_tree_{a,b}.py.

    They were test_export.py's tree sweeps, five cases per golden and nearly all
    of that module's time: it alone outgrew a pytest shard (a shard packs whole
    files), so the sweeps are halved by golden like the restart gates, and the
    bodies live here because importlib mode keeps the halves from sharing a
    module.
    """

    def __init__(
        self,
        assert_roundtrip_preserved: Callable[
            [str, ShapeProperties, ShapeProperties], None
        ],
    ) -> None:
        self._client = TestClient(app)
        self._assert_roundtrip_preserved = assert_roundtrip_preserved

    @staticmethod
    def request(model_path: Path, fmt: ExportFormat) -> ExportTreeRequest:
        """A tree-export request from a golden's ``EvaluateTreeRequest``."""
        tree = EvaluateTreeRequest.model_validate_json(
            model_path.read_text(encoding="utf-8")
        )
        return ExportTreeRequest.model_validate(
            {**tree.model_dump(mode="json"), "format": fmt}
        )

    def post(self, request: ExportTreeRequest) -> httpx.Response:
        return self._client.post(
            "/api/v1/export/tree", json=request.model_dump(mode="json")
        )

    def headers(self, model_path: Path, fmt: ExportFormat) -> None:
        request = self.request(model_path, fmt)
        response = self.post(request)

        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == EXPORT_MEDIA_TYPES[fmt]
        filename = export_tree_filename(request)
        if golden_refusals(model_path):  # a feature is missing: the name says so
            filename = filename.replace(f".{fmt}", f"-partial.{fmt}")
        assert (
            response.headers["content-disposition"]
            == f'attachment; filename="{filename}"'
        )
        assert len(response.content) > 0

    def step_roundtrip(self, model_path: Path, tmp_path: Path) -> None:
        name = model_path.parent.name
        response = self.post(self.request(model_path, "step"))

        assert response.status_code == 200, response.text
        assert response.content.startswith(STEP_MAGIC), (
            f"{name}: not a STEP part 21 file"
        )

        step_path = tmp_path / f"{name}.step"
        step_path.write_bytes(response.content)
        imported = import_step(step_path)
        solids = imported.solids()
        # A multi-body golden (§MB-0) exports as a multi-solid STEP; re-measure
        # the whole imported body set (one Solid, or a Compound of the solids)
        # so the round-trip covers multi-body parts too.
        assert solids, f"{name}: expected at least 1 solid after import, got 0"
        reimported_shape = solids[0] if len(solids) == 1 else Compound(list(solids))
        reimported = measure_shape(reimported_shape)

        original = measure_shape(
            build_model_solid(
                load_model_request(model_path.read_text(encoding="utf-8"))
            )
        )
        self._assert_roundtrip_preserved(name, reimported, original)

    def deterministic_in_process(self, model_path: Path, fmt: ExportFormat) -> None:
        request = self.request(model_path, fmt)
        first = self.post(request)
        second = self.post(request)

        assert first.content == second.content, (
            f"{model_path.parent.name}: {fmt} tree-export bytes differ between runs"
        )


@pytest.fixture(scope="session")
def _tree_export_sweep(
    assert_roundtrip_preserved: Callable[[str, ShapeProperties, ShapeProperties], None],
) -> TreeExportSweep:
    return TreeExportSweep(assert_roundtrip_preserved)


@pytest.fixture(scope="session")
def assert_tree_export_headers(
    _tree_export_sweep: TreeExportSweep,
) -> Callable[[Path, ExportFormat], None]:
    return _tree_export_sweep.headers


@pytest.fixture(scope="session")
def assert_tree_step_export_roundtrip(
    _tree_export_sweep: TreeExportSweep,
) -> Callable[[Path, Path], None]:
    return _tree_export_sweep.step_roundtrip


@pytest.fixture(scope="session")
def assert_tree_export_deterministic_in_process(
    _tree_export_sweep: TreeExportSweep,
) -> Callable[[Path, ExportFormat], None]:
    return _tree_export_sweep.deterministic_in_process


# --- Fresh-interpreter golden rebuild (split across test_goldens_restart_*) -------

#: Rebuilds a request (JSON on stdin) in a pristine interpreter and reports
#: the GLB digest + metadata, emulating a worker-process restart.
_GOLDEN_RESTART_PROBE = """\
import hashlib
import json
import sys

from geometry.harness import evaluate_model, load_model_request

glb, metadata = evaluate_model(
    load_model_request(sys.stdin.read()), json.loads(sys.argv[1])
)
print(hashlib.sha256(glb).hexdigest())
print(metadata.model_dump_json())
"""


@pytest.fixture(scope="session")
def assert_golden_rebuild_restart_stable() -> Callable[[Path], None]:
    """Fresh-interpreter rebuild (worker-restart emulation, RESEARCH §9) of a
    golden's ``model.json`` must produce the same GLB bytes and metadata as
    this process. Moved out of test_goldens.py, which owns the expectations
    schema; the refusals are read raw here because that module validates them.
    """

    def check(model_path: Path) -> None:
        name = model_path.parent.name
        request = load_model_request(model_path.read_text(encoding="utf-8"))
        expected = json.loads(
            (model_path.parent / "expected.json").read_text(encoding="utf-8")
        )
        refusals = {r["feature_id"]: r["code"] for r in expected.get("refusals", [])}
        glb, metadata = evaluate_model(request, refusals)

        result = subprocess.run(
            [sys.executable, "-c", _GOLDEN_RESTART_PROBE, json.dumps(refusals)],
            input=request.model_dump_json(),
            capture_output=True,
            text=True,
            timeout=120,
        )
        assert result.returncode == 0, f"{name}: restart probe failed:\n{result.stderr}"

        remote_digest, remote_metadata = result.stdout.splitlines()
        assert remote_digest == hashlib.sha256(glb).hexdigest(), (
            f"{name}: GLB bytes differ across interpreter restart"
        )
        assert remote_metadata == metadata.model_dump_json(), (
            f"{name}: metadata differs across interpreter restart"
        )

    return check
