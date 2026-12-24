"""Stateless blend preview: the part with a draft fillet or chamfer BUILT.

The dialog shows the real result shaded on the body, as Fusion 360 and
SolidWorks do (benchmark 2026-12, top-15 item 2). The tree before the feature is
evaluated through the ordinary :func:`geometry.features.evaluate_tree`, so the
rebuild cache answers it; the selector resolves exactly as the edge preview and
the feature resolve it; and the blend is the feature's own kernel call
(:func:`~geometry.kernel.fillet_body` / :func:`~geometry.kernel.chamfer_body`),
which works on a copy. So the preview is the built feature's body, the cached
body before it stays a resume point for the next radius, and nothing is stored.

``tests/test_blend_preview.py`` holds the preview to the feature: same volume,
same mesh. See :mod:`loft_wire.edge_preview` for the contract.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

import time
from collections import Counter
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from build123d import Edge, Face
from loft_wire.edge_preview import (
    BlendCorner,
    BlendPreviewFace,
    BlendPreviewRequest,
    BlendPreviewResult,
    BlendSizeFit,
)
from OCP.TopoDS import TopoDS
from OCP.TopTools import TopTools_IndexedMapOfShape

from geometry.edge_preview import SELECTION_ERRORS, edge_corners, select_on_target
from geometry.faults import unexpected_query_failure
from geometry.features import evaluate_tree, tree_no_body_error
from geometry.features.modify import rule_no_edges_warning
from geometry.features.state import invalid_body_message
from geometry.features.tree import TreeEvaluation, snapshot_shape, tree_has_twist
from geometry.kernel import (
    ChamferError,
    ChamferSizeError,
    FilletError,
    FilletSizeError,
    chamfer_body,
    fillet_body,
    tessellate_glb,
)
from geometry.kernel.chamfer import ChamferTimeoutError
from geometry.kernel.edge_rules import edge_positions
from geometry.kernel.fillet import FilletTimeoutError
from geometry.kernel.fillet_guard import tangent_contours
from geometry.kernel.healing import new_geometry_is_valid
from geometry.kernel.naming import (
    BodyNames,
    OpHistory,
    carry_names,
    face_neighbours,
)
from geometry.kernel.provenance import explore_faces, surface_key
from geometry.kernel.seams import seam_map
from geometry.kernel.types import BodyShape
from geometry.mesh_store import store_mesh_glb

#: Seconds the search for WHICH edge fails may take after a failed blend. It
#: rebuilds the selection chain by chain (~30-100 ms each on a small part), and
#: an answer without a culprit now beats one with it much later.
DIAGNOSE_SECONDS = 2.5

#: A size any roundable edge takes: edges that fail at the size asked for and
#: build at this one (or a tenth of the ask, if smaller) fail for their size.
PROBE_SIZE_MM = 0.1


def evaluate_blend_preview(request: BlendPreviewRequest) -> BlendPreviewResult:
    """*request*'s blend built on its tree's last-good body, as a mesh.

    A blend that cannot be built is a 200 with ``error`` (the feature's own
    message) and, when the kernel can tell, the edges that fail. A tree with no
    body is the overlay's 422 ``tree_overlay_failed``; an unexpected kernel
    raise a 422 ``blend_preview_failed``.
    """
    # Held to the end: the evaluation owns the shapes used below.
    evaluation = evaluate_tree(request.tree)
    if evaluation.body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_overlay_failed", action="preview"
        )
    try:
        return _build(request, evaluation)
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="blend_preview_failed", action="blend preview"
        ) from exc


def _build(
    request: BlendPreviewRequest, evaluation: TreeEvaluation
) -> BlendPreviewResult:
    try:
        body, chosen = select_on_target(evaluation, request.edges, request.chamfer)
    except SELECTION_ERRORS as exc:
        return BlendPreviewResult(error=str(exc))
    if not chosen:
        verb = "bevel" if request.chamfer else "round"
        return BlendPreviewResult(error=rule_no_edges_warning(verb).message)
    history = OpHistory()
    try:
        blended = _blend(body, chosen, request, history)
    except (FilletTimeoutError, ChamferTimeoutError) as exc:
        return BlendPreviewResult(error=str(exc))
    except (FilletError, ChamferError) as exc:
        why = _diagnose(body, chosen, request)
        size_fit: BlendSizeFit = "unrelated"
        if isinstance(exc, FilletSizeError | ChamferSizeError):
            size_fit = "too_large" if why.size_known else "unsure"
        return BlendPreviewResult(
            error=str(exc),
            size_fit=size_fit,
            fail_together=why.together,
            failed_edges=why.edges,
        )
    worked_on = body if history.worked_on is None else history.worked_on
    if not new_geometry_is_valid(blended, [worked_on]):
        noun = "chamfer" if request.chamfer else "fillet"
        return BlendPreviewResult(error=invalid_body_message(noun))

    # The part as drawn: this body replaced, every other body as it is. A
    # single-body part is that body (`select_on_target` was handed the whole).
    shape = (
        blended
        if len(evaluation.bodies) <= 1
        else snapshot_shape(
            {
                key: blended if held is body else held
                for key, held in evaluation.bodies.items()
            }
        )
    )
    glb, _ = tessellate_glb(
        shape,
        request.tree.linear_deflection,
        twisted=tree_has_twist(request.tree),
    )
    corners = edge_corners(body)
    positions = edge_positions(body, _sources(history))
    created = _created_faces(
        blended,
        worked_on,
        [
            (face, corners[at] if at >= 0 else "other")
            for at, (_, face) in zip(positions, history.generated, strict=True)
        ],
    )
    return BlendPreviewResult(
        mesh_glb_id=store_mesh_glb(glb), faces=_ordinals(shape, blended, created)
    )


def _sources(history: OpHistory) -> list[Edge]:
    """The edge each generated face came from, in ``history.generated`` order."""
    return [source for source, _ in history.generated if isinstance(source, Edge)]


def _blend(
    body: BodyShape,
    edges: list[Edge],
    request: BlendPreviewRequest,
    history: OpHistory | None = None,
    *,
    size_mm: float | None = None,
) -> BodyShape:
    build = chamfer_body if request.chamfer else fillet_body
    size = request.size_mm if size_mm is None else size_mm
    return build(body, edges, size, history=history)


@dataclass
class _Diagnosis:
    """Why a blend failed, as far as :data:`DIAGNOSE_SECONDS` could tell."""

    #: ``body.edges()`` positions of the edges that fail; empty when not known.
    edges: list[int]
    #: Each of those edges builds alone; only the set fails.
    together: bool
    #: They build at a small size, so the size is what fails.
    size_known: bool


def _diagnose(
    body: BodyShape, chosen: list[Edge], request: BlendPreviewRequest
) -> _Diagnosis:
    """Which of *chosen* make the blend fail, and whether the size is why.

    Each tangent chain is what OCCT blends as one, so chains are what is tried:
    every chain alone first, and the ones that fail alone are the answer. When
    each builds alone they fail TOGETHER (two rounds that meet), and no one of
    them is to blame: the answer is the smallest set found that still fails.
    """
    deadline = time.monotonic() + DIAGNOSE_SECONDS

    def fails(edges: list[Edge], size_mm: float) -> bool:
        if time.monotonic() > deadline:
            raise TimeoutError
        try:
            _blend(body, edges, request, size_mm=size_mm)
        except (FilletError, ChamferError):
            return True
        return False

    size = request.size_mm
    # The blend passes over a seam beside other edges, so a seam is never to blame
    # (alone it fails, and the answer would mark a line the user cannot see).
    seams = seam_map(body)
    edges = [edge for edge in chosen if not seams.Contains(edge.wrapped)]
    chains = tangent_contours(body, edges or chosen, chamfer=request.chamfer)
    failing: list[list[Edge]] = []
    together = size_known = False
    try:
        if len(chains) == 1:
            failing = chains
        else:
            for chain in chains:
                if fails(chain, size):
                    failing.append(chain)
            if not failing:
                together = True
                failing = chains  # the answer if the time runs out in there
                failing = _first_clash(chains, lambda edges: fails(edges, size))
        size_known = not fails(
            [edge for chain in failing for edge in chain],
            min(PROBE_SIZE_MM, size / 10),
        )
    except TimeoutError:
        pass  # what is known by now is still true
    return _Diagnosis(
        edges=[at for chain in failing for at in edge_positions(body, chain)],
        together=together,
        size_known=size_known,
    )


def _first_clash(
    chains: list[list[Edge]], fails: Callable[[list[Edge]], bool]
) -> list[list[Edge]]:
    """The first pair of *chains* that fails, or the chains up to the one that
    breaks the blend when no pair with it does."""
    built = list(chains[0])
    for count, chain in enumerate(chains[1:], start=1):
        built += chain
        if not fails(built):
            continue
        if count > 1:
            for other in chains[:count]:
                if fails([*other, *chain]):
                    return [other, chain]
        return chains[: count + 1]
    return chains


def _created_faces(
    blended: BodyShape,
    before: BodyShape,
    generated: list[tuple[Face, BlendCorner]],
) -> dict[int, BlendCorner]:
    """The faces of *blended* the blend made, by explorer ordinal.

    OCCT's history pairs edges with raw faces; ``clean`` may rebuild those, so
    they are followed into the result by the naming machinery
    (:func:`~geometry.kernel.naming.carry_names`: identity, then surface). The
    PATCH where several rounds meet at a vertex has no edge behind it: a face
    that is neither named nor on a surface *before* had is one, and takes the
    corner most of its blend neighbours have.
    """
    old = [Face(TopoDS.Face_s(face)) for face in explore_faces(before)]
    corner_of: dict[str, BlendCorner] = {
        f"new{i}": corner for i, (_, corner) in enumerate(generated)
    }
    names = carry_names(
        blended,
        [BodyNames.of_pairs((face, f"old{i}") for i, face in enumerate(old))],
        [(face, f"new{i}") for i, (face, _) in enumerate(generated)],
    ).face_names(blended)
    out: dict[int, BlendCorner] = {}
    nameless: list[int] = []
    for at, name in enumerate(names):
        if name is None:
            nameless.append(at)
        elif (corner := corner_of.get(name.split("/")[0])) is not None:
            out[at] = corner
    if not nameless:
        return out
    surfaces = {surface_key(face) for face in old} - {None}
    faces = blended.faces()
    patches = [at for at in nameless if surface_key(faces[at]) not in surfaces]
    if patches:
        around = face_neighbours(blended, len(names))
        settled: Mapping[int, BlendCorner] = dict(out)
        for at in patches:
            votes: Counter[BlendCorner] = Counter(
                settled[n] for n in around[at] if n in settled
            )
            out[at] = votes.most_common(1)[0][0] if votes else "other"
    return out


def _ordinals(
    shape: BodyShape, blended: BodyShape, created: Mapping[int, BlendCorner]
) -> list[BlendPreviewFace]:
    """*created* re-indexed on the drawn part's faces (the mesh's ordinals)."""
    index = TopTools_IndexedMapOfShape()
    for face in shape.faces():
        index.Add(face.wrapped)
    faces = blended.faces()
    return [
        BlendPreviewFace(index=index.FindIndex(faces[at].wrapped) - 1, corner=corner)
        for at, corner in sorted(created.items())
    ]
