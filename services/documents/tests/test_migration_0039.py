"""documents alembic 0039 (ADD-ONS): ``user_addons`` and who starts with what on.

A real upgrade on Postgres and on SQLite, over users who own a wall, a cabinet
run, both, a suppressed deck, a twisted prism, an ordinary part and no part.
"""

import asyncio
import importlib.util
import json
import uuid
from collections.abc import Callable
from pathlib import Path
from types import ModuleType

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from loft_plugins import REGISTRY
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine


def _id(n: int) -> str:
    return f"6f3f6b64-0000-4000-8000-0000000039{n:02x}"


FRAMER, CABINET_SHOP, BOTH, PLAIN, SUPPRESSED, PRISM, NO_PARTS = (
    _id(n) for n in range(1, 8)
)

#: owner -> (part, type, plugin, suppressed) of each feature they have.
FEATURES: list[tuple[str, int, str, str | None, bool]] = [
    (FRAMER, 1, "custom", "loft.wall", False),
    (FRAMER, 1, "custom", "loft.door", False),
    (FRAMER, 2, "custom", "loft.roof", False),
    (CABINET_SHOP, 3, "custom", "loft.cabinets", False),
    (BOTH, 4, "custom", "loft.wall", False),
    (BOTH, 4, "custom", "loft.cabinets", False),
    (PLAIN, 5, "sketch", None, False),
    (PLAIN, 5, "custom", "loft.fastener", False),
    (SUPPRESSED, 6, "custom", "loft.deck", True),
    (PRISM, 7, "custom", "loft.twisted_prism", False),
]

EXPECTED = sorted(
    [
        (FRAMER, "construction"),
        (CABINET_SHOP, "cabinets"),
        (BOTH, "cabinets"),
        (BOTH, "construction"),
        (SUPPRESSED, "construction"),
        (PRISM, "twisted_prism"),
    ]
)


def _migration(alembic_ini: Path) -> ModuleType:
    [path] = (alembic_ini.parent / "alembic" / "versions").glob("0039_*.py")
    spec = importlib.util.spec_from_file_location("migration_0039", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_0039_names_every_plugin_of_every_add_on_there_was(alembic_ini: Path) -> None:
    then = {
        plugin: addon
        for addon, plugins in _migration(alembic_ini).PLUGINS_OF.items()
        for plugin in plugins
    }
    now = {
        manifest.id: manifest.addon.id
        for manifest in REGISTRY.catalog().plugins
        if manifest.addon is not None
    }
    # A plugin added later has no older parts, so it may be missing here; one
    # listed here must still be in the add-on its users were given.
    assert then.items() <= now.items()


def _params(plugin: str | None) -> str:
    return json.dumps(
        {} if plugin is None else {"plugin_id": plugin, "plugin_version": "1.0.0"}
    )


async def _run(url: str, statements: list[str]) -> list[tuple[str, ...]]:
    engine = create_async_engine(async_dsn(url))
    rows: list[tuple[str, ...]] = []
    try:
        async with engine.begin() as connection:
            for statement in statements:
                result = await connection.execute(sa.text(statement))
                if result.returns_rows:
                    rows = [tuple(str(value) for value in row) for row in result]
    finally:
        await engine.dispose()
    return rows


def test_0039_turns_on_what_each_user_already_has_on_postgres(
    pg_url: str, alembic_runner: Callable[..., None]
) -> None:
    alembic_runner(pg_url, "0038", downgrade=True)
    owners = {part: owner for owner, part, *_ in FEATURES}
    asyncio.run(
        _run(
            pg_url,
            [
                "INSERT INTO parts (id, owner_id, name) "
                f"VALUES ('{_id(0x80 + part)}', '{owner}', 'Part {part}')"
                for part, owner in owners.items()
            ]
            + [
                "INSERT INTO features (id, part_id, order_index, name, type, "
                "param_version, params, suppressed) VALUES "
                f"('{uuid.uuid4()}', '{_id(0x80 + part)}', {index}, 'F{index}', "
                f"'{kind}', 1, "
                f"'{_params(plugin)}'::jsonb, {suppressed})"
                for index, (_, part, kind, plugin, suppressed) in enumerate(FEATURES)
            ],
        )
    )
    untouched = ["SELECT id, params::text, updated_at FROM features ORDER BY id"]
    before = asyncio.run(_run(pg_url, untouched))
    ours = ", ".join(f"'{_id(n)}'" for n in range(1, 8))
    chosen = [
        "SELECT owner_id, addon FROM user_addons "
        f"WHERE enabled AND owner_id IN ({ours}) ORDER BY owner_id, addon"
    ]

    alembic_runner(pg_url, "0039")
    assert asyncio.run(_run(pg_url, chosen)) == EXPECTED
    alembic_runner(pg_url, "0038", downgrade=True)
    alembic_runner(pg_url, "head")
    assert asyncio.run(_run(pg_url, chosen)) == EXPECTED
    assert asyncio.run(_run(pg_url, untouched)) == before
    asyncio.run(_run(pg_url, [f"DELETE FROM parts WHERE owner_id IN ({ours})"]))


def test_0039_turns_on_what_each_user_already_has_on_sqlite(
    alembic_ini: Path, tmp_path: Path
) -> None:
    migration = _migration(alembic_ini)
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'loft.db'}")
    with engine.begin() as connection:
        for statement in (
            "CREATE TABLE parts (id CHAR(32) PRIMARY KEY, owner_id CHAR(32))",
            "CREATE TABLE features (part_id CHAR(32), type TEXT, params JSON)",
        ):
            connection.execute(sa.text(statement))
        for owner, part, kind, plugin, _ in FEATURES:
            ids = {"p": uuid.UUID(_id(0x80 + part)).hex, "o": uuid.UUID(owner).hex}
            connection.execute(
                sa.text("INSERT OR IGNORE INTO parts VALUES (:p, :o)"), ids
            )
            connection.execute(
                sa.text("INSERT INTO features VALUES (:p, :t, :b)"),
                {"p": ids["p"], "t": kind, "b": _params(plugin)},
            )
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        rows = connection.execute(
            sa.text("SELECT owner_id, addon FROM user_addons WHERE enabled = 1")
        ).all()
        assert sorted((str(uuid.UUID(o)), a) for o, a in rows) == EXPECTED
    engine.dispose()
