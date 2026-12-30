"""Loft geometry kernel layer — the ONLY code in the monorepo that may
import OCP/build123d (CLAUDE.md service boundaries).

Inputs are pydantic DTOs (:mod:`geometry.schemas`); outputs are GLB bytes
plus metadata DTOs. Kernel shapes (TopoDS/build123d) may be threaded through
service-internal evaluation state (the feature evaluator holds the current
body between features), but they never serialize into a DTO or cross the
service boundary.
"""

from collections.abc import Sequence

from build123d import Solid

from geometry.kernel.boolean import (
    BooleanDisjointError,
    BooleanEmptyError,
    boolean_bodies,
    boolean_bodies_measured,
)
from geometry.kernel.boolean_guard import BooleanIntegrityError, MeasuredBody
from geometry.kernel.chamfer import ChamferError, ChamferSizeError, chamfer_body
from geometry.kernel.colours import BodyColours, colour_glb
from geometry.kernel.datum import (
    DATUM_PLANES,
    build_datum_plane,
    midplane_between,
    offset_plane,
)
from geometry.kernel.degenerate import ZeroWidthSlit, find_zero_width_slits
from geometry.kernel.draft import DraftError, draft_body
from geometry.kernel.edges import (
    EdgeMatchTier,
    EdgeRecord,
    NoEdgesSelectedError,
    ResolvedEdge,
    durable_edge_match,
    edge_adjacency,
    edge_match_tier,
    edge_signature_dto,
    enumerate_edges,
    enumerate_edges_with_adjacency,
    resolve_edge,
    resolve_edge_durable,
    resolve_edges_each,
    select_edges,
)
from geometry.kernel.export import (
    AssemblyComponent,
    MeshExportNotManifoldError,
    StepAssemblyItem,
    SubAssemblyComponent,
    export_3mf_assembly_bytes,
    export_3mf_bytes,
    export_glb_assembly_bytes,
    export_glb_bytes,
    export_step_assembly_bytes,
    export_step_bytes,
    export_stl_assembly_bytes,
    export_stl_bytes,
    place_body,
)
from geometry.kernel.extrude import (
    BooleanError,
    CutRemovedNothingError,
    DisjointAddError,
    ProfileNotClosedError,
    ProfileUnsupportedError,
    build_profile_face,
    build_profile_faces,
    check_regions_apart,
    combine_body,
    combine_body_measured,
    extrude_face,
    symmetric_start,
)
from geometry.kernel.faces import (
    FaceResolutionError,
    PlanarFaceRecord,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    face_match_tier,
    planar_faces,
    resolve_face_plane,
    resolve_face_seat,
    resolve_faces,
)
from geometry.kernel.fillet import FilletError, FilletSizeError, fillet_body
from geometry.kernel.hole import (
    HoleError,
    HoleInvalidDiameterError,
    HoleOffBodyError,
    HoleRecessInvalidError,
    HoleTooDeepError,
    bore_hole,
    bore_tool,
    counterbore_tool,
    countersink_tool,
    cut_counterbore,
    cut_countersink,
    label_hole_tool,
)
from geometry.kernel.imports import (
    ImportNoSolidError,
    ImportParseError,
    ImportParseTimeoutError,
    ImportResponseTooLargeError,
    ImportTooManyProductsError,
    import_step_solid,
    solid_from_brep_bytes,
    solid_to_brep_bytes,
)
from geometry.kernel.interference import (
    CLASH_VOLUME_FLOOR_MM3,
    OverlapProbe,
    intersection_volume,
    probe_overlap,
)
from geometry.kernel.loft import LoftError, build_loft_section, loft_sections
from geometry.kernel.measure import EdgeIndexError, MeasureError, measure_targets
from geometry.kernel.mirror import (
    MirrorError,
    MirrorUnreachableError,
    cut_reflected_tools,
    fuse_reflected_tools,
    mirror_cut,
    mirror_union,
    reflect_tools,
)
from geometry.kernel.overlay import selection_overlay
from geometry.kernel.path_chain import PathNotConnectedError
from geometry.kernel.pattern import (
    PatternAngleError,
    PatternAxisError,
    PatternCountError,
    PatternDirectionError,
    PatternDisjointError,
    PatternError,
    PatternSpacingError,
    PatternUnreachableError,
    check_pattern_count,
    circular_pattern,
    circular_pattern_cut,
    circular_pattern_placements,
    cut_placed_tools,
    fuse_placed_tools,
    linear_pattern,
    linear_pattern_cut,
    linear_pattern_placements,
)
from geometry.kernel.properties import combine_properties, measure_shape
from geometry.kernel.provenance import (
    FaceProvenance,
    FaceProvenanceRecorder,
    attribute_faces,
)
from geometry.kernel.removal import bounds_apart, removal_reaches_body
from geometry.kernel.resolution import ResolutionTally
from geometry.kernel.revolve import (
    AxisIntersectsProfileError,
    AxisNotInSketchPlaneError,
    NoAxisError,
    ResolvedRevolveAxis,
    RevolveError,
    build_revolve_profile_faces,
    check_axis_clears_profile,
    resolve_axis_line,
    resolve_revolve_axis,
    revolve_face,
)
from geometry.kernel.shapes import build_box, build_cylinder
from geometry.kernel.shell import ShellError, ShellThicknessError, shell_body
from geometry.kernel.step_assembly import (
    ReadProduct,
    StepAssemblyRead,
    read_step_assembly,
)
from geometry.kernel.sweep import (
    PathEmptyError,
    SweepError,
    build_path_wire,
    sweep_profile,
)
from geometry.kernel.sweep_closed import PathCornerError
from geometry.kernel.tessellate import ANGULAR_DEFLECTION, glb_stats, tessellate_glb
from geometry.kernel.threads import (
    ISO_METRIC_PITCHES,
    ResolvedThread,
    ThreadBoreMismatchError,
    ThreadError,
    ThreadUnsupportedError,
    check_tap_drill_bore,
    format_designation,
    resolve_iso_metric_thread,
)
from geometry.kernel.twist import (
    MeshExportTooDenseError,
    TwistError,
    TwistPathError,
    check_3mf_twist_budget,
    mesh_helicoidal_faces,
    twisted_extrude_face,
    twisted_sweep_face,
)
from geometry.kernel.types import BodyShape
from geometry.schemas import (
    BoxParams,
    CylinderParams,
    ExportFormat,
    ExportRequest,
    ShapeRequest,
    TessellateRequest,
    TessellationMetadata,
)

__all__ = [
    "CLASH_VOLUME_FLOOR_MM3",
    "DATUM_PLANES",
    "ISO_METRIC_PITCHES",
    "AssemblyComponent",
    "AxisIntersectsProfileError",
    "AxisNotInSketchPlaneError",
    "BooleanDisjointError",
    "BooleanEmptyError",
    "BooleanError",
    "BooleanIntegrityError",
    "ChamferError",
    "ChamferSizeError",
    "CutRemovedNothingError",
    "DisjointAddError",
    "DraftError",
    "EdgeIndexError",
    "EdgeMatchTier",
    "EdgeRecord",
    "FaceProvenance",
    "FaceProvenanceRecorder",
    "FaceResolutionError",
    "FilletError",
    "FilletSizeError",
    "HoleError",
    "HoleInvalidDiameterError",
    "HoleOffBodyError",
    "HoleRecessInvalidError",
    "HoleTooDeepError",
    "ImportNoSolidError",
    "ImportParseError",
    "ImportParseTimeoutError",
    "ImportResponseTooLargeError",
    "ImportTooManyProductsError",
    "LoftError",
    "MeasureError",
    "MeasuredBody",
    "MeshExportNotManifoldError",
    "MeshExportTooDenseError",
    "MirrorError",
    "MirrorUnreachableError",
    "NoAxisError",
    "NoEdgesSelectedError",
    "OverlapProbe",
    "PathCornerError",
    "PathEmptyError",
    "PathNotConnectedError",
    "PatternAngleError",
    "PatternAxisError",
    "PatternCountError",
    "PatternDirectionError",
    "PatternDisjointError",
    "PatternError",
    "PatternSpacingError",
    "PatternUnreachableError",
    "PlanarFaceRecord",
    "ProfileNotClosedError",
    "ProfileUnsupportedError",
    "ReadProduct",
    "ResolutionTally",
    "ResolvedEdge",
    "ResolvedRevolveAxis",
    "ResolvedThread",
    "RevolveError",
    "ShellError",
    "ShellThicknessError",
    "StepAssemblyItem",
    "StepAssemblyRead",
    "SubAssemblyComponent",
    "SubshapeAmbiguousError",
    "SubshapeUnresolvedError",
    "SweepError",
    "ThreadBoreMismatchError",
    "ThreadError",
    "ThreadUnsupportedError",
    "TwistError",
    "TwistPathError",
    "ZeroWidthSlit",
    "attribute_faces",
    "boolean_bodies",
    "boolean_bodies_measured",
    "bore_hole",
    "bore_tool",
    "bounds_apart",
    "build_box",
    "build_cylinder",
    "build_datum_plane",
    "build_loft_section",
    "build_path_wire",
    "build_profile_face",
    "build_profile_faces",
    "build_revolve_profile_faces",
    "build_shape",
    "chamfer_body",
    "check_axis_clears_profile",
    "check_pattern_count",
    "check_regions_apart",
    "check_tap_drill_bore",
    "circular_pattern",
    "circular_pattern_cut",
    "circular_pattern_placements",
    "combine_body",
    "combine_body_measured",
    "combine_properties",
    "counterbore_tool",
    "countersink_tool",
    "cut_counterbore",
    "cut_countersink",
    "cut_placed_tools",
    "cut_reflected_tools",
    "draft_body",
    "durable_edge_match",
    "edge_adjacency",
    "edge_match_tier",
    "edge_signature_dto",
    "enumerate_edges",
    "enumerate_edges_with_adjacency",
    "evaluate_export",
    "evaluate_tessellation",
    "export_3mf_assembly_bytes",
    "export_3mf_bytes",
    "export_glb_assembly_bytes",
    "export_glb_bytes",
    "export_solid",
    "export_step_assembly_bytes",
    "export_step_bytes",
    "export_stl_assembly_bytes",
    "export_stl_bytes",
    "extrude_face",
    "face_match_tier",
    "fillet_body",
    "find_zero_width_slits",
    "format_designation",
    "fuse_placed_tools",
    "fuse_reflected_tools",
    "glb_stats",
    "import_step_solid",
    "intersection_volume",
    "label_hole_tool",
    "linear_pattern",
    "linear_pattern_cut",
    "linear_pattern_placements",
    "loft_sections",
    "measure_shape",
    "measure_targets",
    "midplane_between",
    "mirror_cut",
    "mirror_union",
    "offset_plane",
    "place_body",
    "planar_faces",
    "probe_overlap",
    "read_step_assembly",
    "reflect_tools",
    "removal_reaches_body",
    "resolve_axis_line",
    "resolve_edge",
    "resolve_edge_durable",
    "resolve_edges_each",
    "resolve_face_plane",
    "resolve_face_seat",
    "resolve_faces",
    "resolve_iso_metric_thread",
    "resolve_revolve_axis",
    "revolve_face",
    "select_edges",
    "selection_overlay",
    "shell_body",
    "solid_from_brep_bytes",
    "solid_to_brep_bytes",
    "sweep_profile",
    "symmetric_start",
    "tessellate_glb",
    "twisted_extrude_face",
    "twisted_sweep_face",
]


def build_shape(request: ShapeRequest) -> Solid:
    """Dispatch a validated request to its shape builder.

    Accepts the shared ``ShapeRequest`` base, so tessellation and export
    requests build through the identical path. Dispatch is on the params
    model — ``ShapeRequest`` validation guarantees it matches ``shape`` —
    and ``params`` is a closed union, so pyright checks this match for
    exhaustiveness as new shape kinds land.
    """
    match request.params:
        case BoxParams():
            return build_box(request.params.x, request.params.y, request.params.z)
        case CylinderParams():
            return build_cylinder(request.params.radius, request.params.height)


def evaluate_tessellation(
    request: TessellateRequest,
) -> tuple[bytes, TessellationMetadata]:
    """Core evaluation shared by the REST route and the arq worker task.

    Builds the shape, measures exact B-rep properties, tessellates to GLB.
    Deterministic end to end: identical requests yield identical metadata and
    byte-identical GLB (RESEARCH §9).
    """
    shape = build_shape(request)
    properties = measure_shape(shape)
    glb, mesh = tessellate_glb(shape, request.linear_deflection)
    return glb, TessellationMetadata(properties=properties, mesh=mesh)


def export_solid(
    shape: BodyShape,
    fmt: ExportFormat,
    linear_deflection: float,
    angular_deflection: float,
    name: str | None = None,
    *,
    twisted: bool = False,
    solid_names: Sequence[str | None] | None = None,
    colours: BodyColours | None = None,
) -> bytes:
    """Export an already-built solid in *fmt* — the shared format dispatch.

    Single source of the format→bytes mapping (CLAUDE.md DRY rule): the
    parametric-shape export path (:func:`evaluate_export`) and the
    evaluated-feature-tree export path (``geometry.api.export_tree``) both go
    through here, so a filleted part and a primitive box export identically.
    STEP ignores the deflection arguments (exact B-rep); STL and 3MF use both;
    GLB uses the linear one and the service-wide angular setting, because it IS
    the viewport's mesh (:func:`~geometry.kernel.export.export_glb_bytes`).
    Deterministic (RESEARCH §9; :mod:`geometry.kernel.export` pins the STEP
    timestamp and the 3MF UUIDs).

    **The formats do not share a unit** — STEP/STL/3MF are millimetres, GLB is
    metres per the glTF spec. ``loft_wire.geometry.EXPORT_UNITS`` is the
    single place that records it and the export gate asserts every format's
    round-tripped extents against it.

    *name* is the document name the STEP PRODUCT / 3MF objects carry (audit N4 —
    a file named after a UUID containing ``PRODUCT('SOLID')`` tells a vendor
    nothing). ``None`` keeps the writer default, so the parametric-shape path
    and every existing caller are byte-identical to before. STL and GLB carry no
    names.

    *solid_names* (STEP only, BODY-NAMES) names each solid of *shape*, in its
    ``solids()`` order: ``MANIFOLD_SOLID_BREP('Front wall · Stud 3')``. ``None``
    names none, and the file is byte-identical to before. *colours*
    (APPEARANCE) colours its solids and faces, in every format but STL, which
    has no place for a colour.

    ``twisted`` (the body comes from a tree with a twisted extrude) meshes the
    helicoidal flanks with a bounded cost before STL/GLB, and REFUSES a 3MF of
    a body too dense to mesh that way, because lib3mf's writer re-meshes a copy
    at full cost (:func:`geometry.kernel.twist.check_3mf_twist_budget`; design
    twisted-extrude.md §6.1). ``False`` (every other caller) changes nothing.
    """
    match fmt:
        case "step":
            return export_step_bytes(
                shape, name=name, solid_names=solid_names, colours=colours
            )
        case "stl":
            if twisted:
                mesh_helicoidal_faces(shape, linear_deflection, angular_deflection)
            return export_stl_bytes(shape, linear_deflection, angular_deflection)
        case "3mf":
            if twisted:
                check_3mf_twist_budget(shape, angular_deflection)
            return export_3mf_bytes(
                shape,
                linear_deflection,
                angular_deflection,
                name=name,
                colours=colours,
            )
        case "glb":
            if twisted:
                mesh_helicoidal_faces(shape, linear_deflection, ANGULAR_DEFLECTION)
            glb = export_glb_bytes(shape, linear_deflection)
            if colours is None or not colours.matches(shape):
                return glb
            return colour_glb(glb, colours.shown(shape))


def evaluate_export(request: ExportRequest) -> bytes:
    """Build the requested shape and export it in the requested format.

    Deterministic end to end: identical requests yield byte-identical files
    (RESEARCH §9; see :mod:`geometry.kernel.export` for the STEP timestamp
    pinning that makes this true).
    """
    shape = build_shape(request)
    return export_solid(
        shape, request.format, request.linear_deflection, request.angular_deflection
    )
