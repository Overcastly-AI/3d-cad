"""documents alembic 0040: document settings and ``user_settings``, up and down
on Postgres, over a part and an assembly made before it."""

import asyncio
from collections.abc import Callable

import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004001"
PART = "6f3f6b64-0000-4000-8000-000000004002"
ASSEMBLY = "6f3f6b64-0000-4000-8000-000000004003"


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


def test_0040_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(*statements: str) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, *statements))

    alembic_runner(pg_url, "0039", downgrade=True)
    for table, id_ in (("parts", PART), ("assemblies", ASSEMBLY)):
        run(
            f"INSERT INTO {table} (id, owner_id, name, length_unit) "
            f"VALUES ('{id_}', '{OWNER}', 'Lid', 'in')"
        )
    columns = "length_unit, mass_unit, decimal_places"
    settings = (
        f"SELECT {columns} FROM parts WHERE owner_id = '{OWNER}' UNION ALL "
        f"SELECT {columns} FROM assemblies WHERE owner_id = '{OWNER}'"
    )
    before = f"SELECT name, updated_at, tree_version FROM parts WHERE id = '{PART}'"
    untouched = run(before)

    alembic_runner(pg_url, "0040")
    assert run(settings) == [("in", "auto", None)] * 2
    run(
        "UPDATE parts SET mass_unit = 'lb', decimal_places = 2",
        "INSERT INTO user_settings (owner_id, chosen) "
        f"""VALUES ('{OWNER}', '{{"pan_speed": "fast"}}')""",
    )
    assert run("SELECT chosen FROM user_settings") == [({"pan_speed": "fast"},)]

    alembic_runner(pg_url, "0039", downgrade=True)
    assert run(before) == untouched
    alembic_runner(pg_url, "head")
    assert run(settings) == [("in", "auto", None)] * 2
    assert run("SELECT chosen FROM user_settings") == []
