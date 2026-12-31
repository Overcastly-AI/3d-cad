"""A feature saved in a design's own part while the design is being changed.

PostgreSQL only: the two requests meet on row locks SQLite does not have. A save
holds the part and, to check the part's ``design_id``, needs the design's row for
a moment; every writer of the design holds the design and then wants the part. The
order that keeps the two from waiting for each other is written down in
:mod:`documents.own_parts`.
"""

import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import httpx2 as httpx
import pytest
from documents.main import DocumentsSettings, build_app
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000000d1"
PAIRS = 16

SKETCH: dict[str, Any] = {
    "type": "sketch",
    "version": 1,
    "params": {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [],
        "constraints": [],
    },
}


@asynccontextmanager
async def _client(url: str) -> AsyncGenerator[httpx.AsyncClient]:
    app = build_app(DocumentsSettings(postgres_url=url))
    # An unhandled error is the 500 a browser would get, not an exception here.
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=transport,
            base_url="http://documents",
            headers={PRINCIPAL_HEADER: OWNER},
            timeout=60,
        ) as client,
    ):
        yield client


def _made(response: httpx.Response, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def _code(response: httpx.Response) -> str:
    code: str = response.json()["error"]["code"]
    return code


@dataclass
class Design:
    """One design with one own part, and the versions both are at."""

    client: httpx.AsyncClient
    id: str
    part: str
    instance: str
    version: int = 0
    tree_version: int = 0

    async def read(self) -> None:
        graph = _made(await self.client.get(f"/api/v1/assemblies/{self.id}"))
        self.version = graph["doc_version"]
        tree = _made(await self.client.get(f"/api/v1/parts/{self.part}/features"))
        self.tree_version = tree["tree_version"]


async def _design(client: httpx.AsyncClient, name: str) -> Design:
    design = _made(await client.post("/api/v1/assemblies", json={"name": name}), 201)[
        "id"
    ]
    made = _made(
        await client.post(
            f"/api/v1/assemblies/{design}/components", json={"expected_version": 0}
        ),
        201,
    )
    return Design(client, design, made["part"]["id"], made["instance"]["id"])


async def _save(design: Design) -> httpx.Response:
    return await design.client.post(
        f"/api/v1/parts/{design.part}/features",
        json={
            "expected_tree_version": design.tree_version,
            "name": "Sketch",
            "feature": SKETCH,
        },
    )


async def _rename_part(design: Design) -> httpx.Response:
    return await design.client.patch(
        f"/api/v1/parts/{design.part}",
        json={"expected_tree_version": design.tree_version, "name": "Leaf"},
    )


async def _rename_component(design: Design) -> httpx.Response:
    return await design.client.patch(
        f"/api/v1/assemblies/{design.id}/instances/{design.instance}",
        json={"expected_version": design.version, "name": "Leaf <1>"},
    )


async def _undo(design: Design) -> httpx.Response:
    return await design.client.post(
        f"/api/v1/assemblies/{design.id}/undo",
        json={"expected_version": design.version},
    )


async def _copy(design: Design) -> httpx.Response:
    return await design.client.post(f"/api/v1/assemblies/{design.id}/duplicate")


async def _save_out(design: Design) -> httpx.Response:
    return await design.client.post(
        f"/api/v1/assemblies/{design.id}/parts/{design.part}/save-out",
        json={"expected_version": design.version, "name": f"Leaf {design.id}"},
    )


async def _linked(design: Design) -> None:
    """The design as it is once its part is a file of its own."""
    await design.read()
    _made(await _save_out(design))


async def _copy_here(design: Design) -> httpx.Response:
    return await design.client.post(
        f"/api/v1/assemblies/{design.id}/parts/{design.part}/copy-here",
        json={"expected_version": design.version},
    )


async def _linked_and_copied(design: Design) -> None:
    await _linked(design)
    await design.read()
    _made(await _copy_here(design))


async def _renamed(design: Design) -> None:
    """A step that renames the part when undone."""
    await design.read()
    _made(await _rename_component(design))


async def _delete(design: Design) -> httpx.Response:
    return await design.client.delete(f"/api/v1/assemblies/{design.id}")


Request = Callable[[Design], Awaitable[httpx.Response]]


@pytest.mark.parametrize(
    ("change", "first"),
    [
        (_rename_part, None),
        (_rename_component, None),
        (_undo, _renamed),
        (_copy, None),
        (_save_out, None),
        (_undo, _linked),
        (_copy_here, _linked),
        (_undo, _linked_and_copied),
        (_delete, None),
    ],
    ids=[
        "rename the part",
        "rename the component",
        "undo",
        "copy",
        "save out",
        "undo a save out",
        "copy here",
        "undo a copy here",
        "delete",
    ],
)
def test_a_save_and_a_change_of_its_design_never_block_each_other(
    pg_url: str, change: Request, first: Callable[[Design], Awaitable[None]] | None
) -> None:
    """Every pair ends with both answered: done, or refused with its reason."""

    async def after(delay: float, request: Request, design: Design) -> httpx.Response:
        await asyncio.sleep(delay)
        return await request(design)

    refusals = {"stale_tree_version"} if change is _rename_part else set[str]()
    wrong: list[str] = []

    async def run() -> None:
        async with _client(pg_url) as client:
            for pair in range(PAIRS):
                design = await _design(client, f"Hinge {pair}")
                if first is not None:
                    await first(design)
                await design.read()
                # The two start up to 7 ms apart, each first half of the time.
                late = (pair // 2) / 1000
                save, changed = await asyncio.gather(
                    after(late if pair % 2 else 0.0, _save, design),
                    after(0.0 if pair % 2 else late, change, design),
                )
                gone = change is _delete
                reasons = {"part_not_found" if gone else "stale_tree_version"}
                for answer, allowed in ((changed, refusals), (save, reasons)):
                    if answer.status_code >= 300 and _code(answer) not in allowed:
                        wrong.append(
                            f"pair {pair}: {answer.request.url.path} "
                            f"{answer.status_code} {_code(answer)}"
                        )
                if not gone:
                    tree = _made(
                        await client.get(f"/api/v1/parts/{design.part}/features")
                    )
                    landed = len(tree["features"])
                    assert landed == (1 if save.status_code == 201 else 0)

    asyncio.run(run())
    assert wrong == []
