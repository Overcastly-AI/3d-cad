"""gateway.body_limits — request-body caps before routing and auth.

The audit finding: an unauthenticated 32 MB POST cost 749 MB before the 401.
These tests pin the three tiers (small, large-after-auth, self-capped uploads),
the method-keyed exemption that closes the PATCH bypass, the tier membership
against the OpenAPI schema, and nginx's agreement with all of it.
"""

import asyncio
import json
import re
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from gateway.body_limits import (
    LARGE_BODY_MAX_BYTES,
    LARGE_BODY_ROUTES,
    ONE_PART_TREE_BODY_BYTES,
    SELF_CAPPED_UPLOADS,
    SMALL_BODY_MAX_BYTES,
)
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from gateway.step_import import MAX_STEP_UPLOAD_BYTES
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    EvaluatedInstance,
)
from loft_wire.features import (
    EvaluatedFeatureInput,
    FeatureCreate,
    FeatureMutationResponse,
    FeatureResponse,
    ImportFeature,
    ImportParamsV1,
)
from loft_wire.loft_file import MAX_LOFT_UPLOAD_BYTES
from py_kit import REQUEST_ID_HEADER, REQUEST_TOO_LARGE_CODE
from py_kit.db import async_dsn
from py_kit.routes import iter_api_routes, route_operations
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"
REPO_ROOT = Path(__file__).resolve().parents[3]
NGINX_CONF = REPO_ROOT / "deploy" / "docker" / "web" / "nginx.conf"
_MIB = 1024 * 1024
NOW = datetime(2026, 7, 13, 12, 0, 0, tzinfo=UTC)
PART = uuid.UUID("00000000-0000-0000-0000-0000000000b0")

Handler = Callable[[httpx.Request], httpx.Response]


async def _create_schema(url: str) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await engine.dispose()


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path}/gateway.db"
    asyncio.run(_create_schema(url))
    return url


def _unreachable(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"nothing may go upstream: {request.method} {request.url}")


def _client(
    db_url: str, *, documents: Handler = _unreachable, geometry: Handler = _unreachable
) -> TestClient:
    settings = GatewaySettings(
        geometry_url="http://geometry.internal:8002",
        documents_url="http://documents.internal:8001",
        postgres_url=db_url,
        loft_env="dev",
        jwt_secret=TEST_JWT_SECRET,
    )
    app = build_app(
        settings,
        documents_transport=httpx.MockTransport(documents),
        geometry_transport=httpx.MockTransport(geometry),
    )
    return TestClient(app, raise_server_exceptions=False)


def _register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _chunks(data: bytes, size: int = 64 * 1024) -> Iterator[bytes]:
    for start in range(0, len(data), size):
        yield data[start : start + size]


def _assert_413(response: httpx.Response, max_bytes: int) -> None:
    assert response.status_code == 413, response.text[:300]
    error = response.json()["error"]
    assert error["code"] == REQUEST_TOO_LARGE_CODE
    assert error["details"]["max_bytes"] == max_bytes
    assert error["request_id"] == response.headers[REQUEST_ID_HEADER]


_OVER_SMALL = b"x" * (SMALL_BODY_MAX_BYTES + 1)
_JSON = {"Content-Type": "application/json"}


# --- the small cap, before auth -----------------------------------------------


@pytest.mark.parametrize("chunked", [False, True])
def test_anonymous_oversize_post_is_413_before_auth(db_url: str, chunked: bool) -> None:
    content = _chunks(_OVER_SMALL) if chunked else _OVER_SMALL
    with _client(db_url) as client:
        response = client.post("/api/v1/parts", content=content, headers=_JSON)
    _assert_413(response, SMALL_BODY_MAX_BYTES)


def test_under_the_cap_still_reaches_auth(db_url: str) -> None:
    with _client(db_url) as client:
        response = client.post("/api/v1/parts", json={"name": "x" * 1000})
    assert response.status_code == 401


# --- the upload exemption is per METHOD ----------------------------------------

_UPLOAD_PATHS = (
    f"/api/v1/parts/{PART}/features/import",
    "/api/v1/parts/import",
    "/api/v1/assemblies/import",
)


@pytest.mark.parametrize("path", _UPLOAD_PATHS)
@pytest.mark.parametrize("chunked", [False, True])
def test_patch_on_an_upload_path_is_capped(
    db_url: str, path: str, chunked: bool
) -> None:
    """The review's bypass: PATCH on these paths is an UPDATE route, not the
    upload, and must get the small cap before auth."""
    content = _chunks(_OVER_SMALL) if chunked else _OVER_SMALL
    with _client(db_url) as client:
        response = client.patch(path, content=content, headers=_JSON)
    _assert_413(response, SMALL_BODY_MAX_BYTES)


@pytest.mark.parametrize("path", _UPLOAD_PATHS)
def test_post_upload_authenticates_before_reading(db_url: str, path: str) -> None:
    """Exempt from the middleware, the upload still answers 401 first."""
    with _client(db_url) as client:
        response = client.post(path, content=_OVER_SMALL)
    assert response.status_code == 401


def _echo_import(seen: list[FeatureCreate]) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        body = FeatureCreate.model_validate_json(request.content)
        seen.append(body)
        assert isinstance(body.feature, ImportFeature)
        response = FeatureMutationResponse(
            feature=FeatureResponse(
                id=uuid.uuid4(),
                part_id=PART,
                order_index=0,
                name=body.name,
                feature=body.feature,
                rolled_back=False,
                created_at=NOW,
                updated_at=NOW,
            ),
            tree_version=body.expected_tree_version + 1,
        )
        return httpx.Response(201, content=response.model_dump_json())

    return handler


def _step(size: int) -> str:
    header = "ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n"
    line = "#1=CARTESIAN_POINT('',(0.,0.,0.));\n"
    return header + line * ((size - len(header)) // len(line) + 1)


def test_step_upload_over_the_small_cap_succeeds(db_url: str) -> None:
    seen: list[FeatureCreate] = []
    step = _step(5 * _MIB)
    with _client(db_url, documents=_echo_import(seen)) as client:
        bearer = _register(client)
        response = client.post(
            f"/api/v1/parts/{PART}/features/import?expected_tree_version=0",
            content=step.encode(),
            headers=bearer,
        )
    assert response.status_code == 201, response.text[:300]
    assert len(seen) == 1


# --- the large tier, after auth -------------------------------------------------


def test_part_with_a_step_import_over_4_mib(db_url: str) -> None:
    """A FeatureCreate carrying inline STEP is a tree body: 64 MiB, signed in."""
    seen: list[FeatureCreate] = []
    create = FeatureCreate(
        name="Imported STEP",
        feature=ImportFeature(
            type="import",
            version=1,
            params=ImportParamsV1(kind="inline", format="step", data=_step(6 * _MIB)),
        ),
        expected_tree_version=0,
    )
    body = create.model_dump_json().encode()
    assert len(body) > SMALL_BODY_MAX_BYTES
    with _client(db_url, documents=_echo_import(seen)) as client:
        _assert_413(
            client.post(f"/api/v1/parts/{PART}/features", content=body, headers=_JSON),
            SMALL_BODY_MAX_BYTES,
        )
        bearer = _register(client)
        response = client.post(
            f"/api/v1/parts/{PART}/features",
            content=body,
            headers={**bearer, **_JSON},
        )
    assert response.status_code == 201, response.text[:300]
    assert len(seen) == 1


def _large_assembly() -> EvaluateAssemblyRequest:
    """500 instances, each with its part's tree inline (an imported STEP)."""
    step = _step(12 * 1024)
    return EvaluateAssemblyRequest(
        assembly_id=uuid.uuid4(),
        version=1,
        instances=[
            EvaluatedInstance(
                instance_id=uuid.uuid4(),
                part_key=f"{uuid.uuid4()}@tip",
                features=[
                    EvaluatedFeatureInput(
                        id=uuid.uuid4(),
                        feature=ImportFeature(
                            type="import",
                            version=1,
                            params=ImportParamsV1(
                                kind="inline", format="step", data=step
                            ),
                        ),
                    )
                ],
                grounded=index == 0,
            )
            for index in range(500)
        ],
    )


def test_large_assembly_evaluates_when_signed_in(db_url: str) -> None:
    request = _large_assembly()
    body = request.model_dump_json().encode()
    assert len(body) > SMALL_BODY_MAX_BYTES
    seen: list[int] = []

    def geometry(upstream: httpx.Request) -> httpx.Response:
        seen.append(len(upstream.content))
        result = EvaluateAssemblyResult(
            assembly_id=request.assembly_id,
            version=1,
            instances=[],
            status="well_constrained",
        )
        return httpx.Response(200, content=result.model_dump_json())

    url = "/api/v1/geometry/assembly/evaluate"
    with _client(db_url, geometry=geometry) as client:
        # Anonymous, or with a forged token: the small cap, before auth.
        _assert_413(client.post(url, content=body, headers=_JSON), SMALL_BODY_MAX_BYTES)
        forged = {"Authorization": "Bearer not.a.token", **_JSON}
        _assert_413(
            client.post(url, content=body, headers=forged), SMALL_BODY_MAX_BYTES
        )
        bearer = _register(client)
        response = client.post(url, content=body, headers={**bearer, **_JSON})
        assert response.status_code == 200, response.text[:300]
        # Over the large cap, even signed in, streamed without a length.
        oversize = _chunks(b"x" * (LARGE_BODY_MAX_BYTES + 1), size=4 * _MIB)
        _assert_413(
            client.post(url, content=oversize, headers={**bearer, **_JSON}),
            LARGE_BODY_MAX_BYTES,
        )
    assert len(seen) == 1


# --- the tables against the app ------------------------------------------------


_REF = re.compile(r'"\$ref": "#/components/schemas/([^"]+)"')


def _schema_refs(schemas: dict[str, Any], node: object) -> set[str]:
    """Every component schema *node* reaches, transitively."""
    seen: set[str] = set()
    pending = _REF.findall(json.dumps(node))
    while pending:
        name: str = pending.pop()
        if name not in seen:
            seen.add(name)
            pending.extend(_REF.findall(json.dumps(schemas[name])))
    return seen


def _openapi(db_url: str) -> tuple[FastAPI, dict[str, Any]]:
    settings = GatewaySettings(
        postgres_url=db_url, loft_env="dev", jwt_secret=TEST_JWT_SECRET
    )
    app = build_app(settings)
    return app, app.openapi()


#: Schema types whose presence makes a body large: a tree, a spline-bearing
#: sketch, inline STEP.
_LARGE_MARKERS = {"EvaluatedFeatureInput", "ImportParamsV1", "SketchSpline"}


def test_large_tier_is_exactly_the_routes_that_carry_trees(db_url: str) -> None:
    _, spec = _openapi(db_url)
    schemas: dict[str, Any] = spec["components"]["schemas"]
    paths: dict[str, dict[str, dict[str, Any]]] = spec["paths"]
    derived = {
        (method.upper(), path)
        for path, item in paths.items()
        for method, operation in item.items()
        if "requestBody" in operation
        and _schema_refs(schemas, operation["requestBody"]) & _LARGE_MARKERS
    }
    assert len(derived) >= 14
    assert derived == set(LARGE_BODY_ROUTES)


def test_listed_operations_exist_and_uploads_are_raw(db_url: str) -> None:
    app, spec = _openapi(db_url)
    operations = route_operations(iter_api_routes(app))
    assert set(LARGE_BODY_ROUTES) <= operations
    assert set(SELF_CAPPED_UPLOADS) <= operations
    paths: dict[str, dict[str, dict[str, Any]]] = spec["paths"]
    for method, path in SELF_CAPPED_UPLOADS:
        content = paths[path][method.lower()]["requestBody"]["content"]
        assert set(content) == {"application/octet-stream"}


def test_caps_cover_the_real_bounds() -> None:
    assert SELF_CAPPED_UPLOADS[("POST", "/api/v1/assemblies/import")] == (
        MAX_STEP_UPLOAD_BYTES
    )
    assert SELF_CAPPED_UPLOADS[("POST", "/api/v1/parts/import")] == (
        MAX_LOFT_UPLOAD_BYTES
    )
    assert LARGE_BODY_MAX_BYTES >= ONE_PART_TREE_BODY_BYTES
    assert SMALL_BODY_MAX_BYTES < LARGE_BODY_MAX_BYTES


# --- nginx agrees ---------------------------------------------------------------

_LOCATION = re.compile(r"^\s*location\s+(=|~)?\s*(\S+)\s*\{", re.MULTILINE)


def _nginx_locations() -> tuple[int, list[tuple[str, str, int, bool]]]:
    """(the /api/ default cap, [(kind, pattern, cap, post_only)]) in bytes."""
    text = NGINX_CONF.read_text()
    start = text.index("location /api/ {")
    api = text[start : text.index("\n    }\n", start)]
    default = re.search(r"client_max_body_size\s+(\d+)m;", api)
    assert default is not None
    nested: list[tuple[str, str, int, bool]] = []
    for match in _LOCATION.finditer(api, 1):
        block = api[match.end() : api.index("\n        }", match.end())]
        cap = re.search(r"client_max_body_size\s+(\d+)m;", block)
        if cap is None:
            continue
        post_only = re.search(r"limit_except\s+POST\s*\{\s*deny all;\s*\}", block)
        nested.append(
            (
                match.group(1) or "",
                match.group(2),
                int(cap.group(1)) * _MIB,
                bool(post_only),
            )
        )
    return int(default.group(1)) * _MIB, nested


def _sample(path: str) -> str:
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


def _nginx_cap(path: str) -> tuple[int, bool]:
    default, nested = _nginx_locations()
    for kind, pattern, cap, post_only in nested:
        if (kind == "=" and pattern == path) or (
            kind == "~" and re.search(pattern, path)
        ):
            return cap, post_only
    return default, False


def test_nginx_agrees_with_the_gateway() -> None:
    default, nested = _nginx_locations()
    assert default == SMALL_BODY_MAX_BYTES
    assert len(nested) >= 4
    for _, path in LARGE_BODY_ROUTES:
        assert _nginx_cap(_sample(path)) == (LARGE_BODY_MAX_BYTES, False), path
    for (_, path), cap in SELF_CAPPED_UPLOADS.items():
        assert _nginx_cap(_sample(path)) == (cap, True), path
    assert _nginx_cap("/api/v1/parts") == (SMALL_BODY_MAX_BYTES, False)
    assert _nginx_cap("/api/v1/geometry/tessellate") == (SMALL_BODY_MAX_BYTES, False)
