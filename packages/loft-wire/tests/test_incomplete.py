"""What a file of an incomplete part says about itself."""

import uuid

import pytest
from loft_wire.features import EvaluateTreeResult, FeatureError, FeatureResult
from loft_wire.incomplete import (
    INCOMPLETE_HEADER,
    incomplete_headers,
    incomplete_part,
    partial_filename,
)
from loft_wire.omitted_occurrences import decode_omitted_header

PART = uuid.UUID(int=1)
FAILED = uuid.UUID(int=3)


def _result(*statuses: str) -> EvaluateTreeResult:
    error = FeatureError(code="fillet_failed", message="The round is too large.")
    return EvaluateTreeResult(
        part_id=PART,
        tree_version=1,
        features=[
            FeatureResult.model_validate(
                {
                    "feature_id": uuid.UUID(int=i + 2),
                    "status": status,
                    "error": error if status == "error" else None,
                }
            )
            for i, status in enumerate(statuses)
        ],
        mesh_glb_id=None,
        properties=None,
        last_good_feature_id=None,
    )


def test_a_whole_part_says_nothing() -> None:
    """A suppressed feature is left out on purpose."""
    assert incomplete_part(_result("ok", "suppressed", "ok")) is None
    assert incomplete_headers(None, name="Bracket", document_id=PART) == {}


def test_an_incomplete_part_counts_what_is_missing_and_says_why() -> None:
    error = incomplete_part(_result("ok", "error", "skipped", "ok"))
    assert error is not None
    assert error.message == (
        "2 features were not built, so the part is not complete. "
        "The first problem: The round is too large."
    )
    assert error.upstream_feature_id == FAILED
    headers = incomplete_headers(error, name="Br\u00fccke", document_id=PART)
    assert headers[INCOMPLETE_HEADER].isascii()
    [part] = decode_omitted_header(headers[INCOMPLETE_HEADER]).parts
    assert (part.name, part.part_document_id) == ("Br\u00fccke", str(PART))


@pytest.mark.parametrize(
    ("name", "partial"),
    [
        ("bracket.step", "bracket-partial.step"),
        ("bracket-partial.step", "bracket-partial.step"),
        ("m1.5-pin.stl", "m1.5-pin-partial.stl"),
    ],
)
def test_the_filename_says_partial_once(name: str, partial: str) -> None:
    assert partial_filename(name) == partial
