"""documents alembic 0046: a component held on a face, up and down on Postgres over
filled tables. Down lets go of held components and touches nothing else."""

import asyncio
import json
from collections.abc import Callable
from typing import Any

import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004601"
DESIGN = "6f3f6b64-0000-4000-8000-000000004602"
PART = "6f3f6b64-0000-4000-8000-000000004603"
HOST = "6f3f6b64-0000-4000-8000-000000004604"
PLATE = "6f3f6b64-0000-4000-8000-000000004605"
PLACE = {
    "position": {"x": 1.0, "y": 2.0, "z": 3.0},
    "orientation": {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0},
}
HOLD = {"face": {"instance_id": HOST}, "host_part_id": PART, "place": PLACE}


async def _run(url: str, statement: str, **values: Any) -> list[tuple[object, ...]]:
    engine = create_async_engine(async_dsn(url))
    try:
        async with engine.begin() as connection:
            result = await connection.execute(sa.text(statement), values)
            return [tuple(row) for row in result] if result.returns_rows else []
    finally:
        await engine.dispose()


def test_0046_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(statement: str, **values: Any) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, statement, **values))

    def rows(*held: str) -> dict[str, Any]:
        of = [
            {"id": one, "name": "x", "placement": PLACE}
            | ({"hold": HOLD} if one in held else {})
            for one in (HOST, PLATE)
        ]
        return {"name": "Bracket", "instances": of, "mates": []}

    alembic_runner(pg_url, "0045", downgrade=True)
    run(
        "INSERT INTO assemblies (id, owner_id, name) "
        f"VALUES ('{DESIGN}', '{OWNER}', 'Bracket')"
    )
    for at, one in enumerate((HOST, PLATE)):
        run(
            "INSERT INTO instances (id, assembly_id, ref_document_id, "
            "ref_document_kind, name, placement, order_index) VALUES "
            f"('{one}', '{DESIGN}', '{PART}', 'part', 'x', "
            f"CAST(:place AS jsonb), {at})",
            place=json.dumps(PLACE),
        )
    for seq, state in enumerate((rows(), {"name": "Empty", "instances": []})):
        run(
            "INSERT INTO assembly_snapshots (id, assembly_id, seq, state) VALUES "
            f"(gen_random_uuid(), '{DESIGN}', {seq}, CAST(:state AS jsonb))",
            state=json.dumps(state),
        )
    everything = "SELECT * FROM instances ORDER BY order_index"
    steps = "SELECT * FROM assembly_snapshots ORDER BY seq"
    before, steps_before = run(everything), run(steps)

    alembic_runner(pg_url, "0046")
    assert run(everything) == [(*row, None) for row in before]
    assert run(steps) == steps_before
    run(
        f"UPDATE instances SET hold = CAST(:hold AS jsonb) WHERE id = '{PLATE}'",
        hold=json.dumps(HOLD),
    )
    run(
        "INSERT INTO assembly_snapshots (id, assembly_id, seq, state) VALUES "
        f"(gen_random_uuid(), '{DESIGN}', 2, CAST(:state AS jsonb))",
        state=json.dumps(rows(PLATE)),
    )

    alembic_runner(pg_url, "0045", downgrade=True)
    assert run(everything) == before
    assert run(steps)[:2] == steps_before
    assert run("SELECT state FROM assembly_snapshots WHERE seq = 2") == [(rows(),)]

    alembic_runner(pg_url, "head")
    assert run("SELECT count(*) FROM instances WHERE hold IS NULL") == [(2,)]
