"""documents alembic 0035: a sheet's own scale and a view's alignment. Offline DDL and
a real up/down/up on a populated Postgres."""

import asyncio
import io
from collections.abc import Callable
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

_OWNER = "6f3f6b64-0000-4000-8000-0000000350cc"
_DRAWING = "6f3f6b64-0000-4000-8000-0000000350aa"
_SHEET = "6f3f6b64-0000-4000-8000-0000000350bb"
_EMPTY = "6f3f6b64-0000-4000-8000-0000000350dd"


def test_0035_offline_sql_is_additive(
    alembic_ini: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("POSTGRES_URL", "postgresql://loft:unused@db.invalid/loft")
    buffer = io.StringIO()
    config = Config(str(alembic_ini), output_buffer=buffer)
    command.upgrade(config, "0034:0035", sql=True)
    sql = buffer.getvalue()
    for table, column in (
        ("sheets", "scale_num INTEGER;"),
        ("sheets", "scale_den INTEGER;"),
        ("views", "aligned BOOLEAN;"),
    ):
        assert f"ALTER TABLE {table} ADD COLUMN {column}" in sql
    # Only a sheet nothing is drawn on is written to.
    [written] = [
        line
        for line in sql.splitlines()
        if line.startswith("UPDATE") and "alembic_version" not in line
    ]
    assert written.startswith("UPDATE sheets SET dimension_unit = 'mm'")
    assert "NOT EXISTS (SELECT 1 FROM views" in written
    assert "DELETE " not in sql


def test_0035_up_down_up_on_a_populated_database(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    """Existing sheets and views come through unchanged, up and down."""

    def rows(statement: str) -> list[tuple[object, ...]]:
        async def run() -> list[tuple[object, ...]]:
            engine = create_async_engine(async_dsn(pg_url))
            try:
                async with engine.begin() as connection:
                    result = await connection.execute(sa.text(statement))
                    return [tuple(r) for r in result] if result.returns_rows else []
            finally:
                await engine.dispose()

        return asyncio.run(run())

    alembic_runner(pg_url, "0034", downgrade=True)
    rows(
        "INSERT INTO drawings (id, owner_id, name, doc_version) "
        f"VALUES ('{_DRAWING}', '{_OWNER}', 'Bracket', 4)"
    )
    rows(
        "INSERT INTO sheets (id, drawing_id, name, size, orientation, projection, "
        f"title_block, order_index) VALUES ('{_SHEET}', '{_DRAWING}', 'Sheet 1', "
        "'A3', 'landscape', 'third_angle', '{}', 0)"
    )
    rows(
        "INSERT INTO views (id, sheet_id, ref_document_id, ref_document_kind, "
        "projection, scale_num, scale_den, pos_x_mm, pos_y_mm, auto_place, "
        f"order_index) VALUES (gen_random_uuid(), '{_SHEET}', gen_random_uuid(), "
        "'part', 'front', 1, 2, 50, 60, false, 0)"
    )
    rows(
        "INSERT INTO sheets (id, drawing_id, name, size, orientation, projection, "
        f"title_block, order_index) VALUES ('{_EMPTY}', '{_DRAWING}', 'Sheet 2', "
        "'A3', 'landscape', 'third_angle', '{}', 1)"
    )
    sheet = f"SELECT name, size, updated_at FROM sheets WHERE id = '{_SHEET}'"
    view = (
        "SELECT id, scale_num, scale_den, pos_x_mm, pos_y_mm, auto_place, updated_at "
        f"FROM views WHERE sheet_id = '{_SHEET}'"
    )
    before = rows(sheet), rows(view)
    assert len(before[1]) == 1

    alembic_runner(pg_url, "0035")
    assert (rows(sheet), rows(view)) == before
    # An empty sheet keeps meaning millimetres when an inch part lands on it.
    units = "SELECT name, dimension_unit FROM sheets ORDER BY order_index"
    assert rows(units) == [("Sheet 1", None), ("Sheet 2", "mm")]
    new = (
        "SELECT s.scale_num, s.scale_den, v.aligned FROM sheets s JOIN views v "
        f"ON v.sheet_id = s.id WHERE s.id = '{_SHEET}'"
    )
    assert rows(new) == [(None, None, None)]
    rows(f"UPDATE sheets SET scale_num = 1, scale_den = 5 WHERE id = '{_SHEET}'")
    rows(f"UPDATE views SET aligned = true WHERE sheet_id = '{_SHEET}'")

    alembic_runner(pg_url, "0034", downgrade=True)
    assert rows(sheet)[0][:2] == before[0][0][:2]
    assert rows(view)[0][:6] == before[1][0][:6]

    alembic_runner(pg_url, "head")
    assert rows(new) == [(None, None, None)]
    rows(f"DELETE FROM drawings WHERE id = '{_DRAWING}'")
