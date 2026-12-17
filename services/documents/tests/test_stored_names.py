"""Names stored before the names rule (:mod:`loft_wire.names`) read back clean.

New names refuse control, bidi and line-separator characters; a name already
in the database is cleaned on read (``documents.db.StoredName``), each such
character becoming a space. These seed one straight into the rows, as an older
build stored it, and read it back through every surface that used to fail:
the part, the tree, the body names (a 500) and the ``.loft`` tree.
"""

import asyncio
import uuid
from collections.abc import Iterator
from typing import Any

import pytest
import sqlalchemy as sa
from documents import custom_features
from documents.db import Feature, Part
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_plugins import PluginRegistry
from loft_plugins.testing_deck import DECK_B1
from loft_wire.body_names import PartBodyNames
from loft_wire.loft_file import LoftTree
from loft_wire.names import has_unsafe_name_chars
from loft_wire.parts import PRINCIPAL_HEADER, PartResponse
from py_kit.db import async_dsn, enable_sqlite_foreign_keys
from sqlalchemy.ext.asyncio import create_async_engine

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000000e1"}

DECK: dict[str, Any] = {
    "type": "custom",
    "version": 1,
    "params": {"plugin_id": "test.deck_b1", "plugin_version": "1.0.0", "inputs": {}},
}

#: Postgres refuses NUL in text, so an older build could not have stored one;
#: these it could.
BAD_PART = "Deck\x07\u202e"
BAD_FEATURE = "Back\tdeck\u2028x\x85"


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as c:
        yield c


@pytest.fixture
def deck_plugin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(custom_features, "PLUGINS", PluginRegistry([DECK_B1]))


def _seed(url: str, part_id: str, feature_id: str) -> None:
    async def write() -> None:
        engine = create_async_engine(async_dsn(url))
        enable_sqlite_foreign_keys(engine)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    sa.update(Part)
                    .where(Part.id == uuid.UUID(part_id))
                    .values(name=BAD_PART)
                )
                await connection.execute(
                    sa.update(Feature)
                    .where(Feature.id == uuid.UUID(feature_id))
                    .values(name=BAD_FEATURE)
                )
                stored = (
                    await connection.execute(
                        sa.text("SELECT name FROM features WHERE name LIKE 'Back%'")
                    )
                ).scalar_one()
                # The raw column still holds it: nothing was migrated.
                assert stored == BAD_FEATURE
        finally:
            await engine.dispose()

    asyncio.run(write())


def test_new_names_refuse_unsafe_characters(client: TestClient) -> None:
    for name in ("a\x00b", "a\nb", "a\x7fb", "a\x9bb", "a\u202eb", "a\u2029b"):
        response = client.post("/api/v1/parts", json={"name": name}, headers=HEADERS)
        assert response.status_code == 422, (name, response.text)


def test_stored_unsafe_names_read_back_clean(
    client: TestClient, any_db_url: str, deck_plugin: None
) -> None:
    del deck_plugin
    created = client.post(
        "/api/v1/parts", json={"name": "Deck", "length_unit": "in"}, headers=HEADERS
    )
    assert created.status_code == 201, created.text
    part_id = str(created.json()["id"])
    added = client.post(
        f"/api/v1/parts/{part_id}/features",
        json={"name": "Back deck", "feature": DECK, "expected_tree_version": 0},
        headers=HEADERS,
    )
    assert added.status_code == 201, added.text
    feature_id = str(added.json()["feature"]["id"])
    _seed(any_db_url, part_id, feature_id)

    part = client.get(f"/api/v1/parts/{part_id}", headers=HEADERS)
    assert part.status_code == 200, part.text
    assert PartResponse.model_validate_json(part.content).name == "Deck  "

    tree = client.get(f"/api/v1/parts/{part_id}/features", headers=HEADERS)
    assert tree.status_code == 200, tree.text
    assert tree.json()["features"][0]["name"] == "Back deck x "

    # Was a 500: the member body names are built from the feature name.
    bodies = client.get(f"/api/v1/parts/{part_id}/body-names", headers=HEADERS)
    assert bodies.status_code == 200, bodies.text
    names = [b.name for b in PartBodyNames.model_validate_json(bodies.content).bodies]
    assert names
    assert all(name.startswith("Back deck x ") for name in names)
    assert not any(has_unsafe_name_chars(name) for name in names)

    loft = client.get(f"/api/v1/parts/{part_id}/loft-tree", headers=HEADERS)
    assert loft.status_code == 200, loft.text
    loft_tree = LoftTree.model_validate_json(loft.content)
    assert loft_tree.name == "Deck"
    assert loft_tree.features[0].name == "Back deck x"

    # The cleaned name echoes back in an update without a 422.
    version = PartResponse.model_validate_json(part.content).tree_version
    echoed = client.patch(
        f"/api/v1/parts/{part_id}/features/{feature_id}",
        json={"name": "Back deck x ", "expected_tree_version": version},
        headers=HEADERS,
    )
    assert echoed.status_code == 200, echoed.text
