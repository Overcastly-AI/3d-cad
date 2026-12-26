"""Drawing undo/redo (DRAW-NO-UNDO): every edit a user can make, both ways.

The load-bearing property is the parts' and assemblies': a restore reproduces
every row verbatim, ids and timestamps included, so the trees are compared as
whole API responses with only the version, the history flags and the drawing's
own ``updated_at`` left out. Runs on SQLite and on the migrated scratch
PostgreSQL (conftest.py).
"""

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from documents import history_core
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000034aa"
HEADERS = {PRINCIPAL_HEADER: OWNER}
API = "/api/v1/drawings"

_EDGE = {
    "curve": "line",
    "end_a": {"x": 0.0, "y": 0.0, "z": 0.0},
    "end_b": {"x": 100.0, "y": 0.0, "z": 0.0},
    "midpoint": {"x": 50.0, "y": 0.0, "z": 0.0},
    "length_mm": 100.0,
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as made:
        yield made


class Drawing:
    """One drawing driven through the API, carrying its version along."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        part = client.post("/api/v1/parts", json={"name": "plate"}, headers=HEADERS)
        self.part = part.json()["id"]
        made = client.post(API, json={"name": "plate sheet"}, headers=HEADERS)
        self.id = made.json()["id"]
        self.version = 0

    def send(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        **params: Any,
    ) -> Any:
        if method == "DELETE":
            params["expected_version"] = self.version
        else:
            body = {"expected_version": self.version, **(body or {})}
        response = self.client.request(
            method, f"{API}/{self.id}{path}", json=body, params=params, headers=HEADERS
        )
        assert response.status_code in (200, 201), response.text
        answer = response.json()
        self.version = answer["doc_version"]
        return answer

    def tree(self) -> dict[str, Any]:
        tree = self.client.get(f"{API}/{self.id}", headers=HEADERS).json()
        assert tree["doc_version"] == self.version
        return tree

    def sheet(self, name: str = "Sheet 1", **params: Any) -> str:
        return self.send("POST", "/sheets", {"name": name}, **params)["sheet"]["id"]

    def view(self, sheet: str, projection: str = "front", **params: Any) -> str:
        body: dict[str, Any] = {
            "ref_document_id": self.part,
            "projection": projection,
            "position": {"x_mm": 50.0, "y_mm": 60.0},
        }
        if projection == "section":
            body["section_params"] = {"plane": {"kind": "datum_plane", "plane": "XZ"}}
        return self.send("POST", f"/sheets/{sheet}/views", body, **params)["view"]["id"]

    def dimension(self, view: str, offset: float = 5.0) -> str:
        made = self.send("POST", f"/views/{view}/dimensions", _dimension(offset))
        return made["dimension"]["id"]

    def sheet_edit(self, ids: dict[str, str], **change: Any) -> Any:
        return self.send("PATCH", f"/sheets/{ids['sheet']}", change)

    def note(self, sheet: str, text: str = "DEBURR") -> str:
        made = self.send("POST", f"/sheets/{sheet}/annotations", _note(text))
        return made["annotation"]["id"]


def _dimension(offset: float, **more: Any) -> dict[str, Any]:
    return {
        "dimension": {
            **more,
            "type": "linear",
            "measurement": {"mode": "edge_length", "edge": _EDGE},
            "placement": {"offset_mm": offset},
        }
    }


def _note(text: str) -> dict[str, Any]:
    return {
        "annotation": {
            "type": "note",
            "text": text,
            "position": {"x_mm": 10.0, "y_mm": 10.0},
        }
    }


def _content(tree: dict[str, Any]) -> dict[str, Any]:
    """The tree without what legitimately moves on a restore."""
    header = {
        k: v
        for k, v in tree["drawing"].items()
        if k not in ("doc_version", "updated_at")
    }
    return {"drawing": header, "sheets": tree["sheets"]}


@pytest.fixture
def drawing(client: TestClient) -> Drawing:
    return Drawing(client)


Edit = Callable[[Drawing, dict[str, str]], Any]

#: Every edit the drawing page can make, on a sheet holding one of everything.
EDITS: dict[str, Edit] = {
    "add a sheet": lambda d, _: d.sheet("Sheet 2"),
    "change the sheet": lambda d, i: d.send(
        "PATCH",
        f"/sheets/{i['sheet']}",
        {
            "orientation": "portrait",
            "projection": "first_angle",
            "title_block": {"title": "PLATE", "author": "QA"},
            "parts_list_structure": "indented",
        },
    ),
    "delete the sheet": lambda d, i: d.send("DELETE", f"/sheets/{i['sheet']}"),
    "add a view": lambda d, i: d.view(i["sheet"], "right"),
    "move the view": lambda d, i: d.send(
        "PATCH",
        f"/views/{i['view']}",
        {"position": {"x_mm": 91.5, "y_mm": 72.25}, "auto_place": False},
    ),
    "delete the view": lambda d, i: d.send("DELETE", f"/views/{i['view']}"),
    "delete the section": lambda d, i: d.send("DELETE", f"/views/{i['section']}"),
    "add a dimension": lambda d, i: d.dimension(i["view"], 9.0),
    "move the dimension": lambda d, i: d.send(
        "PATCH", f"/dimensions/{i['dimension']}", _dimension(22.5)
    ),
    "tolerance the dimension": lambda d, i: d.send(
        "PATCH",
        f"/dimensions/{i['dimension']}",
        _dimension(5.0, tolerance={"type": "deviation", "upper": 0.1, "lower": -0.05}),
    ),
    "tolerance the section's dimension": lambda d, i: d.send(
        "PATCH",
        f"/dimensions/{i['cut']}",
        _dimension(5.0, tolerance={"type": "fit", "fit": "H7"}, decimals=1),
    ),
    "change the scale": lambda d, i: d.sheet_edit(
        i, scale={"numerator": 1, "denominator": 2}
    ),
    "change the size": lambda d, i: d.sheet_edit(i, size="A4"),
    "turn the paper": lambda d, i: d.sheet_edit(i, orientation="portrait"),
    "scale one view": lambda d, i: d.sheet_edit(
        i, views=[{"view_id": i["view"], "scale": {"numerator": 2, "denominator": 1}}]
    ),
    "take a view out of line": lambda d, i: d.sheet_edit(
        i, views=[{"view_id": i["top"], "aligned": False}]
    ),
    "fill in the title block": lambda d, i: d.sheet_edit(
        i, title_block={"title": "PLATE", "drawing_number": "L-100", "revision": "B"}
    ),
    "add a revision": lambda d, i: d.sheet_edit(
        i, revisions=[{"revision": "A"}, {"revision": "B", "description": "WIDER"}]
    ),
    "clear the revisions": lambda d, i: d.sheet_edit(i, revisions=[]),
    "change the general tolerance": lambda d, i: d.sheet_edit(
        i, general_tolerance={"type": "text", "text": "AS CAST"}
    ),
    "clear the general tolerance": lambda d, i: d.sheet_edit(i, general_tolerance=None),
    "change the unit": lambda d, i: d.sheet_edit(i, dimension_unit="in"),
    "delete the dimension": lambda d, i: d.send(
        "DELETE", f"/dimensions/{i['dimension']}"
    ),
    "add a note": lambda d, i: d.note(i["sheet"], "BREAK EDGES"),
    "reword the note": lambda d, i: d.send(
        "PATCH", f"/annotations/{i['note']}", {"text": "BREAK EDGES"}
    ),
    "move the note": lambda d, i: d.send(
        "PATCH",
        f"/annotations/{i['note']}",
        {"position": {"x_mm": 50.0, "y_mm": 60.0}},
    ),
    "delete the note": lambda d, i: d.send("DELETE", f"/annotations/{i['note']}"),
    "rename the drawing": lambda d, _: d.send("PATCH", "", {"name": "renamed"}),
}


def _one_of_everything(drawing: Drawing) -> dict[str, str]:
    """A sheet with a view of each kind, dimensions on a view and on a section, a
    note and a dimension text near the paper's edge, and its release fields filled."""
    sheet = drawing.sheet()
    drawing.sheet_edit({"sheet": sheet}, size="A3")
    view = drawing.view(sheet)
    section = drawing.view(sheet, "section")
    ids = {
        "sheet": sheet,
        "view": view,
        "top": drawing.view(sheet, "top"),
        "section": section,
        "dimension": drawing.dimension(view),
        "cut": drawing.dimension(section),
        "note": drawing.note(sheet),
    }
    corner = _note("FAR CORNER")
    corner["annotation"]["position"] = {"x_mm": 380.0, "y_mm": 280.0}
    drawing.send("POST", f"/sheets/{sheet}/annotations", corner)
    fixed = _dimension(5.0)
    fixed["dimension"]["placement"]["text_pos"] = {"x_mm": 400.0, "y_mm": 280.0}
    drawing.send("POST", f"/views/{view}/dimensions", fixed)
    drawing.sheet_edit(
        ids,
        title_block={"title": "OLD"},
        revisions=[{"revision": "A", "description": "FIRST"}],
        general_tolerance={
            "type": "decimal_places",
            "rows": [{"places": 2, "plus_minus": 0.01}],
        },
    )
    return ids


@pytest.mark.parametrize("edit", EDITS.values(), ids=EDITS.keys())
def test_every_edit_undoes_and_redoes_verbatim(drawing: Drawing, edit: Edit) -> None:
    ids = _one_of_everything(drawing)
    before = drawing.tree()
    edit(drawing, ids)
    after = drawing.tree()
    assert _content(after) != _content(before)
    assert (after["can_undo"], after["can_redo"]) == (True, False)

    undone = drawing.send("POST", "/undo")
    assert _content(undone) == _content(before)
    assert (undone["can_undo"], undone["can_redo"]) == (True, True)
    assert _content(drawing.tree()) == _content(before)

    redone = drawing.send("POST", "/redo")
    assert _content(redone) == _content(after)
    assert (redone["can_undo"], redone["can_redo"]) == (True, False)


def test_undoing_a_smaller_sheet_forgets_where_it_pushed_things(
    drawing: Drawing,
) -> None:
    """A note and a dimension's text held at the border remember where they came from
    (``home``, ``text_home``). The undo takes that back with the move, and the redo
    brings it again, so the paper can still grow afterwards."""
    ids = _one_of_everything(drawing)
    before = drawing.tree()
    drawing.sheet_edit(ids, size="A4", orientation="portrait")
    after = str(_content(drawing.tree()))
    assert "'home': {" in after and "'text_home': {" in after
    undone = str(_content(drawing.send("POST", "/undo")))
    assert "'home': {" not in undone and "'text_home': {" not in undone
    assert _content(drawing.tree()) == _content(before)
    assert str(_content(drawing.send("POST", "/redo"))) == after


def test_undoing_a_section_delete_brings_back_its_dimensions(drawing: Drawing) -> None:
    ids = _one_of_everything(drawing)

    def on_section() -> list[str]:
        [sheet] = drawing.tree()["sheets"]
        return [d["id"] for d in sheet["dimensions"] if d["view_id"] == ids["section"]]

    drawing.send("DELETE", f"/views/{ids['section']}")
    assert on_section() == []
    drawing.send("POST", "/undo")
    assert on_section() == [ids["cut"]]


def test_undo_walks_back_to_the_empty_drawing_and_stops(drawing: Drawing) -> None:
    fresh = drawing.tree()
    assert (fresh["can_undo"], fresh["can_redo"]) == (False, False)
    drawing.dimension(drawing.view(drawing.sheet()))
    drawing.send("POST", "/undo")
    drawing.send("POST", "/undo")
    last = drawing.send("POST", "/undo")
    assert last["sheets"] == [] and last["can_undo"] is False
    version = drawing.version
    drawing.send("POST", "/undo")
    assert drawing.version == version  # a clean no-op, not an error


def test_a_new_edit_drops_the_redo_tail(drawing: Drawing) -> None:
    sheet = drawing.sheet()
    drawing.note(sheet, "one")
    drawing.send("POST", "/undo")
    drawing.note(sheet, "two")
    assert drawing.tree()["can_redo"] is False


def test_a_gesture_of_several_writes_is_one_step(drawing: Drawing) -> None:
    sheet = drawing.sheet()
    for projection in ("front", "top", "right"):
        drawing.view(sheet, projection, same_step=True)
    laid_out = drawing.tree()
    undone = drawing.send("POST", "/undo")
    assert undone["sheets"] == [] and undone["can_undo"] is False
    assert _content(drawing.send("POST", "/redo")) == _content(laid_out)


def test_same_step_after_an_undo_never_rewrites_an_older_step(drawing: Drawing) -> None:
    sheet = drawing.sheet()
    before = drawing.tree()
    drawing.note(sheet)
    drawing.send("POST", "/undo")
    drawing.view(sheet, same_step=True)
    assert _content(drawing.send("POST", "/undo")) == _content(before)


def test_the_history_is_bounded(
    drawing: Drawing, monkeypatch: pytest.MonkeyPatch
) -> None:
    cap = 20
    monkeypatch.setattr(history_core, "HISTORY_MAX", cap)
    monkeypatch.setattr(history_core, "HISTORY_MIN", cap)
    sheet = drawing.sheet()
    for n in range(cap + 5):
        drawing.note(sheet, f"note {n}")
    steps = 0
    while drawing.send("POST", "/undo")["can_undo"]:
        steps += 1
    assert steps + 1 == cap - 1


def test_a_stale_undo_is_refused(drawing: Drawing) -> None:
    drawing.sheet()
    response = drawing.client.post(
        f"{API}/{drawing.id}/undo", json={"expected_version": 0}, headers=HEADERS
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "stale_drawing_version"


def test_another_owner_cannot_undo(drawing: Drawing) -> None:
    drawing.sheet()
    response = drawing.client.post(
        f"{API}/{drawing.id}/undo",
        json={"expected_version": drawing.version},
        headers={PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000034bb"},
    )
    assert response.status_code == 404


def test_undo_never_brings_back_a_view_of_a_deleted_part(drawing: Drawing) -> None:
    view = drawing.view(drawing.sheet())
    drawing.send("DELETE", f"/views/{view}")
    before = drawing.tree()
    gone = drawing.client.delete(f"/api/v1/parts/{drawing.part}", headers=HEADERS)
    assert gone.status_code == 204
    response = drawing.client.post(
        f"{API}/{drawing.id}/undo",
        json={"expected_version": drawing.version},
        headers=HEADERS,
    )
    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "drawing_restore_conflict"
    assert error["details"]["ref_document_id"] == drawing.part
    assert drawing.tree() == before


def test_undoing_a_rename_onto_a_taken_name_is_refused(drawing: Drawing) -> None:
    drawing.send("PATCH", "", {"name": "renamed"})
    drawing.client.post(API, json={"name": "plate sheet"}, headers=HEADERS)
    response = drawing.client.post(
        f"{API}/{drawing.id}/undo",
        json={"expected_version": drawing.version},
        headers=HEADERS,
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "drawing_name_taken"
    assert drawing.tree()["drawing"]["name"] == "renamed"


def test_deleting_the_drawing_takes_its_history(drawing: Drawing) -> None:
    drawing.sheet()
    response = drawing.client.delete(f"{API}/{drawing.id}", headers=HEADERS)
    assert response.status_code == 204


def test_a_diameter_may_name_the_wall_of_a_sectioned_bore(drawing: Drawing) -> None:
    section = drawing.view(drawing.sheet(), "section")

    def post(topo_name: str | None) -> int:
        edge = {**_EDGE, "topo_name": topo_name}
        response = drawing.client.post(
            f"{API}/{drawing.id}/views/{section}/dimensions",
            json={
                "expected_version": drawing.version,
                "dimension": {"type": "diameter", "edge": edge},
            },
            headers=HEADERS,
        )
        return response.status_code

    assert post('["f:side:1","f:cap:start"]') == 422
    assert post('["f:side:1","section:1:abc"]') == 201


def _the_note(drawing: Drawing) -> dict[str, Any]:
    return drawing.tree()["sheets"][0]["annotations"][0]


def test_a_note_edit_changes_only_what_it_names(drawing: Drawing) -> None:
    sheet = drawing.sheet()
    note = drawing.note(sheet)
    drawing.send("PATCH", f"/annotations/{note}", {"text": "  BREAK EDGES  "})
    at = {"x_mm": 50.0, "y_mm": 60.0}
    drawing.send("PATCH", f"/annotations/{note}", {"position": at})
    stored = _the_note(drawing)
    assert stored["id"] == note
    assert stored["annotation"]["text"] == "BREAK EDGES"
    assert stored["annotation"]["position"] == at


def test_a_moved_note_does_not_go_back_when_the_sheet_grows(drawing: Drawing) -> None:
    ids = {"sheet": drawing.sheet()}
    drawing.sheet_edit(ids, size="A3")
    far = _note("FAR CORNER")
    far["annotation"]["position"] = {"x_mm": 380.0, "y_mm": 280.0}
    made = drawing.send("POST", f"/sheets/{ids['sheet']}/annotations", far)
    note = made["annotation"]["id"]
    drawing.sheet_edit(ids, size="A4")
    assert _the_note(drawing)["annotation"]["home"] is not None
    drawing.send("PATCH", f"/annotations/{note}", {"text": "STILL FAR"})
    assert _the_note(drawing)["annotation"]["home"] is not None
    at = {"x_mm": 50.0, "y_mm": 60.0}
    drawing.send("PATCH", f"/annotations/{note}", {"position": at})
    # It moves with the paper as a note that was always there does.
    there = _note("STILL FAR")
    there["annotation"]["position"] = at
    drawing.send("POST", f"/sheets/{ids['sheet']}/annotations", there)
    drawing.sheet_edit(ids, size="A3")
    moved, always = drawing.tree()["sheets"][0]["annotations"]
    assert moved["annotation"] == always["annotation"]


@pytest.mark.parametrize("change", [{}, {"text": "  "}])
def test_a_note_edit_must_change_something(
    drawing: Drawing, change: dict[str, Any]
) -> None:
    note = drawing.note(drawing.sheet())
    before = drawing.tree()
    refused = drawing.client.patch(
        f"{API}/{drawing.id}/annotations/{note}",
        json={"expected_version": drawing.version, **change},
        headers=HEADERS,
    )
    assert refused.status_code == 422, refused.text
    assert drawing.tree() == before
