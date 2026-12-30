"""Name stored picks that predate history names (DESIGN-INTENT-BACKFILL).

The kernel half of the backfill (the wire half and the rationale are
:mod:`loft_wire.ref_names`; the decision is RESEARCH §14, "Backfill"). What each
pick is was noted when its feature was built (:mod:`geometry.features.ref_naming`,
which has the rule), so for a part that was just opened the report comes from the
rebuild cache and builds nothing.

Writing the names changes the features' params, and with them the cache keys, so
the next rebuild of the same part would start over. A pick is named only when it
resolves exactly, with the name or without, to the same subshape: the named part
is the same part, and :func:`ref_names_report` files what is cached under its keys
too.
"""

import uuid
from importlib import metadata
from typing import Any, Final

from loft_wire.features import EvaluateTreeRequest, SubshapeRef
from loft_wire.ref_names import (
    RefNameOutcome,
    RefNamesReport,
    apply_ref_names,
    iter_subshape_ref_paths,
    signature_digest,
)
from py_kit.metrics import record_ref_backfill_ref

from geometry.features.tree import evaluate_tree, file_under_names


def _kernel_version() -> str:
    """The geometry build that computes names, for the documents journal."""

    def version(dist: str) -> str:
        try:
            return metadata.version(dist)
        except metadata.PackageNotFoundError:
            return "unknown"

    return (
        f"loft-geometry {version('loft-geometry')}; "
        f"build123d {version('build123d')}; OCP {version('cadquery-ocp-novtk')}"
    )


KERNEL_VERSION: Final = _kernel_version()


def ref_names_report(request: EvaluateTreeRequest) -> RefNamesReport:
    """One outcome per stored subshape reference of *request*, in tree order
    then walk order. Deterministic: a pure function of the request."""
    evaluation = evaluate_tree(request)
    noted = {
        (feature_id, outcome.path): outcome
        for feature_id, found in evaluation.ref_outcomes.items()
        for outcome in found
    }
    # What a failed feature leaves behind depends on the names of the picks after
    # it (:mod:`geometry.features.failures`), and a sketch's result repeats its
    # projected picks, names and all: only what is before either is shared.
    renamed = {
        feature_id
        for (feature_id, _path), outcome in noted.items()
        if outcome.outcome == "named"
    }
    shared = next(
        (
            i
            for i, r in enumerate(evaluation.result.features)
            if r.error is not None or (r.data is not None and r.feature_id in renamed)
        ),
        len(request.features),
    )
    # The cache holds the build once nothing else does (`store_on_release`).
    del evaluation
    outcomes: list[RefNameOutcome] = []
    for item in request.features:
        for path, ref in iter_subshape_ref_paths(item.feature.params):
            signature = ref.selector.signature
            found = noted.get((item.id, path))
            if signature.topo_name is not None or found is None:
                # Not noted: suppressed, after a failure, or blocked on a suppressed
                # reference. The feature never ran, so nothing resolved it.
                found = RefNameOutcome(
                    feature_id=item.id,
                    path=path,
                    kind="face" if isinstance(ref, SubshapeRef) else "edge",
                    signature_sha256=signature_digest(signature),
                    outcome=(
                        "already_named"
                        if signature.topo_name is not None
                        else "not_evaluated"
                    ),
                )
            outcomes.append(found)
            # loft_ref_backfill_refs_total{outcome}
            record_ref_backfill_ref(found.outcome)
    if any(outcome.outcome == "named" for outcome in outcomes):
        file_under_names(request, _named(request, outcomes), shared)
    return RefNamesReport(
        tree_version=request.tree_version, kernel=KERNEL_VERSION, outcomes=outcomes
    )


def _named(
    request: EvaluateTreeRequest, outcomes: list[RefNameOutcome]
) -> EvaluateTreeRequest:
    """*request* as documents will send it once it has written the names."""
    by_feature: dict[uuid.UUID, list[RefNameOutcome]] = {}
    for outcome in outcomes:
        by_feature.setdefault(outcome.feature_id, []).append(outcome)
    named: dict[str, Any] = request.model_dump(mode="json")
    for item, sent in zip(named["features"], request.features, strict=True):
        if sent.id in by_feature:
            item["feature"]["params"], _ = apply_ref_names(
                item["feature"]["params"], by_feature[sent.id]
            )
    return EvaluateTreeRequest.model_validate(named)
