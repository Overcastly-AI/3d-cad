"""``/api/v1/settings``: each user's own settings.

Pinned here: defaults until chosen; a change touches only what it names; a
browser's older settings move in once and never over the account's own.
"""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy as sa
from documents.db import Base
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.user_settings import UserSettings, UserSettingsUpdate
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

_AS_OWNER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000040aa"}
_AS_OTHER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000040bb"}
_DEFAULTS = UserSettings().model_dump(mode="json")
_PATH = "/api/v1/settings"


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


def _ok(response: Any) -> dict[str, Any]:
    assert response.status_code == 200, response.text
    return response.json()


def _get(client: TestClient, headers: Any = _AS_OWNER) -> dict[str, Any]:
    return _ok(client.get(_PATH, headers=headers))


def test_an_update_has_a_field_for_every_setting() -> None:
    assert set(UserSettingsUpdate.model_fields) == set(UserSettings.model_fields)


def test_a_change_touches_only_what_it_names(client: TestClient) -> None:
    assert _get(client) == {"settings": _DEFAULTS, "stored": False}
    _ok(client.patch(_PATH, json={"new_document_unit": "in"}, headers=_AS_OWNER))
    # A window that was opened before the first change makes another.
    after = _ok(client.patch(_PATH, json={"invert_zoom": True}, headers=_AS_OWNER))
    want = {**_DEFAULTS, "new_document_unit": "in", "invert_zoom": True}
    assert after == {"settings": want, "stored": True}
    assert _get(client) == after
    assert _get(client, _AS_OTHER) == {"settings": _DEFAULTS, "stored": False}


def test_a_browsers_settings_move_in_once(client: TestClient) -> None:
    first = {"new_document_unit": "in", "display_style": "shaded"}
    moved = _ok(client.post(f"{_PATH}/adopt", json=first, headers=_AS_OWNER))
    assert moved == {"settings": {**_DEFAULTS, **first}, "stored": True}
    # An older browser, later.
    late = {"new_document_unit": "ft", "invert_zoom": True}
    answer = _ok(client.post(f"{_PATH}/adopt", json=late, headers=_AS_OWNER))
    assert answer == moved


def test_an_older_browser_never_replaces_a_choice_on_the_account(
    client: TestClient,
) -> None:
    # Back to the default is a choice too.
    mine = _ok(client.patch(_PATH, json={"new_document_unit": "mm"}, headers=_AS_OWNER))
    late = client.post(
        f"{_PATH}/adopt", json={"new_document_unit": "ft"}, headers=_AS_OWNER
    )
    assert _ok(late) == mine


def test_junk_is_refused_and_a_newer_servers_value_reads_as_the_default(
    client: TestClient, url: str
) -> None:
    for bad in ({"new_document_unit": "furlong"}, {"invert_zoom": "yes"}):
        assert client.patch(_PATH, json=bad, headers=_AS_OWNER).status_code == 422
    assert _get(client)["stored"] is False
    _ok(client.patch(_PATH, json={"pan_speed": "fast"}, headers=_AS_OWNER))
    engine = sa.create_engine(url)
    with engine.begin() as connection:
        connection.execute(
            sa.text(
                "UPDATE user_settings SET chosen = "
                '\'{"display_style": "cartoon", "pan_speed": "fast", "later": 1}\''
            )
        )
    engine.dispose()
    assert _get(client)["settings"] == {**_DEFAULTS, "pan_speed": "fast"}
