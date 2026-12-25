"""End-to-end sketch flow over REAL HTTP — the BACKLOG #3 acceptance gate.

Boots the actual three-service stack (documents + geometry + gateway, real
uvicorn servers on loopback ports, SQLite stores) and drives the full loop a
client sees: register → create part → create a sketch feature → evaluate →
solved geometry back in ``FeatureResult.data``. No mock transports anywhere —
the gateway's upstream clients cross real sockets to the other two services.

The sketch is the design doc's §6 worked example (40 x 25 mm rectangle on
XY), benchmark-constrained as in RESEARCH §2 (all corners coincident,
horizontal/vertical on all sides, two driving dimensions, one anchor →
DOF 0). Corner assertions use the documented solver benchmark tolerance
(1e-9 mm, tests/test_sketch_solver.py in services/geometry) — not an ad-hoc
epsilon.
"""

import asyncio
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any, NamedTuple

import httpx2 as httpx
import pytest
from documents.main import DocumentsSettings
from documents.main import build_app as build_documents_app
from gateway.db import Base as GatewayBase
from gateway.main import GatewaySettings
from gateway.main import build_app as build_gateway_app
from geometry.main import build_app as build_geometry_app
from loft_wire.features import EvaluateTreeResult
from loft_wire.incomplete import INCOMPLETE_HEADER
from loft_wire.omitted_occurrences import decode_omitted_header
from loft_wire.sketch import SketchLine
from py_kit.db import async_dsn
from py_kit.loopback import LoopbackServer
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "e2e-test-jwt-secret-0123456789abcdef"

#: Documented solver benchmark tolerance (mm) — see module docstring.
RECTANGLE_TOLERANCE_MM = 1e-9


def _sketch_params() -> dict[str, Any]:
    """§6 rectangle, benchmark-constrained; entities drawn deliberately
    sloppily — the solver, not the input, must land the analytic corners."""

    def line(
        eid: str, start: tuple[float, float], end: tuple[float, float]
    ) -> dict[str, Any]:
        return {
            "id": eid,
            "kind": "line",
            "start": {"x": start[0], "y": start[1]},
            "end": {"x": end[0], "y": end[1]},
        }

    def coincident(a: tuple[str, str], b: tuple[str, str]) -> dict[str, Any]:
        return {
            "kind": "coincident",
            "a": {"entity": a[0], "point": a[1]},
            "b": {"entity": b[0], "point": b[1]},
        }

    return {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [
            line("e1", (0.0, 0.0), (38.0, 1.0)),
            line("e2", (39.0, 0.5), (41.0, 24.0)),
            line("e3", (40.5, 26.0), (-1.0, 25.5)),
            line("e4", (0.5, 24.5), (-0.5, 1.0)),
        ],
        "constraints": [
            coincident(("e1", "end"), ("e2", "start")),
            coincident(("e2", "end"), ("e3", "start")),
            coincident(("e3", "end"), ("e4", "start")),
            coincident(("e4", "end"), ("e1", "start")),
            {"kind": "horizontal", "entity": "e1"},
            {"kind": "vertical", "entity": "e2"},
            {"kind": "horizontal", "entity": "e3"},
            {"kind": "vertical", "entity": "e4"},
            {"kind": "distance", "entity": "e1", "value_mm": 40.0},
            {"kind": "distance", "entity": "e2", "value_mm": 25.0},
            {"kind": "fixed", "point": {"entity": "e1", "point": "start"}},
        ],
    }


#: Analytic corners of the solved rectangle (see test_sketch_solver.py).
EXPECTED_CORNERS: dict[str, tuple[tuple[float, float], tuple[float, float]]] = {
    "e1": ((0.0, 0.0), (40.0, 0.0)),
    "e2": ((40.0, 0.0), (40.0, 25.0)),
    "e3": ((40.0, 25.0), (0.0, 25.0)),
    "e4": ((0.0, 25.0), (0.0, 0.0)),
}


async def _create_gateway_schema(url: str) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(GatewayBase.metadata.create_all)
    await engine.dispose()


async def _create_documents_schema(url: str) -> None:
    # Local import: keep the module-level namespace free of a second Base.
    from documents.db import Base as DocumentsBase

    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(DocumentsBase.metadata.create_all)
    await engine.dispose()


class Stack(NamedTuple):
    """Base URLs of the booted stack (geometry exposed for byte-identity
    checks against the gateway's mesh proxy — never for product traffic)."""

    gateway_url: str
    geometry_url: str


@pytest.fixture(scope="module")
def stack(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Stack]:
    """The booted three-service stack (real uvicorn servers on loopback)."""
    tmp_path: Path = tmp_path_factory.mktemp("evaluate-e2e")
    documents_db = f"sqlite:///{tmp_path}/documents.db"
    gateway_db = f"sqlite:///{tmp_path}/gateway.db"
    asyncio.run(_create_documents_schema(documents_db))
    asyncio.run(_create_gateway_schema(gateway_db))

    # Each server holds its port from construction on (see py_kit.loopback):
    # no probe-then-rebind window for another process to take it.
    documents = LoopbackServer(
        build_documents_app(DocumentsSettings(postgres_url=documents_db))
    )
    geometry = LoopbackServer(build_geometry_app())
    gateway = LoopbackServer(
        build_gateway_app(
            GatewaySettings(
                geometry_url=geometry.url,
                documents_url=documents.url,
                postgres_url=gateway_db,
                loft_env="dev",
                jwt_secret=TEST_JWT_SECRET,
            )
        )
    )
    servers = [documents, geometry, gateway]
    try:
        for server in servers:
            server.start()
        yield Stack(gateway_url=gateway.url, geometry_url=geometry.url)
    finally:
        for server in reversed(servers):
            server.stop()


def _assert_solved_rectangle(result: EvaluateTreeResult, width_mm: float) -> None:
    (feature,) = result.features
    assert feature.status == "ok", feature
    solved = feature.data
    assert solved is not None
    assert solved.kind == "solved_sketch"
    assert solved.status == "converged"
    assert solved.dof == 0
    assert [entity.id for entity in solved.entities] == ["e1", "e2", "e3", "e4"]
    scale = width_mm / 40.0
    for entity in solved.entities:
        assert isinstance(entity, SketchLine)
        (ex1, ey1), (ex2, ey2) = EXPECTED_CORNERS[entity.id]
        assert entity.start.x == pytest.approx(ex1 * scale, abs=RECTANGLE_TOLERANCE_MM)
        assert entity.start.y == pytest.approx(ey1, abs=RECTANGLE_TOLERANCE_MM)
        assert entity.end.x == pytest.approx(ex2 * scale, abs=RECTANGLE_TOLERANCE_MM)
        assert entity.end.y == pytest.approx(ey2, abs=RECTANGLE_TOLERANCE_MM)


def test_sketch_create_update_solve_end_to_end(stack: Stack) -> None:
    """create part → add sketch feature → evaluate → solved §6 corners in
    ``response.data``; then update the sketch and re-evaluate — the solved
    geometry follows the edit. Every hop is a real HTTP request."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        register = client.post(
            "/api/v1/auth/register",
            json={"email": "eng@example.com", "password": "hunter2-passphrase"},
        )
        assert register.status_code == 201, register.text
        bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}

        part = client.post("/api/v1/parts", json={"name": "demo-block"}, headers=bearer)
        assert part.status_code == 201, part.text
        part_id = part.json()["id"]

        created = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Sketch1",
                "feature": {"type": "sketch", "version": 1, "params": _sketch_params()},
                "expected_tree_version": 0,
            },
            headers=bearer,
        )
        assert created.status_code == 201, created.text
        feature_id = created.json()["feature"]["id"]
        tree_version = created.json()["tree_version"]

        evaluated = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert evaluated.status_code == 200, evaluated.text
        result = EvaluateTreeResult.model_validate(evaluated.json())
        assert result.tree_version == tree_version
        assert result.last_good_feature_id is not None
        assert str(result.last_good_feature_id) == feature_id
        assert result.mesh_glb_id is None  # sketches are not body-affecting
        _assert_solved_rectangle(result, width_mm=40.0)

        # Update the driving dimension (40 → 60 mm) and solve again: the
        # sketch API round-trips edits into new solved geometry.
        params = _sketch_params()
        params["constraints"][8] = {
            "kind": "distance",
            "entity": "e1",
            "value_mm": 60.0,
        }
        updated = client.patch(
            f"/api/v1/parts/{part_id}/features/{feature_id}",
            json={
                "expected_tree_version": tree_version,
                "feature": {"type": "sketch", "version": 1, "params": params},
            },
            headers=bearer,
        )
        assert updated.status_code == 200, updated.text

        re_evaluated = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert re_evaluated.status_code == 200, re_evaluated.text
        _assert_solved_rectangle(
            EvaluateTreeResult.model_validate(re_evaluated.json()), width_mm=60.0
        )


def test_conflicting_sketch_surfaces_solver_status_not_a_crash(
    stack: Stack,
) -> None:
    """Acceptance: a conflicting sketch comes back as a per-feature
    ``FeatureError`` (HTTP 200) through the whole real stack."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        register = client.post(
            "/api/v1/auth/register",
            json={"email": "eng2@example.com", "password": "hunter2-passphrase"},
        )
        assert register.status_code == 201, register.text
        bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}

        part = client.post(
            "/api/v1/parts", json={"name": "broken-block"}, headers=bearer
        )
        assert part.status_code == 201, part.text
        part_id = part.json()["id"]

        conflicting: dict[str, Any] = {
            "plane": {"kind": "datum_plane", "plane": "XY"},
            "entities": [
                {
                    "id": "e1",
                    "kind": "line",
                    "start": {"x": 0.0, "y": 0.0},
                    "end": {"x": 10.0, "y": 0.0},
                }
            ],
            "constraints": [
                {"kind": "fixed", "point": {"entity": "e1", "point": "start"}},
                {"kind": "fixed", "point": {"entity": "e1", "point": "end"}},
                {"kind": "distance", "entity": "e1", "value_mm": 25.0},
            ],
        }
        created = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Sketch1",
                "feature": {"type": "sketch", "version": 1, "params": conflicting},
                "expected_tree_version": 0,
            },
            headers=bearer,
        )
        assert created.status_code == 201, created.text

        evaluated = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert evaluated.status_code == 200, evaluated.text
        result = EvaluateTreeResult.model_validate(evaluated.json())
        (feature,) = result.features
        assert feature.status == "error"
        assert feature.error is not None
        assert feature.error.code == "sketch_conflicting"
        assert feature.data is None
        assert result.last_good_feature_id is None


def test_extruded_body_mesh_reaches_browser_through_gateway(stack: Stack) -> None:
    """The extrude closes the loop to the viewport: sketch → extrude →
    evaluate yields a ``mesh_glb_id``, and the gateway mesh proxy serves the
    exact bytes the geometry service holds (§7.8 content-addressed GLB). This
    is the path that was computed-but-invisible before the proxy landed."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        register = client.post(
            "/api/v1/auth/register",
            json={"email": "eng3@example.com", "password": "hunter2-passphrase"},
        )
        assert register.status_code == 201, register.text
        bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}

        part = client.post("/api/v1/parts", json={"name": "solid"}, headers=bearer)
        assert part.status_code == 201, part.text
        part_id = part.json()["id"]

        sketch = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Sketch1",
                "feature": {"type": "sketch", "version": 1, "params": _sketch_params()},
                "expected_tree_version": 0,
            },
            headers=bearer,
        )
        assert sketch.status_code == 201, sketch.text
        sketch_id = sketch.json()["feature"]["id"]
        tree_version = sketch.json()["tree_version"]

        extruded = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Extrude1",
                "feature": {
                    "type": "extrude",
                    "version": 1,
                    "params": {
                        "profile": {"kind": "feature", "feature_id": sketch_id},
                        "distance_mm": 10.0,
                        "operation": "add",
                        "direction": "normal",
                    },
                },
                "expected_tree_version": tree_version,
            },
            headers=bearer,
        )
        assert extruded.status_code == 201, extruded.text

        evaluated = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert evaluated.status_code == 200, evaluated.text
        result = EvaluateTreeResult.model_validate(evaluated.json())
        assert result.mesh_glb_id is not None  # a body was produced
        assert result.mesh_glb_id.startswith("sha256:")
        assert result.properties is not None
        # §6 worked example: 40x25 profile extruded 10 mm.
        assert result.properties.volume == pytest.approx(10_000.0, abs=1e-6)

        # The gateway proxy serves the browser a valid GLB...
        via_gateway = client.get(
            f"/api/v1/geometry/meshes/{result.mesh_glb_id}", headers=bearer
        )
        assert via_gateway.status_code == 200, via_gateway.text
        assert via_gateway.content[:4] == b"glTF"

    # ...and it is byte-identical to what the geometry service itself holds
    # (the proxy adds auth + routing, never re-encodes the artifact).
    with httpx.Client(base_url=stack.geometry_url, timeout=30.0) as geometry:
        direct = geometry.get(f"/api/v1/meshes/{result.mesh_glb_id}")
        assert direct.status_code == 200, direct.text
    assert via_gateway.content == direct.content


def _seed_extruded_part(
    client: httpx.Client, email: str, name: str = "exportable"
) -> tuple[dict[str, str], str]:
    """Register, create a part, and add sketch + extrude — returns (auth, id)."""
    register = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "hunter2-passphrase"},
    )
    assert register.status_code == 201, register.text
    bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}
    return bearer, _seed_extruded_part_for(client, bearer, name)


def _seed_extruded_part_for(
    client: httpx.Client, bearer: dict[str, str], name: str
) -> str:
    """The same sketch + extrude seed for an ALREADY-registered caller, so a
    test can own two parts (the export-collision case) without two accounts."""
    part = client.post("/api/v1/parts", json={"name": name}, headers=bearer)
    assert part.status_code == 201, part.text
    part_id = part.json()["id"]

    sketch = client.post(
        f"/api/v1/parts/{part_id}/features",
        json={
            "name": "Sketch1",
            "feature": {"type": "sketch", "version": 1, "params": _sketch_params()},
            "expected_tree_version": 0,
        },
        headers=bearer,
    )
    assert sketch.status_code == 201, sketch.text
    sketch_id = sketch.json()["feature"]["id"]
    tree_version = sketch.json()["tree_version"]

    extruded = client.post(
        f"/api/v1/parts/{part_id}/features",
        json={
            "name": "Extrude1",
            "feature": {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": sketch_id},
                    "distance_mm": 10.0,
                    "operation": "add",
                    "direction": "normal",
                },
            },
            "expected_tree_version": tree_version,
        },
        headers=bearer,
    )
    assert extruded.status_code == 201, extruded.text
    return part_id


def test_part_export_carries_the_part_name_end_to_end(stack: Stack) -> None:
    """The exported file is named after the PART — filename AND STEP PRODUCT.

    Audit N4's last hop: geometry has honoured ``ExportTreeRequest.name`` since
    2026-07-31, but the gateway never SET it, so every download still fell back
    to ``part-<uuid>.step`` containing ``PRODUCT('SOLID')`` — a file a vendor
    cannot identify. Asserted against the EXPORTED BYTES and the real response
    header (this repo's standard: a claim about an export is checked against the
    export), over the same real three-service HTTP stack as the rest of this
    module."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        bearer, part_id = _seed_extruded_part(
            client, "n4-name@example.com", "Motor Mount Bracket"
        )

        step = client.post(
            f"/api/v1/parts/{part_id}/export", params={"format": "step"}, headers=bearer
        )
        assert step.status_code == 200, step.text
        assert (
            step.headers["content-disposition"]
            == 'attachment; filename="motor-mount-bracket.step"'
        )
        # The bytes themselves, not just the header: OCCT's default is
        # PRODUCT('SOLID'), so this string can only come from the name we set.
        assert b"PRODUCT('Motor Mount Bracket'" in step.content
        assert b"PRODUCT('SOLID'" not in step.content

        # STL carries no product names, but it IS named after the part.
        stl = client.post(
            f"/api/v1/parts/{part_id}/export", params={"format": "stl"}, headers=bearer
        )
        assert stl.status_code == 200, stl.text
        assert (
            stl.headers["content-disposition"]
            == 'attachment; filename="motor-mount-bracket.stl"'
        )

        # Two of the SAME caller's parts exported in a row land as two files in
        # Downloads, not one overwriting the other.
        other_id = _seed_extruded_part_for(client, bearer, "Spindle Cap")
        other = client.post(
            f"/api/v1/parts/{other_id}/export",
            params={"format": "step"},
            headers=bearer,
        )
        assert other.status_code == 200, other.text
        assert (
            other.headers["content-disposition"]
            == 'attachment; filename="spindle-cap.step"'
        )
        assert b"PRODUCT('Spindle Cap'" in other.content

        # A foreign caller still cannot read the name through the export route:
        # the second documents fetch the name costs is auth-scoped like the
        # first, so an unowned part is a 404, never a leaked document name.
        intruder = client.post(
            "/api/v1/auth/register",
            json={"email": "n4-intruder@example.com", "password": "hunter2-passphrase"},
        )
        assert intruder.status_code == 201, intruder.text
        stolen = client.post(
            f"/api/v1/parts/{part_id}/export",
            params={"format": "step"},
            headers={"Authorization": f"Bearer {intruder.json()['access_token']}"},
        )
        assert stolen.status_code == 404, stolen.text
        assert b"Motor Mount Bracket" not in stolen.content


def test_part_export_downloads_evaluated_body_through_gateway(stack: Stack) -> None:
    """Export-from-tree end to end: sketch + extrude a part, then download it
    as STEP and STL through the gateway. The gateway aggregates documents
    (evaluation-ready tree) → geometry (tree export) and streams the file the
    engineer modeled — not a bare primitive. Every hop is real HTTP."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        bearer, part_id = _seed_extruded_part(client, "export@example.com")

        step = client.post(
            f"/api/v1/parts/{part_id}/export", params={"format": "step"}, headers=bearer
        )
        assert step.status_code == 200, step.text
        assert step.headers["content-type"] == "model/step"
        assert "attachment; filename=" in step.headers["content-disposition"]
        # A valid STEP AP214 part 21 file (the exact B-rep of the modeled body).
        assert step.content.startswith(b"ISO-10303-21")

        stl = client.post(
            f"/api/v1/parts/{part_id}/export", params={"format": "stl"}, headers=bearer
        )
        assert stl.status_code == 200, stl.text
        assert stl.headers["content-type"] == "model/stl"
        # Binary STL: 84-byte header (80 + uint32 count) + 50 bytes per facet.
        assert len(stl.content) >= 84

    # Auth is enforced: no bearer → 401, never a leaked download.
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as anon:
        unauth = anon.post(f"/api/v1/parts/{part_id}/export", params={"format": "step"})
        assert unauth.status_code == 401, unauth.text


def _seed_l_bracket(
    client: httpx.Client, email: str, name: str
) -> tuple[dict[str, str], str]:
    """Register and build the audit's L-bracket: sketch -> base flange -> edge flange.

    The SAME part the geometry goldens carry (50 x 20 base flange, 2 mm gauge, R3,
    K 0.44, one 30 mm edge flange at 90 deg), authored through the REAL API so the
    flat-pattern export below is exercised on a part a user could actually have
    made — feature ids assigned by documents, references rewritten as a client must.
    """
    register = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "hunter2-passphrase"},
    )
    assert register.status_code == 201, register.text
    bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}

    part = client.post("/api/v1/parts", json={"name": name}, headers=bearer)
    assert part.status_code == 201, part.text
    part_id = part.json()["id"]

    def add(payload: dict[str, Any], version: int) -> tuple[str, int]:
        created = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={**payload, "expected_tree_version": version},
            headers=bearer,
        )
        assert created.status_code == 201, created.text
        body = created.json()
        return body["feature"]["id"], body["tree_version"]

    def line(
        eid: str, start: tuple[float, float], end: tuple[float, float]
    ) -> dict[str, Any]:
        return {
            "id": eid,
            "kind": "line",
            "start": {"x": start[0], "y": start[1]},
            "end": {"x": end[0], "y": end[1]},
        }

    sketch_id, version = add(
        {
            "name": "Blank",
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": [
                        line("e1", (0.0, 0.0), (50.0, 0.0)),
                        line("e2", (50.0, 0.0), (50.0, 20.0)),
                        line("e3", (50.0, 20.0), (0.0, 20.0)),
                        line("e4", (0.0, 20.0), (0.0, 0.0)),
                    ],
                    "constraints": [],
                },
            },
        },
        0,
    )
    base_id, version = add(
        {
            "name": "Base flange",
            "feature": {
                "type": "sheet_metal_base_flange",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": sketch_id},
                    "thickness_mm": 2.0,
                    "bend_radius_mm": 3.0,
                    "k_factor": 0.44,
                },
            },
        },
        version,
    )
    add(
        {
            "name": "Edge flange",
            "feature": {
                "type": "sheet_metal_edge_flange",
                "version": 1,
                "params": {
                    "edge": {
                        "kind": "subshape",
                        "feature_id": base_id,
                        "subshape_type": "edge",
                        "selector": {
                            "selector_version": 1,
                            "signature": {
                                "subshape_type": "edge",
                                "curve": "line",
                                "end_a": {"x": 50.0, "y": 0.0, "z": 2.0},
                                "end_b": {"x": 50.0, "y": 20.0, "z": 2.0},
                                "midpoint": {"x": 50.0, "y": 10.0, "z": 2.0},
                                "length_mm": 20.0,
                            },
                        },
                    },
                    "flange_length_mm": 30.0,
                    "bend_angle_deg": 90.0,
                },
            },
        },
        version,
    )
    return bearer, part_id


def test_flat_pattern_dxf_is_one_action_from_a_part(stack: Stack) -> None:
    """AUDIT-PRODUCT F-2a end to end: a cut path from a PART, no drawing needed.

    The point of the ticket is the number of STEPS, so this test is about the route
    existing at the part rather than about the geometry (which the geometry suite
    measures): register, model an L-bracket, POST once, receive a DXF named after
    the part. Before this there was no such call — the only flat pattern available
    was a drawing sheet the operator stripped by hand, every revision.
    """
    with httpx.Client(base_url=stack.gateway_url, timeout=60.0) as client:
        bearer, part_id = _seed_l_bracket(client, "flatdxf@example.com", "L Bracket")

        exported = client.post(
            f"/api/v1/parts/{part_id}/flat-pattern.dxf", headers=bearer
        )
        assert exported.status_code == 200, exported.text
        assert exported.headers["content-type"] == "image/vnd.dxf"
        # Named after the PART, with the -flat qualifier so a fabricator's Downloads
        # folder tells the cut path apart from a drawing export of the same part.
        assert (
            exported.headers["content-disposition"]
            == 'attachment; filename="l-bracket-flat.dxf"'
        )
        # A real DXF carrying ONLY cut geometry. The drawing-sheet export of the
        # same part stamps "LOFT . PART DRAWING" and a TITLE layer, so their absence
        # is the cheapest end-to-end proof that this is not the sheet in disguise.
        text = exported.content.decode("cp1252")
        assert text.lstrip().startswith("0\nSECTION")
        assert "LOFT" not in text
        assert "TITLE" not in text
        assert "VISIBLE" in text
        assert "BEND" in text
        assert INCOMPLETE_HEADER not in exported.headers

        # A failed feature later: the blank is still cut, and every file of the
        # part says that it is not the whole part (RESEARCH §39).
        tree = client.get(f"/api/v1/parts/{part_id}/features", headers=bearer).json()
        added = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Impossible round",
                "expected_tree_version": tree["tree_version"],
                "feature": {
                    "type": "fillet",
                    "version": 1,
                    "params": {
                        "radius_mm": 500.0,
                        "edges": {"kind": "all_edges"},
                    },
                },
            },
            headers=bearer,
        )
        assert added.status_code == 201, added.text
        for method, path, filename in (
            ("POST", "flat-pattern.dxf", "l-bracket-flat-partial.dxf"),
            ("POST", "export?format=step", "l-bracket-partial.step"),
            ("GET", "export.loft", "l-bracket.loft"),  # the tree in it is whole
        ):
            file = client.request(
                method, f"/api/v1/parts/{part_id}/{path}", headers=bearer
            )
            assert file.status_code == 200, file.text
            [part] = decode_omitted_header(file.headers[INCOMPLETE_HEADER]).parts
            assert part.name == "L Bracket"
            assert f'"{filename}"' in file.headers["content-disposition"]

    # Auth is real: an anonymous caller gets nothing.
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as anon:
        assert anon.post(f"/api/v1/parts/{part_id}/flat-pattern.dxf").status_code == 401


def test_flat_pattern_dxf_refuses_a_part_that_is_not_sheet_metal(stack: Stack) -> None:
    """A typed 422 through the gateway, never an empty file.

    An empty DXF is a VALID file, so a shop that received one could not tell "this
    part is not sheet metal" from "the export broke" — the refusal has to reach the
    wire as an envelope with a code a client can branch on.
    """
    with httpx.Client(base_url=stack.gateway_url, timeout=60.0) as client:
        bearer, part_id = _seed_extruded_part(client, "flatdxf2@example.com", "solid")
        refused = client.post(
            f"/api/v1/parts/{part_id}/flat-pattern.dxf", headers=bearer
        )
        assert refused.status_code == 422, refused.text
        assert refused.json()["error"]["code"].startswith("flat_pattern_")
        assert "SECTION" not in refused.text


def test_part_export_sketch_only_is_clean_error_through_gateway(stack: Stack) -> None:
    """A part with no body-affecting feature exports as a 422
    ``tree_export_failed`` envelope re-surfaced through the gateway — never a
    500 or a partial file."""
    with httpx.Client(base_url=stack.gateway_url, timeout=30.0) as client:
        register = client.post(
            "/api/v1/auth/register",
            json={"email": "export2@example.com", "password": "hunter2-passphrase"},
        )
        assert register.status_code == 201, register.text
        bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}

        part = client.post("/api/v1/parts", json={"name": "sketchy"}, headers=bearer)
        assert part.status_code == 201, part.text
        part_id = part.json()["id"]

        sketch = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Sketch1",
                "feature": {
                    "type": "sketch",
                    "version": 1,
                    "params": _sketch_params(),
                },
                "expected_tree_version": 0,
            },
            headers=bearer,
        )
        assert sketch.status_code == 201, sketch.text

        exported = client.post(
            f"/api/v1/parts/{part_id}/export", params={"format": "step"}, headers=bearer
        )
        assert exported.status_code == 422, exported.text
        assert exported.json()["error"]["code"] == "tree_export_failed"


def test_evaluate_before_previews_the_input_body_without_writing(
    stack: Stack,
) -> None:
    """FILLET-EDIT-REPICK: ``?before=<fillet>`` serves the body the fillet is
    built on over the real stack, and is a READ. The stored stop and
    ``tree_version`` do not move (a reload mid-edit cannot leave the part rolled
    back), the mesh is the SAME content-addressed GLB a real rollback to the
    preceding feature produces, and another user cannot preview the part."""
    with httpx.Client(base_url=stack.gateway_url, timeout=60.0) as client:
        bearer, part_id = _seed_extruded_part(client, "edit-preview@example.com")
        tree = client.get(f"/api/v1/parts/{part_id}/features", headers=bearer)
        assert tree.status_code == 200, tree.text
        filleted = client.post(
            f"/api/v1/parts/{part_id}/features",
            json={
                "name": "Fillet1",
                "feature": {
                    "type": "fillet",
                    "version": 1,
                    "params": {
                        "edges": {"kind": "axis_parallel", "axis": "Z"},
                        "radius_mm": 2.0,
                    },
                },
                "expected_tree_version": tree.json()["tree_version"],
            },
            headers=bearer,
        )
        assert filleted.status_code == 201, filleted.text
        fillet_id = filleted.json()["feature"]["id"]

        def stored() -> tuple[int, str | None, list[str]]:
            response = client.get(f"/api/v1/parts/{part_id}/features", headers=bearer)
            assert response.status_code == 200, response.text
            body = response.json()
            return (
                body["tree_version"],
                body["rollback_feature_id"],
                [feature["id"] for feature in body["features"]],
            )

        before_state = stored()
        version, bar, (_, extrude_id, _) = before_state
        assert bar is None

        preview = client.post(
            f"/api/v1/parts/{part_id}/evaluate",
            params={"before": fillet_id},
            headers=bearer,
        )
        assert preview.status_code == 200, preview.text
        previewed = EvaluateTreeResult.model_validate(preview.json())
        assert [str(f.feature_id) for f in previewed.features][-1] == extrude_id
        assert previewed.mesh_glb_id is not None
        assert previewed.properties is not None
        assert previewed.properties.volume == pytest.approx(10_000.0, abs=1e-6)
        assert previewed.tree_version == version
        assert stored() == before_state  # read-only: no bar move, no bump

        # Owner-scoped like every part route: a stranger learns nothing.
        stranger = client.post(
            "/api/v1/auth/register",
            json={"email": "edit-snoop@example.com", "password": "hunter2-passphrase"},
        )
        assert stranger.status_code == 201, stranger.text
        snoop = client.post(
            f"/api/v1/parts/{part_id}/evaluate",
            params={"before": fillet_id},
            headers={"Authorization": f"Bearer {stranger.json()['access_token']}"},
        )
        assert snoop.status_code == 404, snoop.text
        assert snoop.json()["error"]["code"] == "part_not_found"

        # The tip is the filleted body, so the preview really was cut short...
        tip = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert tip.status_code == 200, tip.text
        tip_result = EvaluateTreeResult.model_validate(tip.json())
        assert tip_result.mesh_glb_id != previewed.mesh_glb_id

        # ...and it is exactly the body a REAL rollback to the extrude gives.
        moved = client.put(
            f"/api/v1/parts/{part_id}/rollback",
            json={"expected_tree_version": version, "rollback_feature_id": extrude_id},
            headers=bearer,
        )
        assert moved.status_code == 200, moved.text
        rolled = client.post(f"/api/v1/parts/{part_id}/evaluate", headers=bearer)
        assert rolled.status_code == 200, rolled.text
        rolled_result = EvaluateTreeResult.model_validate(rolled.json())
        assert rolled_result.mesh_glb_id == previewed.mesh_glb_id
        assert rolled_result.properties == previewed.properties


def _solid_names(step: bytes) -> list[str]:
    """Every ``MANIFOLD_SOLID_BREP``'s name, in file order, decoded."""
    return [
        name.decode("utf-8")
        for name in re.findall(rb"MANIFOLD_SOLID_BREP\('((?:[^']|'')*)'", step)
    ]


def test_a_part_export_names_each_member_body_and_keeps_a_rename(
    stack: Stack,
) -> None:
    """BODY-NAMES over the real stack: a 12 ft wall's thirteen bodies reach
    the STEP file named after the wall and member ("Front wall · Stud 3"),
    as Fusion names its bodies, and a rename stored on the part wins. The
    part stays one PRODUCT named after the part."""
    with httpx.Client(base_url=stack.gateway_url, timeout=120.0) as client:
        register = client.post(
            "/api/v1/auth/register",
            json={"email": "body-names@example.com", "password": "hunter2-passphrase"},
        )
        assert register.status_code == 201, register.text
        bearer = {"Authorization": f"Bearer {register.json()['access_token']}"}
        part = client.post(
            "/api/v1/parts", json={"name": "Wall panel"}, headers=bearer
        ).json()
        wall = client.post(
            f"/api/v1/parts/{part['id']}/features",
            json={
                "name": "Front wall",
                "feature": {
                    "type": "custom",
                    "version": 1,
                    "params": {
                        "plugin_id": "loft.wall",
                        "plugin_version": "1.1.0",
                        "inputs": {},
                    },
                },
                "expected_tree_version": 0,
            },
            headers=bearer,
        )
        assert wall.status_code == 201, wall.text

        def export() -> bytes:
            response = client.post(
                f"/api/v1/parts/{part['id']}/export",
                params={"format": "step"},
                headers=bearer,
            )
            assert response.status_code == 200, response.text
            return response.content

        named = _solid_names(export())
        assert len(named) == 13
        assert named.count("Front wall · Stud 3") == 1
        assert sorted(n for n in named if "plate" in n) == [
            "Front wall · Bottom plate",
            "Front wall · Top plate 1",
            "Front wall · Top plate 2",
        ]
        assert all(n.startswith("Front wall · ") for n in named)
        assert export() == export()  # deterministic, names and all

        members = wall.json()["feature"]["feature"]["params"]["expansion"]
        stud = next(m for m in members if m["role"] == "stud" and m["index"] == 2)
        renamed = client.patch(
            f"/api/v1/parts/{part['id']}",
            json={
                "expected_tree_version": wall.json()["tree_version"],
                "body_names": [{"base_feature_id": stud["id"], "name": "King stud"}],
            },
            headers=bearer,
        )
        assert renamed.status_code == 200, renamed.text
        step = export()
        names = _solid_names(step)
        assert "King stud" in names
        assert "Front wall · Stud 3" not in names
        assert step.count(b"PRODUCT('Wall panel'") == 1

        # APPEARANCE: a body's colour, stored on the part, reaches its solid.
        assert b"COLOUR_RGB" not in step
        coloured = client.patch(
            f"/api/v1/parts/{part['id']}",
            json={
                "expected_tree_version": renamed.json()["tree_version"],
                "appearances": [
                    {
                        "base_feature_id": stud["id"],
                        "finish": "custom",
                        "color": "#336699",
                    }
                ],
            },
            headers=bearer,
        )
        assert coloured.status_code == 200, coloured.text
        step = export()
        assert step.count(b"COLOUR_RGB(") == 1
        assert "King stud" in _solid_names(step)

        # APPEARANCE-PER-FACE: one face of it in its own colour, over the body's.
        found = client.post(
            "/api/v1/geometry/appearance",
            json={
                "tree": client.get(
                    f"/api/v1/parts/{part['id']}/evaluation-request", headers=bearer
                ).json(),
                "with_faces": True,
            },
            headers=bearer,
        )
        assert found.status_code == 200, found.text
        look = {**found.json()["faces"][0], "finish": "custom", "color": "#c0392b"}
        painted = client.patch(
            f"/api/v1/parts/{part['id']}",
            json={
                "expected_tree_version": coloured.json()["tree_version"],
                "face_appearances": [look],
            },
            headers=bearer,
        )
        assert painted.status_code == 200, painted.text
        assert painted.json()["face_appearances"] == [look]
        assert export().count(b"COLOUR_RGB(") == 2
