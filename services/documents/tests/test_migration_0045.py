"""documents alembic 0045: what a copy was copied from, up and down on Postgres over
filled tables. Neither way changes a row that was there."""

import asyncio
import json
from collections.abc import Callable
from typing import Any

import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004501"
DESIGN = "6f3f6b64-0000-4000-8000-000000004502"
LEAF = "6f3f6b64-0000-4000-8000-000000004503"
COPY = "6f3f6b64-0000-4000-8000-000000004504"


async def _run(url: str, statement: str, **values: Any) -> list[tuple[object, ...]]:
    engine = create_async_engine(async_dsn(url))
    try:
        async with engine.begin() as connection:
            result = await connection.execute(sa.text(statement), values)
            return [tuple(row) for row in result] if result.returns_rows else []
    finally:
        await engine.dispose()


def test_0045_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(statement: str, **values: Any) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, statement, **values))

    alembic_runner(pg_url, "0043", downgrade=True)
    run(
        "INSERT INTO assemblies (id, owner_id, name) "
        f"VALUES ('{DESIGN}', '{OWNER}', 'Hinge')"
    )
    run(
        "INSERT INTO parts (id, owner_id, name, design_id) VALUES "
        f"('{LEAF}', '{OWNER}', 'Leaf', NULL), "
        f"('{COPY}', '{OWNER}', 'Leaf', '{DESIGN}')"
    )
    everything = "SELECT * FROM parts ORDER BY id"
    before = run(everything)

    alembic_runner(pg_url, "0045")
    assert run(everything) == [(*row, None) for row in before]
    stored = {"design": DESIGN, "sources": [{"part_id": LEAF, "ids": {"a": "b"}}]}
    run(
        f"UPDATE parts SET copied_from = CAST(:stored AS jsonb) WHERE id = '{COPY}'",
        stored=json.dumps(stored),
    )
    assert run(
        f"SELECT id::text FROM parts WHERE copied_from ->> 'design' = '{DESIGN}'"
    ) == [(COPY,)]

    alembic_runner(pg_url, "0043", downgrade=True)
    assert run(everything) == before

    alembic_runner(pg_url, "head")
    assert run("SELECT count(*) FROM parts WHERE copied_from IS NULL") == [(2,)]
