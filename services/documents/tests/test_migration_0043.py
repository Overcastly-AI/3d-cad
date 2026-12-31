"""documents alembic 0043: parts that belong to a design, up and down on
Postgres over filled tables. Up changes no stored row; down deletes none."""

import asyncio
from collections.abc import Callable

import pytest
import sqlalchemy as sa
from py_kit.db import async_dsn
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

OWNER = "6f3f6b64-0000-4000-8000-000000004301"
OTHER = "6f3f6b64-0000-4000-8000-000000004302"
FOLDER = "6f3f6b64-0000-4000-8000-000000004303"
DESIGN = "6f3f6b64-0000-4000-8000-000000004304"


def _part(n: int) -> str:
    return f"6f3f6b64-0000-4000-8000-0000000043{n:02d}"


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


def _insert(n: int, name: str, *, folder: bool = False, design: bool = False) -> str:
    filed = f"'{FOLDER}'" if folder else "NULL"
    columns, values = "", ""
    if design:
        columns, values = ", design_id", f", '{DESIGN}'"
    return (
        f"INSERT INTO parts (id, owner_id, name, folder_id, created_at{columns}) "
        f"VALUES ('{_part(n)}', '{OWNER}', '{name}', {filed}, "
        f"now() + interval '{n} seconds'{values})"
    )


def test_0043_up_down_and_up_again(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    def run(*statements: str) -> list[tuple[object, ...]]:
        return asyncio.run(_run(pg_url, *statements))

    alembic_runner(pg_url, "0042", downgrade=True)
    run(
        f"INSERT INTO folders (id, owner_id, kind, name) "
        f"VALUES ('{FOLDER}', '{OWNER}', 'part', 'Hinges')",
        f"INSERT INTO assemblies (id, owner_id, name) "
        f"VALUES ('{DESIGN}', '{OWNER}', 'Hinge')",
        _insert(10, "Leaf"),
        _insert(11, "Leaf", folder=True),
        _insert(12, "Pin"),
        # What hangs off a part: a named version, and a view of it on a sheet.
        "INSERT INTO part_versions (id, part_id, seq, name, tree, tree_sha256, "
        f"size_bytes, feature_count) VALUES ('{_part(50)}', '{_part(10)}', 1, "
        f"'As sent', '{{\"features\": []}}', '{'0' * 64}', 16, 0)",
        f"INSERT INTO drawings (id, owner_id, name) "
        f"VALUES ('{_part(51)}', '{OWNER}', 'Leaf sheet')",
        "INSERT INTO sheets (id, drawing_id, name, size, orientation, projection, "
        f"order_index) VALUES ('{_part(52)}', '{_part(51)}', 'Sheet 1', 'A3', "
        "'landscape', 'third_angle', 0)",
        "INSERT INTO views (id, sheet_id, ref_document_id, ref_document_kind, "
        "projection, scale_num, scale_den, pos_x_mm, pos_y_mm, order_index) VALUES "
        f"('{_part(53)}', '{_part(52)}', '{_part(10)}', 'part', 'front', 1, 1, 50, "
        "60, 0)",
    )

    def hanging() -> list[list[tuple[object, ...]]]:
        tables = ("part_versions", "drawings", "sheets", "views")
        return [run(f"SELECT * FROM {table}") for table in tables]

    attached = hanging()
    assert [len(rows) for rows in attached] == [1, 1, 1, 1]
    everything = "SELECT * FROM parts ORDER BY id"
    header = "SELECT * FROM assemblies ORDER BY id"
    before, design_before = run(everything), run(header)

    alembic_runner(pg_url, "0043")
    assert run(everything) == [(*row, None) for row in before]
    assert run(header) == [(*row, None) for row in design_before]
    assert hanging() == attached

    # The name rules still hold for ordinary parts, and do not count owned ones.
    for clash in (_insert(20, "Leaf"), _insert(20, "Leaf", folder=True)):
        with pytest.raises(IntegrityError, match="_name"):
            run(clash)
    long = "x" * 200
    run(
        _insert(30, "Leaf", design=True),
        _insert(31, "Leaf", design=True),
        _insert(32, "Knuckle", design=True),
        _insert(33, "Knuckle", design=True),
        _insert(34, long),
        _insert(35, long, design=True),
        f"INSERT INTO parts (id, owner_id, name) VALUES ('{_part(40)}', '{OTHER}', "
        "'Knuckle')",
    )
    with pytest.raises(IntegrityError, match="ck_parts_design_unfiled"):
        run(f"UPDATE parts SET folder_id = '{FOLDER}' WHERE id = '{_part(30)}'")
    with pytest.raises(IntegrityError, match="parts_design_id_fkey"):
        run(f"DELETE FROM assemblies WHERE id = '{DESIGN}'")

    alembic_runner(pg_url, "0042", downgrade=True)
    # Every part is still there, the ordinary ones as they were.
    ordinary = [row for row in run(everything) if str(row[0]) <= _part(12)]
    assert ordinary == before
    assert hanging() == attached
    names = {
        str(row[0]): row[1] for row in run("SELECT id, name FROM parts ORDER BY id")
    }
    assert names == {
        _part(10): "Leaf",
        _part(11): "Leaf",
        _part(12): "Pin",
        _part(30): f"Leaf ({_part(30)})",
        _part(31): f"Leaf ({_part(31)})",
        _part(32): "Knuckle",
        _part(33): f"Knuckle ({_part(33)})",
        _part(34): long,
        _part(35): f"{'x' * 161} ({_part(35)})",
        _part(40): "Knuckle",
    }
    with pytest.raises(IntegrityError, match="uq_parts_unfiled_name"):
        run(_insert(41, "Knuckle"))

    alembic_runner(pg_url, "head")
    assert run("SELECT count(*) FROM parts WHERE design_id IS NULL") == [(10,)]
    assert hanging() == attached
