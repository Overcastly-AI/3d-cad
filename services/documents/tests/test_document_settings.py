"""Document settings: length unit, mass unit and decimals, on parts and
assemblies. Display only, saved with the document: one change is one undo step,
and a copy, a version and a ``.loft`` file carry them."""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy as sa
from documents.db import Base
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.loft_file import LoftTree
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

_AS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000040cc"}
SET = {
    "length_unit": "in",
    "mass_unit": "oz",
    "decimal_places": 2,
    "size_display": "fractions",
    "fraction_denominator": 32,
    "significant_digits": 6,
}
FRESH = {
    "length_unit": "mm",
    "mass_unit": "auto",
    "decimal_places": "auto",
    "size_display": "decimals",
    "fraction_denominator": 16,
    "significant_digits": 4,
}
VERSION_KEY = {"parts": "expected_tree_version", "assemblies": "expected_version"}


async def _create_schema(url: str) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await engine.dispose()


@pytest.fixture
def url(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path / 'documents.db'}"
    asyncio.run(_create_schema(url))
    return url


@pytest.fixture
def client(url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=url))) as test_client:
        yield test_client


def _ok(response: Any) -> Any:
    assert response.status_code in (200, 201), response.text
    return response.json()


def _read(client: TestClient, kind: str, id_: str) -> dict[str, Any]:
    body = _ok(client.get(f"/api/v1/{kind}/{id_}", headers=_AS))
    return body.get("assembly", body)


def _shown(body: dict[str, Any]) -> dict[str, Any]:
    return {name: body[name] for name in FRESH}


def _make(client: TestClient, kind: str) -> str:
    return _ok(client.post(f"/api/v1/{kind}", json={"name": "Lid"}, headers=_AS))["id"]


def _version(body: dict[str, Any], kind: str) -> int:
    return body["tree_version" if kind == "parts" else "doc_version"]


def _change(client: TestClient, kind: str, id_: str, **changes: Any) -> dict[str, Any]:
    version = _version(_read(client, kind, id_), kind)
    body = {VERSION_KEY[kind]: version, **changes}
    return _ok(client.patch(f"/api/v1/{kind}/{id_}", json=body, headers=_AS))


def _step(client: TestClient, kind: str, id_: str, way: str) -> None:
    version = _version(_read(client, kind, id_), kind)
    body = {VERSION_KEY[kind]: version}
    _ok(client.post(f"/api/v1/{kind}/{id_}/{way}", json=body, headers=_AS))


@pytest.mark.parametrize("kind", ["parts", "assemblies"])
def test_each_change_is_one_undo_step(client: TestClient, kind: str) -> None:
    id_ = _make(client, kind)
    states = [_shown(_read(client, kind, id_))]
    assert states == [FRESH]
    for name, value in SET.items():
        states.append(_shown(_change(client, kind, id_, **{name: value})))
    states.append(_shown(_change(client, kind, id_, decimal_places="auto")))
    assert states[-2] == SET
    assert states[-1] == {**SET, "decimal_places": "auto"}
    for state in reversed(states[:-1]):
        _step(client, kind, id_, "undo")
        assert _shown(_read(client, kind, id_)) == state
    for state in states[1:]:
        _step(client, kind, id_, "redo")
        assert _shown(_read(client, kind, id_)) == state


@pytest.mark.parametrize("kind", ["parts", "assemblies"])
def test_the_first_change_undoes_over_a_history_from_before(
    client: TestClient, url: str, kind: str
) -> None:
    """The snapshot to go back to was written before these settings existed."""
    id_ = _make(client, kind)
    _change(client, kind, id_, length_unit="cm")
    engine = sa.create_engine(url)
    table = "part_snapshots" if kind == "parts" else "assembly_snapshots"
    with engine.begin() as connection:
        connection.execute(
            sa.text(
                f"UPDATE {table} SET state = "
                "json_remove(state, '$.mass_unit', '$.decimal_places', "
                "'$.size_display', '$.fraction_denominator', '$.significant_digits')"
            )
        )
    engine.dispose()
    _change(client, kind, id_, decimal_places=3)
    _step(client, kind, id_, "undo")
    assert _shown(_read(client, kind, id_)) == {**FRESH, "length_unit": "cm"}


@pytest.mark.parametrize("kind", ["parts", "assemblies"])
def test_a_stale_window_and_junk_are_refused(client: TestClient, kind: str) -> None:
    id_ = _make(client, kind)
    _change(client, kind, id_, mass_unit="kg")
    path = f"/api/v1/{kind}/{id_}"
    for body in (
        {VERSION_KEY[kind]: 0, "decimal_places": 1},
        {VERSION_KEY[kind]: 1, "decimal_places": 9},
        {VERSION_KEY[kind]: 1, "decimal_places": True},
        {VERSION_KEY[kind]: 1, "mass_unit": "stone"},
        {VERSION_KEY[kind]: 1, "size_display": "thirds"},
        {VERSION_KEY[kind]: 1, "fraction_denominator": 3},
        {VERSION_KEY[kind]: 1, "significant_digits": 1},
        {VERSION_KEY[kind]: 1, "significant_digits": 9},
        {VERSION_KEY[kind]: 1},
    ):
        assert client.patch(path, json=body, headers=_AS).status_code == 422
    assert _shown(_read(client, kind, id_)) == {**FRESH, "mass_unit": "kg"}


@pytest.mark.parametrize("kind", ["parts", "assemblies"])
def test_a_copy_has_them(client: TestClient, kind: str) -> None:
    id_ = _make(client, kind)
    _change(client, kind, id_, **SET)
    copy = _ok(client.post(f"/api/v1/{kind}/{id_}/duplicate", headers=_AS))
    assert _shown(copy) == SET


def test_a_version_keeps_them_and_its_restore_is_undone(client: TestClient) -> None:
    id_ = _make(client, "parts")
    _change(client, "parts", id_, **SET)
    path = f"/api/v1/parts/{id_}"
    _ok(client.post(f"{path}/versions", json={"name": "A"}, headers=_AS))
    _change(client, "parts", id_, **{**FRESH, "decimal_places": 0})
    now = _read(client, "parts", id_)
    _ok(
        client.post(
            f"{path}/versions/1/restore",
            json={"expected_tree_version": now["tree_version"]},
            headers=_AS,
        )
    )
    assert _shown(_read(client, "parts", id_)) == SET
    _step(client, "parts", id_, "undo")
    assert _shown(_read(client, "parts", id_)) == _shown(now)


def test_a_loft_tree_leaves_them_out_while_automatic_and_reads_without_them() -> None:
    old: dict[str, Any] = {"name": "Lid", "length_unit": "in", "features": []}
    tree = LoftTree.model_validate(old)
    assert (tree.mass_unit, tree.decimal_places) == ("auto", "auto")
    assert not (FRESH.keys() - {"length_unit"}) & tree.model_dump(mode="json").keys()
    new = LoftTree.model_validate({**old, "mass_unit": "lb", "decimal_places": 0})
    assert LoftTree.model_validate_json(new.model_dump_json()) == new
    assert new.model_dump(mode="json")["decimal_places"] == 0
    all_set = LoftTree.model_validate({**old, **SET})
    assert LoftTree.model_validate_json(all_set.model_dump_json()) == all_set
    assert SET.items() <= all_set.model_dump(mode="json").items()


@pytest.mark.parametrize("kind", ["parts", "assemblies"])
def test_a_document_is_made_with_the_sizes_it_is_asked_to_show(
    client: TestClient, kind: str
) -> None:
    asked = {name: value for name, value in SET.items() if name != "mass_unit"}
    body = {"name": "Stud", **asked}
    made = _ok(client.post(f"/api/v1/{kind}", json=body, headers=_AS))
    assert _shown(made) == {**SET, "mass_unit": "auto"}
