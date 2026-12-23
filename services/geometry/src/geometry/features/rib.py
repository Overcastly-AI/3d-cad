"""The Rib / Web feature: resolve the sketch, build the rib, join it (RIB-WEB).

The geometry is :mod:`geometry.kernel.rib`; the semantics are
:mod:`loft_wire.rib`. The rib joins the active body and is recorded as a
``fuse`` tool, so a pattern or a mirror repeats exactly the trimmed rib.
"""

# pyright: reportPrivateUsage=false

from loft_wire.features import EvaluatedFeatureInput, FeatureError, RibFeature

from geometry.features.datum_sketch import _resolve_solved_profile
from geometry.features.state import EvaluationState
from geometry.kernel import BooleanError, DisjointAddError
from geometry.kernel.naming import face_name
from geometry.kernel.rib import RibError, RibSpec, build_rib, join_rib


def _evaluate_rib(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Grow the sketch's open lines to the active body and fuse them in.

    The active body is only replaced on success. Face names: a rib's top is
    ``top:<line id>`` and its two flanks ``back`` / ``front``; a web's flanks
    are ``left:<line id>`` / ``right:<line id>`` under one ``top``.
    """
    feature = item.feature
    assert isinstance(feature, RibFeature), "registry dispatches on type='rib'"
    params = feature.params
    resolved = _resolve_solved_profile(params.profile, state)
    if isinstance(resolved, FeatureError):
        return resolved
    plane, solved = resolved
    body = state.active_body
    body_id = state.active_body_id
    if body is None or body_id is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "A rib grows until it meets a body, but no body-affecting feature "
                "precedes this one; model the part's walls first."
            ),
        )
    spec = RibSpec(
        direction=params.direction,
        thickness=params.thickness_mm,
        side=params.side,
        depth=params.distance_mm if params.extent == "distance" else None,
        flip=params.flip,
    )
    try:
        tool = build_rib(plane, solved.entities, spec, body)
        joined = join_rib(body, tool.solids, state.body_volume(body_id))
    except RibError as exc:
        return FeatureError(
            code=exc.code,
            message=str(exc),
            upstream_feature_id=(
                params.profile.feature_id
                if exc.code in ("rib_line_closed", "rib_line_unsupported")
                else None
            ),
        )
    except DisjointAddError:
        return FeatureError(
            code="rib_misses_body",
            message=(
                "Part of the rib does not touch the body, so it would float. Move "
                "its line over the body, or let it grow To Next."
            ),
        )
    except BooleanError as exc:
        return FeatureError(code="boolean_failed", message=str(exc))
    generated = [
        (face, None if label is None else face_name(item.id, label))
        for face, label in tool.labels
    ]
    state.set_active_body(joined.shape, generated, volume=joined.volume)
    state.record_feature_tools(item.id, "fuse", list(tool.solids), generated)
    return None
