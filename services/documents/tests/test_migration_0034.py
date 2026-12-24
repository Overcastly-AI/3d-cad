"""documents alembic 0034: what a released drawing stores. Offline DDL and a real
up/down/up on a populated Postgres."""

import asyncio
import io
from collections.abc import Callable
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from py_kit.db import async_dsn
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

_OWNER = "6f3f6b64-0000-4000-8000-0000000340cc"


def _offline_sql(
    alembic_ini: Path,
    monkeypatch: pytest.MonkeyPatch,
    revision_range: str,
    *,
    downgrade: bool = False,
) -> str:
    """Render migrations offline (``--sql``) — no database involved."""
    monkeypatch.setenv("POSTGRES_URL", "postgresql://loft:unused@db.invalid/loft")
    buffer = io.StringIO()
    config = Config(str(alembic_ini), output_buffer=buffer)
    if downgrade:
        command.downgrade(config, revision_range, sql=True)
    else:
        command.upgrade(config, revision_range, sql=True)
    return buffer.getvalue()


async def _scalar_rows(url: str, statement: str) -> list[tuple[object, ...]]:
    engine = create_async_engine(async_dsn(url))
    try:
        async with engine.begin() as connection:
            result = await connection.execute(sa.text(statement))
            return [tuple(row) for row in result] if result.returns_rows else []
    finally:
        await engine.dispose()


def test_0034_offline_sql_is_additive(
    alembic_ini: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sql = _offline_sql(alembic_ini, monkeypatch, "0033:0034")
    for column in (
        "revisions JSONB;",
        "general_tolerance JSONB;",
        "dimension_unit VARCHAR(8);",
    ):
        assert f"ALTER TABLE sheets ADD COLUMN {column}" in sql
    assert "WHERE projection <> 'section'" in sql
    assert "UPDATE " not in sql.replace("UPDATE alembic_version", "")
    assert "DELETE " not in sql


_DRAWING = "6f3f6b64-0000-4000-8000-0000000340aa"
_SHEET = "6f3f6b64-0000-4000-8000-0000000340bb"


def _insert_view(url: str, projection: str, order: int) -> None:
    asyncio.run(
        _scalar_rows(
            url,
            "INSERT INTO views (id, sheet_id, ref_document_id, ref_document_kind, "
            "projection, scale_num, scale_den, pos_x_mm, pos_y_mm, order_index) VALUES "
            f"(gen_random_uuid(), '{_SHEET}', gen_random_uuid(), 'part', "
            f"'{projection}', 1, 1, 50, 50, {order})",
        )
    )


def test_0034_up_down_up_on_a_populated_database(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    """An old sheet comes through unchanged and sets nothing new; a sheet then holds
    several sections but still one front; the downgrade keeps the first section."""
    alembic_runner(pg_url, "0033", downgrade=True)

    def rows(statement: str) -> list[tuple[object, ...]]:
        return asyncio.run(_scalar_rows(pg_url, statement))

    rows(
        "INSERT INTO drawings (id, owner_id, name, doc_version) "
        f"VALUES ('{_DRAWING}', '{_OWNER}', 'Bracket', 4)"
    )
    rows(
        "INSERT INTO sheets (id, drawing_id, name, size, orientation, projection, "
        f"title_block, order_index) VALUES ('{_SHEET}', '{_DRAWING}', 'Sheet 1', "
        "'A3', 'landscape', 'third_angle', '{\"title\": \"Bracket\"}', 0)"
    )
    _insert_view(pg_url, "front", 0)
    _insert_view(pg_url, "section", 1)
    sheet = (
        f"SELECT name, size, title_block, updated_at FROM sheets WHERE id='{_SHEET}'"
    )
    views = (
        "SELECT projection, order_index FROM views "
        f"WHERE sheet_id = '{_SHEET}' ORDER BY order_index"
    )
    before = rows(sheet)
    assert len(before) == 1

    alembic_runner(pg_url, "0034")
    assert rows(sheet) == before
    new = (
        "SELECT revisions, general_tolerance, dimension_unit FROM sheets "
        f"WHERE id = '{_SHEET}'"
    )
    assert rows(new) == [(None, None, None)]
    _insert_view(pg_url, "section", 2)
    _insert_view(pg_url, "right", 3)
    with pytest.raises(IntegrityError, match="uq_views_sheet_projection"):
        _insert_view(pg_url, "front", 4)

    alembic_runner(pg_url, "0033", downgrade=True)
    assert rows(views) == [("front", 0), ("section", 1), ("right", 2)]
    assert rows(sheet) == before
    with pytest.raises(IntegrityError, match="uq_views_sheet_projection"):
        _insert_view(pg_url, "section", 3)

    alembic_runner(pg_url, "head")
    assert rows(new) == [(None, None, None)]
    rows(f"DELETE FROM drawings WHERE id = '{_DRAWING}'")
