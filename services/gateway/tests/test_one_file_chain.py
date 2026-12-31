"""One file, several parts, across the line (docs/design/one-file, slice 2), over the
real three services: what the slice promised, measured by the kernel.

- A vice of 7 different parts in 12 places comes in from STEP as 1 file, not 8.
- A leaf saved as its own part keeps its joint, its volume and its drawing, through
  the undo and the redo of the save.
- A copy made here of a linked leaf takes over its component: the joint, the sketch
  that follows it and the dimensions of the design's drawing read as before, and an
  edit of the copy leaves the original's volume alone.
"""

# pyright: reportPrivateUsage=false

import asyncio
import math
import sys
import uuid
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from build123d import Solid
from geometry.drawings.assembly_project import evaluate_assembly_drawing_views
from geometry.kernel.export import AssemblyComponent, export_step_assembly_bytes
from loft_wire.assemblies import EvaluateAssemblyRequest
from loft_wire.drawings import EvaluateAssemblyDrawingViewsRequest

sys.path.insert(0, str(Path(__file__).parent))
from test_assembly_import_chain import (
    ROUNDTRIP_TOL,
    _chain,
    _register,
    _upload,
)

pytestmark = pytest.mark.integration

#: A2's count, as boxes of volumes no two share: body, jaw, nut, screw, handle and two
#: knobs, two jaw plates, and four screws that hold them. (Name, size, how many.)
VICE = (
    ("Body", (150.0, 80.0, 40.0), 1),
    ("Sliding jaw", (50.0, 80.0, 30.0), 1),
    ("Nut", (20.0, 20.0, 15.0), 1),
    ("Lead screw", (160.0, 14.0, 14.0), 1),
    ("Handle", (100.0, 8.0, 8.0), 2),
    ("Jaw plate", (6.0, 80.0, 25.0), 2),
    ("Plate screw", (5.0, 5.0, 16.0), 4),
)


def _vice_step() -> bytes:
    components: list[AssemblyComponent] = []
    for row, (name, size, count) in enumerate(VICE):
        body = Solid.make_box(*size)
        for n in range(count):
            at = (200.0 * n, 100.0 * row, 0.0)
            components.append(
                AssemblyComponent(
                    name=name, body=body, translation=at, quaternion=(0, 0, 0, 1)
                )
            )
    return export_step_assembly_bytes("Bench vice", components)


class Api:
    """The gateway, as the browser calls it."""

    def __init__(self, client: httpx.AsyncClient, headers: dict[str, str]) -> None:
        self._client = client
        self._headers = headers

    async def __call__(
        self, method: str, path: str, body: Any = None, status: int = 200
    ) -> Any:
        answer = await self._client.request(
            method, f"/api/v1{path}", json=body, headers=self._headers
        )
        assert answer.status_code == status, (method, path, answer.text)
        return answer.json()

    async def solve(self, design: str) -> dict[str, Any]:
        """The design as its own window evaluates it, links kept current."""
        request = await self("GET", f"/assemblies/{design}/evaluation-request")
        solved: dict[str, Any] = await self(
            "POST", "/geometry/assembly/evaluate?write_back=true", request
        )
        return solved

    async def volume(self, part: str) -> float:
        done = await self("POST", f"/parts/{part}/evaluate")
        assert {row["status"] for row in done["features"]} == {"ok"}, done["features"]
        volume: float = done["properties"]["volume"]
        return volume


def test_a_vice_from_step_is_one_file(tmp_path: Path) -> None:
    async def scenario() -> None:
        async with _chain(tmp_path) as chain:
            headers = await _register(chain.client)
            api = Api(chain.client, headers)
            made = await _upload(
                chain.client, _vice_step(), name="Bench vice", headers=headers
            )
            assert made.status_code == 201, made.text
            graph = made.json()["assembly"]
            assert (await api("GET", "/parts"))["parts"] == []
            [row] = (await api("GET", "/assemblies"))["assemblies"]
            assert (row["name"], row["component_count"], row["linked_count"]) == (
                "Bench vice",
                12,
                0,
            )
            assert sorted(own["name"] for own in graph["own_parts"]) == sorted(
                name for name, _, _ in VICE
            )
            solved = await api.solve(graph["assembly"]["id"])
            total = sum(math.prod(size) * count for _, size, count in VICE)
            volume = solved["properties"]["volume"]
            assert volume == pytest.approx(total, abs=ROUNDTRIP_TOL * 100)

    asyncio.run(scenario())


# --- the hinge --------------------------------------------------------------------

LEAF = 60.0 * 40.0 * 3.0
HOLE = math.pi * 2.5**2 * 3.0


def _leaf_sketch(hole: dict[str, Any] | None = None) -> dict[str, Any]:
    """A 60 x 40 plate with a hole of 5 at (10, 20)."""
    corners = [(0.0, 0.0), (60.0, 0.0), (60.0, 40.0), (0.0, 40.0)]
    lines = [
        {
            "id": f"l{n}",
            "kind": "line",
            "start": {"x": x, "y": y},
            "end": dict(zip("xy", corners[(n + 1) % 4], strict=True)),
        }
        for n, (x, y) in enumerate(corners)
    ]
    circle = {"id": "h1", "kind": "circle", "center": {"x": 10.0, "y": 20.0}}
    return {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [*lines, {**circle, "radius": 2.5, **(hole or {})}],
        "constraints": [],
    }


async def _feature(api: Api, part: str, name: str, kind: str, params: Any) -> str:
    version = (await api("GET", f"/parts/{part}/features"))["tree_version"]
    made = await api(
        "POST",
        f"/parts/{part}/features",
        {
            "name": name,
            "expected_tree_version": version,
            "feature": {"type": kind, "version": 1, "params": params},
        },
        201,
    )
    return str(made["feature"]["id"])


async def _plate(api: Api, part: str, hole: Any = None) -> tuple[str, str]:
    sketch = await _feature(api, part, "Outline", "sketch", _leaf_sketch(hole))
    params = {
        "profile": {"kind": "feature", "feature_id": sketch},
        "direction": "normal",
        "distance_mm": 3.0,
        "operation": "add",
    }
    return sketch, await _feature(api, part, "Plate", "extrude", params)


def _rim(extrude: str) -> dict[str, Any]:
    """The hole's rim on top, as a click picks it."""
    seam = {"x": 12.5, "y": 20.0, "z": 3.0}
    return {
        "subshape_type": "edge",
        "curve": "circle",
        "end_a": seam,
        "end_b": seam,
        "midpoint": {"x": 7.5, "y": 20.0, "z": 3.0},
        "length_mm": 2 * math.pi * 2.5,
        "topo_name": f'["{extrude}:end","{extrude}:side:h1"]',
    }


async def _widen_hole(api: Api, part: str, radius: float) -> None:
    """The edit that tells a copy from its original: the hole, larger and moved."""
    tree = await api("GET", f"/parts/{part}/features")
    sketch = tree["features"][0]
    params = sketch["feature"]["params"]
    params["entities"][-1] |= {"radius": radius, "center": {"x": 15.0, "y": 24.0}}
    await api(
        "PATCH",
        f"/parts/{part}/features/{sketch['id']}",
        {
            "expected_tree_version": tree["tree_version"],
            "feature": {"type": "sketch", "version": 1, "params": params},
        },
    )


class Hinge:
    """Leaf A, and leaf B whose hole follows A's, on one hinge axis through both; with
    a sheet that gives the diameter of A's hole and its distance to B's."""

    def __init__(self, api: Api) -> None:
        self.api = api
        self.id = self.a = self.b = self.a_at = self.b_at = ""
        self.sheets: list[str] = []

    async def build(self) -> None:
        api = self.api
        self.id = (await api("POST", "/assemblies", {"name": "Hinge"}, 201))["id"]
        for n in range(2):
            made = await api(
                "POST",
                f"/assemblies/{self.id}/components",
                {"expected_version": n, "name": f"Leaf {'AB'[n]}"},
                201,
            )
            ids = made["part"]["id"], made["instance"]["id"]
            if n == 0:
                self.a, self.a_at = ids
            else:
                self.b, self.b_at = ids
        _, a_plate = await _plate(api, self.a)
        link = {
            "assembly_id": self.id,
            "host_occurrence_id": self.b_at,
            "occurrence_id": self.a_at,
            "part_id": self.a,
            "edge": _rim(a_plate),
        }
        _, b_plate = await _plate(api, self.b, {"projection": {"in_context": link}})
        joint = {
            "type": "joint",
            "motion": "revolute",
            "a": self.origin(self.a_at, a_plate),
            # B lies 10 under A, so a click on the top view picks A's hole.
            "b": {**self.origin(self.b_at, b_plate), "flip": True},
            "offset_mm": -10.0,
        }
        graph = await api("GET", f"/assemblies/{self.id}")
        await api(
            "POST",
            f"/assemblies/{self.id}/mates",
            {"expected_version": graph["doc_version"], "mate": joint},
            201,
        )
        self.sheets = [
            await self._drawing("Leaf A", self.a, "part"),
            await self._drawing("Hinge", self.id, "assembly"),
        ]

    def origin(self, instance: str, extrude: str) -> dict[str, Any]:
        rim = _rim(extrude)
        return {"instance_id": instance, "kind": "circle_centre", "signature": rim}

    async def _drawing(self, name: str, ref: str, kind: str) -> str:
        api = self.api
        drawing = (await api("POST", "/drawings", {"name": name}, 201))["id"]
        sheet = await api(
            "POST",
            f"/drawings/{drawing}/sheets",
            {
                "expected_version": 0,
                "name": "Sheet 1",
                "size": "A3",
                "orientation": "landscape",
                "projection": "third_angle",
            },
            201,
        )
        view = await api(
            "POST",
            f"/drawings/{drawing}/sheets/{sheet['sheet']['id']}/views",
            {
                "expected_version": 1,
                "ref_document_id": ref,
                "ref_document_kind": kind,
                "projection": "top",
                "position": {"x_mm": 150.0, "y_mm": 150.0},
            },
            201,
        )
        rim: dict[str, Any] = _rim(
            (await api("GET", f"/parts/{self.a}/features"))["features"][1]["id"]
        )
        if kind == "assembly":
            rim = await self._picked()
        await api(
            "POST",
            f"/drawings/{drawing}/views/{view['view']['id']}/dimensions",
            {
                "expected_version": 2,
                "dimension": {"type": "diameter", "edge": rim},
            },
            201,
        )
        return str(drawing)

    async def _picked(self) -> dict[str, Any]:
        """Leaf A's rim as a click on the design's top view gives it."""
        request = await self.api("GET", f"/assemblies/{self.id}/evaluation-request")
        drawn = evaluate_assembly_drawing_views(
            EvaluateAssemblyDrawingViewsRequest(
                assembly=EvaluateAssemblyRequest.model_validate(request),
                views=["top"],
            )
        )
        rims = [
            edge.source_edge
            for edge in drawn.views[0].edges
            if edge.source_edge is not None
            and edge.source_edge.curve == "circle"
            and f"{self.a_at}@" in (edge.source_edge.topo_name or "")
        ]
        assert rims
        return rims[0].model_dump(mode="json")

    async def graph(self) -> dict[str, Any]:
        graph: dict[str, Any] = await self.api("GET", f"/assemblies/{self.id}")
        return graph

    async def do(self, path: str, **body: Any) -> dict[str, Any]:
        body["expected_version"] = (await self.graph())["doc_version"]
        graph: dict[str, Any] = await self.api(
            "POST", f"/assemblies/{self.id}/{path}", body
        )
        return graph

    async def state(self) -> dict[str, Any]:
        """What the user sees: poses, volumes, joint, link and both sheets' numbers."""
        solved = await self.api.solve(self.id)
        numbers: list[Any] = []
        for drawing in self.sheets:
            sheet = await self.api("POST", f"/drawings/{drawing}/sheet")
            numbers += [
                float(dimension["text"]["value"].lstrip("\u00d8~"))
                if dimension["kind"] == "measured"
                else dimension["code"]
                for view in sheet["views"]
                for dimension in view["dimensions"]
            ]
        return {
            "status": solved["status"],
            "joint errors": solved["mate_errors"],
            "links": [link["state"] for link in solved["in_context"]],
            "poses": [row["placement"] for row in solved["instances"]],
            "volumes": [row["properties"]["volume"] for row in solved["instances"]],
            "sheets": numbers,
        }


def test_a_leaf_saved_out_and_copied_back_reads_the_same(tmp_path: Path) -> None:
    async def scenario() -> None:
        async with _chain(tmp_path) as chain:
            api = Api(chain.client, await _register(chain.client))
            hinge = Hinge(api)
            await hinge.build()
            await hinge.state()  # the first look stores where B's hole follows to
            before = await hinge.state()
            assert before["joint errors"] == [] and before["links"] == ["ok"]
            assert before["volumes"] == [pytest.approx(LEAF - HOLE, rel=1e-9)] * 2
            assert before["sheets"] == [5.0, 5.0]

            await hinge.do(f"parts/{hinge.a}/save-out", name="Leaf A", folder_id=None)
            assert await hinge.state() == before
            await hinge.do("undo")
            assert await hinge.state() == before
            await hinge.do("redo")
            assert await hinge.state() == before

            graph = await hinge.do(f"parts/{hinge.a}/copy-here")
            assert await hinge.state() == before
            copy = graph["instances"][0]["ref_document_id"]
            assert copy != hinge.a

            # An edit of the copy: the joint, B's hole and the design's own sheet
            # follow it, and the original and its sheet do not.
            original = await api.volume(hinge.a)
            await _widen_hole(api, copy, 4.0)
            await hinge.state()
            after = await hinge.state()
            wide = LEAF - math.pi * 4.0**2 * 3.0
            assert after["volumes"] == [pytest.approx(wide, rel=1e-9)] * 2
            assert after["joint errors"] == [] and after["links"] == ["ok"]
            assert after["sheets"] == [5.0, 8.0]
            assert await api.volume(hinge.a) == original

            # Undone, everything is on the original again; redone, on the copy.
            await hinge.do("undo")
            await hinge.state()
            assert await hinge.state() == before
            await hinge.do("redo")
            await hinge.state()
            assert await hinge.state() == after
            assert await api.volume(hinge.a) == original

    asyncio.run(scenario())


def test_an_assembly_the_design_is_in_keeps_its_joint(tmp_path: Path) -> None:
    """A door jointed to a leaf in the linked hinge, which then gets its own copy."""

    async def scenario() -> None:
        async with _chain(tmp_path) as chain:
            api = Api(chain.client, await _register(chain.client))
            hinge = Hinge(api)
            await hinge.build()
            await hinge.do(f"parts/{hinge.a}/save-out", name="Leaf A", folder_id=None)
            door = (await api("POST", "/assemblies", {"name": "Door"}, 201))["id"]
            made = await api(
                "POST",
                f"/assemblies/{door}/components",
                {"expected_version": 0, "name": "Panel"},
                201,
            )
            _, panel = await _plate(api, made["part"]["id"])
            placed = await api(
                "POST",
                f"/assemblies/{door}/instances",
                {
                    "expected_version": 1,
                    "ref_document_id": hinge.id,
                    "ref_document_kind": "assembly",
                    "name": "Hinge <1>",
                },
                201,
            )
            inside = uuid.uuid5(uuid.UUID(placed["instance"]["id"]), hinge.a_at)
            leaf = (await api("GET", f"/parts/{hinge.a}/features"))["features"][1]
            await api(
                "POST",
                f"/assemblies/{door}/mates",
                {
                    "expected_version": 2,
                    "mate": {
                        "type": "joint",
                        "motion": "rigid",
                        "a": hinge.origin(made["instance"]["id"], panel),
                        "b": hinge.origin(str(inside), leaf["id"]),
                    },
                },
                201,
            )
            before = await api.solve(door)
            assert before["mate_errors"] == []

            graph = await hinge.do(f"parts/{hinge.a}/copy-here")
            after = await api.solve(door)
            assert after["mate_errors"] == []
            poses = [row["placement"] for row in before["instances"]]
            assert [row["placement"] for row in after["instances"]] == poses

            # The hole moves on the copy; the door's joint, made to the original, is
            # on the copy's hole.
            await _widen_hole(api, graph["instances"][0]["ref_document_id"], 4.0)
            moved = await api.solve(door)
            assert moved["mate_errors"] == []
            assert [row["placement"] for row in moved["instances"]] != poses

    asyncio.run(scenario())
