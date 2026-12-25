"""The name backfill builds nothing that opening the part has built.

An old part was built once for the person opening it, once more to find its names,
and a third time at their next edit, because the names change the cache keys. The
picks are now looked at while the part is first built, and what is cached is filed
under the named tree too. So these tests count the features that are BUILT, and
hold the named part that resumes to the bytes of one built from nothing.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from geometry.features import tree as tree_module
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.features.ref_backfill import ref_names_report
from loft_wire.features import EvaluateTreeRequest
from loft_wire.ref_names import apply_ref_names, tree_needs_ref_names
from test_ref_backfill import BRACKET, Part, fresh_tree, make_request, part, strip_names

__all__ = ["part"]

_GOLDENS = sorted(Path(__file__).resolve().parent.parent.glob("goldens*/*/model.json"))


@pytest.fixture(autouse=True)
def built(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """The type of every feature built since the test began, on an empty cache."""
    seen: list[str] = []
    dispatch = tree_module._dispatch  # pyright: ignore[reportPrivateUsage, reportPrivateImportUsage]

    def counted(item: Any, state: Any) -> Any:
        seen.append(item.feature.type)
        return dispatch(item, state)

    monkeypatch.setattr(tree_module, "_dispatch", counted)
    reset_rebuild_cache()
    yield seen
    reset_rebuild_cache()


def _named(request: EvaluateTreeRequest) -> EvaluateTreeRequest:
    """*request* with its report applied as documents applies it."""
    report = ref_names_report(request)
    data = request.model_dump(mode="json")
    for item in data["features"]:
        mine = [o for o in report.outcomes if str(o.feature_id) == item["id"]]
        item["feature"]["params"], _ = apply_ref_names(item["feature"]["params"], mine)
    return EvaluateTreeRequest.model_validate(data)


def _answer(request: EvaluateTreeRequest) -> tuple[str, bytes | None]:
    evaluation = evaluate_tree(request)
    return evaluation.result.model_dump_json(), evaluation.glb


def test_an_old_part_is_built_once_not_three_times(
    part: Part, built: list[str]
) -> None:
    request = make_request(
        part.builder, strip_names(fresh_tree(part.builder, part.authored))
    )
    evaluate_tree(request)
    assert len(built) == len(request.features)
    named = _named(request)
    assert named != request
    evaluate_tree(named)
    assert len(built) == len(request.features)


def test_the_report_is_the_same_from_the_cache_and_from_nothing(part: Part) -> None:
    request = make_request(
        part.builder, strip_names(fresh_tree(part.builder, part.authored))
    )
    cold = ref_names_report(request)
    assert ref_names_report(request) == cold


def test_a_rolled_back_open_leaves_only_the_rest_to_build(built: list[str]) -> None:
    request = make_request(BRACKET, strip_names(fresh_tree(BRACKET, 60.0)))
    evaluate_tree(request.model_copy(update={"features": request.features[:-2]}))
    before = len(built)
    ref_names_report(request)
    assert built[before:] == [i.feature.type for i in request.features[-2:]]


def test_every_golden_with_an_old_pick_resumes_to_the_same_bytes() -> None:
    """The named tree, resumed from what the unnamed one left, against the named
    tree from nothing; then the same with its last feature suppressed, which
    resumes from the middle."""
    checked = 0
    for model in _GOLDENS:
        data = json.loads(model.read_text(encoding="utf-8"))
        if "features" not in data:
            continue
        data["features"] = strip_names(data["features"])
        request = EvaluateTreeRequest.model_validate(data)
        if not tree_needs_ref_names(request.features):
            continue
        reset_rebuild_cache()
        evaluate_tree(request)
        named = _named(request)
        edited = named.model_copy(deep=True)
        edited.features[-1].feature.suppressed = True
        warm = [_answer(named), _answer(edited)]
        cold: list[tuple[str, bytes | None]] = []
        for tree in (named, edited):
            reset_rebuild_cache()
            cold.append(_answer(tree))
        assert warm == cold, model.parent.name
        checked += 1
    assert checked >= 20


def test_nothing_after_a_failed_feature_is_filed_under_the_names(
    built: list[str],
) -> None:
    """What a failure leaves behind depends on the names of the picks after it."""
    tree = strip_names(fresh_tree(BRACKET, 60.0))
    failing = tree[3]["feature"]["params"]["edge"]["selector"]["signature"]
    for end in ("end_a", "end_b", "midpoint"):
        failing[end]["z"] += 500.0
    request = make_request(BRACKET, tree)
    opened = evaluate_tree(request).result
    assert opened.features[3].error is not None
    named = _named(request)
    assert named != request
    before = len(built)
    resumed = _answer(named)
    assert len(built) > before
    reset_rebuild_cache()
    assert _answer(named) == resumed
