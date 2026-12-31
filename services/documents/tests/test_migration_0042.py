"""documents alembic 0042: how a document writes its sizes, up and down on
Postgres, over a part and an assembly made before it."""

import asyncio
from collections.abc import Callable

import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004201"
PART = "6f3f6b64-0000-4000-8000-000000004202"
ASSEMBLY = "6f3f6b64-0000-4000-8000-000000004203"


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


def test_0042_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(*statements: str) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, *statements))

    alembic_runner(pg_url, "0040", downgrade=True)
    for table, id_ in (("parts", PART), ("assemblies", ASSEMBLY)):
        run(
            f"INSERT INTO {table} (id, owner_id, name, length_unit, decimal_places) "
            f"VALUES ('{id_}', '{OWNER}', 'Stud', 'in', 3)"
        )
    before = f"SELECT * FROM parts WHERE id = '{PART}'"
    untouched = run(before)
    columns = "length_unit, decimal_places, size_display, fraction_denominator, "
    columns += "significant_digits"
    settings = (
        f"SELECT {columns} FROM parts WHERE owner_id = '{OWNER}' UNION ALL "
        f"SELECT {columns} FROM assemblies WHERE owner_id = '{OWNER}'"
    )
    default = [("in", 3, "decimals", 16, 4)] * 2

    alembic_runner(pg_url, "0042")
    assert run(settings) == default
    run("UPDATE parts SET size_display = 'feet_fractions', fraction_denominator = 128")

    alembic_runner(pg_url, "0040", downgrade=True)
    assert run(before) == untouched
    alembic_runner(pg_url, "head")
    assert run(settings) == default
