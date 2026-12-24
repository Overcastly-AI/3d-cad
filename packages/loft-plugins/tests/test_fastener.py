"""The fastener plugin 1.0.0 (FASTENER-LIBRARY, RESEARCH §36), kernel-free.

The five ``services/geometry/goldens/fastener-*`` models and the every-size
fixture ``services/geometry/tests/fixtures/fastener_sizes.json.gz`` are exactly
what the plugin expands to; geometry checks the solids they build against
closed forms (``services/geometry/tests/test_fastener_library.py``).
Regenerate both after a deliberate change with ``python test_fastener.py``.
"""

import gzip
import json
import uuid
from pathlib import Path

import pytest
from loft_plugins import REGISTRY, PluginError, canonical_inputs, expand
from loft_wire.fasteners import (
    STANDARDS,
    THREADS,
    FastenerSpec,
    fastener_inputs,
    standard_lengths,
)
from loft_wire.features import EvaluatedFeatureInput, EvaluateTreeRequest

PLUGIN = REGISTRY.get("loft.fastener", "1.0.0")
GEOMETRY = Path(__file__).resolve().parents[3] / "services" / "geometry"
FIXTURE = GEOMETRY / "tests" / "fixtures" / "fastener_sizes.json.gz"

PART_ID = uuid.UUID("00000000-0000-0000-0000-00000000fa57")
FASTENER_ID = uuid.UUID("00000000-0000-0000-0000-00000000fa58")

GOLDENS: dict[str, FastenerSpec] = {
    "fastener-iso4762-m6x20": FastenerSpec(
        kind="socket_head_cap_screw", size="m6", length_mm=20.0
    ),
    "fastener-iso10642-m6x20": FastenerSpec(
        kind="countersunk_screw", size="m6", length_mm=20.0
    ),
    "fastener-iso4017-m8x30": FastenerSpec(kind="hex_bolt", size="m8", length_mm=30.0),
    "fastener-iso4032-m6": FastenerSpec(kind="hex_nut", size="m6"),
    "fastener-iso7089-m6": FastenerSpec(kind="plain_washer", size="m6"),
}


def request(spec: FastenerSpec) -> EvaluateTreeRequest:
    """The base features documents would send geometry for this fastener."""
    inputs = canonical_inputs(PLUGIN.manifest, fastener_inputs(spec))
    members = expand(PLUGIN, FASTENER_ID, inputs, {})
    return EvaluateTreeRequest(
        part_id=PART_ID,
        tree_version=1,
        features=[EvaluatedFeatureInput(id=m.id, feature=m.feature) for m in members],
        linear_deflection=0.1,
    )


def every_size() -> list[FastenerSpec]:
    """Each type in each size, a screw or bolt at its shortest length."""
    specs: list[FastenerSpec] = []
    for kind in STANDARDS:
        for size in THREADS:
            lengths = standard_lengths(kind, size)
            specs.append(
                FastenerSpec(
                    kind=kind, size=size, length_mm=lengths[0] if lengths else None
                )
            )
    return specs


def fixture_rows() -> list[dict[str, object]]:
    return [
        {
            "spec": spec.model_dump(mode="json"),
            "request": request(spec).model_dump(mode="json"),
        }
        for spec in every_size()
    ]


@pytest.mark.parametrize("name", GOLDENS)
def test_the_golden_is_the_plugins_expansion(name: str) -> None:
    committed = EvaluateTreeRequest.model_validate_json(
        (GEOMETRY / "goldens" / name / "model.json").read_text()
    )
    assert committed.model_dump(mode="json") == request(GOLDENS[name]).model_dump(
        mode="json"
    )


def test_the_every_size_fixture_is_the_plugins_expansion() -> None:
    assert json.loads(gzip.decompress(FIXTURE.read_bytes())) == fixture_rows()


def test_only_the_assembly_offers_it() -> None:
    assert PLUGIN.manifest.group == "fastener"


@pytest.mark.parametrize(
    ("inputs", "reason"),
    [
        (
            {"kind": "hex_bolt", "size": "m6", "length_mm": 22.0},
            "ISO 4017 lists M6 in lengths of 12, 16, 20",
        ),
        (
            {"kind": "socket_head_cap_screw", "size": "m3", "length_mm": 35.0},
            "ISO 4762 lists M3 in lengths of 5, 6, 8",
        ),
        (
            {"kind": "countersunk_screw", "size": "m12", "length_mm": 16.0},
            "ISO 10642 lists M12 in lengths of 20, 25, 30",
        ),
    ],
)
def test_a_length_the_standard_does_not_list_is_refused(
    inputs: dict[str, str | float], reason: str
) -> None:
    with pytest.raises(PluginError, match=reason):
        expand(PLUGIN, FASTENER_ID, canonical_inputs(PLUGIN.manifest, inputs), {})


def test_a_nut_ignores_the_length() -> None:
    nut = canonical_inputs(
        PLUGIN.manifest, {"kind": "hex_nut", "size": "m6", "length_mm": 7.0}
    )
    assert [m.feature for m in expand(PLUGIN, FASTENER_ID, nut, {})] == [
        f.feature for f in request(GOLDENS["fastener-iso4032-m6"]).features
    ]


if __name__ == "__main__":
    for golden, golden_spec in GOLDENS.items():
        folder = GEOMETRY / "goldens" / golden
        folder.mkdir(exist_ok=True)
        text = json.dumps(request(golden_spec).model_dump(mode="json"), indent=2)
        (folder / "model.json").write_text(text + "\n")
    FIXTURE.parent.mkdir(exist_ok=True)
    rows = json.dumps(fixture_rows(), separators=(",", ":")).encode()
    FIXTURE.write_bytes(gzip.compress(rows, mtime=0))
