"""documents alembic 0037 (APPEARANCE-PER-FACE): ``parts.face_appearances``.
Offline DDL, and a real up/down/up with a row in place on Postgres and SQLite."""

import asyncio
import importlib.util
import io
import json
from collections.abc import Callable
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

_OWNER = "6f3f6b64-0000-4000-8000-0000000370cc"
_PART = "6f3f6b64-0000-4000-8000-0000000370aa"
_FACE = (
    '[{"base_feature_id": "6f3f6b64-0000-4000-8000-0000000370bb", '
    '"topo_name": "6f3f6b64-0000-4000-8000-0000000370bb:end", '
    '"finish": "custom", "color": "#c2552e"}]'
)


async def _rows(url: str, statement: str) -> list[tuple[object, ...]]:
    engine = create_async_engine(async_dsn(url))
    try:
        async with engine.begin() as connection:
            result = await connection.execute(sa.text(statement))
            return [tuple(row) for row in result] if result.returns_rows else []
    finally:
        await engine.dispose()


def test_0037_offline_sql_only_adds_a_nullable_column(
    alembic_ini: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("POSTGRES_URL", "postgresql://loft:unused@db.invalid/loft")
    buffer = io.StringIO()
    config = Config(str(alembic_ini), output_buffer=buffer)
    command.upgrade(config, "0036:0037", sql=True)
    sql = buffer.getvalue()
    assert "ALTER TABLE parts ADD COLUMN face_appearances JSONB;" in sql
    assert "UPDATE " not in sql.replace("UPDATE alembic_version", "")


def test_0037_up_down_up_on_a_populated_postgres(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    run = asyncio.run
    alembic_runner(pg_url, "0036", downgrade=True)
    body = '[{"base_feature_id": "x", "finish": "steel", "color": "#6e7680"}]'
    run(
        _rows(
            pg_url,
            "INSERT INTO parts (id, owner_id, name, tree_version, appearances) "
            f"VALUES ('{_PART}', '{_OWNER}', 'Housing', 7, '{body}')",
        )
    )
    kept = (
        "SELECT id, name, tree_version, appearances::text, updated_at "
        f"FROM parts WHERE id = '{_PART}'"
    )
    before = run(_rows(pg_url, kept))
    faces = f"SELECT face_appearances FROM parts WHERE id = '{_PART}'"

    alembic_runner(pg_url, "0037")
    assert run(_rows(pg_url, kept)) == before
    assert run(_rows(pg_url, faces)) == [(None,)]
    run(
        _rows(
            pg_url,
            f"UPDATE parts SET face_appearances = '{_FACE}'::jsonb "
            f"WHERE id = '{_PART}'",
        )
    )
    alembic_runner(pg_url, "0036", downgrade=True)
    assert run(_rows(pg_url, kept)) == before
    alembic_runner(pg_url, "head")
    assert run(_rows(pg_url, kept)) == before
    assert run(_rows(pg_url, faces)) == [(None,)]
    run(_rows(pg_url, f"DELETE FROM parts WHERE id = '{_PART}'"))


def _migration(alembic_ini: Path) -> ModuleType:
    [path] = (alembic_ini.parent / "alembic" / "versions").glob("0037_*.py")
    spec = importlib.util.spec_from_file_location("migration_0037", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_0037_up_down_up_on_a_populated_sqlite(
    alembic_ini: Path, tmp_path: Path
) -> None:
    """The same two operations on SQLite, with a part in place."""
    migration = _migration(alembic_ini)
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'loft.db'}")

    def columns(connection: sa.Connection) -> list[str]:
        return [c["name"] for c in sa.inspect(connection).get_columns("parts")]

    def row(connection: sa.Connection) -> Any:
        return connection.execute(
            sa.text("SELECT id, name, appearances FROM parts")
        ).one()

    with engine.begin() as connection:
        connection.execute(
            sa.text("CREATE TABLE parts (id TEXT PRIMARY KEY, name TEXT, appearances)")
        )
        connection.execute(
            sa.text("INSERT INTO parts VALUES (:id, 'Housing', '[1]')"), {"id": _PART}
        )
        before = row(connection)
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            assert columns(connection)[-1] == "face_appearances"
            connection.execute(
                sa.text("UPDATE parts SET face_appearances = :f"), {"f": _FACE}
            )
            stored = connection.execute(
                sa.text("SELECT face_appearances FROM parts")
            ).scalar_one()
            assert json.loads(stored)[0]["color"] == "#c2552e"
            migration.downgrade()
            assert "face_appearances" not in columns(connection)
            assert row(connection) == before
            migration.upgrade()
            assert row(connection) == before
            assert connection.execute(
                sa.text("SELECT face_appearances FROM parts")
            ).all() == [(None,)]
    engine.dispose()
