"""documents alembic 0036 (DRAW-NO-UNDO): ``drawing_snapshots`` and
``drawings.history_cursor``, offline DDL and a real up/down/up on a populated
Postgres."""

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

_OWNER = "6f3f6b64-0000-4000-8000-0000000360cc"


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


def test_0036_offline_sql_adds_the_ring_and_rewrites_no_row(
    alembic_ini: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sql = _offline_sql(alembic_ini, monkeypatch, "0035:0036")
    assert "CREATE TABLE drawing_snapshots" in sql
    assert "REFERENCES drawings (id) ON DELETE CASCADE" in sql
    assert "ALTER TABLE drawings ADD COLUMN history_cursor BIGINT;" in sql
    assert "UPDATE " not in sql.replace("UPDATE alembic_version", "")


def test_0036_offline_downgrade_drops_only_the_history(
    alembic_ini: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sql = _offline_sql(alembic_ini, monkeypatch, "0036:0035", downgrade=True)
    assert "ALTER TABLE drawings DROP COLUMN history_cursor" in sql
    assert "DROP TABLE drawing_snapshots" in sql


_DRAWING = "6f3f6b64-0000-4000-8000-0000000360aa"


def test_0036_up_down_up_on_a_populated_database(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    """An existing drawing comes through unchanged with no history; a snapshot
    goes with its drawing; the downgrade drops the history and nothing else."""
    run = asyncio.run
    alembic_runner(pg_url, "0035", downgrade=True)
    run(
        _scalar_rows(
            pg_url,
            "INSERT INTO drawings (id, owner_id, name, doc_version) "
            f"VALUES ('{_DRAWING}', '{_OWNER}', 'Bracket', 7)",
        )
    )
    drawing = (
        "SELECT id, owner_id, name, doc_version, updated_at "
        f"FROM drawings WHERE id = '{_DRAWING}'"
    )
    before = run(_scalar_rows(pg_url, drawing))

    alembic_runner(pg_url, "0036")
    assert run(_scalar_rows(pg_url, drawing)) == before
    cursor = f"SELECT history_cursor FROM drawings WHERE id = '{_DRAWING}'"
    assert run(_scalar_rows(pg_url, cursor)) == [(None,)]
    snapshot = (
        "INSERT INTO drawing_snapshots (drawing_id, seq, state) "
        f"VALUES ('{_DRAWING}', 0, '{{\"sheets\": []}}'::jsonb)"
    )
    run(_scalar_rows(pg_url, snapshot))

    alembic_runner(pg_url, "0035", downgrade=True)
    table = "SELECT to_regclass('drawing_snapshots')::text"
    assert run(_scalar_rows(pg_url, table)) == [(None,)]
    assert run(_scalar_rows(pg_url, drawing)) == before
    alembic_runner(pg_url, "head")
    assert run(_scalar_rows(pg_url, cursor)) == [(None,)]
    run(_scalar_rows(pg_url, snapshot))
    run(_scalar_rows(pg_url, f"DELETE FROM drawings WHERE id = '{_DRAWING}'"))
    count = "SELECT count(*) FROM drawing_snapshots"
    assert run(_scalar_rows(pg_url, count)) == [(0,)]
