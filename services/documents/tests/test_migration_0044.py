"""documents alembic 0044: a user's own materials, up and down on Postgres. A
part keeps what it is made of either way."""

import asyncio
from collections.abc import Callable

import pytest
import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004401"
OTHER = "6f3f6b64-0000-4000-8000-000000004402"
PART = "6f3f6b64-0000-4000-8000-000000004403"
MATERIAL = "6f3f6b64-0000-4000-8000-000000004404"
SECOND = "6f3f6b64-0000-4000-8000-000000004405"


async def _run(url: str, *statements: str) -> list[tuple[object, ...]]:
    engine = create_async_engine(async_dsn(url))
    rows: list[tuple[object, ...]] = []
    try:
        async with engine.begin() as connection:
            for statement in statements:
                result = await connection.execute(sa.text(statement))
                if result.returns_rows:
                    rows = [tuple(row) for row in result]
    finally:
        await engine.dispose()
    return rows


def _insert(owner: str, material: str, name: str) -> str:
    return (
        "INSERT INTO user_materials (owner_id, id, name, density_text, density_unit, "
        f"density_kg_m3, look, source_text, version) VALUES ('{owner}', '{material}', "
        f"'{name}', '2.81', 'g/cm3', 2810, 'aluminum_machined', '', 1)"
    )


def test_0044_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(*statements: str) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, *statements))

    alembic_runner(pg_url, "0043", downgrade=True)
    run(
        "INSERT INTO parts (id, owner_id, name, materials) VALUES "
        f"('{PART}', '{OWNER}', 'Leaf', '{{\"default_material\": \"steel_1018\"}}')"
    )
    before = run("SELECT * FROM parts")

    for _ in range(2):
        alembic_runner(pg_url, "0044")
        assert run("SELECT * FROM parts") == before
        # The same material in two accounts, and one name in each of them.
        run(_insert(OWNER, MATERIAL, "Bar"), _insert(OTHER, MATERIAL, "Bar"))
        for again in (_insert(OWNER, SECOND, "BAR"), _insert(OWNER, MATERIAL, "B")):
            with pytest.raises(IntegrityError):
                run(again)
        alembic_runner(pg_url, "0043", downgrade=True)
        assert run("SELECT * FROM parts") == before
        assert run("SELECT to_regclass('user_materials')") == [(None,)]
