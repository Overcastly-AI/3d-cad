# Architecture decisions

The live decisions, each with its reason. Change one only by updating this
file in the same commit. Section numbers and IDs are stable, because code
comments cite them. Longer versions of these sections, with the full
measurements, are in git: `git show 36ea73b8:docs/RESEARCH.md`. Design notes
that code comments cite but that are no longer in the tree are at
`git show 5b6fd28:docs/design/<name>.md`.

## 1. Geometry kernel: OCCT via OCP, with build123d

**Decision.** OCCT 7.x through the OCP bindings, with build123d as the
modeling layer, used only inside `services/geometry`.

**Why.** OCCT is the only mature open-source B-rep kernel (solids, fillets,
booleans, STEP, meshing). OCP is complete, and build123d saves us the topology
plumbing. _Rejected:_ FreeCAD (an application, not an embeddable kernel),
SolveSpace (GPL, limited), SDF kernels (not B-rep), truck (immature).

**License.** OCCT is LGPL-2.1 with an exception; OCP and build123d are
Apache-2.0.

**Helical construction.** Twist is `BRepOffsetAPI_MakePipeShell` along a
straight spine with a helix as auxiliary spine: an exact screw motion. The
volume is checked against area x distance, because OCCT can return an inverted
solid that `BRepCheck` accepts. A twist whose estimated cost exceeds 4.5 s is
refused (`twist_failed`). See `docs/design/twisted-extrude.md`.

**Extrude twist deprecated (TWIST-TO-SWEEP, founder, 2026-10-09).** No
mainstream CAD twists an extrude, so twist lives on Sweep, through the same
kernel call. The extrude's `twist_angle_deg` / `twist_center` are read-only
legacy (`loft_wire.legacy_twist`): setting or changing one is a 422
`extrude_twist_deprecated`. Stored rows still load and rebuild as before, and
imports, version restores and duplicates are not refused.

## 2. Sketch solver: planegcs

**Decision.** FreeCAD's PlaneGCS via the `planegcs` package (LGPL-2.1+), behind
the `SketchSolver` protocol (`geometry.sketch.solver`). Callers never import
`planegcs`. _Rejected:_ SolveSpace (`py-slvs`, `python-solvespace`), GPLv3.

Rules the solver keeps:

- **Deterministic (SKETCH-SOLVE-HEAP-ORDER).** The same sketch gives a
  bitwise-identical result within and across processes
  (`test_sketch_heap_order.py`). planegcs 0.8.0 made three choices by memory
  address: two column orders and which merged value seeds a solve. A 24-line
  under-constrained polygon came back 27.4 um apart within one process, so
  Loft builds planegcs from source with `vendor/planegcs-loft.patch`, which
  orders all three by declaration index. An under-constrained sketch past 64
  parameters may solve differently once, on upgrade (`docs/OPERATIONS.md` §5);
  goldens are byte-identical. The build needs a C++20 compiler, CMake, Eigen 3
  and Boost headers. `scripts/check-vendored-planegcs.py` proves that the
  vendored files are exactly the patched sdist's, and sdist plus patch is the
  corresponding source we offer. Eigen (MPL-2.0) is compiled in and listed there
  too. To change the patch, edit the tree, regenerate the patch and bump
  `+loft.N`, because uv rebuilds only when `pyproject.toml` changes. _Rejected:_
  allocating parameters ourselves (the binding owns the storage); a canonical
  second solve (it runs in the same address-ordered layout).
- **A projected entity is fixed solver geometry (SKETCH-PROJECT-EDGES).** Every
  parameter is declared fixed, so it adds 0 degrees of freedom (DOF).
  `geometry.sketch.projected` clears the arc rules the binding adds, which
  would read as redundant. _Rejected:_ free parameters pinned by constraints
  (they move within tolerance); patching the binding.
- **An under-constrained solve holds the author's geometry.** After it
  converges, every free coordinate and radius is pinned back to the author's
  value and re-solved (the "settle"), so a dimension edit moves only what it
  names.
- **A settle refines the plain solve and never re-orients it.** If an entity
  would run backwards relative to the plain solve, the plain solve is used.
- **An edited dimension never turns an edge round unless it has to
  (SOLVE-STEP-FLIP).** A big step (50 -> 60) could put a 1 mm edge on its other
  side with every constraint true. When a solve reverses an edge
  (`geometry.sketch.dimension_walk`), the changed dimensions are walked from the
  drawn values in steps instead, and that answer is used if it reverses fewer
  edges and still satisfies everything. The first step is shorter than the
  shortest reversed edge, the next aims at the end from where the first points,
  and only a step that fails or reverses an edge is halved. The number of solves
  is capped, never the time. A solve that reverses nothing is untouched. The over-defined check never walks, because it only asks whether
  subsets solve (one check took 95 s). _Rejected:_ always walking, which is
  slower and gains nothing where no edge reversed; even steps throughout, which
  took 4 s on a seven-line sketch.
- **Every constraint is verified against the shipped geometry** by an
  independent residual (`geometry.sketch.residual`). planegcs's own status is
  not evidence. A violated constraint is `sketch_conflicting`, and the input is
  returned untouched.
- **A collapse (zero radius or length) that the constraints do not force is
  retried** from the author's pose; one they do force is refused.
- Spline fit points can take point constraints. Spline tangency waits for a
  native spline primitive.
- **Tangency has two forms, as in FreeCAD** (`geometry.sketch.tangency`,
  SKETCH-ENDPOINT-TANGENT). A whole-curve `tangent` leaves the contact point
  free. A `tangent` that names an end of each curve (`a_point`/`b_point`) is
  the coincidence plus the tangency at it. The branch is read from the end
  names, never the coordinates, because coordinates let a drag hold a cusp.
  Sketch-fillet joins are endpoint tangents.
- **A length can be measured to a virtual sharp, as in SolidWorks and Fusion
  360** (`geometry.sketch.virtual_sharp`, SKETCH-FILLET-KEEP-DIMS). A
  `distance` may name another line for either end (`start_sharp`,
  `end_sharp`); that end is where the two infinite lines meet. A sketch fillet
  or chamfer keeps the trimmed legs' dimensions this way: before, an 80 x 50
  outline at R5 -> R15 came out 100 x 70. Parallel lines read `conflicting`. A
  stored distance solves as before (2,098 sketches, the PBT-1 sweep included).
- **Point dimensions follow Fusion 360's Sketch Dimension**
  (`geometry.sketch.point_distance`, SKETCH-POINT-DISTANCE). Two points give
  `point_distance` (aligned, horizontal or vertical, chosen by where the label
  is dropped). A point and a line give `point_line_distance`. Either operand
  may be a virtual sharp. The horizontal, vertical and point-line forms are
  signed, with the side read from the submitted geometry; planegcs's unsigned
  distance let a lip corner jump outside its rim with the typed value still
  true. The side is held by an auxiliary point on a rigid stick. _Rejected:_
  the foot of the perpendicular at a signed right angle, which diverges when
  the line crosses the point.

## 3. Monorepo of services, contract-first

**Decision.** One monorepo: `apps/web`; `services/{gateway,geometry,documents}`;
`packages/{loft-wire,py-kit,loft-script,contracts,ts-client,design}`.

- **One source of truth for types.** Pydantic models (`loft-wire` and service
  DTOs) generate OpenAPI (`packages/contracts`), which generates the TS client.
  Hand-written duplicates are defects. Shared service code lives once in
  `py-kit`.
- **Service boundaries.** Geometry never touches the database, documents
  never imports the kernel, and the web app talks only to the gateway.

## 3a. The scripting API is a gateway client

`packages/loft-script` (`import loft`) calls only gateway routes the browser
can call, and imports no kernel or database. The MCP server will be a thin
adapter over it. This is enforced by a generated operation table
(`loft/_operations.py`), a transport that refuses undeclared request shapes,
and a parity test over every call site (`tests/test_contract_parity.py`).

## 3b. Wire types are their own distribution

`packages/loft-wire` depends only on `pydantic` and `email-validator`, so
`pip install loft-script` does not pull in a web server, ORM or queue.
`py-kit` and `loft-script` depend on it, never the reverse
(`test_wire_dependency_closure.py`, `test_install_weight.py`). Metrics are
wired through an observer registry (`loft_wire.instrument`).

## 4. Data and messaging

PostgreSQL 16 holds users, documents and feature trees. Redis 7 + arq is used
for rate limiting and the job queue. Meshes and exports go to S3-compatible
object storage, content-addressed. Without `S3_URL` the geometry service uses
an in-process LRU cache.

**The bundled object store is SeaweedFS** (OBJECT-STORE, founder, 2026-10-21):
Apache-2.0, actively released, one process. It replaced MinIO, which is
AGPL-3.0 (§8) and unmaintained upstream. _Rejected:_ Garage (AGPL-3.0), Ceph
RGW (needs a cluster). The compose service pins the image by tag and digest,
allows no anonymous access and creates the bucket before it reports healthy.
The store holds only derived artifacts, so switching stores loses nothing a
rebuild cannot recreate. The client is generic boto3, so AWS S3, R2 or an
existing MinIO work through `S3_URL` and the `S3_*` credentials.

## 5. Frontend

React 19 + Vite + TypeScript SPA; TanStack Router and Query; Tailwind; three.js
through react-three-fiber and drei; zustand for editor state. There is no
server-side rendering, because a CAD client is long-lived and stateful. Meshes
arrive as GLB, and the client never runs the kernel.

- **Content-addressed meshes** are auth-gated but not scoped to an owner. This
  is safe only because the id is a content hash. Do not reuse the pattern for
  any artifact that is sensitive to its owner.
- **Design system** (`packages/design`): tokens, primitives and fonts, consumed
  by both the Tailwind preset and the WebGL scene, so two renderers share one
  palette.

## 6. Tooling

uv workspaces (ruff, pyright strict, pytest); pnpm workspaces (eslint,
prettier, vitest, Playwright); a root `justfile`; GitHub Actions (`ci`, `e2e`,
`deploy-path`).

## 7. Cloud-native posture

Twelve-factor: config via env, one Dockerfile per service, `/healthz` and
`/readyz` from `py-kit`, JSON logs, stateless services. Docker Compose is the
dev and small self-host path; Helm comes later.

## 8. Licensing

The app is MIT. MIT, BSD, Apache and LGPL (dynamically linked) dependencies
are allowed, as is OCCT's LGPL with its exception. **GPL and AGPL are
forbidden.** Two points follow; details are in `docs/LICENSING.md`:

1. Shipping images makes us a distributor. LGPL §6 then requires the license
   text, notice and an offer of corresponding source (§6(d)).
2. Package metadata lies. The OCP wheel declares Apache-2.0 but vendored GPL
   jbigkit. The license gate (`scripts/check-licences.py`, in `just lint`)
   reads the binaries, and jbigkit is stripped from our images.

## 9. Geometry QA strategy

The correctness gates, run in CI and by `geometry-qa`:

- **Golden models** (`services/geometry/goldens*/`): rebuild from the feature
  tree. Mass properties must match within the golden's documented tolerance;
  topology and mesh counts must match exactly. A part with no material reports
  no mass: null, never 0.
- **Determinism** (solver, rebuild and export): two in-process rebuilds and one
  in a fresh interpreter give byte-identical GLB and metadata. A named set of
  features is applied in tree order, never request order. Never quantize a
  stored id.
- **Shell reproducibility.** OCCT's Arc-join offset orders faces by memory
  address, so a sealed hollow came out different on every build. Arc still
  decides every Shell. For a sealed hollow of an analytic body with no concave
  edge, the Intersection join also runs, in a child under a 10 s CPU budget,
  and its reproducible build ships only when it matches Arc's in shells, faces,
  volume, area, centroid and inertia. It is never trusted alone: it can drop a
  pocket. Other Arc results get a canonical face order and fixed addresses
  (next entry; `kernel/shell.py`). An invalid result is healed by rebuilding
  each face from its own edges (`kernel/shell_heal.py`).
- **Where the order of addresses decides, they are fixed.** A wall of exactly
  twice the shell's thickness was built on some rebuilds and refused on others.
  A shell whose order can matter (a concave edge, or two faces away from the
  opening) runs in a blend-server child at the same addresses every time, in up to 16 fixed orders (`kernel/steady_memory.py`).
  That needs Linux and glibc. Another glibc or OCCT may answer such a body
  differently.
- **A shell is checked against its definition, not against another offset.**
  Both joins can agree on a valid, wrong solid. `kernel/shell_walls.py` checks
  that every cavity face is t from the kept faces, every point t inside a kept
  face is on the result, and every kept face is still there. A failure is
  `shell_thickness_too_large` (with the thickest wall that fits) or
  `shell_failed`. Over 173 bodies, 7 wrong solids shipped before and none now.
  Known gap: a missing pocket up to about 2.2 mm^3 can pass.
- **A shell answers inside the request.** Offset cost grows with the faces
  squared (906 faces: 77 to 89 s of CPU). A body of 500 faces or more is
  offset in a child under a 40 s CPU budget and refused past it
  (`ShellTimeout`), so the outcome can depend on the machine's speed.
- **A multi-body shell gets one solid's time, not N times it.** Each lump is
  hollowed on its own, as in Fusion, and all lumps share one 40 s allowance.
  Small lumps stay in-process, because a trip through the child changes signed
  zeros in the exported bytes.
- **STEP round-trip:** export, re-import and compare within `ROUNDTRIP_TOL`
  (1e-7) unless a golden records a measured override. A body is made conformal
  before export only when `BRepCheck` rejects it, and never if the heal moves
  the volume.
- **Export byte-determinism** in every format, in-process and across restarts:
  the STEP timestamp is pinned, writer counters are canonicalized and 3MF UUIDs
  are derived. We drive OCCT's STEP writer ourselves for correct names. Units
  are declared per format (`EXPORT_UNITS`): STEP, STL and 3MF in mm; glTF in
  meters, Y-up.
- **Volume integration** lives in one place (`properties.volume_properties`).
  Spline-swept faces use exact NURBS twins; offset faces use our own
  Gauss-Legendre rule per knot span.
- **A feature checks its own material, not a body delta.** On a 60,000 mm^3
  B-spline enclosure the before/after volumes missed a Ø2.5 x 10 pocket by
  ~1.8 mm^3, and a valid hole was refused. A Hole measures `tool ∩ body`
  (`kernel/hole.py`).
- **Refuse, do not heal, missing material:** zero-width slits
  (`find_zero_width_slits`) and degenerate parameters are typed feature errors.
- **A simplification may not change material:** `clean_shape` discards any
  `clean()` that moves the volume. `BRepCheck` runs when a body is admitted and
  again at publish time; an invalid body is never measured, meshed or exported.
- **Boolean integrity guard (BOOLEAN-COINCIDENT-TUBE).** OCCT can return a
  valid, wrong solid: a tube tangent to an equal-diameter bend lost an inner
  void (732801.92 mm^3 shipped against 718211.506 derived). After every boolean
  feature, in-chain add or cut, mirror and pattern (`kernel/boolean_guard.py`),
  the volume must lie within the operands' bounds to 1e-6 of A + sum B, and
  each solid must have one outer shell, negative void shells and no open shell.
  A failed bound is confirmed on `volume_properties`, then the boolean is
  re-run once with a 1e-5 mm fuzzy value and ships only if it passes; else
  `boolean_failed`. 1e-7 mm changes nothing, 1e-6 mm splits one case into seven
  lumps, and 1e-4 mm moves the frame by 0.5 mm^3. A result that `BRepCheck` also
  rejects goes to admission (`invalid_body`). The sheet-metal edge flange is not
  guarded yet.
- **An assembly STEP instances its parts** (solid count equals unique part
  count).
- **Artifacts for a machine are checked against the part**, not against
  themselves. For example, each flat-pattern DXF is checked for isometry,
  handedness and one cut per through hole.
- **Performance budgets:** wall-clock tripwires run in `just test`; the detail
  is in `just bench`.

## 9a. Materials and mass

A body has a material with a density. Mass is derived in the kernel, in grams,
and is null when there is no material. Materials ride
`EvaluateTreeRequest.materials`, and a change bumps `tree_version`. A roll-up
(multi-body or assembly) is null unless every contributor has a material. The
library is served (`GET /api/v1/materials`), not duplicated in the client.

## 10. Assemblies

An assembly is its own document type in `services/documents`: instances plus
mates, referencing parts by id. It resolves to the part's tip until part
versioning exists (`ref_pinned_version` is in the schema). **The mate solver is
our own**: rigid bodies, damped Gauss-Newton or LM seeded from the authored
placements, no random restarts, and a closed-form path for trees. It is
deterministic and sits behind an `AssemblySolver` protocol. _Rejected:_
SolveSpace (GPL). Mates reference geometry through the same face and edge
signatures features use. Geometry evaluates each unique part once and returns a
shared mesh plus a solved transform per instance.

## 11. Drawings

A drawing is its own document type that references parts and assemblies by id.
Projection is OCCT **exact HLR** (hidden-line removal, `HLRBRep_Algo`), with a
canonical edge sort, a per-view budget and a typed `view_projection_failed`.
**Dimensions reference model edges**, never projected 2D edges, so a part edit
gives an honest `subshape_unresolved` rather than a wrong number. Geometry
composes SVG, PDF (reportlab, BSD) and DXF (ezdxf, MIT) as content-addressed
artifacts. The neutral `ViewGeometry` DTO drives the client-side sheet editor.

**Sheet fit.** A view's box is its drawn extent, with the caption's width and
height. Auto-layout centers only the views it places, then shifts them just
enough to stay inside the border. A view whose ink still leaves the border is
an `off_sheet` error stamped on every export, never moved silently. A
hand-placed view's stored position keeps its original meaning, so saved sheets
do not move.

**Durable dimension references (QA-DRAWING-DIMS-DURABLE).** As in Fusion 360, a
dimension follows its model edge through an edit and is lost only when that
edge is gone. A dimension stores the edge's persistent name (§14). Resolution
tries the drawing's geometric tiers first, then `resolve_edge_durable`. A named
reference refuses to re-anchor onto an edge the body names differently. Older
references without names use the geometric tiers only.

**Center marks and hole positions (QA-DRAWING-CENTRE-MARKS).** As in Fusion
360, SolidWorks and Onshape, every circle seen end-on gets an automatic center
mark, one per distinct center, drawn to ISO 128-20 / ASME Y14.2 as explicit
segments so SVG, PDF and DXF (layer `CENTER`) match. There is no per-view
option to turn marks off. A hole center is a dimension anchor named through its
circle edge. Two linear modes use it: `edge_to_centre` and `centre_to_centre`
(horizontal, vertical or aligned). Both are measured in the view plane. Iso is
flagged as foreshortened; section and flat-pattern views refuse
(`dimension_not_placeable`).

## 12. Datum-plane conventions (scripting trap)

| Datum | x_dir | y_dir | normal (extrude direction) |
| ----- | ----- | ----- | -------------------------- |
| `XY`  | +X    | +Y    | +Z                         |
| `XZ`  | +X    | +Z    | **-Y**                     |
| `YZ`  | +Y    | +Z    | +X                         |

`y_dir = z_dir x x_dir` always. An offset datum slides along its parent's own
normal (off `XZ` by +5 lands at y = -5); `flip` negates the normal and keeps
`x_dir`. An on-face datum sits at the face's area centroid with the outward
normal, and `x_dir = deterministic_x_dir(normal)`, the world axis least aligned
with the normal. A midplane between parallel sides takes side A's normal. A
plane at an angle has `x_dir` along its line and its origin at the line's point
nearest the world origin (§18). Scripts should read the resolved plane back
rather than guess a sign.

## 13. Sessions and tokens

Access tokens are HS256 JWTs (1 h) carrying `sub` and `sid`. Refresh tokens
are random 256-bit values in an `HttpOnly; Secure; SameSite=Strict` cookie
scoped to `/api/v1/auth`. They rotate on use, and reusing an old one revokes
the whole session. Sessions time out after 24 h idle (sliding) and 7 days
absolute. Without TLS on a host other than localhost, the limit is a hard 1 h.

## 14. Picked references: history names before geometry

**Decision (DESIGN-INTENT-REFS).** A picked face or edge stores a history-based
name (`topo_name`) beside its geometric signature. A face is named by the
feature that made it and from what: an extrude side from its sketch entity id,
its caps `start`/`end`, a fillet face from the edge it replaced. Every other
face keeps its name while it is the same OCCT shape, or lies on the same exact
surface (`SurfaceKey`). An edge is the sorted pair of its two face names
(`geometry/kernel/naming.py`).

**Why.** Fusion 360, SolidWorks and Onshape carry a pick through a dimension
edit because they name by history. Geometry alone cannot: a drafted wall that
moves along X also moves within its own plane, so a width edit lost Fillet1 and
everything after it.

**Order and refusal.** Exact signature first, then the name, then the shape. A
face or edge the body names differently is never the answer. The shape only
chooses between pieces of one split face, or finds a face the body cannot name.
A ref without a name resolves by shape alone.

**The shape does not outrank the name (FACE-REF-JUMP).** Until 2026-12-31 a face
found by shape won over the name, as "doubt". Two steps that swapped heights then
moved a sketch, hole, shell, draft or joint to the other step with no error. In
1,200 random edited parts (truth from a grid, no names) that rule took a wrong
face 171 times. Name first took one: the picked piece of a split face was gone,
and the last piece of the same face, on the same plane, answered, as before.
Nothing that was right became wrong (`test_face_refs_follow.py`).

**A merged face answers to every name it took in.** A top that lands flush with
another makes one face with one name. The name that would vanish becomes an alias
of the face its region lies in, if that is one face. A line that is deleted and
drawn again is a new line, and a pick on its face is lost, as in Fusion 360.

**A name lasts as long as its part.** Each name of a joined face keeps the region it
stood for, and is dropped when the face no longer shares area with it: sample
points first, the exact common area when none hits. Only `_Entry.aliases` holds the
list (an assertion keeps a `FaceName` out), and an op that tilts the face drops it.
The FIRST name can go too. The face is then called by one of the others, but it is
carried under the old name, since split pieces, fillets and copies are named after
it; a pick saved under the old name answers only while the face has exactly the
stored shape (`was_called`). Renaming it outright moved 5 of 2,804 saved picks.
`test_joined_face_every_feature.py` runs this through every feature.

**A strict hit must agree with the name (JOINT-STRICT-WRONG-HOLE).** Identical
geometry is not identity: moving a picked hole and adding another where it was
landed a joint on the wrong hole with no error. So for a named ref, an exact
hit that the body names differently is dropped, and the name finds the picked
subshape or nothing (`subshape_unresolved`). A split piece's qualifier
(`/<digest>`) is ignored unless another subshape holds the exact stored name
(`test_strict_name_check.py`).

**What each operation names:**

- Revolve and loft sides are named from the profile edge's sketch entity
  (`side:<id>:<span>` past two loft sections).
- A pattern copy is `<pattern>:i<k>:<source face>`, a mirror image
  `<mirror>:m:<source face>`.
- Each piece of a split face is `<name>/<digest of its neighbors' names>`,
  unnamed if any neighbor is unnamed or two pieces share a neighborhood. When
  differently named faces share a surface, a re-bounded face takes the name of
  the one whose region contains it.
- A stored edge name also reaches the pieces of one boundary run cut only by a
  seam. Two separate runs are no name.
- The base flange is named like an extrude. An edge flange or hem names each
  face by what swept it: `bend_inner`, `inner`, `tip`, `outer`, `bend_outer`,
  with caps `cap:<face the picked edge ends on>`. Naming caps by coordinate
  order was rejected: an edit that turned the edge swapped them.
- `offset_mm` on a flange is measured from the picked edge's `end_a`. The pick
  stores `end_a_topo_name`, the face the edge ends on there. If it cannot be
  found the flange is refused (`subshape_ambiguous`), never placed at a guess.
- Faces that `UnifySameDomain` merges keep the old body's name and answer to
  the others as aliases (`kernel/clean_history.py`).
- A shell's inner walls are `offset:<outer face's name>`.
- **Hole names (HOLE-NAMES).** `<hole id>:hole:<instance>:<role>`, with role
  `wall`, `floor`, `cbore_wall`, `cbore_floor` or `csink_cone`. A role never
  depends on a size, so a rim chamfer follows a diameter edit.

**Seams.** OCCT's fillet fails when a closed face's seam ends beside a filleted
edge. The fillet then retries once with the seam turned to the widest gap
between the picked edges (`geometry/kernel/reseam.py`). The rebuild must keep
its face count, and its volume to 1e-9 relative.

**Fillet guard.** OCCT fillets in place, and a failed attempt can leave input
vertices at 74 mm of tolerance. So every fillet and chamfer runs on a copy. A
result is accepted only if it has no free edge, is no looser than
max(input, r/100, 1e-2 mm), and keeps every input face beyond 3r of the rounded
edges (`geometry/kernel/fillet_guard.py`). This also rejects OCCT's
valid-but-wrong results (24,746 mm^3 for 32,212 on a two-blade hub).

**Every blend and draft is isolated (FILLET-TORUS-SEGFAULT, DRAFT-SEGFAULT,
BLEND-ROUTE-VERTEX-NEIGHBOUR).** OCCT 7.9.3 can segfault in a fillet, chamfer
or draft on valid input, and no rule on the input predicts it: an all-planar box
with a boss at its corner crashes. So each runs in a forked child of one warm
server per service process (`geometry/kernel/_fillet_worker.py`), under 60 s of
CPU and 180 s of wall time. A crash or overrun is a typed error and the service
carries on. Cost: about 30 ms per call. `BLEND_SERVER_PREWARM` starts the
server at boot (the first fillet took 6.3 s lazily, 69 ms prewarmed). Compose
runs geometry under an init, because uvicorn as PID 1 reaps no children.
_Rejected:_ keeping "analytic" cases in-process.

**Tangent chains (FILLET-TANGENT-CHAIN).** One pick rounds the whole tangent
chain, as in Fusion 360, SolidWorks and Onshape. OCCT cannot blend a lone edge
of a chain, so there is no "this edge only". Picks are expanded first from
OCCT's own contours, so the expansion never reaches an edge the blend would
not. A chain that turns from convex to concave is refused, and the message
names the turn.

**Ops that write to their input (DRAFT-IN-PLACE).** Draft and shell also run on
a working copy (`geometry/kernel/working_faces.py`), because the input is the
rebuild cache's body. A draft must be no looser than max(input, 1e-2 mm). The
booleans behind pattern and mirror add pcurves to their input's edges (CM-6b)
without moving geometry; they stay as they are.

**Projected sketch entities follow their edges (SKETCH-PROJECT-EDGES).** As
Fusion 360's Project and SolidWorks' Convert Entities. A projected entity
re-finds its edge on the body at the sketch's place in the tree, and is
re-projected before the solve. Lines, and circles or arcs parallel to the
plane, project exactly. Rules:

- _Any other curve is a fitted spline (SKETCH-PROJECT-SPLINE)_ within 1e-7 mm
  (1e-5 mm at 480 points; past that the edge is refused). An ellipse entity was
  rejected: its offset is no ellipse. Point counts can change on a rebuild, so
  constraints name its `start` and `end`.
- _Sick, as in Fusion._ An edge that is lost, ambiguous or projects to another
  kind leaves the entity at its last good projection, and the sketch stays
  `ok`. `SolvedSketchData.projections` says why.
- _A geometric re-find keeps the edge (EDGE-REF-CONCENTRIC, every consumer)._ A
  circle matches only at the same radius, and a named ref is never matched to
  an edge the body names differently. A named edge still follows a resize. An
  unnamed circle does not. Drawing anchors stay radius-blind on purpose, so a
  diameter dimension re-measures a resized hole.
- _A line's ends keep their slot_, by `end_a_topo_name`, else by least summed
  distance.

**Projected edges in a profile (QA-PROJECTED-PROFILE).** A projected curve
bounds a profile only where it helps close a region, as in Fusion 360. Sketch
curves always count. Projected curves with a free end are pruned, and a group
that still holds one keeps its projected curves only if every junction joins
exactly two ends. One selection
(`geometry.kernel.profile_edges.profile_entities`) feeds the kernel and the
web's preview. _Rejected:_ ignoring projected curves; a full planar
arrangement, which needs profile picking first.

**Project a face, offset a chain (SKETCH-OFFSET-CHAIN).** SolidWorks' Convert
Entities + Offset Entities, Fusion 360's Project + Offset.

- _A face projects as its edges._ No face reference is stored, so a loop that
  later gains an edge does not grow the sketch.
- _An offset is a constraint_, `OffsetConstraint`: an ordered `source` chain,
  one copy per curve, and `flip`. The copies are fixed for planegcs;
  `solve_with_offsets` places them from the solved chain (at most 4 solves). A
  driven offset is refused. _Rejected:_ offsets as planegcs constraints, which
  has no radius-difference constraint.
- _Sides and joins._ A closed chain offsets outward by default, an open one to
  the left. Sharp corners are extended or trimmed, never rounded, as all the
  mainstream tools do.
- _Sick, never moved._ A collapsed curve, a join that no longer meets or a
  broken chain leaves every copy where it was; `SolvedSketch.offsets` says why.
- _One computation._ The live preview (`POST /sketch/offset-chain`) and every
  solve call the same `offset_curves`. A chain joins ends within 1e-4 mm and
  stops where three or more meet.

**Copies (DUPLICATE-NESTED-UUIDS).** A name is made of feature ids, and a copy
has new ones. Readable ids are rewritten (`loft_wire.topo_names`). Digests
cannot be, so a copy stores the id each feature had when its faces were first
named (`parts.naming_ids`), and geometry makes digests from those. Body ids of
later regions (`region_body_id`) come from the same first ids, so a copy keeps
its materials, names and colors; they are unique within one part only.
_Rejected:_ rebuilding the source on every copy.

**Backfill (DESIGN-INTENT-BACKFILL).** Picks stored before names existed get
the fields a pick made today would store, noted while each feature is built at
the part's current sizes (`geometry/features/ref_naming.py`), so
`POST /api/v1/ref-names` after an open builds nothing. The cached build is then
filed under the named tree's keys too, up to the first failure or named projected
sketch. A pick is named only when:

- the exact tier alone matches one subshape. Anything looser is a guess that
  later edits would trust, so it is reported and left unnamed;
- the name alone pins the same subshape (else `name_not_unique`).

Documents writes under the part-row lock, only into null fields, and only while
`tree_version` and the pick's digest still match. It adds no undo step and does
not bump `tree_version`, because a bump refused the engineer's next save as
stale. The feature PATCH copies backfilled names back onto unchanged picks
(`carry_ref_names`). Mates and drawing anchors are not backfilled.

## 15. Rebuild cost: one whole-body boolean per question

**Decision.** Ask each question once, and prove "the tool reaches the body"
cheaply when possible. That probe was a boolean common, as costly as the cut it
guards (~90 ms on a 442-face tray).

- A Hole computes `body ∩ tool` once. It answers "reaches" and measures the
  pocket (`kernel/hole.py`).
- `removal_reaches_body` first tries a certificate: the tool's center of mass
  classified strictly inside both the tool and the body proves that they
  overlap. Otherwise the boolean decides as before (single solids only).

The 29-feature tray now runs 4 commons instead of 15, and every golden is
byte-identical (`test_removal_probe_cost.py`).

### 15a. PERF-REBUILD-200: what our own costs bought

`housing_tree(200)` is the 442-face test tray. Cold rebuild, median of 3:

| Change                           | before  | after   |
| -------------------------------- | ------- | ------- |
| Face resolve integrated once     | 29.37 s | 25.28 s |
| Step 1: one merge per boolean    | 29.35 s | 25.65 s |
| Step 4: local boolean, §15b warm | 21.79 s | 15.68 s |

The rows were measured on different days and host loads, so compare within a
row only. Every cost left scales with the size of the whole body.

- **Step 1, taken: one face merge per boolean.** build123d's boolean already
  runs `UnifySameDomain`, so its result is measured, not merged again
  (`healing.measured_solid` / `measured_shape`). The raw fuzzy repair keeps the
  guarded merge (`clean_and_read`). The sheet-metal edge flange and corner
  relief still merge twice. One golden changed its mesh
  (`frame-moto-cradle-tube-od25.4-t1.6`), with the same counts and volume. The
  CM-6 later-pocket chain now builds the right body, 30193.6284 mm^3, instead
  of `invalid_body`.
- **Step 2, not taken: admission `BRepCheck` by changed wire.** Built and
  proven equal to `BRepCheck_Analyzer` over 10,823 admissions, but it saved only
  0.6 to 0.7 s of 27 s. That did not justify re-proving, on every OCCT upgrade,
  what each check reads. OCCT's source was read for reference only, never
  copied.
- **Step 3, refused: volumes cached per face TShape.** OCCT rewrites shared
  shapes in place, so such a cache would hide exactly the damage the guard
  exists to see (three faces went from +201.06 to -201.06 mm^2 under unchanged
  shapes). Any reuse key must be the data, not the shape.
- **Step 4, taken in another form:** §15b.
- **Step 5, taken: mirror and pattern record their result's volume**
  (`ChainVolume`, `tests/test_body_volume_memo.py`).

The 22 s target was retired on 2026-10-16.

### 15b. PERF-REBUILD-LOCAL: a local boolean instead of BRepFeat

- **Why not BRepFeat.** `BRepFeat_MakeCylindricalHole` took 96 ms on a hole
  that a whole-body cut makes in ~88 ms. Both end in the same whole-solid
  builder; the intersection itself is only ~11 ms.
- **Decision: `kernel/local_boolean.py`.** For one tool solid against a
  one-shell body, run General Fuse on only the faces whose boxes meet the
  tool's (at most half the body), classify the pieces, and sew them back to the
  untouched faces. The shell must be closed, oriented, connected and have two
  face uses per edge.
- **It refuses rather than guesses.** Voids, warnings, a cut that removes
  nothing, a severing cut or any exception fall back to the whole-body boolean.
  `tests/test_local_boolean.py` compares the two over 11 shapes and 40 random
  tools at 1e-9. `LOFT_LOCAL_BOOLEAN=0` turns it off.
- **Where it runs.** The in-chain add and cut (`combine_body_measured`) and
  `hole._cut_drill`. The `boolean` feature, mirror and pattern keep the
  whole-body path.
- **Stored picks** resolve as before: 197 goldens, no topology or status
  change. Face order can change; it is not a contract.
- **Coincident pattern copies.** A body-scope circular pattern of an
  axisymmetric hub made OCCT compare N^2 coincident faces: 50 copies took
  90.4 s. Each copy is now cut by the body before the union
  (`pattern._trimmed`), which gives the same set in 2.2 s.
- **Result.** About a quarter saved at N=200, nothing measurable at N=100. The
  targets (under 10 s and 3 s) are not reached. What remains is whole-body work
  per feature: face merge, face resolve, admission. The benchmark is
  `services/geometry/bench/rebuild_bench.py`.

### 15c. PERF-TOUCHED-SET: passes work on what the feature touched

- **The set** (`kernel/touched.py`) is read off face identity before and after.
  A made plane face also has **far wires**: old hole wires, the same way round and
  inside the same outline or a new one, clear of the box of every new wire. They
  cannot meet it and were checked when made. Any other wire is checked.
  OCCT's own code runs on the face without them. No check is rewritten and no
  verdict is cached by TShape (§15a).
- **The full pass runs** on a first body, when half the faces are new or none is,
  and always on the published body.
- **Proof.** `tests/test_touched.py` compares each pass with the full one on the
  goldens and on random edits (`LOFT_TOUCHED_ALL=1`: every golden).
- **Validity:** cold CPU 17.6 to 15.5 s at 200 features, 139 to 105 s at 500.

### 15d. PERF-LOCAL-STITCH: a tool that opens flat faces only is stitched in

- **The case** (`kernel/stitch.py`): one solid with one shell, a tool a measured
  distance clear of everything but one flat face, or two when a cut goes through.
  The tool meets the face without its far wires. Its walls and the face with one
  more wire go in, every other face stays as it was, and the volume is carried.
- **Anything else goes the long way** (§15b): a curved exit, an edge met or nearly
  met, a body or a wall the whole-body face merge would change (OCCT is asked).
- **The carried volume is the check.** It is measured before anything but another
  stitch works on the body, and before publishing. If it is off, that is a bug: it is
  logged, and the part is built without stitching. The cache remembers that, and
  keeps such builds under keys of their own.
- **Clearance is the only guard** against a wall that crosses a face it was not
  fused with: that body is closed, valid face by face, and has the carried volume.
- **Simple tools only:** plane, cylinder and cone walls, line and conic rims. Others
  are measured too loosely for the volume check.
- **No memory of an earlier build**, so a cold and an edited build stay the same.
- **Mesh ids changed once.** OCCT orders faces and wires by its own whole-body
  fuse, which nothing cheaper gives. The GLB's offsets move with that order, and
  a last digit can differ, so its length can too. No id is stored outside caches.
- **Proof.** `tests/test_stitch.py` builds every tree both ways and compares what a
  person or a reference can see (`LOFT_TOUCHED_ALL=1`: every golden).
  `LOFT_STITCH=0` turns it off.

### 15e. PERF-PICK-SIGNATURES: edges measured from their curve, faces not carried

- **Edges.** A pick is compared with every edge of the body. An edge's signature is
  now read from its curve once: 58 to 21 microseconds, the same bits as build123d's
  sampling on 103,074 edges of the goldens. On the 200-feature part that is about
  0.2 s of an open.
- **Faces: carrying them was built and rejected.** A face still the same OCCT shape
  after an operation can keep its measurements. It was right: 1,097 builds, no bit
  different. But it saved about 0.3 s of 11 s, for 144 lines that hold only while
  OCCT never changes a kept face in place.
- **Do not follow a fillet's working copy by position.** It comes back from another
  process with some last digits changed (29 values on the goldens), and a retry can
  move a seam: one copy had another number of edges.
- Without the pick evidence pass nothing is saved: the features then build the same
  lists themselves.

### 15f. PERF-REUSE-LATER: carrying later features over after an early edit, rejected

**Decision (2026-12-31): not built.** An early edit rebuilds everything after it, and
most of those features do the same as before. A prototype kept each feature as the
faces it made and the holes it opened, and put them on the next build's body when
none of its inputs had changed. It worked, and it is not worth having. The code is in
the history (`services/geometry/benchmarks/reuse_*.py` at 87904d39).

- **What it gave** (CPU s, early edit): 200-feature tray 3.6 to 4.0 instead of 8.3 to
  8.9, 121 of 123 features carried; 72-feature gearbox 1.9 instead of 2.6, 14
  carried. Taking the notes made opening the tray about 1 s slower.
- **Was it right?** In the last run, yes: 40 chains, 567 edits, 349 of them carrying
  something, none different from a cold build in mesh, STEP, tolerances, 2D curves,
  names or report. About ten earlier wrong builds were each explained and fixed, but
  the rule that passed 300 single edits had failed as soon as edits followed one
  another.
- **Why not.**
  - The rule cannot be shown complete (the list below), so only the editor's view
    could use it, with a cold build checking it afterwards. Everything stored or
    exported would still wait for the cold build, and so would a pick, which often
    comes right after an edit.
  - The check needs a process of its own (776 MB on the tray) and brings one checked
    edit to 12 to 13 CPU s instead of 9. While someone keeps editing no check ends.
  - The tray still misses 3 s, and the gearbox gains about half a second.
  - Comparing with a cold build misses a fault both share: for a while no pick could
    be matched by its face's outline in either, and every chain passed.
- **What it left in the service:** zero is written without a sign in the mesh and in
  STEP (`kernel/zero_sign.py`), and looking for a pick no longer changes the body
  (`faces.py::_region_of_wire`). Rounding a drill's length up was taken back: a
  pattern cuts with the recorded tool, and the longer one reached a shelf above.
- **Ten inputs a feature has that its parameters do not name.** Each was found by a
  wrong build, or by reading for the next one. Expect an eleventh.
  1. The feature before a pattern or mirror, which it copies; a whole-body one copies
     everything.
  2. The plane under a sketch.
  3. The size of the body, which sets a drill's length.
  4. The whole reach of a tool, not only what it changed.
  5. Whether the body is one shell or hollow.
  6. Whether the body is tidy (sound wires, nothing to merge, no offset faces). With
     4 and 5 this decides the short or the long way, and so the order of the faces.
  7. The body that is active afterwards.
  8. Picks that found nothing on the active body, and the names of the faces picked.
  9. The names of repeated cuts (`BodyNames.copies`).
  10. Tolerances near the tool, raised in place by an earlier feature.

### 15g. PERF-EVERY-STEP: where an early edit's time goes, and OCCT lists

**The 3 s gate for a 200-feature part is missed, and stays as written.** An early
edit of the tray rebuilds about 190 features. Three seconds is about 14 ms for each,
and one takes about 40 ms now. No single step is to blame: what remains is many small
passes over the whole body (checks, booleans, picks, names, copies, mesh), none over
a quarter of the time. Carrying features over (§15f) was the one large saving, and it
could not be shown to be right.

- **Loops over OCCT lists.** `for face in map.FindFromKey(edge)` costs 230
  microseconds before the first item, because the bindings build an iterator type on
  every call. `First`, `Last` and `RemoveFirst` take about one. These loops were 37%
  of the gearbox's edit, 3% of the bracket's and 0.4% of the tray's.
  `kernel/occt_lists.py::items_of` reads a list without one. Two tests in
  `test_occt_list_loops.py` and a guard in `conftest.py` refuse a new loop.
- **Benchmark:** `services/geometry/bench/edit_bench.py` takes CPU seconds for
  opening, an early edit and the pointer's edge list, on the tray (200 features), the
  gearbox (72) and a motor bracket (30).

| CPU s, before -> after `items_of` | Open         | Early edit                     | Edge list    |
| --------------------------------- | ------------ | ------------------------------ | ------------ |
| Tray, 200 features                | 8.9 -> 8.9   | 9.7 -> 8.9 (noise 8.5 to 13.7) | 0.67 -> 0.18 |
| Gearbox, 72                       | 2.70 -> 1.93 | 2.59 -> 1.61                   | 0.21 -> 0.06 |
| Bracket, 30                       | 0.96 -> 0.97 | 0.97 -> 0.89                   | 0.14 -> 0.03 |

Medians of three, both versions taking turns on a busy machine. The mesh ids are the
same before and after.

- **Measuring faces a pick cannot mean.** Every resolve integrated all planar faces of
  the body, 7,352 in the tray's edit. Tiers 1 and 2 need a face in the stored plane, so
  `PlanarCandidates` reads only the planes (20 microseconds each) and integrates the
  faces that lie in it: 45. About 0.4 s of the tray's edit. When none lies in it, all
  are measured, because tiers 3 and 4 may answer.
- **Names and history at a ladder copy** now follow from one pairing of the faces,
  0.43 -> 0.25 s on the tray. What is left is the history's integral of faces about to
  be dropped, 177 at 1 ms: big faces with many holes. It cannot wait, since the copy no
  longer holds them.

### 15h. DRILL-FROM-FACE: a hole starts at its face, a copy fits its body

**Decision (2026-12-31).** A hole's tool starts in the plane of its face, as in Fusion
360 and SolidWorks and as our own extruded cuts do. It once started a body diagonal
in front of the face, to spare OCCT a boolean with two faces in one plane, and cut
whatever stood there: the other leg of a U, or a shelf over a pattern's copy. Every
feature said `ok`.

- **Why not a little above the face.** That nicks a wall beside the hole, and leaves
  a step 0.01 mm high for the next fillet to fail on. OCCT cuts from the plane
  itself exactly: under a wall, on the line where a round leaves the face, over a
  slope, at an edge, 4 m from the origin (`tests/test_drill_from_face.py`).
- **What it leaves standing.** Where a wall or an inside round lies over part of the
  mouth, it stays, as in both programs. A drill could not make that hole.
- **A copy looks at its two ends again** (`kernel/tool_ends.py`), because the body may
  have grown since the tool was made.
  - A through-all copy is lengthened until it leaves the body, as a hole drilled
    there now would. The same goes for extruded Through All cuts.
  - A hole's copy up to 0.01 mm under a face is moved onto it. A pattern direction
    typed with few digits puts it there, and the skin would close the hole.
- **A blind copy deep under a thicker place is a closed pocket**, as an extruded cut's
  copy already is, and as in both programs.

## 16. Shell corners: sharp by default, rounded where stored

**Decision (SHELL-SHARP-DEFAULT).** SolidWorks, Onshape and Fusion 360 shell
with sharp inside corners: the wall across a concave edge is `t / sin(a / 2)`
thick. OCCT's default (Arc) rounds that corner. `ShellParamsV1.shell_type` is
`sharp | rounded`. Absent reads `rounded`, so stored shells keep their shape;
the web authors `sharp`.

- A body with no concave edge takes the rounded route, because both joins build
  the same faces there.
- With a concave edge, the Intersection join decides. It runs in a child of the
  blend server on the 40 s offset budget (SHELL-INTERSECTION-SLOW: 68 to 133 s
  on a cross-bored plate). Past the budget it is refused with `ShellTimeout`,
  never answered with Arc's shape.
- The result is checked against the sharp definition
  (`kernel/shell_walls.py`). A rounded result fails it.
- Tests compare with bodies built without any offset
  (`tests/test_shell_sharp.py`, 43 bodies, and two hand-derived goldens).

## 17. Symmetric extrude: one prism from half the depth back

**Decision (EXTRUDE-SYMMETRIC).** `ExtrudeParamsV1.extent` is
`one_side | symmetric`; absent reads `one_side`. The typed depth is the whole
length, as in SolidWorks' "Mid Plane", Onshape's "Symmetric" and Fusion 360's
"Whole length".

- The profile slides back by half the depth and one prism is built
  (`kernel/extrude.py::symmetric_start`). Two fused halves would leave a seam
  across the sketch plane.
- `direction` changes no geometry while symmetric, but it is kept, so
  switching back restores the user's side and `start`/`end` name the same
  sides. The legacy twist is refused with a symmetric extent (422).
- Checked by `tests/test_extrude_symmetric.py` and
  `extrude-cut-symmetric-pocket-offset-xz-40x40x20`.

## 18. Plane at an angle: through a line, turned from a reference

**Decision (DATUM-PLANE-ANGLE).** A `datum` of `kind: "angle"`
(`loft_wire.datum_angle`). `line` is a sketch line, a picked edge or an origin
axis. `reference` is an origin plane, an earlier datum or a picked planar face.
`angle_deg` is in [-360, 360]. The reference is named, as in SolidWorks, so the
angle never depends on which neighbor a heuristic chose (Fusion takes it
implicitly).

- **Math** (`kernel/datum_angle.py::plane_at_angle`, mirrored by the web's
  `angleBasis`): the normal is the reference normal turned right-handed about
  the line's direction; 0 is parallel to the reference. `x_dir` is the line
  direction, and the origin is the line's point nearest the world origin.
- **The line must be parallel to the reference** (`|d . n| <= 1e-9`), else
  `datum_line_not_parallel`.
- **References follow on rebuild** through the same resolvers as features. The
  line's sense is the stored pick's, so rounding noise cannot mirror the angle.
  A lost reference makes the datum fail with a typed code.
- **The angle takes a formula** (§20).
- **Authoring follows Fusion's order:** Datum > "Plane at angle", then the
  line, then the angle.
- Checked by `tests/test_datum_angle.py` and
  `datum-angle-head-tube-od50-id32-l160-25deg`.

## 19. Closed-path sweep: G1 loop, fixed binormal, seated at the profile

**Decision (SWEEP-CLOSED-PATH).** As in Fusion 360, SolidWorks and Onshape, a
closed path sweeps once around into one solid with no end caps
(`kernel/sweep_closed.py::sweep_closed_profile`).

- **Tangent (G1) at every joint, or a typed refusal.** OCCT returns a "valid"
  zero-volume solid around a sharp corner of a closed path. A joint that turns
  more than 1e-6 rad is `sweep_path_not_tangent`, naming the two entities.
- **Fixed binormal.** The section keeps its binormal on the path sketch's
  normal, so it cannot flip at an inflection and it returns to itself after one
  loop.
- **Seated at the profile.** The section moves rigidly from the path point
  nearest its center to the wire's first vertex, so the solid does not depend
  on which entity starts the loop.
- **Refused rather than self-intersecting.** Every sweep, open or closed, is
  checked with `BRepAlgoAPI_Check` (`kernel/sweep_check.py`,
  `sweep_self_intersecting`), because `BRepCheck` passes a figure eight. A bend
  tighter than the section reaches toward its inside is `sweep_failed`. A twist
  on a closed path is `twist_path_unsupported`.
- **An open path's sharp corner is mitered**, as in Fusion 360 and SolidWorks.
  OCCT's default folded the next leg back (565.5 mm^3 against the correct
  989.6).
- Checked by `tests/test_sweep_closed.py`, `sweep-closed-torus-ring-R50-r5` and
  `sweep-closed-rounded-rect-loop-140x100-rc20-rect10x6`.

## 20. Part parameters and the one expression language

**Decision (PART-PARAMETERS, which absorbs SKETCH-EXPR-TRIG).** A part has a
table of named values whose formulas any dimension or feature field may use, as
Fusion 360's Change Parameters, SolidWorks' Global Variables and Onshape's
Variables do.

**Language** (`loft_wire/expr.py`, step 1)

- One grammar, standard library only, shared by documents, geometry and
  `loft-script`. Never `eval`: anything outside the grammar is a typed error
  with a stable `code`.
- `+ - * /`, unary sign, parentheses, decimals, `pi`, unit suffixes
  (`mm cm m in ft deg rad`), and `sin cos tan asin acos atan atan2` (degrees),
  `sqrt abs min max round floor ceil rad deg`. `round` is half away from zero.
  `tan` of an odd multiple of 90 and `atan2(0, 0)` are domain errors.
- Kinds are length (mm), angle (degrees) and unitless. A bare number takes its
  field's unit. Length plus angle, a product of two unit-carrying values, a
  number over a length, or the wrong kind for a field are errors. Integer
  fields take a unitless value within 1e-9 of an integer.
- Limits: 256 characters, nesting 150, 200 parameters per part
  (`MAX_PARAMETERS`), finite results. Names match
  `^[A-Za-z_][A-Za-z0-9_]{0,63}$` and are not reserved words.
- **Every stored sketch evaluates as before.** A sketch dimension referenced by
  another reads as a plain number, and a dimension's name wins over a reserved
  word. Proven by 120k fuzz trials against the old evaluator.

**Where it is evaluated**

- In documents, on every write and once per evaluation request, with the
  resolved numbers stored in `params` (`loft_wire/feature_resolve.py`).
  Geometry receives numbers only, so rebuild-cache keys need no change.
- Parameters see parameters. Feature fields see parameters. A sketch dimension
  sees its own sketch's dimensions, then parameters. A loop is reported as its
  chain (`a -> b -> a`).

**Storage** (step 3, alembic `0018_part_parameters`)

- `parts.parameters` is an ordered list of `{id, name, expression, unit,
comment, value}`. `features.expressions` maps a JSON pointer to a formula; the
  pointer must hit a number (else 422).
- A sketch dimension's formula stays in its own `expression`. Pointers into a
  sketch's `constraints` or `entities` are refused, because positions move.
- Geometry requests drop formulas that name anything outside the sketch; the
  stored number stands.

**Errors, undo and versions**

- `PUT /parts/{id}/parameters` replaces the whole table with a version check:
  one tree change, one undo step. Named versions carry parameters.
- Bad syntax, unknown or colliding names and loops are 422 at write. Deleting a
  used parameter is 409 `parameter_in_use`. A rename rewrites every reference.
- A resolved value that its field refuses makes that feature fail with
  `input_error` (`parameter_value_invalid`, `parameter_unresolved`) and keeps
  the last good number. The body carries forward past it, and later features
  still build.

**Web, script and file**

- `<ValueField>` is the one numeric cell, with an `fx` mark, the value and
  autocomplete. It is uncontrolled, because the sketcher's box sits in the
  canvas (DIM-1). The client's grammar (`features/expr.ts`) is for hints and
  preview only; documents decides. Dragging a gauge writes a number and drops
  the formula, as in Fusion.
- The part's measure and pick requests come from
  `GET /parts/{id}/evaluation-request`, so a failed feature builds nothing
  there either.
- `loft-script`: `parameters()`, `set_parameter`, `rename_parameter`,
  `delete_parameter`, and numeric arguments accept a formula string.
- `.loft` 1.2 carries the table and formulas. A dimension formula that names a
  parameter is written beside the sketch, so an older Loft falls back to the
  number instead of failing (`docs/FILE-FORMAT.md`).

**Holes (HOLE-POSITION-FORMULA).** A hole's stored `position` is a world point,
so a formula could not drive it. `HoleParamsV1` has optional
`face_x_mm`/`face_y_mm`, and `position` is derived from them
(`loft_wire/hole_placement.py`). Geometry still reads only `position`. Older
holes keep their position and bytes.

**Checked by** `packages/loft-wire/tests/test_expr.py`, the `parametric.json`
goldens (`test_parametric_goldens.py`), and three reference parts driven by one
`set_parameter`: the gear, manifold and knob in `docs/reference-parts`, within
1e-4 in CI (`packages/loft-script/tests/test_reference_parts.py`). The knob
works around BOOLEAN-KEEP-TOOLS and the manifold around HOLE-DRILL-POINT.

## 21. Assembly joints: frames, alignment and values (S4a)

**Decision.** As Fusion 360 joints and Onshape mate connectors: a frame on each
part, the frames brought together, and a motion left free
(`geometry/assembly/joint_origins.py`, `joint_math.py`).

- **Origins.** `face_centre`: the face's area centroid, Z its outward normal.
  `circle_centre`: the circle's center, Z out of the planar face it bounds.
  `edge_point`: start, middle or end, Z along the edge from the end with the
  smaller `(x, y, z)`. `cylinder_axis`: §35.
- **Origins follow the part.** Every origin and legacy mate reference resolves
  through the features' tiered resolvers with history names (§14). Exact
  matching alone was a defect: a bracket edit 100 -> 80 left both joints
  unresolved. A deleted hole leaves its joint unresolved rather than moving it.
- **X reference.** The local axis least aligned with Z, ties X < Y < Z,
  projected into the plane.
- **Flip and quarter turns.** Flip is a half turn about X, so it changes only
  which way the frame faces. Quarter turns then rotate X about the flipped Z.
- **Alignment.** `F_B = F_A ∘ Trans(0, 0, offset + lin) ∘ RotZ(angle + rot)
∘ RotX(180°)`: origins coincide, Z axes opposed, X axes aligned.
- **Equations.** Rigid: position (3) plus orientation (3). Revolute: position
  (3) plus Z alignment (2). Slider: position across the axis (2) plus
  orientation (3). A set value adds one driving row. Degrees of freedom count
  only the hard rows, so a driven hinge still reports 1.
- **Snap.** On a grounded tree a closed-form path places the child from its
  parent; an undriven axis stays where it was. Otherwise the damped solver
  runs.
- **State.** `rot_deg` is reported in (-180, 180], and `lin_mm` along A's Z.
- Checked by `assembly-hinge-revolute`, `assembly-slider`,
  `assembly-hinge-pin-moved-holes-w100-to-80` and
  `test_assembly_moved_origins.py`.

## 22. Assembly joints: the remaining motions, drives and limits (S4b)

**Decision** (`geometry/assembly/joint_math.py`, `solver.py`). Add cylindrical,
planar and ball, which completes Onshape's set. Pin-slot, which only Fusion
has, is out.

- **Equations.** Cylindrical: 4 rows, 2 DOF. Planar: 3 rows, 3 DOF, `offset_mm`
  is the gap. Ball: 3 rows, 3 DOF.
- **Drives.** `rot_deg` drives cylindrical and planar; `lin_mm` drives
  cylindrical. A planar joint's in-plane slide has no single value.
- **Order.** Every mate's hard rows come first, then the driving rows in
  `(order_index, id)` order, rotation before travel.
- **Snap.** Planar keeps the in-plane position and drops tilt and height. Ball
  keeps the child's orientation.
- **Limits.** Solve, pin each free axis past a bound (by more than 1e-9) to
  that bound, and re-solve until none is past. Pins are never released, so the
  loop ends. `at_limit` reports an axis on a bound.
- **Driven values.** Documents refuses a value outside its limits
  (`joint_value_out_of_limits`); geometry clamps one that arrives anyway.
- **Seam rule.** An angle is read on a 360° branch centered on the limits'
  midpoint, and one outside goes to the nearer bound. With one bound, the
  branch is centered on the allowed side's point nearest 0, so a lone `max 90°`
  stops 120° at 90° and leaves -120° free. A span of 360° or more never clamps.
- **Diagnosis.** A conflict names each culprit by kind and id.
- Checked by `assembly-ball-planar` and `test_assembly_joints_solver.py`.

## 23. Plugins and building generators

**What we follow.** Onshape custom features: typed, bounded inputs that
generate the dialog, one entry in the feature list, a pinned version, and
updates only when the user asks. Revit and Chief Architect for building
behavior: openings hosted in walls, floors and roofs from the exterior wall
loop, and a materials list that is always current.

The reference houses B1 to B10 and cabinets C1 to C4 are specified, with their
hand-derived numbers, in `docs/reference-parts/buildings.md` and
`casework.md`. Each decision below is checked by goldens that match an
independent build123d script.

### Plugin rules

- **A custom feature expands into base features.** Its inputs are stored in the
  tree, and a pure function expands them into sketches, extrudes, cuts and
  booleans at rebuild. A plugin runs no kernel code, so it cannot make geometry
  the base tools could not. Members are separate bodies, which avoids
  whole-body booleans (§15).
- **Manifest** (pydantic, in `loft-wire`): `id`, semver `version`, `title`,
  toolbar `group`, typed `inputs` with units, defaults and bounds, and
  per-member metadata (role, profile, material). The web renders the form from
  the served manifest (`GET /api/v1/plugins`). Every input accepts a §20
  formula.
- **Where it runs.** `packages/loft-plugins` depends on `loft-wire` only.
  Documents expands plugins where it resolves formulas, so geometry never
  learns that they exist.
- **Hosting is by inputs, never by geometry.** A window names its wall, an
  offset and a head height. A host receives the inputs of the later features
  that name it (`ExpandInputs.hosted`), and expansions never cross, so there is
  no cycle.
- **Stable ids.** A member's id is `uuid5` of `<feature-id>/<role>/<name or
index>`, so picks on generated geometry survive an edit.
- **Determinism and versions.** A stored feature pins `plugin_id` and
  `plugin_version`. Every released version's expander is kept. A release that
  changes any existing expansion is a new version. Updating is explicit, as in
  Onshape. The last expansion is stored, so a part whose plugin is missing
  still rebuilds, read-only (`plugin_read_only`).
- **Bounds.** An expansion passes the same checks as a user's features. Caps:
  2 s of CPU per feature with a 10 s wall-clock backstop, and the part's tree
  bound counted after expansion (`MAX_TREE_FEATURES`, 1,500 since SECOND-FLOOR;
  2,000 would pass the gateway's 90 s timeout). `MAX_PLUGIN_EXPANSION` (5,000)
  only bounds a stored expansion on the wire.
- **Security.** First-party plugins are reviewed code: no I/O, no imports
  beyond `loft-wire`. Third-party plugins are Python too (founder, 2026-10-15),
  but run in a sandbox: a separate process with no network, file system or
  kernel, and hard time and memory caps.
- **Lumber.** US dimensional lumber first; metric sizes later (founder,
  2026-10-15).

**PLUGIN-REGISTRY.**

- A custom feature is an ordinary `features` row, `type: "custom"`, with params
  `{plugin_id, plugin_version, inputs, expansion}`. The geometry contract did
  not change.
- An input's name carries its unit (`*_mm`, `*_deg`), so a formula drives
  `/inputs/<name>` with no new expression code.
- Documents expands on every write and every evaluation. A failed re-expansion
  keeps the stored members and reports an `input_error`.
- Every write that can grow the tree checks the size
  (`feature_limit_exceeded`). At evaluation a feature that does not fit is
  `plugin_expansion_too_large`.
- An edit that would drop or retype a member a later feature references is 409
  `feature_has_dependents`.
- The first consumer is the twisted prism 1.0.0. It needs its profile on an
  origin plane or a chain of offset planes; elsewhere use Sweep with twist.

**Member names (WALL-MEMBER-RENUMBER, ROOF-MEMBER-RENUMBER).** Wall and deck
1.0.0 and roof 1.0.0 to 1.2.0 numbered members in emission order, so moving a
door turned `stud/6` into another stud and a hole silently moved or vanished.
Since wall and deck 1.1.0 and roof 1.3.0, a member is named by its place: a
stud or joist by its layout slot, an opening's framing by the opening's id, a
roof member by the planes it lies in or divides. No name depends on a count or
on the order walls were picked.

- The new releases are the old ones renamed: same members, order and geometry.
- Stored old releases stay pinned. A release lists its renumbered roles, and an
  edit that moves a referenced member of such a role is refused (409). Deck
  posts and guard members stay on that list, because they are equal shares of a
  length.
- Re-pinning a 1.0.0 wall while a member is referenced is refused; rebinding is
  WALL-UPDATE-REBIND.
- Faces within 1e-9 in count as touching.
- ROOF-L-DOUBLED-COMMON: 1.2.0 framed two coincident commons on some L roofs.
  It was fixed in place, keeping every other id.

**Body names (BODY-NAMES).** A member's body is `<feature> · <member>`, for
example `Front wall · Stud 3`, counted per title. A user's rename is stored on
the part (`parts.body_names`) and wins. STEP writes named solids in one product,
as Fusion does; a product per body would turn a part into an assembly.

### Updates

**OPENING-UPDATE and PLUGIN-UPDATE-ALL.**

- **The map is explicit, per release pair** (`loft_plugins.updates`). It sets
  each input a later release added. A release with no map is offered nothing:
  wall 1.0.0-1.1.0, deck 1.0.0, floor 1.0.0-1.1.0 and roof 1.0.0-1.1.0, where a
  guess could move a member.
- **One edit.** `POST .../features/plugin-updates` updates the named features,
  or every one offered, in tree order, as one undo step. Reading never re-pins.
- **An update never moves a member silently.** One that re-lays members says
  which, and is offered on its own feature only (`separate`). Update all skips
  it and any refused update, and lists both.
- **New inputs take their defaults, and the offer names what they add**
  ("3 pier footings"). An update that changes nothing is `quiet`: no badge.
- The editor asks before discarding unsaved form edits.
- A finish the user must choose (siding, roofing) defaults to None in an
  update.

### Framing

**Deck (DECK).** `loft.deck`.

- Each member is a plan rectangle on a shared level datum, extruded up.
- A member's material applies to its body at evaluation. The user's override
  wins, then the member's, then the part default.
- A ledger carries joist ends, so joists along the house need a freestanding
  deck. The beam setback runs from the outer edge to the beam's center.
- Decking is whole boards, the fewest that cover. The guard is optional: posts
  at most 6 ft on center, top rail 36 in, no gap over 4 in.
- **Footings (DECK-FOOTINGS, 1.2.0).** A cylinder under each post, its own
  body. Bought by the 80 lb bag (0.60 ft^3) or as ready-mix, where one truck
  fills them all (`one_delivery`). Post bases are listed, one per pier.
  Overlapping piers are refused.
- **Guard opening (DECK-GUARD-OPENING, 1.3.0).** The guard breaks where a stair
  lands, with a post each side. The stair offers its inputs to the deck it
  picks (`Plugin.offers_inputs_to`), so there is no second copy of its position
  and no cycle. A bay of 4 in or less takes no rail. A run between two stairs
  too short for two posts is refused.

**Wall (STUD-WALL).** `loft.wall`.

- **Placement.** Start point, direction and length. The line is the exterior
  framing face and the framing lies to its right, so walls drawn clockwise have
  their exterior outside (Revit's "Core Face: Exterior"). A side choice flips
  it.
- Height is plate to plate, as in Chief Architect and Medeek. Layout starts at
  half a stud, then the spacing, with the end stud flush. Plates butt at
  corners.
- The cut list (CUT-LIST) measures each body in its own frame, so a turned wall
  lists the same lengths.

**Windows and doors (WINDOW-DOOR).** `loft.window`, `loft.door`.

- The wall frames the opening: kings, jacks, header, cripples and sill. The
  opening's own expansion only checks that it fits, so a refusal lands on its
  field.
- Creating, editing, suppressing or deleting an opening re-expands its wall in
  the same write. A wall that cannot frame it refuses the write.
- Openings' framing may touch but not overlap, and must stay between the end
  studs. The default window head is 82.5 in, so window and door heads align.
- **Measured from either end (OPENING-FROM-END, 1.2.0).** Start, End or Center.
  A new opening measures from the end nearer the part origin. That choice is
  made once, at write time, and stored; re-reading it on rebuild could move the
  opening.
- **Units (OPENING-UNITS, 1.3.0).** Picked by call size (`3040` is 3'0" x
  4'0"). A window's code names the unit, a door's the slab. Rough openings: a
  window plus 1/2 in each way; a door plus 2 in wide and 2-1/2 in tall. The
  drawn unit is a convention, not a maker's section. It is one priced line in
  the cut list, under Walls (CUT-LIST-PANEL groups lines by system). This is the
  body WINDOW-DOOR left for later (WINDOW-DOOR-UNIT). A custom size has no price
  key. A maker's catalog is not wired in yet.
- **Header (HEADER-PLIES, 1.4.0).** "Fill the wall" (default) uses as many plies
  as fit with 1/2 in between: two in a 2x4 wall, three in a 2x6. "Two plies,
  foam between" is the insulated header. The choice is on the opening, so stored
  walls did not change. 1.5.0 also draws the plywood spacers and the foam. Foam
  is not priced.

**Floor (FLOOR-FRAME).** `loft.floor`.

- A rectangle, as a wall is a line, with rims, joists, flush end joists and
  pressure-treated 2x6 sills (on by default). Joists are numbered by layout
  slot, so widening keeps their ids. Walls stand on it by elevation or by On
  floor (SHEATHING-WALL-BASE).
- **Outline (1.2.0)** fills a rectangular outline; other shapes are
  FLOOR-OUTLINE-SHAPES.
- **Joists bear on (FLOOR-JOIST-SPAN, 1.3.0)** Long walls (default), Front and
  back, or Left and right. It replaces Joist direction. The rectangle is read
  from its lowest corner, so every drawing of it frames the same members.
- **Second story (SECOND-FLOOR, 1.4.0).** On walls puts the floor on picked
  walls' plates, with no sills. _Rejected:_ a level object, which every Build
  tool would have to learn. A typed stairwell gets doubled trimmers and headers
  and tail joists. Hangers are not listed yet (FLOOR-HANGERS). The stair's
  headroom check reads its own typed opening (STAIRS-HEADROOM-DEFAULT).

**Sheathing (SHEATHING).** An option on the host: wall 1.2.0 (none by default)
and floor 1.1.0 (23/32 plywood by default).

- Panels are named by place. Wall panels run full height, 48 in wide from the
  wall's start, less the rough openings. Subfloor rows are staggered 4 ft.
- Outside corners are lapped (WALL-SHEATHING-CORNER); butted corners left bare
  end grain. Openings within 1/8 in of a joint snap to it.
- A line of the cut list buys sheets by the area it needs, on the shortest
  sheet that covers each panel.

**Outline (BUILDING-OUTLINE).** Walls (1.3.0), floor, roof and openings read one
sketch.

- Documents has no sketch solver, so `loft_plugins.builtin.outline` reads the
  loop in closed form from its constraints. The loop must be fully defined, or
  it is refused naming what to add: a guess could put a wall off the sketch the
  user sees. Lines run along the sketch axes only (OUTLINE-ANGLES).
- The outline is the framing's outside face. Lines along the first line's
  direction run through at outside corners; the others fit between.
- Members are named under their sketch line. An opening names its line
  (`wall_segment`).
- A write re-expands the features that pick it, and theirs in turn.
- The roof cuts notches for its tails out of the wall sheathing they cross. The
  typed B7 of the QA-B7-HOUSE round shared 43.1 in^3 there.

**Partitions (INTERIOR-WALLS).** `loft.interior_wall` 1.0.0, and wall 1.4.0.

- Lines of the plan that do not close the loop are partitions. A partition runs
  from its drawn middle to the first framing each way, so it follows a moved
  wall. L and cross joints between partitions are refused.
- The exterior wall frames the backing: ladder blocking by default (it leaves
  room for insulation), or three studs.
- Gypsum is 1/2 in by default, hung horizontally (IRC R702.3.5, GA-216). The met
  wall's board runs through.

**Roof (ROOF).** `loft.roof`.

- Pitch is a choice of 1/12 to 24/12 (a ratio input is PLUGIN-PITCH-INPUT).
  Reading typed bearings from walls is ROOF-BEARING-WALLS.
- The overhang is level. The birdsmouth seat takes the full plate unless the
  heel would pass 1/3 of the rafter's square-cut depth. The ridge must be at
  least as deep as the rafters' plumb cut (IRC R802.3).
- **Hip (ROOF-HIP, 1.1.0).** A style of the same tool. Jack cheeks are plumb
  planes at 45 degrees in plan, so the compound angle is modeled. Hips are
  dropped, not backed (ROOF-HIP-BACKING). Tail jacks (ROOF-TAIL-JACKS) and
  pyramids (ROOF-PYRAMID) are later. ROOF-OVERHANG-MIN: the overhang is 0 or at
  least 1/16 in. ROOF-TWIN-DRIFT-TEST: OCCT's STEP rounding moves sloped
  members by about 2e-4 mm^3, inside the goldens' 1e-3.
- **Valley (ROOF-VALLEY, 1.2.0).** Pick walls whose outer faces form a rectangle
  or an L. Other shapes, narrow arms and nearly equal arms are refused. Picking
  is a new wire input kind (`FeatureListInput`), and a picked wall cannot be
  deleted under its roof. ROOF-HIP-TAIL: hip and valley tails are ripped so the
  fascia line is straight. At most 160 members (ROOF-HIP-SIZE).
- **On an outline (1.4.0).** Defines Slope picks the bearing walls: two opposite
  walls make a gable, every wall a hip. Other cases are later
  (ROOF-GABLE-END-HIP).
- **Notches (ROOF-HIP-SHEATHING-NOTCH, 1.5.0).** Every member that crosses a
  picked wall's sheathing notches exactly the panels it meets. Where the cut
  could remove more than the overlap, the roof is refused
  (ROOF-VALLEY-SHEATHING-NOTCH).
- **Stored roofs are warned, never changed (ROOF-THROUGH-SHEATHING-UPDATE).**
  `roof_through_sheathing` names the volume and offers the update when the roof
  picks its walls.
- **Ceiling joists (CEILING-JOISTS, 1.6.0).** One beside each inner common pair
  (default), snipped to the roof plane. Only on picked walls, and not on hips
  yet (CEILING-JOISTS-HIP). Joists that cannot fit under the ridge are left out
  with the warning `ceiling_joists_omitted`.
- **Gable ends (GABLE-END-STUDS, 1.7.0).** Studs on the end wall's layout, cut
  to the rafters' underside, and sheathing to their top plane, because stopping
  at the underside leaves the end rafter bare. No ceiling joist lies on an end
  wall's plate.

**Timber frame (TIMBER-FRAME).** `loft.timber_frame`.

- One sketch cuts both members of a joint, so tenon and mortise, and peg and
  hole, match by construction. Clearance is zero, as hsbCAD and Cadwork draw it
  (TIMBER-CLEARANCE is later); the drawbore offset is not modeled.
- Tenons are 1.5 in thick and 4 in long. An inner post's two girt tenons are
  each half the post less 1/4 in. 2 to 8 bents, 6 to 40 ft wide, 6 to 80 ft
  long.

**Stair (STAIRS).** `loft.stair` 1.0.0.

- It picks a deck and reads its inputs, or stands free at a typed rise. Risers
  are equal, `ceil(rise / max riser)`. A stringer is one cut profile, so its
  throat can be measured on the export.
- Breaking IRC R311.7 (width, riser, tread, nosing, handrail, headroom) is
  refused, and the message leads with the section. Advice is a warning:
  `stair_throat_thin` (under 5 in), `stair_stringer_span` (over 6'-0",
  AWC DCA6), `stair_guard_required`, `stair_deck_guard`.

### Foundations

**Slab (SLAB).** `loft.slab` 1.0.0, on the outline or a typed rectangle, with a
thickened edge fused to the plate.

- Rebar and anchor bolts are listed from metadata, never drawn: they would sit
  inside the concrete.
- Concrete is ordered with its waste allowance (5 % by default), rounded up to
  1/4 yd^3. Bolts are counted from each plate's measured length (IRC R403.1.6).
- Walls stand on a slab from wall 1.4.0.

**Crawl space (CRAWL-SPACE).** `loft.foundation` 1.0.0.

- Footing and stem are two bodies, because they are two pours. The foundation
  picks the floor above it and reads its sills.
- Vents and the access door are cuts scoped to the stem. An opening below grade
  or overlapping another is refused.
- Vents: one near each corner, or `area / 150 / net` if that is more (IRC
  R408.1).
- A crawl height under 18 in builds with the warning `crawl_height_low`, since
  treated joists can meet the code.

**FOUNDATION-TAKEOFF (1.1.0).** Each pour is its own delivery, so each rounds up
on its own. Vents and access doors are listed and priced by size.

### Casework

**CASEWORK.** `loft.cabinets` 1.0.0.

- One feature is one run with an ordered list of boxes, as in Mozaik. This added
  a generic `list` input. Formulas can drive a row by pointer, but the form
  takes plain numbers there, because adding a row would move a formula.
- Frameless 32 mm boxes with full overlay by default; a face frame is an option.
  Conventions are in `casework.md`.
- Edge banding is stated by the plugin, not measured, because the cut list
  cannot tell a front edge from a back one. Cabinet panels are cut to size, with
  grain kept along the sheet.

**CASEWORK-B10 (1.1.0).** A run may stand on either face of a partition, against
the finished board rather than the studs. Distance runs from the finished
corner. A run that would pass through a partition is refused.

### Exterior finish

**Siding and trim (SIDING-TRIM).** Wall 1.5.0, roof 1.8.0.

- Lap, vinyl or cedar; None by default. Siding is one body per connected face
  region, not one per course: what is bought is its measured area. It needs
  exterior sheathing (`wall_finish_no_sheathing`).
- It starts at the floor's underside, so it covers the rim. Corner boards and
  casing are 5/4x4 and stand on the sheathing; the siding butts them.
- The roof carries the finish up its gables and notches the siding its tails
  cross.
- Boards or squares are ordered once per line, from net area plus waste (10 % by
  default).
- A profile's hole test uses OCCT's 2D face classifier; the 3D one failed about
  300 in from the origin.

**Roofing (ROOFING).** Roof 1.9.0, for a gable on picked walls with an eave
overhang; None by default.

- The deck, fascia and rake boards are drawn. Shingles, underlayment, drip edge,
  starter and ridge cap are listed from the deck's measured area.
- Deck sheets are at most 8 ft, staggered, with every end joint centered on a
  rafter. The fascia is the smallest 1x that covers the tails' plumb cut, 1x12
  at most.
- Shingles are 3 bundles a square; underlayment is a 10-square roll; drip edge
  is 10 ft sticks lapped 2 in.
- **TRIM-NESTING.** Trim is cut from the shortest stock, first fit decreasing,
  with a 1/8 in kerf. Framing is not nested: each stud or joist is its own
  stick, as framers buy them.
- **GABLE-SHEET-NESTING.** A panel is measured by its least-area rectangle, so
  B7's 12 gable panels take 4 sheets, not 6.

## 24. In-context references (ASM-A3-IN-CONTEXT)

**What we follow.** Fusion 360's Edit in Place and SolidWorks' external
references: a part keeps the last values its assembly gave it, and a reference
to a deleted component is reported, never re-attached.

- **Edges first, through Project.** A sketch entity may be projected from an
  edge of another component, with the same tool as SKETCH-PROJECT-EDGES. Face
  offsets and up-to-face extents come later.
- **Stored on the entity**, in an `in_context` link: the assembly, the host and
  referenced occurrences, the referenced part, the edge signature, and
  `resolved`, the edge as last found in the edited part's frame. Occurrence ids
  are the ASM-A3 chain, so sub-assemblies need nothing more. No migration.
- **Geometry resolves it, in every assembly evaluation.** It re-finds the edge,
  carries it through the solved poses, rebuilds and re-solves until nothing
  moves (at most 8 passes, then `not_converged`). Documents validates and owns
  the stored link. The gateway writes changed values back with no undo step and
  no `tree_version` bump.
- **Out of context.** A part opened alone, or used elsewhere, rebuilds from the
  last `resolved` values and its links read as out of context, not as errors.
- **Errors, never re-attachment.** `component_missing`, `component_replaced`,
  `edge_unresolved`, `edge_ambiguous`. The entity keeps its last geometry.
- **Break link** keeps the entity where it last was.
- **Cycles** are refused at write time (`in_context_cycle`, naming the chain).
- **Edit in Place** opens the part workspace with `?context=` and
  `&occurrence=`, with the other components ghosted around it.

## 25. Pipe and Plane Along Path (PIPE-ALONG-PATH)

Fusion 360's two commands for a tube frame (BIKE-TUBE-PLANE,
BIKE-SWEEP-PATH-PICK, BIKE-NO-INCLUDE-SKETCH in `docs/reference-parts/bike.md`).

- **A new feature type, not a Sweep option.** `pipe` takes a picked chain of
  curves or model edges, an outside diameter and an optional wall. There is no
  profile sketch, so one skeleton feeds any number of pipes.
- **Chaining** (`kernel/path_chain.py`). Picks are ordered on every rebuild, so
  pick order never changes the tube. A branch, two chains or a repeated curve
  is `sweep_path_not_connected`.
- **Sharp corners are mitered**, closed chains included. A bend tighter than the
  outer radius is `sweep_failed`; a tube that crosses itself is
  `sweep_self_intersecting`.
- **Faces are named by role** (`wall:<curve>`, `bore:<curve>`, `start`, `end`).
- **Plane Along Path** is a datum at a ratio of the length or a distance along
  it. Its normal is the tangent. `x_dir` is the owning sketch's normal, so a
  sketch on it never jumps a quarter turn.
- **Not built:** square and triangular sections, and a partial distance.
- Checked by `frame-bike-4-pipes-one-skeleton-head73`.

## 26. Library thumbnails (LIBRARY-THUMBNAILS)

- **Rendered in geometry from what evaluate already makes**, by numpy and Pillow
  (MIT-CMU license, `geometry/thumbnail.py`): no GPU, OpenGL or headless
  browser. 256 px PNG, about 0.1 s for a simple part. Interpenetrating geometry
  can draw wrong, which is acceptable at 48 px.
- **Cached by the content of the request**, so a version renders once. A failure
  is never cached.
- **Failure is a 422, never a picture** (`thumbnail_failed`,
  `thumbnail_empty`).
- **Never ahead of modeling** (`geometry/thumbnail_gate.py`). A render runs only
  while no modeling work is running or queued, else 503. The web loads a tile as
  it nears the viewport, at most 4 at once.
- **Rendered on first view, not on save**, which would put a render ahead of the
  modeler's next rebuild.
- **Gateway** (`gateway/thumbnails.py`): scoped to the owner, with an `ETag`. No
  version in the URL, because an assembly's picture changes when a child part
  does.

## 27. Price book (PRICE-BOOK)

As Chief Architect's Master List and SolidWorks' Cost property, a price book
feeds the cut list.

- **One book per user, in documents**, with its currency. There are no
  workspaces yet, so the route has no id. A `PUT` replaces the whole book.
- **Saves are versioned (PRICE-BOOK-VERSION).** A `PUT` sends `If-Match`. A book
  saved since is 412 `price_book_stale`; a missing header is 428.
- **An entry is a material, a profile, a unit and integer cents.** Keys come
  from the library, so a typo is a 422. At most 500 entries. Per-part prices are
  later.
- **Money is integer cents**, rounded half up once per stock piece. No float
  touches money.
- **A line is priced on the stock bought** (`loft_wire.cut_list.price_lines`):
  the Each price for that length, else per foot, else per board foot at nominal
  size. Offcuts are paid for. Nesting framing on stock is CUT-LIST-NESTING.
- **A missing price is blank, never $0.** The response says how many lines are
  unpriced.
- **Long members are spliced (CUT-LIST-LONG-STOCK)**, because the B7 trial
  (QA-B7) left 288 in rims and plates unpriced. The splice uses the fewest
  pieces, then the least waste (SPLICE-FEWEST-PIECES), because each joint must
  land on a stud or joist and top-plate joints be offset (IRC R602.3.2). Among
  ties the cheapest fully priced one wins, then the next tier
  (CUT-LIST-SPLICE-TIES). At most 5 pieces. A row's unit price is one member's
  set, so every row multiplies out.
- **Spans are one piece (NO-SPLICE-SPANS).** A splice is a hinge, so joists,
  beams, headers, rafters, posts, studs and the like (`ONE_PIECE_ROLES`) are
  never spliced. Past the longest stock they are unpriced and say why. A deck
  beam counts as one piece, because the list does not know where the posts are.
- **Stock lengths** run from 8 to 24 ft by 2 for dimension lumber, and to 20 ft
  for boards, decking and timbers.
- **Sheets are counted by the panels cut from them (SHEET-COUNT-PIECES)**, not
  by area, which under-buys: B5's walls are 10 sheets by area and 12 to cut
  (`loft_wire.sheet_nesting`). Panels go largest first, each from the smallest
  offcut that covers it. Openings are not credited.
- **A 1/8 in kerf is lost at each cut (SHEET-KERF)**, and the 1/8 in gap panels
  are laid with absorbs it (SHEET-KERF-HALVES, SHEET-KERF-GAP): a 4x8 cut in
  half fills two 48 in squares. The gap never compounds.
- **Floor panels keep their strength axis across the joists (SUBFLOOR-GRAIN)**
  and are never turned. Wall panels may turn.
- **CSV.** Plain numbers with no symbols, blank cells for unpriced lines, and a
  total row. Formula triggers are escaped (CUT-LIST-CSV-HARDEN).
- Checked by `packages/loft-wire/tests/test_price_book.py`,
  `services/geometry/tests/test_cut_list_prices.py` and
  `test_cut_list_chain.py`.

## 28. Hole target body (HOLE-ACTIVE-BODY)

**Decision.** A picked face or edge acts on the body that owns it, as in Fusion
360 and SolidWorks. A Hole used to cut the most recently built body, so a hole
in one stud could drill another.

- **The owner is the body whose face matches best** (exact, then named, then
  durable). A tie keeps the active body if it is one of them, else
  `subshape_ambiguous`. A box test screens bodies first, so 200 bodies cost
  0.012 s.
- **The body worked on becomes active**, so a following pattern repeats there.
- **The same rule holds for every picked face or edge**
  (`geometry/features/owner.py`): datums, pipes, fillets, chamfers, shells and
  drafts. Picks on two bodies are `subshapes_on_several_bodies`.
- **Feature Scope (HOLE-SCOPE-UI).** `scope_bodies` lists further bodies a
  through-all bore also cuts. Absent means the owner only, so a hole in a stud
  does not drill every member behind it. A blind hole keeps the list but cuts
  only its owner.
- **Stored holes were fixed in place, not versioned**, because every hole that
  changes was wrong. One-body parts are byte-identical.
- Body-scope patterns and mirrors, and the sheet-metal flange, hem and relief,
  still use the active body.

### Objects To Cut (CUT-OBJECTS-TO-CUT)

- **`cut_bodies` on extrude, revolve, sweep, loft and pipe cuts.** `"all"` is
  every body the tool meets, found on each rebuild (the default for a new cut);
  a list cuts exactly those bodies; absent is the active body. `"all"` keeps a
  notch cutting the studs under it after a framing edit, where a stored list
  would not.
- **Stored cuts keep today's behavior.** An active-body cut may have been meant,
  so absent is unchanged and the dialog offers "Cut every body it meets".
- **Each body is cut through the guarded boolean** (§9), after the CM-3 test
  that the tool reaches it.
- **Errors leave every body untouched.** Nothing cut, or a listed body missed,
  is `cut_removed_nothing`.
- **The active body stays active if it was cut**, else the first body cut takes
  over. A pattern of such a cut repeats it in that one body only
  (CUT-SCOPE-REPEAT).
- **Sketch projection also resolves on the owning body.**
- Checked by `tests/test_cut_objects_to_cut.py` and
  `tests/test_hole_owner_body.py`.

## 28. 3D sketch (SKETCH-3D)

SolidWorks' and Fusion 360's 3D sketch, scoped to a tube frame's skeleton.

- **A new feature type, `sketch_3d`**: points, and lines that join two of them.
  No plane and no profile. Arcs and splines are not built.
- **Snaps are relations, not copies.** A snapped point follows the origin, an
  earlier sketch's point or the end of a model edge.
- **Relations:** `coincident`, `fixed`, `along` X/Y/Z, `length` and `distance`.
  No angle dimension yet.
- **Our own solver** (`geometry.sketch.solver3d`), because planegcs is 2D only
  and extending it would mean a fork. It takes the smallest step from the typed
  positions: a length on a line with one held end slides the free end along the
  line, and with both ends free the move is split evenly. It is a local solver,
  so the answer stays near what was typed. Conflicts name the worst relation. A
  fixed work budget, never a clock, refuses larger sketches
  (`sketch_too_large`): 300 points take 0.76 s, 400 are refused.
- **Pipe and Plane Along Path** read its lines.
- Checked by `frame-bike-3d-sketch-skeleton-4-pipes`. The splayed stays match an
  independent build but are not in the golden, because OCCT moves their faces
  4e-5 mm in a STEP round trip.

## 29. Carpenter notation in length fields (B7-MIXED-FRACTION)

**Problem.** A framer typed `11-15/32` and got 11 minus 15/32, with no warning.

**Rule.** A whole length entry reads as a tape does: `11 15/32`, `5' 6-1/2"`,
`-3/4`. With no mark, it is in the document unit; after feet, inches are inches.

- The hyphenated form is a mixed number only in an imperial reading, and only
  with a fraction a tape has: proper, over a power of two. `11-10/3` is refused
  as ambiguous. In a metric reading, `100-10/2` is refused as ambiguous, naming both readings.
- `11 - 15/32` (spaces both sides) and `(11-15)/32` stay formulas. A hyphenated
  mixed number inside a larger formula, or with a space on one side only, is
  refused.
- The field echoes the result (`= 11.46875 in`) before commit.

**Stored data.** The rule applies at entry only, in the web
(`packages/design/src/units.ts`, `apps/web/src/features/expr.ts`). The server
grammar is unchanged, so every stored formula evaluates as before. Where text is
stored, the entry is sent with explicit units (`11 in + 15 in/32`).

## 30. Feature patterns: the seed, two directions, picked axes (PATTERN-GRID)

- **A pattern of a pattern includes the seed.** It used to repeat only the
  copies, so a 2 x 2 grid had three bosses. Each original is applied once, so
  naming the seed and the pattern gives the same body as the pattern alone. The
  same holds for mirrors. Stored documents that relied on the old result change;
  that is the fix.
- **Two directions.** An optional `direction_2`. Each direction has a spacing or
  an extent, a flip, and symmetric copies counted per side, as Fusion does.
  Parallel directions are `pattern_bad_direction`. At most 500 instances.
- **Skip instances** by `(i, j)`. The seed cannot be skipped. An index past the
  count is ignored, so lowering a count never breaks the feature.
- **Picked circular axis** (`axis_ref`): an origin axis, a model edge or a
  cylindrical face. The line comes from the pick and the direction of turn from
  the stored `axis_direction`. A cylinder is matched by its axis line alone, so
  a diameter edit keeps the pick. A lost pick is `subshape_unresolved`.
- **One `Placement`** builds every path. Stored patterns are byte-identical, and
  grid copies are named `i<i>j<j>`.
- Checked by `pattern-of-pattern-boss-grid-2x2-60x40x10`,
  `pattern-grid-holes-4x3-skip-2-100x80x10` and
  `pattern-circular-axis-cylinder-face-270-60x60x10`.

## 30. Extrude: several regions in one feature (MULTI-PROFILE-EXTRUDE)

As Fusion 360's multi-profile selection and SolidWorks' Selected Contours.

- **A region** is one outer loop and its holes.
- **Join** fuses each region into the active body. One clear of the body is
  `join_off_body`. Fusion would quietly make a new body; Loft asks for New Body.
- **New Body** makes one body per region (MB-0). The region drawn first keeps
  the feature's id; the others derive theirs from their smallest entity id, so
  names and materials survive edits.
- **Crossing or touching regions** are refused for an add
  (`profile_unsupported`); a cut takes their union.
- **Cut:** every region must remove material.
- **Limits.** Region bodies after the first cannot be named in Objects To Cut
  lists, Boolean operands or renames yet.
- **Revolve** follows the same rules (REVOLVE-MULTI-PROFILE). All regions must
  lie on one side of the axis.

## 31. Extrude end conditions (EXTRUDE-EXTENTS)

`ExtrudeParamsV1.extent` follows SolidWorks' End Conditions and Fusion 360's
Extent types (`geometry.kernel.extrude_until`). `distance_mm` is kept, unused,
so switching back restores it.

- **`through_all`, `through_all_both`: cut only.** The depth is measured at
  every rebuild, past every body, so a cut stays through when the part grows.
- **`to_next`.** An add stops where the profile first enters a body, a cut where
  it first leaves material. Rays from sample points choose the end; they never
  set the depth, because a sampled depth left a flat patch on tilted faces. The
  whole profile must meet one plane or one curved face, else `extent_no_next`.
  A feature thinner than the sample spacing can be missed.
- **`to_face`.** To the whole plane of a picked planar face, a datum or an
  origin plane, on whichever side it lies. A parallel plane, or one that crosses
  the profile, is `extent_face_unreachable`.
- Every extent applies per region (§30). The legacy twist is one-sided only.
- A trimmed end has no face name yet.

## 32. Rule fillets and chamfers (FILLET-RULES)

Following Fusion 360's rule fillet and SolidWorks' FilletXpert. A rule is stored
as the rule, never as the edges it found, and is resolved on every rebuild
(`geometry.kernel.edge_rules`).

- **`between`**: edges with one face in side `a` and the other in side `b`.
  **`feature_edges`**: every edge of a feature. Both filter by `convexity`.
  Smooth, seam (§40) and free edges are never taken.
- **A side** is the faces of whole features plus picked planar faces. What
  lights up in the tree is what the rule takes. A picked face stands for every
  face on its plane.
- **No edge is a warning** (`rule_no_edges`), not an error.
- **Tangent chain.** OCCT always rounds a tangent chain (up to about 5.7 deg),
  so `tangent_chain: false` cannot stop a round, and the dialog says so.
- **Previews.** `POST /edge-preview` marks the edges the chain adds.
  `POST /blend-preview` builds the draft with the feature's own kernel call and
  names the edges that fail.
- **Limits.** A pattern's copies belong to the pattern. A rule acts on the
  active body, needs the provenance pass (`MAX_PROVENANCE_FACES`,
  `edge_rule_unavailable`), and takes planar faces only.
- Checked by `fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5`.

## 33. Drafter-grade dimensions and cut-line sections (DRAWINGS-DRAFTER)

**Numbers and placement**

- `precision: "auto"`, stamped on every new dimension, is 2 places (angles 1)
  with no trailing zeros, as ISO 129-1. An explicit precision keeps its zeros.
  Dimensions stored without one still print 3 places. Text is 3.5 mm high.
- Linear values sit in 7 mm lanes clear of the part. Diameters, radii and hole
  callouts are leaders.

**Hole callouts: right or absent.** A callout prints what it can prove or
refuses (`hole_not_readable`).

- The proof is volumetric: the bore must be empty along its length. Slot ends,
  corners and D-bores are refused. _Rejected:_ sampling lines, which each review
  slipped a part between.
- A Hole feature's own size, depth and recess are used only while the geometry
  agrees. The count is the holes proven to read the same callout, and a hole
  broken by an edge or another cut refuses it.
- Depth reads "x 5 DEEP", because the PDF and DXF fonts lack the depth symbol.

**Sections**

- A section is a horizontal or vertical line on a parent view
  (`SectionCutLine`), which may follow a hole. A slanted line is refused
  (`section_plane_not_principal`).
- Hatching alternates per body. A section keeps the letter it was created with
  (skipping I, O, Q), so deleting one never re-letters an issued sheet.
- Section edges can be dimensioned (DRAW-SECTION-DIM). An edge the plane made is
  named by the face it was cut from, its side of that face's axis and its
  neighbors (`section_refs.py`), never by position. A bore's diameter is refused
  once the plane leaves its axis.

**A reference follows an identity, never a place (HOLE-POINT-IDS).** Move a row
of holes by one pitch and "the edge standing there now" prints a wrong number
that looks right. So a reference follows a copy's index, a circle's entity id, a
part's instance or a hole point's own `id` (`HolePoint.id`,
`EdgeSignature.holders`, `face_identity.py`). A skipped copy or removed point is
lost. Points saved before ids are believed by number only when the count is the
same and every hole moved together. _Rejected twice:_ following the number, and
following the place.

**What a distance means.** In every standard, projected and section view, the
distance the view draws. Isometric views accept a length, or a distance along a
model axis. An edge drawn as a point is `dimension_not_placeable`.

**"Changed: check it".** `DimensionAnchor.changed` is set when the value differs
from what the reference measured when saved, or when an unnamed edge was found
by position. Confirming stores the current reference.

**What an export prints (DRAW-ERROR-PRINTS).** Never a number we cannot measure.
A lost dimension or failed view is flagged on screen, and the export is refused
(`drawing_incomplete`) unless the user chooses "Export without them".
_Rejected:_ printing the error (a shop read it as drawing content) or the last
value (it may be wrong).

**Picking (DRAW-CONCENTRIC-PICK).** The nearest curve within 1.3 mm of paper. A
circle is picked by its rim, not its disc.

**Assemblies and flat patterns.** An assembly dimension is measured on the
solved assembly. A flat pattern has no model edge, so a dimension there is lost,
and the export says so.

**Undo (DRAW-NO-UNDO).** Server-side snapshots, one step per gesture.

## 34. Rib and Web (RIB-WEB)

One feature, `rib` (`geometry.kernel.rib`), with two directions: `parallel` is
Fusion's Rib, `normal` its Web. The input is every non-construction curve of one
sketch.

- **To Next is a boolean, not a search for walls.** The line is swept into a
  slab past the body and cut by the body, and the pieces that touch the drawn
  line are the rib. So drafted walls and rounded floors need no special case.
- **Ends.** A web runs on along its tangent to the first wall or other web.
  Corners are mitered; crossings merge. An end on another web or on a wall is
  trimmed to its near face (`web_joints`, `web_walls`). An end headed for
  another web's tip makes a tee or an L corner (`web_tips`). Two ends that face
  each other within 30 degrees are joined as one wall (`web_bends`). Three or
  more ends in one place meet as drawn; resolving them as chains left holes.
- **Order never matters.** Ends are settled by where they are, never by which
  line was drawn first or from which end.
- **What cannot close is refused** (`rib_line_contact`). The other refusals,
  each leaving the body as it was: `rib_line_closed`, `rib_line_unsupported`,
  `rib_too_many_lines`, `rib_ends_open`, `rib_opening`, `rib_misses_body`,
  `rib_no_room`, `no_prior_body`.
- **Limit.** 40 lines (12 s of CPU), inside the gateway's 90 s.
- **Draft (RIB-DRAFT).** `draft_angle_deg` (0 to 30) and `thickness_at` `top`
  (default) or `base`, as both programs ask. Both flanks lean, thin at the line.
  `base` is the deepest point the undrafted rib reaches, so nothing is thicker
  than asked. Too steep is `rib_draft_too_steep`. Past 10 degrees a web takes 25
  lines. Fusion's choice of another pull direction is not built.
- **Which way it grows** is read from the geometry: a rib to its right with its
  line taken toward sketch +x, a web against the sketch's normal. `flip`
  reverses it.
- **The join is checked.** The fused volume must be body plus rib.
- **WEB-FALSE-GUARD.** The boolean guard refused a correct web, because OCCT
  measures the area of a loop that does not quite close from a different point
  on each face. A failed bound is now read again from one common point
  (`properties.common_volumes`), at the same 1e-6.
- **Names:** `top:<line>`, `back:<key>`, `front:<key>`; webs `left:<line>` /
  `right:<line>`. A pattern repeats the rib as built.
- **Preview.** `POST /rib-preview` runs the feature's own code, so it cannot
  show a rib that Create would refuse.
- Checked against 150 random webs and 120 random ribs, and four closed-form
  goldens.

## 35. Cylindrical faces as assembly axes (ASM-CYL-FACE-ORIGIN)

A joint origin (`cylinder_axis`) or a Concentric mate can take a bore or shaft's
face, as Fusion 360, Onshape and SolidWorks do (`kernel/cylinder_axis.py`,
`assembly/joint_origins.py`).

- **Extent** comes from the face's boundary curves; its UV box was 7 microns out
  on a cross hole. The stored start-to-end sense decides on a rebuild, so an
  edit cannot swap the ends.
- **Z** at an end is what picking its rim gives. In the middle it runs start to
  end.
- **Resolution:** the exact face, then its history name, then the same axis and
  side with the same extent, or the same radius with the picked point in place.
  A face the body names differently is never taken.
- **A joint never moves to another point unsaid.** A lost end is refused. A
  Concentric mate needs only the axis, so any piece of the cylinder serves.
- **Damaged rows** are refused at create but load, and can be deleted.
- **Picking.** A hovered cylinder offers three points, nearest the cursor.

## 36. Fastener library (FASTENER-LIBRARY, ASM-FASTENER-CLASH)

**Decision.** A fastener is a part document holding one built-in plugin feature
(`loft.fastener`, §23), so it is versioned, billed, exported and drawn like any
part. The feature is read-only. _Rejected:_ STEP files in the repository, and a
new document kind.

- **Dimensions** are in `loft_wire/fasteners.py`, each checked against a second
  source except the ISO 273 clearances. Bodies use nominal (maximum) sizes. M6
  nuts are 5.2 high (ISO 4032), not DIN 934's 5.0.
- **Insert.** Each picked rim gets an instance on a rigid joint, in one write.
  A part with the same specification that the design already has, its own or
  linked, is reused, so three holes are one line of quantity 3. A new one belongs
  to the design (docs/design/one-file); before 2026-12-31 it was filed in a
  "Fasteners" folder, and those stay as they are.
- **Size** comes from the hole: its thread if tapped, else the ISO 273 clearance
  range, else the tapping bore range (ISO 965-2). **Length** is always from the
  standard's list: the clamped stack plus a nut and two threads, or one diameter
  of engagement in a tapped hole.
- **Preview** is the server's own solve and interference check.
- **Clash.** A screw overlaps the thread it is screwed into. That is listed
  apart as an engagement only if one part is a library screw, the bore is
  coaxial, the thread is the same and the whole overlap lies along the threaded
  length. When unsure, the answer is a clash.

## 37. Hole patterns find the seed's own hole (ASM-HOLE-PATTERN-SEED)

Clicking another hole of the set used to shift every copy off the plate,
silently. The hole the seed fills is now read from the solved geometry
(`assembly/hole_seats.py`), only to correct that mistake.

- **Which hole the copies start from:** the stored hole if a seed sits in it;
  else another hole of the set that a seed sits in; else the stored hole, with
  the warning `pattern_seed_not_in_hole`. A seed in line but in another plate
  keeps the stored hole. Copies are never dropped.
- **"Sits in"**: a round axis of the seed runs through the hole's clearance (up
  to 5 deg of lean) and overlaps its depth or touches a rim.
- **Other warnings:** `pattern_seed_in_several_holes`, and
  `pattern_several_per_hole` when a bolt passes through two driving plates.
- **Saved patterns** change only when the stored hole was wrong. There is no
  migration, because documents must not import the kernel. On 600 random
  patterns nothing else changed.
- Warnings show in the dialog, on the pattern's row and on the export strip.

## 38. Bolted stacks, edits in place and recessed heads (FASTENER-STACKS, FASTENER-RESIZE, FASTENER-CSK-RIM)

- **A stack is not a component.** Screw, washers and nut are ordinary instances,
  each on its own rigid joint with an optional `fastener: {stack_id, role}` tag.
  _Rejected:_ a sub-assembly, which could not be jointed to two plates and would
  bill as one line.
- **Joints go to the plates, not to each other**, so both sides follow a plate
  that moves or thickens.
- **Length** is everything clamped, plus the nut and one pitch, up to the next
  standard length. A tapped far part takes no nut.
- **Every hole like it** writes one hole-driven pattern (§37).
- **Edit in place** (`PATCH /assemblies/{id}/fasteners`) points the instance at
  another library part. Its id stays, so mates, patterns and item numbers do.
- **Recessed holes.** Past a cone or a counterbore, the bore is read from the
  next rim in. A 90 to 92 degree cone wide enough for the head takes a
  countersunk screw; a counterbore takes a cap screw. The user's choice wins.
- **ISO 10642 heads** are drawn as one sharp 90 degree cone. Their length
  includes the head, as in the standard. A rim D wide stops the head
  (dk - D) / 2 above the face.
- **Warnings** (proud by over 0.05 mm, angles that differ, no countersink, a
  head too wide or too narrow) do not block OK.

## 39. A failed feature stops only what needs it (FAIL-STOPS-ALL)

As SolidWorks and Fusion 360 do (`features/failures.py`).

**The body after a failure is the body with the failed feature suppressed**,
byte for byte. A failed OCCT operation may have changed its input, so the
evaluator goes back to the last cached state and replays without it. A failure
that may not repeat (a time limit, a dead child process) is not cached.

**A feature waits for a failed one when:**

1. it names it: its sketch, plane, path, body, or a pattern or rule source;
2. its picked face or edge was made by it, by the history name (§14);
3. its pick cannot be found for certain without it. Only the exact signature or
   the name counts here, never the looser tiers. A sketch with a lost projected
   edge waits too;
4. it would work on another body than in the sound part
   (`features/intact.py`). When in doubt it waits: a needless wait is a
   nuisance, a wrong body is wrong geometry;
5. it finds its geometry by searching the body: whole-body patterns and mirrors,
   edge rules, To Next and ribs. To Next and ribs do not wait for a failed
   fillet, chamfer or draft, which make no wall.

A pick's `feature_id` is not a dependency: it is only the last body feature when
the pick was made. Suppression follows the same rule. Through All, Shell and
Draft build on the body as it is. The naming backfill stops at the first
failure.

**What is reported.** The failed feature is `error`. A waiting one is `skipped`,
with `waiting_for_feature` and `upstream_feature_id` naming the feature to fix.
A later feature that fails for its own reason keeps its message and also names
the failed one.

**Never complete.** The result keeps an `error` while anything is missing.
Drawings carry `part_incomplete`, assemblies mark the instance `incomplete`,
export filenames get `-partial`, export routes send `X-Loft-Incomplete`, and cut
lists and CSVs say so.

**Repairing it.** Editing any feature shows the body just before it, as rolling
back does (`apps/web/src/features/editPreview.ts`). Pick data is used only with
the mesh it was made for.

**Checked by** `tests/test_failed_feature_dependents.py`, which breaks one
feature at a time in the goldens and in random trees.

## 40. Seams are not edges (SEAM-EDGES)

OCCT closes a cylinder, cone, sphere or torus along a seam edge. SolidWorks,
Fusion 360 and Onshape show no such edge.

- **The one test** is `geometry.kernel.seams`: the edge bounds one face only, is
  closed on it, and the face runs smoothly across it (1e-3 rad). A crease along
  a closed loft is a real edge. When unsure, it stays an edge.
- **Filtered from what is offered, never from what is resolved.** Numbering,
  stored signatures and `/measure` still hold the seams, so saved indices do not
  move. `OverlayEdge.seam` marks them, and the web's `offeredEdges` is the one
  list pickers read.
- **Blends build as they did.** A rule that finds only seams is
  `no_fillet_edges`. A seam picked by a saved feature still resolves.
- **`topology.edges`** counts what a user sees.
- **Drawings.** A seam that is not the outline is not drawn, except where a
  saved dimension measures it. One that is the outline can still be dimensioned.
- Checked by `tests/test_seams.py` and `tests/_seam_views.py`.

## 41. The shape before a step (TIMELINE-2)

**Decision (2026-12-31).** `GET /parts/{id}/features/{feature_id}/shape` answers with
the part before a step and what the step added and cut, each a mesh. It is a read: a
step past the rollback bar is answered too, and the bar stays.

- **One request with a flag, not two.** On a part of over 100 features the first
  answer has the earlier shape and the faces the step made, and says `solids: later`;
  the same request with `solids=true` then has the added and cut solids. Two requests
  would each need the ownership check, the replay and the cache entry of the other,
  and the web would have to know the limit.
- **Added and cut are the difference of the bodies the step touched**, in both
  directions. A body it left alone is kept out, or a new body that overlaps it would
  lose the overlap. If the two do not account for the change in volume, they are not
  shown and the faces are.
- **It never delays modeling.** It waits, holding nothing, until no job, evaluation,
  warm or picture is running or waiting, and stops when one arrives. The replay runs in
  the service and stops between features, as a warm does. The booleans and the meshing
  hold Python's lock for up to a second and cannot be stopped, so they run in a child
  of the blend server, at the lowest priority, which is killed.
- **It only borrows from the rebuild cache.** It forks rungs and never takes the
  checkpoint of the open part; the rungs it leaves count as guesses. Its own last state
  is kept, so a pointer moving along the strip pays one feature per step.
- **Cached by the features up to the step**, in the process, with meshes apart from
  those of open parts. A restart forgets them.

## 42. "This body" is the whole body (PATTERN-BODY-AFTER-CUT)

**Decision (2027-01-01).** A new pattern or mirror of This body copies the whole
body and joins the copies, as Fusion 360 does. To copy a cut, name its feature.

- **`scope.whole`** on the `body` scope says so. It is left out while false, so a
  stored feature keeps its bytes, its digests and the older rule: a pattern right
  after a cut, or a mirror of a body with a cut, copies that cut. Duplicated parts
  copy the params, so they keep the rule too.
- **Absent is never upgraded**, not even on a create over the API: a script that
  leaves it out gets what it got before. The web writes it on every new feature.
- **An old feature says so** in its editor ("Last cut") and can be switched there.
  Saving without switching keeps the older rule.
- **A join fills.** Where a copy's metal covers a hole, the hole is gone.
- Checked by `body-pattern-and-mirror-after-cuts-54x60x10` and
  `tests/test_whole_body_scope.py`.

## 43. A hole's drill point and its "To" extent (HOLE-DRILL-POINT)

Following Fusion 360's Hole (drill point, extent To) and SolidWorks' Hole Wizard.

- **Depth is to the shoulder**, where the full diameter ends. `tip_angle_deg` adds
  a cone `r / tan(angle / 2)` high below it. Absent is a flat bottom and is not
  serialized, so stored holes keep their bytes. The editor gives new holes 118.
- **Only the full diameter must fit.** `hole_too_deep` guards a typed depth; a
  point that comes out of the far side, or into another cut, is accepted.
- **One tool.** The bore and its point are one revolved solid, so a pattern or
  mirror copies both. Its cone is named `hole:<i>:tip`.
- **`to`** takes an extrude's To Face targets (§31: the whole plane of a face, a
  datum or an origin plane) or a model vertex. The depth is measured along each
  drill axis at every rebuild. The bottom stays square to the axis on a tilted
  target, as a drill leaves it. A target beside or behind the hole is
  `extent_face_unreachable`. There is no offset, because To Face has none.
- **A `to` hole is not checked for fit**: its depth was picked, not typed, and
  ending in a cross bore is a normal use. It cuts its own body only, like blind.
- **Callouts** print the shoulder depth. A `to` hole has none stored, so it is
  measured from the placement face, and may read THRU.
- **Curved faces.** A hole starts on a planar face and ends at a plane or a vertex.
  Starting on a round boss needs a cylindrical placement (an axis point and
  an angle), a start plane tangent to it, and a fit check that allows for the
  curved mouth.
