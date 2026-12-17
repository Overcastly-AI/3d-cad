"""PLUGIN-UPDATE-OFFLOOP: plugin expansion runs off the event loop, bounded,
and never commits past the gateway's timeout.

The security audit timed an Update all of 15 decks at 15.2 s, all of it on
documents' one event loop: every other request waited, and the gateway's
504 at 10 s told the user it failed while it went on to commit. Now:

- another request is answered while a 15-deck Update all runs, timed here;
- the expansion lane runs at most ``concurrency`` steps and refuses (503
  ``service_overloaded``) past its queue, before any work starts;
- a write past the commit budget is refused, 503 ``documents_over_budget``,
  with nothing written, whether it trips between two features of an Update
  all or just before the commit, and the offers read on the tree it did not
  commit are never shared;
- undo and a feature edit, which answer with offers' dry runs, are held to
  the same budget.
"""

import asyncio
import threading
import time
import uuid
from collections.abc import Iterator
from typing import Any, cast

import pytest
from documents import db, earlier, expansion, features, offer_cache
from documents.expansion import ExpansionLane, OverBudgetError
from documents.feature_expressions import load_feature
from documents.main import DocumentsSettings, build_app
from fastapi import FastAPI
from fastapi.testclient import TestClient
from loft_wire.features import CustomFeature
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.errors import ServiceOverloadedError

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-00000000b0d6"}
IN = 25.4
#: The audit's part: 15 decks saved at 1.1.0, each offered 1.3.0.
DECKS = 15


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as c:
        yield c


def _deck(name: str) -> dict[str, Any]:
    return {
        "name": name,
        "feature": {
            "type": "custom",
            "version": 1,
            "params": {
                "plugin_id": "loft.deck",
                "plugin_version": "1.1.0",
                "inputs": {"width_mm": 192 * IN},
            },
        },
    }


class _Part:
    def __init__(self, client: TestClient, decks: int) -> None:
        self.client = client
        response = client.post(
            "/api/v1/parts",
            json={"name": f"Decks {uuid.uuid4()}", "length_unit": "in"},
            headers=HEADERS,
        )
        assert response.status_code == 201, response.text
        self.id = str(response.json()["id"])
        self.version = int(response.json()["tree_version"])
        for k in range(decks):
            response = client.post(
                f"/api/v1/parts/{self.id}/features",
                json={**_deck(f"Deck {k + 1}"), "expected_tree_version": self.version},
                headers=HEADERS,
            )
            assert response.status_code == 201, response.text
            self.version = int(response.json()["tree_version"])

    def tree(self) -> dict[str, Any]:
        response = self.client.get(f"/api/v1/parts/{self.id}/features", headers=HEADERS)
        assert response.status_code == 200, response.text
        return response.json()

    def update_all(self) -> Any:
        return self.client.post(
            f"/api/v1/parts/{self.id}/features/plugin-updates",
            json={"expected_tree_version": self.version},
            headers=HEADERS,
        )


def _stored(tree: dict[str, Any]) -> list[tuple[str, Any]]:
    """Every row as stored: what a refused write must leave byte for byte."""
    return [(row["id"], row["feature"]) for row in tree["features"]]


def _pins(tree: dict[str, Any]) -> list[str]:
    return [row["feature"]["params"]["plugin_version"] for row in tree["features"]]


# --- off the loop ------------------------------------------------------------------


@pytest.mark.parametrize("any_db_url", ["sqlite"], indirect=True)
def test_another_request_is_answered_while_update_all_runs(
    client: TestClient,
) -> None:
    """The audit's 15 decks. While their Update all expands, a parts list is
    answered in a fraction of its time, and a small part's tree (itself in the
    lane, beside it) before it finishes; on the event loop, both waited for the
    whole update. The tree shares the GIL with the expanding thread, so on a
    2-vCPU CI runner it can take over half the update's time (1.05 s of
    1.68 s seen): only its ordering is asserted. SQLite only: the part takes
    15 writes."""
    big = _Part(client, DECKS)
    small = _Part(client, 1)
    app = cast(FastAPI, client.app)
    lane = cast(ExpansionLane, app.state.expansion_lane)
    done: dict[str, Any] = {}

    def update() -> None:
        started = time.perf_counter()
        response = big.update_all()
        done["update"] = (response, time.perf_counter() - started)
        done["update_done"] = time.perf_counter()

    worker = threading.Thread(target=update)
    worker.start()
    waited = time.perf_counter()
    while lane.gate.stats().running == 0:
        assert time.perf_counter() - waited < 30, "the update never entered the lane"
        time.sleep(0.002)
    timings: dict[str, float] = {}
    started = time.perf_counter()
    parts = client.get("/api/v1/parts", headers=HEADERS)
    timings["parts"] = time.perf_counter() - started
    started = time.perf_counter()
    tree = client.get(f"/api/v1/parts/{small.id}/features", headers=HEADERS)
    timings["tree"] = time.perf_counter() - started
    answered = time.perf_counter()
    worker.join(timeout=120)

    assert parts.status_code == 200 and tree.status_code == 200
    response, update_s = done["update"]
    assert response.status_code == 200, response.text
    assert len(response.json()["features"]) == DECKS
    assert answered < done["update_done"], (timings, update_s)
    assert timings["parts"] < update_s / 3, (timings, update_s)


# --- bounded -----------------------------------------------------------------------


def test_the_lane_runs_a_bounded_number_and_refuses_past_its_queue() -> None:
    """Concurrency 2 and a queue of 1: two steps run, one waits, the fourth
    is refused before it starts, and no more than two ever run at once."""

    async def scenario() -> tuple[int, list[str]]:
        lane = ExpansionLane(concurrency=2, queue_depth=1, max_wait_s=30)
        release = threading.Event()
        lock = threading.Lock()
        running = peak = 0

        def step() -> str:
            nonlocal running, peak
            with lock:
                running += 1
                peak = max(peak, running)
            release.wait(10)
            with lock:
                running -= 1
            return "done"

        tasks = [asyncio.create_task(lane.run(step)) for _ in range(3)]
        while running < 2 or lane.gate.stats().queued < 1:
            await asyncio.sleep(0.001)
        await asyncio.sleep(0.05)  # a third step, if it were let in, starts
        with pytest.raises(ServiceOverloadedError) as refused:
            await lane.run(step)
        assert "Plugin expansion is at capacity" in str(refused.value)
        release.set()
        return peak, list(await asyncio.gather(*tasks))

    peak, results = asyncio.run(scenario())
    assert peak == 2
    assert results == ["done", "done", "done"]


# --- the budget -----------------------------------------------------------------


@pytest.mark.parametrize("where", ["between_features", "before_commit"])
def test_update_all_past_the_budget_writes_nothing(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, where: str
) -> None:
    """An Update all refused past the budget after its first deck updated
    (in memory) leaves every row, the tree version and the history as they
    were, and its uncommitted tree's offers are never shared."""
    part = _Part(client, 2)
    before = part.tree()
    calls = 0

    def trip(at: float | None, what: str, instead: str) -> None:
        nonlocal calls
        calls += 1
        if where == "between_features" and calls == 2:
            raise OverBudgetError(f"{what} ran out of time. {instead}")

    def budget(what: str, instead: str = "") -> None:
        if where == "before_commit":
            raise OverBudgetError(f"{what} ran out of time. {instead}")

    monkeypatch.setattr(features, "check_deadline", trip)
    monkeypatch.setattr(features, "check_budget", budget)
    response = part.update_all()
    assert response.status_code == 503, response.text
    assert response.json()["error"]["code"] == "documents_over_budget"
    assert "Update all" in response.json()["error"]["message"]

    after = part.tree()
    assert after["tree_version"] == before["tree_version"]
    assert after["can_undo"] == before["can_undo"]
    assert _stored(after) == _stored(before)
    assert _pins(after) == ["1.1.0", "1.1.0"]
    assert [row["plugin_update"] for row in after["features"]] == [
        row["plugin_update"] for row in before["features"]
    ]
    uncommitted = before["tree_version"] + 1
    assert not [
        key
        for key in offer_cache.shared_keys()
        if key[0] == uuid.UUID(part.id) and key[1] == uncommitted
    ]

    # Within the budget, the same update commits and answers.
    monkeypatch.undo()
    response = part.update_all()
    assert response.status_code == 200, response.text
    assert _pins(response.json()) == ["1.3.0", "1.3.0"]


def test_the_budget_is_read_from_the_request_clock(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """With no budget left, the real check refuses Update all before its
    first feature, and undo and a feature edit (which answer with their
    offers' dry runs) before they commit; each leaves the part as it was."""
    part = _Part(client, 1)
    before = part.tree()
    (deck,) = before["features"]
    monkeypatch.setattr(expansion, "DOCUMENTS_COMMIT_BUDGET_S", -1.0)

    refused = [
        part.update_all(),
        client.post(
            f"/api/v1/parts/{part.id}/undo",
            json={"expected_tree_version": part.version},
            headers=HEADERS,
        ),
        client.patch(
            f"/api/v1/parts/{part.id}/features/{deck['id']}",
            json={"name": "Renamed", "expected_tree_version": part.version},
            headers=HEADERS,
        ),
    ]
    for response in refused:
        assert response.status_code == 503, response.text
        error = response.json()["error"]
        assert error["code"] == "documents_over_budget"
        assert "nothing was changed" in error["message"]
        assert "retry-after" not in response.headers
    after = part.tree()
    assert after["tree_version"] == before["tree_version"]
    assert _stored(after) == _stored(before)
    assert [row["name"] for row in after["features"]] == ["Deck 1"]


# --- the lazy earlier features ------------------------------------------------------


def test_the_earlier_features_load_as_read_and_match_the_eager_map(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """:class:`documents.earlier.Earlier` has the eager map's keys, order and
    values, and loads a row only when one of its keys is read, once."""
    part = _Part(client, 2)
    rows = [
        db.Feature(
            id=uuid.UUID(row["id"]),
            type=row["feature"]["type"],
            param_version=row["feature"]["version"],
            params=row["feature"]["params"],
            suppressed=False,
            expressions=None,
        )
        for row in part.tree()["features"]
    ]
    eager: dict[uuid.UUID, Any] = {}
    for row in rows:
        envelope = load_feature(row)[0]
        eager[row.id] = envelope
        assert isinstance(envelope, CustomFeature)
        for member in envelope.params.expansion or []:
            eager[member.id] = member.feature

    loads: list[uuid.UUID] = []

    def counted(row: db.Feature) -> Any:
        loads.append(row.id)
        return load_feature(row)

    monkeypatch.setattr(earlier, "load_feature", counted)
    lazy = earlier.earlier_from_rows(rows)
    assert list(lazy) == list(eager) and len(lazy) == len(eager)
    last_member = list(eager)[-1]
    assert last_member in lazy and uuid.uuid4() not in lazy
    assert loads == []
    assert lazy[last_member] == eager[last_member]
    assert lazy[rows[1].id] == eager[rows[1].id]
    assert loads == [rows[1].id]
    assert dict(lazy) == eager
    assert loads == [rows[1].id, rows[0].id]
