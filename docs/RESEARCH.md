# Architecture decisions

The live decisions, each with its reason. Change one only by updating this
file in the same commit. Section numbers are stable, because code comments cite
them. The full history of each decision, and the design notes for shipped
features that code comments cite (`docs/design/*.md`), are in git:
`git show 5b6fd28:docs/RESEARCH.md` and `git show 5b6fd28:docs/design/<name>.md`.

## 1. Geometry kernel: OCCT via OCP, with build123d

**Decision.** OCCT 7.x through the OCP bindings, with build123d as the
modeling layer, used only inside `services/geometry`.

**Why.** OCCT is the only mature open-source B-rep kernel (solids, fillets,
booleans, STEP, meshing). OCP is complete, and build123d saves us writing the
topology plumbing. FreeCAD is an application rather than an embeddable kernel,
SolveSpace is GPL and limited, SDF kernels are not B-rep, and truck is
immature.

**License.** OCCT is LGPL-2.1 with an exception; OCP and build123d are
Apache-2.0.

**Helical construction.** Twist is `BRepOffsetAPI_MakePipeShell` along a
straight spine, in auxiliary-spine mode with a helix about that spine: an
exact screw motion. It is checked against the Cavalieri identity
(volume = area x distance), because OCCT can return an inverted solid that
`BRepCheck` accepts. The flanks are meshed with surface-deflection refinement
off, and a twist whose estimated cost exceeds 4.5 s is refused
(`twist_failed`). See `docs/design/twisted-extrude.md`. Twist lives on Sweep
(TWIST-TO-SWEEP), through the same kernel call.

**Extrude twist deprecated (2026-10-09, founder; VISION "Base tooling and
plugins").** No mainstream CAD twists an extrude, so the extrude's
`twist_angle_deg` / `twist_center` are read-only legacy
(`loft_wire.legacy_twist`): a feature create or update that sets or changes
one is a 422 `extrude_twist_deprecated` pointing to Sweep, while a stored row
loads and rebuilds exactly as before, and a write that carries it through
unchanged (or removes it) is allowed. A `.loft` import, a version restore and
a duplicate copy stored data and are not refused. The kernel's twisted-extrude
path stays: stored rows and the sweep twist both need it. The golden was
rebuilt as `sweep-twist-square20-hole-r3-h30-30deg` with the old expected
values. A twisted sweep along a straight path through the origin builds the
SAME body as the extrude: the two-way boolean difference is empty, the GLB is
byte-identical and the metadata identical; the same row at 29 deg leaves a
nonzero difference (`test_twisted_extrude.py`).

## 2. Sketch solver: planegcs

**Decision.** FreeCAD's PlaneGCS via the `planegcs` PyPI package (LGPL-2.1+),
behind the `SketchSolver` protocol (`geometry.sketch.solver`). Callers never
import `planegcs`. SolveSpace (`py-slvs`, `python-solvespace`) is GPLv3 and
forbidden.

Rules the solver keeps:

- **Deterministic.** Same sketch and constraints give a bitwise-identical
  result, in one process however its heap looks and across processes
  (`test_sketch_heap_order.py`: 20 solves with the C heap churned between
  them, plus fresh processes). **Loft builds planegcs from source with a
  patch to get there** (SKETCH-SOLVE-HEAP-ORDER). planegcs 0.8.0 made three
  choices by memory address, and its binding stores parameters in a
  `std::deque` of 64-double chunks whose relative addresses depend on the
  heap:
  1. a subsystem's column order (`std::set_intersection` of two
     `std::set<double*>`);
  2. the column order of the two-level solve used when a component has
     non-driving constraints (`std::sort` of pointers);
  3. after an equality reduction (a coincidence merges two coordinates into
     one unknown), which of the merged values seeds the solve: the last one
     in a walk of `std::map<double*, double*>`.

  The third is the large one. It moves the starting point, and an
  under-constrained sketch keeps whatever the start gives it: a 24-line
  polygon with 96 free parameters came back 27.4 um apart within one process,
  and 0.33 mm apart between two processes at 32 lines. The first two only
  reorder floating-point work (7e-15 on fully constrained sketches). A
  sketch whose parameters fit one chunk was never affected, which is why the
  old two-solve test passed. The patch (`vendor/planegcs-loft.patch`)
  touches 4 files: the three solver sources, which order all three choices
  by declaration index, and `pyproject.toml` for the `+loft.1` version.

  **What the patch changes for existing parts.** Within one chunk, address
  order _is_ declaration order. So the goldens are byte-identical, and so
  are 438 sketches (every sketch in the goldens plus 300 generated ones)
  against the PyPI wheel. Sketches past 64 parameters are another matter.
  The PyPI wheel gave them a layout that fresh processes often, but not
  always, reproduced, and the patch replaces it with declaration order. An
  under-constrained sketch past 64 parameters may therefore solve to a
  different answer once, on upgrade. A reviewer's 200 generated
  under-constrained polygons moved on 46, by up to 18.4 mm. The PyPI wheel
  itself was not reproducible on 33 of those 46 across fresh runs. A fully
  constrained sketch moves only by rounding (7e-15). The operator note is in
  `docs/OPERATIONS.md` §5. The solver still allocates every free parameter
  (entities, then virtual-sharp points) before any fixed one; the patch
  preserves that order.

  _Rejected:_ allocating the parameters ourselves in one contiguous block
  (the binding owns the storage and exposes no pointer API); a canonical
  second solve (it would run in the same address-ordered layout, so it is not
  canonical). The patch is not upstream yet, so `uv sync` compiles it (a
  C++20 compiler, CMake, Eigen 3 and Boost headers;
  `.github/actions/planegcs-build-deps`, the geometry Dockerfile).
  `vendor/planegcs` keeps the 27 sdist files the build reads (not the
  sdist's tests, docs or examples). `scripts/check-vendored-planegcs.py`
  proves that those files are exactly the patched sdist's, and in CI its
  `--upstream` mode checks them against the sdist's own bytes. The sdist
  plus the patch is the LGPL corresponding source we offer
  (`deploy/licenses/corresponding-source.json`). Eigen (MPL-2.0) is now
  compiled into the image, so it is in that manifest too (LICENSING §5).
  Change the
  patch by editing the tree, regenerating the patch, and bumping the
  `+loft.N` version: uv rebuilds a path dependency only when its
  `pyproject.toml` changes.

- **A projected entity is fixed solver geometry** (SKETCH-PROJECT-EDGES,
  as FreeCAD treats external geometry). Every parameter of a projected line,
  arc or circle is declared fixed, the radius included, so it adds 0 DOF and
  the settle never pins it. Its fixed parameters sit among the free ones in
  entity order; the patched planegcs orders by declaration, so that is still
  deterministic, and a sketch without one declares exactly what it did. The
  binding adds arc rules to every arc and offers no way not to; over
  all-fixed parameters they are a constraint with no unknowns, which the
  diagnosis reports redundant, so `geometry.sketch.projected` clears them by
  tag (tags count from 1 and only arcs take one while entities are added).
  _Rejected:_ free parameters pinned by internal constraints (the solver
  would still move them within its tolerance, so the body's geometry would
  not come back bit for bit) and patching the binding (a vendored change for
  one call).
- **An under-constrained solve holds the author's geometry.** After the solve
  converges, it pins every free coordinate and radius back to the author's
  value and re-solves (the "settle"), so a dimension edit moves only what it
  names.
- **A settle refines the plain solve and never re-orients it.** If any entity
  would run backwards relative to the plain solve, the plain solve is used.
- **Every constraint is verified against the shipped geometry** by an
  independent residual (`geometry.sketch.residual`). planegcs's own status is
  not evidence. A violated constraint is reported as `sketch_conflicting` and
  the input is returned untouched.
- **A collapse (zero radius or length) that the constraints do not force is
  retried** from the author's pose; one the constraints do force is refused.
- Spline fit points can take point constraints; spline tangency is deferred
  until there is a native spline primitive.
- **Tangency has two forms, as in FreeCAD** (`geometry.sketch.tangency`,
  SKETCH-ENDPOINT-TANGENT). A whole-curve `tangent` uses planegcs's native
  `tangent_line_arc` family (center-to-line distance = r, contact point free).
  A `tangent` that names an end of each curve (`a_point`/`b_point`) is the
  join plus the tangency at it: a coincidence and `angle_via_point` held at
  0 or pi. The branch is read from the end NAMES, never the coordinates: an
  `end` meeting a `start` is 0, two `start`s or two `end`s are pi, which is
  the smooth join in each case (a line runs start to end, an arc CCW). Read
  from the submitted geometry it held two cusps the review built (a leg
  dragged through straight, an arc dragged outside its corner); read from the
  names a cusp is not a solution, and a corner that can only be one reads
  `conflicting` and names the tangent. The whole-curve
  equation is redundant with a coincident at the same join, which is why a
  sketch fillet's joins are endpoint tangents: with plain coincidents an R
  edit pulled the arc off tangent with no warning. An endpoint tangent
  includes its coincidence, so a coincident on the same pair is redundant.
- **A length can be measured to a virtual sharp, as in SolidWorks and Fusion
  360** (`geometry.sketch.virtual_sharp`, SKETCH-FILLET-KEEP-DIMS). A
  `distance` may name another line for either end (`start_sharp`,
  `end_sharp`); that end is then where the two lines' infinite supports meet.
  A sketch fillet or chamfer re-attaches the trimmed legs' W and H this way
  instead of dropping them, so an R edit cannot grow the outline (before:
  80 x 50 at R5 -> R15 came out 100 x 70). Encoded as FreeCAD encodes its
  own: an auxiliary point held on both lines by two `point_on_line`, then a
  point-to-point distance; two parameters and two independent equations, so
  DOF is what the untrimmed length gave. Parallel lines have no sharp and
  read `conflicting`. The fields are additive: a stored distance solves
  byte-identically (2098 sketches, goldens plus the PBT-1 sweep, checked).
- **Point dimensions follow Fusion 360's Sketch Dimension**
  (`geometry.sketch.point_distance`, SKETCH-POINT-DISTANCE). Two points give
  `point_distance` with `direction` aligned (planegcs `P2PDistance`),
  horizontal or vertical (`Difference` on the x or y parameters, FreeCAD's
  DistanceX/DistanceY); the web picks the direction from where the label is
  dropped. A point and a line give `point_line_distance`, the perpendicular
  distance to the line's support; two parallel lines are dimensioned the same
  way from one end. Either operand may be a virtual sharp (`sharp` on the
  point ref), and a projected edge is an ordinary entity, so it needs no new
  kind. **The horizontal, vertical and point-line forms are SIGNED, the side
  read from the submitted geometry** (like an angle's frame). planegcs's
  `P2LDistance` is unsigned: moving a rim edge from x = 120 to 100 took a lip
  corner drawn at 119 to 101, outside the rim, with the typed 1 mm reading
  true. The side is held with native constraints: an auxiliary point on a
  rigid stick from the point (`P2PDistance` = value, `L2LAngle` at
  `side * pi/2` to the line) whose tip is `PointOnLine`. Two parameters and
  three equations, so the dimension takes one DOF. The tempting alternative,
  `P2LDistance` plus the foot of the perpendicular at a signed right angle,
  cannot flip but cannot cross either: when a step carries the line past the
  point the angle error sits at `pi`, where `atan2` wraps, and the same rim
  edit read `diverged`. The new kinds are additive; no stored sketch changes.

## 3. Monorepo of services, contract-first

**Decision.** One monorepo: `apps/web`; `services/{gateway,geometry,documents}`;
`packages/{loft-wire,py-kit,loft-script,contracts,ts-client,design}`.

- **One source of truth for types.** Pydantic models (`loft-wire` and service
  DTOs) generate OpenAPI (`packages/contracts`), which generates the TS client.
  Hand-written duplicates are defects. Cross-service boilerplate lives once in
  `py-kit`.
- **Service boundaries.** Geometry never touches the database, documents
  never imports the kernel, and the web app talks only to the gateway.

## 3a. The scripting API is a gateway client

`packages/loft-script` (`import loft`) calls only gateway routes the browser
can call, and imports no kernel or database. The MCP server will be a thin
adapter over it. It is enforced by a generated operation table
(`loft/_operations.py`, from the gateway contract only), a transport that
refuses undeclared request shapes, and a static parity test over every call
site (`tests/test_contract_parity.py`). Python imports the wire types directly;
only the routing is generated.

## 3b. Wire types are their own distribution

`packages/loft-wire` depends only on `pydantic` and `email-validator`, so
`pip install loft-script` does not pull in a web server, ORM or queue.
`py-kit` and `loft-script` depend on it, never the reverse. This is enforced by
`test_wire_dependency_closure.py` and `test_install_weight.py`. Metrics are
wired through an observer registry (`loft_wire.instrument`).

## 4. Data and messaging

PostgreSQL 16 holds users, documents and feature trees. Redis 7 + arq is used
for rate limiting and the job queue. Meshes and exports go to S3-compatible
object storage, content-addressed. Without `S3_URL` the geometry service uses
an in-process LRU.

**The bundled object store is SeaweedFS** (founder decision, 2026-10-21). It
replaced MinIO, which is AGPL-3.0 (forbidden by §8) and whose upstream stopped
publishing images and declared itself unmaintained, which forced us to build
it from source. Garage is also AGPL-3.0. Ceph RGW is LGPL but needs a cluster.
SeaweedFS is Apache-2.0, actively released, and runs master, volume, filer
and S3 gateway in one `weed server -s3` process, as the one-container MinIO
did. The compose service pulls `chrislusf/seaweedfs` pinned by tag and digest,
writes one S3 identity from `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` (no
anonymous access) and creates the bucket before it reports healthy
(`deploy/docker/seaweedfs/entrypoint.sh`). The store holds only derived,
content-addressed artifacts, so switching stores loses nothing a rebuild
cannot recreate. The client stays generic boto3 with path-style addressing,
so AWS S3, R2 or an existing MinIO work by setting `S3_URL` and the `S3_*`
credentials.

## 5. Frontend

React 19 + Vite + TypeScript SPA; TanStack Router and Query; Tailwind; three.js
through react-three-fiber and drei; zustand for editor state. There is no SSR,
because a CAD client is long-lived and stateful. Meshes arrive as GLB from the
server, and the client never runs the kernel.

- **Content-addressed meshes** are auth-gated but not scoped to an owner. This
  is safe only because the id is a content hash. Do not reuse the pattern for
  any artifact that is sensitive to its owner.
- **Design system** (`packages/design`): tokens, primitives and fonts in a
  source-only package, consumed by both the Tailwind preset and the WebGL
  scene, so there is one palette for two renderers.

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
  tree. Mass properties must match within the golden's documented tolerance,
  and topology and mesh counts must match exactly. A part with no material
  reports no mass: null, never 0.
- **Determinism:** two in-process rebuilds and one in a fresh interpreter give
  byte-identical GLB and metadata. Where a feature names a set of features,
  they are applied in tree order, never request order.
- **Not every OCCT op is a pure function of its input.** The Arc-join offset
  behind Shell orders its offset faces by hashing TShape addresses, so a sealed
  hollow came out different on every build. Arc still decides every Shell. For a
  sealed hollow of an analytic body with no concave edge, the Intersection join
  also runs, and its byte-deterministic build ships when it matches Arc's in
  shells, faces, volume, area, centroid and inertia. It is never trusted alone:
  it silently drops a pocket when the cavity splits, and it drifts on spline
  walls. It only buys reproducible bytes, so it runs in a child of the blend
  server under a 10 s CPU budget (a cross-bored plate held it 68 to 133 s
  where Arc took 0.16 s); past the budget Arc's result ships. Every other Arc
  result gets a canonical face order, but its bytes can
  still move in the last bit (`kernel/shell.py`). The hash order can also
  change the topology. Where a cavity touches itself at a point, about half of
  all address layouts leave one face spanning both sides of the pinch, and the
  body is invalid. The heal does not try to steer OCCT. It rebuilds each face of
  an invalid result from its own edges (`BOPAlgo_BuilderFace`) and replaces a
  face that bounds more than one region with those regions, which gives the
  other layout's faces (`kernel/shell_heal.py`).
- **A shell is checked against its definition, not against another offset.**
  Both joins can return one valid solid that removed material and is still the
  wrong part, and they agree with each other when they do: a plate whose cavity
  splits keeps one pocket, and a tube with a wall under 2t comes back as crossed
  offsets. A shell of thickness t keeps the material within t of the kept faces,
  so `kernel/shell_walls.py` checks that with point distances to the input
  about t apart in each face's parameters, and along each convex
  edge's cavity corner: every cavity face is t from the kept faces, every point
  t inside a kept face with no kept face nearer is on the result, and every kept
  face is still there. Near an opened face, where OCCT carries the walls to the
  opening, the rim is not tested. A result that fails is refused. Whether any
  cavity fits picks the code, whichever way OCCT failed:
  `shell_thickness_too_large` with the thickest wall that fits, or
  `shell_failed` with where and why. Over a 173-body sweep, 7 wrong solids
  shipped before and none does now. Of 109 right shells with their smallest
  pocket filled, 6 pass (pockets up to 1.47 mm^3; one 2.19 mm^3 test pocket
  is missed too). Every query is capped and answered from a spatial index, so
  the cost grows with the faces: about a fifth to a third of the shell on 710-
  and 910-face lids, tens of ms on small bodies.
- **A shell answers inside the request.** OCCT's offset pairs every two offset
  faces whose boxes meet through a boolean over both faces' edges, so it grows
  with the faces squared where one face borders many: a 906-face slotted plate
  takes 77 to 89 s of CPU. A body of 500 faces or more is therefore offset in a
  blend-server child under a 40 s CPU budget (60 s wall), and refused past it
  with a typed `ShellTimeout` (`shell_failed`) that says to shell before
  cutting many small features. That outcome depends on the machine's speed, as
  a fillet's `BLEND_CPU_SECONDS` does; a stored part that shells in time on one
  machine can time out on a much slower one.
- **A multi-body shell gets one solid's time, not N times it.** Like Fusion's
  Shell over several bodies, each lump is hollowed on its own, opening only its
  own picked faces, so the lumps keep the single-solid path, routing included:
  a lump of 500 faces or more goes to the child, a smaller one stays
  in-process, and a lump's result does not depend on its neighbors. The time
  is per feature: one 40 s Arc allowance for every lump, charged with the CPU
  each child reports (counted from its fork) and the thread CPU of each
  in-process offset, and refused with `ShellTimeout` once spent. Two 906-face
  lids side by side took 163 s in-process and now stop at 45 s. The
  Intersection builds share two builds' budgets (20 s), so one slow lump leaves
  the others the 10 s each has alone. We did not route every lump of a large
  body through the child: the BinTools round trip rebuilds location chains,
  and the result's exported STEP and GLB bytes differ in signed zeros
  (`-0.` vs `0.`), with identical geometry. Bodies whose lumps all have under
  500 faces keep their bytes.
- **STEP round-trip:** export, re-import and compare, within `ROUNDTRIP_TOL`
  (1e-7) unless a golden records a measured override. A body is made
  conformal before export, but only when `BRepCheck` rejects it, and never if
  the heal moves the volume.
- **Export byte-determinism** in every format, in-process and across
  restarts: the STEP timestamp is pinned, writer counters are canonicalized,
  and 3MF UUIDs are derived. We drive OCCT's STEP writer ourselves for correct
  names and provenance. Each format declares its own units (`EXPORT_UNITS`):
  STEP, STL and 3MF are in mm; glTF is in meters, Y-up.
- **Volume integration** lives in one place (`properties.volume_properties`).
  Spline-swept faces are integrated through exact NURBS twins, and offset
  faces through our own Gauss-Legendre per knot span.
- **A feature checks its own material, not a body delta.** Integration error
  scales with the body and its face types: on a 60 000 mm^3 B-spline enclosure
  the before/after volumes missed a Ø2.5 x 10 pocket by ~1.8 mm^3, and a valid
  blind hole was refused. A Hole measures `tool ∩ body` and may fall short only
  by a skin of that solid's OCCT tolerance (at least `Precision::Confusion`)
  over the pocket's surface (`kernel/hole.py`).
- **Refuse, do not heal, missing material:** zero-width slits
  (`find_zero_width_slits`) and degenerate parameters become typed feature
  errors.
- **A simplification may not change material:** `clean_shape` discards any
  `clean()` that moves the volume. `BRepCheck` validity is checked when a body
  is admitted and again at publish time, and an invalid body is never
  measured, meshed or exported.
- **A boolean is checked against its operands, not only by `BRepCheck`.**
  OCCT can return a valid, wrong solid. An annular tube whose end face is
  tangent to an equal-diameter annular bend's skin comes back without the void
  of the compartment sealed inside the joint (7295.2 mm^3 on the moto frame,
  BOOLEAN-COINCIDENT-TUBE: 732801.92 shipped against a derived 718211.506 and
  a member sum of 725460.9). Two straight tubes do not do it; a torus segment
  and one tube do. After every union, cut and intersect of the `boolean`
  feature, the in-chain add/cut (merging extrude, revolve, sweep, loft, hole,
  extrude cut), and the one-shot fuse/cut of a mirror (both scopes) and a
  pattern (`kernel/boolean_guard.py`), the volume must lie in [max, A+sum B],
  [A-sum B, A] or [0, min] within 1e-6 of A+sum B, and each solid must have one
  outer shell, negative void shells and no open shell. The sheet-metal edge
  flange is not guarded yet (BACKLOG Notes). The volumes are GProp's fixed-order ones, which `clean_shape` already
  integrates and a per-body memo carries to the next boolean, so a chain of
  booleans integrates each body once (a solid with voids also integrates its
  shells, for their signs; they do not sum to its volume, because OCCT
  integrates each shape about its own barycenter). That rule reads crossing
  tubes 9e-6 off and a lofted solid 13 % off, so a failed bound is only a
  trigger: it is confirmed on `volume_properties` at the same 1e-6 before
  anything acts on it (1e-6 keeps a 7295 mm^3 loss visible up to ~7e9 mm^3). Over the
  goldens and the boolean, hole, composition and rebuild-cache suites (1455
  checks) the worst excursion of a right result past a bound is 1.4e-13, except
  the lofted fixture's misreads (up to 4.6e-2, all cleared by the confirmation).
  A violating result is re-run once with
  `SetFuzzyValue(100 x Precision::Confusion)` (1e-5 mm) and ships only if it
  passes the same check (the frame then reads 718211.504, the same across a
  restart; its `BRepCheck` is asked at admission, like any body); otherwise the feature is refused (`boolean_failed`). 1 x Confusion
  changes nothing, 10 x splits the two-solid case into seven lumps, and the
  1e-4 mm kernel tolerance moves the frame by 0.5 mm^3. A violating result
  that `BRepCheck` also rejects is left to the admission gate (`invalid_body`),
  so no part that was refused starts building. The retry would repair many of
  those (frame tubes ending 0.5 to 12.6 mm past the bend's centerline build
  within 0.08 mm^3 of the derived volume); that widening is the founder's call.
- **An assembly STEP instances its parts** (solid count equals unique part
  count).
- **Artifacts for a machine are checked against the part**, not against
  themselves. For example, each flat-pattern DXF is checked for isometry,
  handedness and one cut per through hole.
- **Performance budgets:** wall-clock tripwires run in `just test`, and the
  detail is in `just bench`.

## 9a. Materials and mass

A body has a material with a density. Mass is derived in the kernel, in
grams, and is null when there is no material. Materials ride
`EvaluateTreeRequest.materials`, and a change bumps `tree_version`. A roll-up
(multi-body or assembly) is null unless every contributor has a material. The
library is served (`GET /api/v1/materials`), not duplicated in the client.

## 10. Assemblies

An assembly is its own document type in `services/documents`: instances plus
mates, referencing parts by id. It resolves to the part's tip until part
versioning exists (`ref_pinned_version` is already in the schema). **The mate
solver is our own**: rigid bodies (translation and a unit quaternion), with
damped Gauss-Newton or LM seeded from the authored placements, no random
restarts, and a closed-form fast path for trees. It is deterministic and sits
behind an `AssemblySolver` protocol. SolveSpace is GPL; OndselSolver is a
possible future spike. Mates reference geometry through the same face and edge
signatures features use. Geometry evaluates each unique part once and returns
a shared mesh plus a solved transform for each instance.

## 11. Drawings

A drawing is its own document type that references parts and assemblies by
id. Projection is OCCT **exact HLR** (`HLRBRep_Algo`), with a canonical edge
sort for determinism, a per-view budget and a typed `view_projection_failed`.
Polygonal HLR is the lower-fidelity fallback. **Dimensions reference model
edges** through the topological-naming signatures, never projected 2D edges,
so a part edit gives an honest `subshape_unresolved` rather than a wrong
number. Geometry composes SVG, PDF (reportlab, BSD) and DXF (ezdxf, MIT) as
content-addressed artifacts. The neutral `ViewGeometry` DTO drives the
client-side sheet editor.

**Sheet fit (2026-09-30).** A view's box is its drawn extent: a circle is
center ± radius, an arc is its endpoints plus the axis extremes its sweep
crosses (never its full circle or its center). Auto-layout centers only the
views it places, then shifts the arrangement just enough to keep captions
inside the drafting border when geometry plus captions fit. Any view whose
ink (geometry plus caption) still leaves the border is reported as an
`off_sheet` error and stamped on every export, never moved silently. A
hand-placed view's stored position keeps its original meaning, the center of
the old box that bounded arcs as full circles, and every composed view
reports its anchor in that frame, so saved sheets do not move and a drag
(composed anchor plus the move) lands where it was dropped, whether the view
was auto-placed or pinned. The ink box
includes the caption's width as well as its height.

**Durable dimension references (2026-10-10, QA-DRAWING-DIMS-DURABLE).** As in
Fusion 360, a drawing dimension follows its model edge through an edit and is
lost only when that edge is gone. Each projected edge's `source_edge` is now
the pick-side signature (adjacency + history `topo_name`, the overlay's own
construction), so a dimension picked on the sheet stores the part's persistent
naming. Resolution keeps the drawing tiers (exact, collinear / concentric,
axis-translated circle among drawn edges) and, only when all of them find
nothing, falls through to `resolve_edge_durable` with the part's face names,
the resolver assembly joints use. A bracket's 40 mm height edge at x = W
therefore re-anchors when W goes 100 -> 80. A named reference also refuses a
geometric re-anchor onto an edge the body names differently. References
stored before this carry no names and keep the geometric tiers only, until
they are healed. Errors with no edge to sit on (lost references fall back to
the view center) stack one row apart instead of printing over each other.

**Center marks and hole positions (2026-10-14, QA-DRAWING-CENTRE-MARKS).** As
in Fusion 360, SolidWorks and Onshape, every circle a view sees end-on (an HLR
`circle` primitive, which exists only when the axis is parallel to the view
normal) gets an automatic center mark, one per distinct center and sized to
the largest circle there. The mark follows ISO 128-20 / ASME Y14.2: a thin
(0.25 mm) cross of a 3 mm center dash, a 1 mm gap and a long dash carried 3 mm
past the circle, or one continuous thin line per axis when the long dash
would be under 1.5 mm. The dashes are explicit segments, not a dash pattern,
so SVG, PDF and DXF (layer `CENTER`) draw the same mark. There is no per-view
option to turn them off yet, because views carry no display options. A hole
center is a dimension anchor named through its circle edge, so it resolves by
the same four tiers and name guard as every drawing reference and follows the
hole through an edit. Two linear modes join the union: `edge_to_centre`
(square to the edge as the view draws it) and `centre_to_centre`
(`horizontal`, `vertical` or `aligned`; on the sheet, as in Fusion, dragging
above or below the holes gives horizontal and to the side gives vertical).
Both are measured in the view plane, on the projector's own frame. A through
hole's two rims project to one center and the user cannot choose between
them, so the in-plane distance is the only value that does not depend on the
rim. In front, top and right views it is a true model length; iso is flagged
as foreshortened, and section or flat-pattern views refuse with
`dimension_not_placeable`. Auto placement of these dimensions clears the
view's outline, because a center lies inside the part.

## 12. Datum-plane conventions (scripting trap)

| Datum | x_dir | y_dir | normal (extrude direction) |
| ----- | ----- | ----- | -------------------------- |
| `XY`  | +X    | +Y    | +Z                         |
| `XZ`  | +X    | +Z    | **-Y**                     |
| `YZ`  | +Y    | +Z    | +X                         |

`y_dir = z_dir x x_dir` always. An offset datum slides along its parent's own
normal (off `XZ` by +5 lands at y = -5); `flip` negates the normal and keeps
`x_dir`. An on-face datum sits at the face's area centroid with the outward
normal, and `x_dir = deterministic_x_dir(normal)`, which is the world axis
least aligned with the normal. A midplane between parallel sides takes side
A's normal. A plane at an angle has `x_dir` along its line and its origin at
the line's point nearest the world origin (§18). Scripts should read the
resolved plane back rather than guess a sign.

## 13. Sessions and tokens

Access tokens are HS256 JWTs (1 h) carrying `sub` and `sid`. Refresh tokens
are random 256-bit values in an `HttpOnly; Secure; SameSite=Strict` cookie
scoped to `/api/v1/auth`. They rotate on use, and reusing an old one revokes
the whole session. Sessions time out after 24 h idle (sliding) and 7 days
absolute. Without TLS on a host other than localhost, the limit is a hard 1 h.

## 14. Picked references: history names before geometry

**Decision.** A picked face or edge stores a history-based name (`topo_name`)
beside its geometric signature. A face is named by the feature that made it
and from what: an extrude side from its sketch entity id, its caps
`start`/`end`, a fillet or chamfer face from the name of the edge it replaced.
A draft passes a face's name to the face it tilts. Every other face keeps its
name while the op keeps it: the same OCCT shape, else the same exact
supporting surface (`SurfaceKey`). An edge is the sorted pair of its two face
names (`geometry/kernel/naming.py`).

**Why.** Fusion 360, SolidWorks and Onshape carry a pick through a dimension
edit because they name by history. Our geometric tiers cannot: a drafted wall
that moves along X also moves within its own plane, so the molded enclosure
lost Fillet1 and everything after it on a width edit (hard-parts QA
2026-10-01).

**Order and refusal.** Exact signature first, unchanged. Then the name, only
when exactly one current subshape holds it and the geometric tiers find
nothing or include it. If they find other subshapes, they win, exactly as
without a name. Any doubt is no name: two sources on one surface, a split
face, a pair of faces meeting twice, an op without a hook. A ref without a
name resolves as before, so goldens are unchanged. Names carry through the
rebuild-cache fork face for face.

**A strict hit must agree with the name (2026-10-10).** Identical geometry
is not identity. On a bolt-pattern plate, moving the picked hole h2 and adding
h9 where it was, or swapping h1 into h2's spot, put another hole exactly on
the stored signature, and the exact tier landed a joint or a chamfer on it
with no error (BACKLOG JOINT-STRICT-WRONG-HOLE). Fusion 360 follows the hole
the user picked, or fails the reference. So for a ref with a name, a strict hit
that the body names differently is dropped. If no strict hit is left, the
tiers below run with every differently named subshape dropped too (the edge
guard already worked this way; for faces it applies only after such a refusal).
The name then finds the picked subshape or nothing (`subshape_unresolved`). A
hit the body cannot name passes, and a ref without a name resolves as before.
Names are compared face by face, with aliases, as a face resolves. A split
piece's qualifier (`/<digest>`) is ignored unless another subshape holds the
exact stored name: the digest hashes the piece's neighbors, so widening a cut
or adding a hole on a split face changes it while the edge stays put. An
edge that did not move still resolves `exact`.
Edges name only the strict hits (`edge_names`' few-edges path), so an
unedited rebuild still never names the whole body. One change in the shared
resolvers covers features and assembly origins alike
(`test_strict_name_check.py`). Every part and assembly golden is
byte-identical (result-JSON sha256 against 4fe3162).

**Scope.** Step 1 hooks extrude, draft, fillet and chamfer. Revolve, loft,
pattern, mirror, shell offsets, sheet metal and `clean_shape` history are
steps 2-3 (BACKLOG DESIGN-INTENT-REFS). Old selectors are backfilled once,
exact matches only ("Backfill" below).

**Step 2 (impeller, 2026-10-01).** Revolve and loft sides are named like an
extrude's, from the profile edge's sketch entity (a loft's from its first
wire section, `side:<id>:<span>` past two sections; OCCT `Generated`). A
pattern copy is `<pattern>:i<k>:<source face name>` and a mirror image
`<mirror>:m:<source face name>`, in both scopes; copies share one `TShape`
at different locations, so identity is `IsSame` (location included), and a
copy whose face order or surface families differ from its source gets no
names. A free-form face (a loft's B-spline side) has no `SurfaceKey`, so it
keeps its name through a boolean by its `Geom_Surface` object plus its
location matrix, which a re-bounding boolean and `clean` preserve. Two
refinements to step 1's refusals, both following Onshape's practice of
naming a split face's pieces by what bounds them:

- A face SPLIT into pieces (seven blades cut the hub side into seven strips)
  no longer loses its name outright. Each piece is
  `<name>/<digest of its neighbours' names>`, and stays unnamed if any
  neighbor is unnamed; two pieces with one neighborhood are both withdrawn.
  A qualified name is held by one face or none, so the named tier's rule is
  unchanged.
- When faces with different names share a surface (a mirrored boss whose
  sides lie in its original's planes), a re-bounded face takes the name of the
  one claimant whose region contains it: interior sample points all IN that
  claimant and all OUT of every other. A point ON a boundary, or a face
  straddling claimants (a merge), decides nothing and the step-1 rule stands.

The impeller's 14 root edges (hub cylinder meeting a B-spline blade side,
curve kind "other") are pairs of a hub piece and a blade side and resolve by
name after hub 40 -> 44 (golden `revise-hub-d44-blade-root-fillet`). A forged
`topo_name` can still only select an edge that one name pins, exactly what a
direct pick of that edge selects.

**Step 2 follow-up (QA impeller, blades z 2..18).** Two more things broke the
hub edit when the blades pierce the hub side instead of splitting it. First,
at Ø44 the hub cylinder's seam crosses one root curve and cuts it in two, so
that face pair names two edges. A stored name (taken where the pair bounded a
single edge) now also reaches the pieces of ONE boundary run: edges between
the same two faces forming a single chain joined only at vertices where
nothing but a seam meets. Two separate runs (a D-shape's chord ends) are
still no name, and the pick side still names only an edge that alone bounds
its pair. Second, OCCT's fillet fails when a closed face's seam ends on or
beside a filleted edge, a re-pick included; Parasolid has no such seam. On
that failure the fillet retries once on the same solid with each such face
rebuilt on its surface turned about its own axis, so the seam sits in the
widest gap between the picked edges (`geometry/kernel/reseam.py`). The
rebuild must be valid, keep its face count and keep its volume to 1e-9
relative, or the original failure stands. Golden
`revise-hub-d44-qa-blade-root-fillet`.

**Step 3 (sheet-metal bracket, 2026-10-01).** QA's bracket (base 60 -> 70)
failed because nothing on it had a name: the base flange and the folds had no
hook. The hole's face, the +X flange's outer leg, moved 10 mm along its
normal, and the tier for that move also admits the -X flange's INNER leg (same
normal, area and in-plane centroid), so Hole1 was ambiguous. Fusion 360 and
SolidWorks name a sheet-metal face by the feature and the side of the sheet it
is, and so does this:

- The base flange is named like an extrude: sides by sketch entity, skins
  `start` / `end`.
- An edge flange or hem names each face by the edge of its cross-section that
  swept it: `bend_inner`, `inner`, `tip`, `outer`, `bend_outer` (inner and
  outer are the inside and outside of the bend). Each cap is
  `cap:<name of the face the picked edge ends on there>` (the one face at
  that vertex besides the edge's own two), unnamed when that face is unnamed
  or not unique. Not by coordinate order: a first cut named them by the
  lexicographic order of the ends, and an edit that turns the edge past
  square to an axis swapped them, moving a fillet to the other end with
  every feature ok (review of 42b4482). A bend-end relief names its far wall
  and floor `relief:<that end's face>:wall|floor`; its near wall lies in the
  cap's plane and is named as the cap.
- `offset_mm` is measured from the picked edge's `end_a` (its
  lexicographically smaller end). A turn of the edge can carry `end_a` to the
  other end, and a turn of phi and of 180 - phi leave the same signature, so
  no geometric test can tell. The pick therefore stores `end_a_topo_name`
  (loft-wire `EdgeSignature`): the face the edge ends on at `end_a`. A
  re-found edge still on its stored line keeps its order; any other measures
  the offset from the end that touches that face, and without exactly one
  such end (or an older selector without the field) the flange is refused
  (`subshape_ambiguous`), never placed at a guessed end.
- A face that `UnifySameDomain` MERGES (a flange cap flush with the base's
  side face) is both faces. The merge is read from the upgrader's own
  history (`kernel/clean_history.py`, build123d's boolean-and-clean repeated
  verbatim to keep the history; never its process-global `SkipClean`), and
  the merged face keeps the old body's name and also answers to the others
  (its aliases). Two old names, or two new ones, give no name. An alias
  answers for one face: one held twice is withdrawn, and a split piece keeps
  none. Edge names use the primary name only.
- A shell's inner walls are `offset:<outer face's name>`, paired with their
  source by checking the offset (a plane one wall behind with the opposite
  normal, or a coaxial cylinder one wall in or out). The shell's result is
  tightened, cleaned and re-ordered, so OCCT's history no longer applies.

The bracket's edge-flange edge, hem edge and hole face resolve by name after
60 -> 70, byte-identical to a re-pick at 70 (golden
`revise-base-70-hole-on-flange`). A forged name still only breaks a tie
among faces the geometric tiers admit.

**Fillet guard (review of 8dedc83).** OCCT fillets in place, and a failed
attempt can leave the input's vertices at tens of mm of tolerance (74 mm
measured on a cone hub), which every later boolean then reads as geometry.
So every fillet attempt now runs on a topology copy and the caller's body is
never touched; the re-seam retry works from the untouched input. A result is
accepted only if it has no free edge (`BRepCheck` passes an open shell), is
no looser than max(input, r/100, 1e-2 mm) (correct blends on lofted faces
reach 5e-3; the damage was 74 mm), and keeps every input face beyond 3r of
the rounded edges: the same OCCT face, or, for a face the fillet re-bounded,
samples spread over it lying inside a result face on the same surface with
the same orientation (`geometry/kernel/fillet_guard.py`). Everything is
linear in the body, with no ray casting (a first version classified points
against the solid and took 127 s on a 906-face plate); the guard costs ~6 %
of the fillet there. The check rejects OCCT's valid-but-wrong plain result
on a two-blade hub (24 746 mm^3 for 32 212: the top cap dropped), and the
retry then gives the right body. A refusal names what it found.

**Blend isolation (FILLET-TORUS-SEGFAULT).** OCCT 7.9.3's `ChFi3d` blend
can segfault rather than raise: R1 on the eight root edges where a 4x2x30 box
meets `make_torus(20, 6)`, with the box's x=26 face tangent to the torus's
outer equator, kills the process in `BRepFilletAPI_MakeFillet`. Nothing
predicts it: the input is `BRepCheck`-valid, a 5 mm box fillets, and two of
the edges alone fail cleanly. So a blend that leaves OCCT's analytic cases
(an edge that is not a line, circle or ellipse, or a face beside it that is
not a plane, cylinder, cone or sphere) runs isolated; the analytic blends,
nearly every machined-part fillet, stay in-process and unchanged. The test is
a function of the input, so a tree always takes the same path. Chamfer shares
the builder and the routing. Isolation is one warm server per service process
(`geometry/kernel/_fillet_worker.py`, started on first use) that forks a fresh
child per blend. The server is single-threaded, so the fork is safe, which
forking the threaded service is not. The child runs under `RLIMIT_CPU` 60 s
and a 180 s wall backstop. A crash is a typed `FilletError` and an overrun a
`FilletTimeoutError`; the service and the server carry on. Each call hands
the server its own data and status sockets, and the caller enforces the wall
clock by killing the child's pid, so blends run concurrently and no lock is
held while one runs. Children die with the server (`PR_SET_PDEATHSIG`), the
server kills and reaps them when its control socket closes, and compose runs
geometry under an init (`init: true`) because uvicorn as PID 1 reaps nothing. Shapes cross as
binary BRep, body, edges, result and generated faces in one compound, so the
result's untouched faces are the returned copy's and names re-anchor as on
any working copy. The result is the in-process result (exact volume, topology
and face areas). Only the BRep text differs: pcurve table order, and `-0`
where reading rebuilds an axis's Y direction. Measured on a loaded 4-core
sandbox: the server's first start is 5-9 s (`import build123d`, 450 MB) and
each blend after that costs about 40-50 ms (mostly forking 450 MB), next to a
70-500 ms blend. A server importing OCP only would fork in
17 ms, but it would need a second copy of the blend code.

A chamfer is in place too: a failed R1 chamfer of the cone-hub blade root
left an input vertex at 71.6 mm, and a successful one loosened it. So a
chamfer now runs on a copy under the fillet guard, like the fillet.

**Tangent chains (FILLET-TANGENT-CHAIN, 2026-10-02).** OCCT never blends a
lone edge: `ChFi3d` opens a contour per pick and carries it along every
G1-continuous edge, and there is no switch to stop it. Fusion 360 (Tangent
Chain on by default), SolidWorks (Tangent propagation) and Onshape (Tangent
propagation) round the chain from one pick too, so that is the semantics, and
Loft offers no "this edge only". The guard measured reach from the clicked
edges, so one rim edge of the enclosure's 8-edge loop was refused while OCCT
had built exactly the 8-pick body. Now the picks are expanded first, from
OCCT's own contours (`BRepFilletAPI_MakeFillet::Add` / `MakeChamfer::Add`
build the contour without blending, ~3 ms on the enclosure; the input's BRep
is byte-identical after), so the tangency tolerance is OCCT's and the
expansion can never reach an edge the blend would not. The contour walk runs
in-process (it builds nothing; the pinched-corner body whose blend segfaults
walks clean). The chain, picks first so they open the same contours, is what
is sent to the blend server and guarded, line, arc or B-spline alike, and its
edges feed the history. One rim edge equals all 8 and plain OCCT's one-pick body (equal
volume, area and topology, empty boolean difference; golden
`fillet-tangent-chain-one-pick-rounded-box-40x25x10-r5-r1` against a closed
form). A contour stops where convex turns to concave; if the chain runs on
tangentially into an edge of the other kind (the impeller's blade-top blend
edge meeting the hub arc), `ChFi3d` fails in plain OCCT too. That is still
refused, and the message now names the turn instead of the radius.

**Ops that write to their input (DRAFT-IN-PLACE audit, 2026-10-02).** Each
kernel op that hands a body to an OCCT builder was run on the blade-hub
bodies and a box, to success and to failure, comparing the input's text BRep
before and after. Draft (310 runs) and a sealed shell rewrite only the
`Checked` flag of one or two input `TShape`s on success; no failure touched
an input, and geometry, tolerances, pcurves and locations never moved. That
is cosmetic, and a later cut on the input matched a cut on a fresh build, but
the input is the caller's and the rebuild cache's body, so draft and shell
now run on a working copy like the fillet (`geometry/kernel/working_faces.py`).
Names and the face-provenance memo re-anchor on the copy through `worked_on`;
without the memo half, every op that works on a copy (the fillet and chamfer
since 1af46bb too) re-fingerprinted the whole body at the next face pick.
A draft result must also be no looser than max(input, 1e-2 mm). OCCT does
return invalid drafts (a blade-root cap drafted with the pull along Y), which
the 2026-07-13 sweep had not seen; the evaluator's validity gate refuses them
as `invalid_body`. The booleans behind pattern, mirror and a failed severing
subtract ADD pcurves and locations to their input's edges
(CM-6b) without moving geometry or tolerance; those stay as they are, since
the rebuild ladder forks for exactly this and a copy per boolean would
re-anchor every boolean's names. Hole, extrude add/cut, `clean`, edge flange,
fillet and chamfer left their inputs byte-identical.

**Draft isolation (DRAFT-SEGFAULT).** `BRepOffsetAPI_DraftAngle::Build`
segfaults on a 30 deg draft of a hub's cylinder or cone face beside a lofted
blade with the hub seam at 180 deg (at 0 deg it raises). A first fix routed
drafts by the blend's analytic rule (lines, circles and ellipses between
quadrics stay in-process; 1758 such runs in a sweep never crashed), but review
found a box wall with only line edges and plane neighbors that still crashed
in-process at -3 and -20 deg: a twisted lofted wedge touches it at one vertex.
No rule on the input is trusted now: EVERY draft runs in a child of the blend
server, and a crash is a typed `DraftError`. That costs ~30 ms a draft with
the server warm (26 ms in-process vs 55-59 ms isolated on the hub, load 5),
and the isolated result has the in-process volume, topology, vertices and
face areas exactly.

**Every blend is isolated (BLEND-ROUTE-VERTEX-NEIGHBOUR).** The blend rule had
the same gap: a 40x30x20 box with a triangular boss whose corner sits on the
box's corner vertex is all planes, yet an R1 fillet or 1 mm chamfer of the
box edge ending there segfaults in `ChFi3d` (72 of 3480 probes, all at such a
six-edge vertex). Topology causes it, not surface type, so the analytic
shortcut is gone: every fillet, chamfer and draft runs in the blend server,
one call per feature (two when the fillet's re-seam retry runs). Cost, warm
server, load 4-5: a 4-edge box fillet 16-27 ms in-process vs 47-58 ms
isolated; the 246- and 906-face lids show no difference above noise (0.26 s
and 1.3-1.6 s either way). All 91 tree and shape goldens give the same
metadata (mass properties, topology, mesh counts, GLB size) and, but for one,
byte-identical GLBs: the draft frustum's GLB has four float32 zeros that
became -0.0 (the BRep read rebuilds a plane's axes), the same number. The
server starts at boot by default (`BLEND_SERVER_PREWARM`): lazily, the first
fillet took 6.3 s; prewarmed (ready 4.9 s after boot), 69 ms.

**Projected sketch entities follow their edges (SKETCH-PROJECT-EDGES step 2).**
Fusion 360's Project and SolidWorks' Convert Entities. A projected line, arc
or circle re-finds its edge on the body at the sketch's tree position (the
active body, as `on_face` and fillet use) through the same picked-edge
matcher, once per sketch (`resolve_edges_each`, non-raising), and is
re-projected along the plane normal BEFORE the solve, so what is constrained
to it follows. A line (its two ends), and a circle or arc whose axis is
parallel to the normal (CCW kept by swapping the ends when the axis is
antiparallel), project exactly. Rules:

- _Any other curve is a FITTED spline (SKETCH-PROJECT-SPLINE)._ A drafted
  corner round meets a flat rim in an ellipse; a tilted circle and a B-spline
  are no arc either. They project to a `SketchSpline` with `tangents`: points
  on the exact projected curve plus its end directions, added until the C2
  cubic through them (chord-length knots, clamped ends) lies within 1e-7 mm,
  OCCT's own confusion, so a lip drawn on the rim meets it without a sliver.
  At 480 points 1e-5 mm is accepted; past that the edge is refused. An ellipse
  entity was the alternative: exact, but its OFFSET is no ellipse, so the
  fitted spline was needed anyway. Offsets of one are fitted the same way to
  the true offset, and join neighbors only where tangent. Point counts change
  on a rebuild, so constraints name its `start` and `end`. `tangents` is
  absent on drawn splines, which keep OCCT's free-ended interpolant.
- _Sick, as in Fusion._ An edge that does not resolve, resolves to several,
  has no body, projects to nothing (`degenerate`) or to another kind
  (`kind_changed`) leaves the entity at its stored coordinates, which are its
  last good projection, and the sketch stays `ok`; `SolvedSketchData.
projections` says why. Failing the sketch would take every feature after it
  down for an edge the user may not need.
- _A geometric re-find keeps the edge (EDGE-REF-CONCENTRIC, every consumer)._
  The durable circle tier was invariant under a radius change, so with a
  shell deleted the rim's inner R3 arc re-found the outer R5 arc concentric
  with it, and a fillet, chamfer or projection moved there with no error.
  Fusion 360 fails a reference whose edge is gone. Two rules in
  `_match_edge_records`, shared by fillet, chamfer, edge flange, hem and
  projections: (1) tiers 2 and 3 accept a circle only of the SAME radius
  (edge point tolerance), names or not, so an imported or legacy unnamed ref
  is held too; (2) a durable or adjacent match of a named ref whose edge the
  body names differently is dropped, so the named tier (or a typed
  `subshape_unresolved`) decides. A named edge an edit resizes (shell 2 -> 1
  mm: inner R3 -> R4 rim) follows through the named tier. Cost: an UNNAMED
  circle no longer follows a resize; a Hole's rim now follows by name
  (HOLE-NAMES, below), and an unnamed or imported one fails typed.
  For circles, tier 2 now differs from tier 1 only past the strict
  tolerances. Drawings dimension anchors keep their own radius-blind copy on
  purpose: a diameter dimension should re-measure a resized hole.
- _A line's ends keep their slot._ Signature ends are canonical
  (lexicographic) and an edit can swap them, but a constraint names `start` or
  `end`. An edge still on its stored line keeps its order; otherwise the end
  touching the stored `end_a_topo_name` face is the stored `end_a`
  (the partial-flange rule of 58f1fa3), and without one the assignment with the
  least summed distance to the stored ends wins.
  Goldens `revise-width-lip-projected-rim-130x80x35` and the inset variant
  (`point_line_distance` off the projected rim) agree with closed forms to
  2e-10 mm^3.

**Projected edges in a profile (QA-PROJECTED-PROFILE, 2026-10-10).** A
projected curve bounds a profile only where it helps close a region, as in
Fusion 360, which shows a projected edge that closes nothing as reference ink.
QA's two circles beside three projected face edges failed the cut
`profile_not_closed` (the kernel chained the open U into the profile) while
the web ghost, which drops chains that never close, showed two holes. One 2D
selection, `geometry.kernel.profile_edges.profile_entities`, now feeds every
profile wire builder and the revolve side test, and the rebuild reports its
ids on `SolvedSketchData.profile_entities`, which the ghost stitches from, so
the preview and the commit read the same curves. The rule: sketch curves
always count (an open sketch chain is still the user's `profile_not_closed`);
projected curves with a free end are pruned until none is left; then a
connected group that still holds a projected curve keeps its projected curves
only if every junction in it joins exactly two ends. So a dangling chain or a
spur disappears, a projected diagonal across a closed sketch loop is left out
(the loop keeps its region: v1 does not split regions at intersections), and
a loop closed partly or wholly by projected curves is kept (Fusion's
project-a-face profile). Junctions use the wire tolerance (1e-4 mm), entity
order and first-come junctions make it deterministic, and a sketch with no
projected curve selects exactly what it did, so every existing golden is
byte-identical. _Rejected:_ excluding projected curves outright (breaks a
region closed by a projected edge) and a full planar arrangement (Fusion's
region split at every crossing; needs profile picking first). The sketcher's
live open-end marks (`openEnds.ts`, no kernel round trip) never flag a
projected curve's end but still let it meet a sketch end. Golden
`extrude-cut-projected-edges-2holes-40x25x10`.

**Project a face, offset a chain (SKETCH-OFFSET-CHAIN, 2026-12-17).** The
December benchmark's enclosure lip needed a hand-drawn sketch (top-15 item 4,
enclosure note 3); SolidWorks does it with Convert Entities + Offset
Entities, Fusion 360 with Project + Offset. Decisions:

- _A face projects as its edges._ Clicking a face in Project projects the
  edges of its loops, outer and inner (a prompt toggle keeps the outer loop
  only); a double-clicked edge projects its loop. Each edge is the existing
  per-edge projection (one `SketchProjection` per entity, the picked-edge
  matcher, sick when lost and never moved), which is what SolidWorks'
  Convert Entities does with a face: one On Edge relation per converted
  edge. No face reference is stored, so a loop that later GAINS an edge (a
  new fillet on the rim) does not grow the sketch; the lost edges go sick.
  The pick is one undoable edit. Onto an offset plane the projection is the
  same normal projection as before.
- _An offset is a constraint: `OffsetConstraint` (kind `offset`)._ It is a
  `LinearDimensionConstraint` (driving, named, expression-capable; a driven
  offset is refused) holding the ordered `source` chain, one copy per source
  curve in `entities`, and `flip`. Like SolidWorks' offset relation plus its
  dimension, it lives in the sketch and survives rebuilds. The copies are
  held FIXED by planegcs (0 DOF, like projected entities); the solver never
  sees the relation. `solve_with_offsets` places the copies from the chain,
  solves, places them again from the solved chain, and re-solves while they
  move (at most 4 solves; a chain of fixed curves, the projected rim,
  settles in one). Rejected: offset as planegcs constraints (parallel plus
  distance per line, concentric plus a radius DIFFERENCE per arc, which
  planegcs has no constraint for, and the join topology would have to be
  encoded and could change with the distance).
- _Sides and joins follow SolidWorks and Fusion._ A closed chain offsets
  outward by default, an open one to the left of its direction (the clicked
  curve's own direction); Flip takes the other side. Tangent joins meet as
  computed; a sharp corner is extended or trimmed to where the two offset
  supports (an infinite line, a full circle) cross, the crossing nearest the
  two loose ends, so a rectangle stays a rectangle; an arc stays concentric.
  We do not insert arcs at convex corners: SolidWorks, Fusion, Onshape and
  AutoCAD all keep the sharp corner. One copy per source curve keeps the
  association 1:1.
- _Sick, never moved._ A collapsed arc or segment (radius or length to zero,
  or reversed), two offsets that no longer meet, a chain no longer joined
  end to end, or a copy of a different kind leaves every copy at its stored
  coordinates, the sketch `ok`, and `SolvedSketch.offsets` (absent when the
  sketch has no offset, so every existing payload is byte-identical) says
  why. A deleted source or copy drops the constraint (the web's reconcile),
  leaving free curves.
- _One computation._ `POST /sketch/offset-chain` (the Offset tool's live
  preview and its commit) and every solve call the same
  `geometry.sketch.offset_chain.offset_curves`. The chain a click selects is
  every curve of the clicked one's construction flag joined end to end
  (1e-4 mm, the profile wire tolerance), stopping where three or more ends
  meet. "Make the chain construction" on commit is SolidWorks' "Construction
  geometry: Base geometry".
  Golden `revise-width-lip-offset-projected-rim-130x80x35`: the rim's 16 edges
  projected, the outer 8 as construction and offset 1 mm inward, extruded
  1.5 mm, then only the base width retyped 120 -> 130; the closed form agrees
  to 2e-10 mm^3 and an independent build123d `offset_2d` build to the same.

**Hole names (HOLE-NAMES, 2026-10-08).** EDGE-REF-CONCENTRIC left a
resized hole's chamfered rim with no tier that could follow it: the geometric
tiers keep a circle's radius and Hole faces had no name. Fusion 360 keeps a
chamfer on "Hole1's wall against the top face" through a diameter edit, so
the Hole now names each face it cuts by its ROLE in the hole,
`<hole id>:hole:<instance>:<role>`: the bore's `wall` and blind `floor`, the
counterbore's `cbore_wall` and `cbore_floor`, the countersink's `csink_cone`.
A role depends on the hole type, never on a size. The kernel labels the
faces of the very tool it cut (`label_hole_tool`: the cylinder or cone is
the lateral role, the planar cap deepest along the drill is the floor; caps
outside the body and the cone's bore-sized end are left unlabeled so they
claim no surface), and the faces of the result take the names by the usual
surface rule. Faces the hole only re-bounds (the placement face) keep their
names. The instance is the placement point's index; a Hole has one point
today, so it is `0`. The recorded pattern/mirror tools are labeled the same
way, so a `features`-scope copy is `<pattern>:i<k>:<hole face name>`.
Results: a rim chamfer through dia 10 -> 12, a counterbore's bore-top edge
chamfer through a bore resize, and a countersink rim fillet through a mouth
resize each resolve by name and are byte-identical to a fresh pick
(`tests/test_hole_names_revision.py`, golden
`revise-hole-dia-10-to-12-rim-chamfer-40x25x10`). The radius guard is
unchanged: the counterbore's outer floor edge is another role and so another
name, a counterbore retyped to a pocket has no `cbore_floor` and refuses, and
every unnamed control refuses. Names are metadata: all goldens' GLB and
metadata are byte-identical.

**Copies (DUPLICATE-NESTED-UUIDS, 2026-12-25).** A name is made of feature
ids, and a copy has new ones. The ids that can be read, at any depth, are
rewritten (`loft_wire.topo_names.rename_topo_name`, the one implementation).
The digests cannot be: only the kernel knows what they stand for, and dropping
them lost every pick on a split face at the next edit, or at once when the part
had been edited since the pick. So a copy stores the id each feature had when
its faces were first named (`parts.naming_ids`, migration 0038), sends it with
each feature (`naming_id`), and geometry makes the digests from those ids. The
copy's names are then the original's with the readable ids replaced, for a copy
of a copy too. The alternative, a rebuild of the source on every copy to spell
the digests out, costs one rebuild per stored version in a `.loft` and fails
when geometry is down. A part that is not a copy sends nothing new.

**Backfill (DESIGN-INTENT-BACKFILL, 2026-10-08).** Picks stored before names
existed (parts saved before 2026-10-01, Hole rims picked before HOLE-NAMES,
old `.loft` imports) still lost the QA edits. Fusion 360 and SolidWorks have
no such pass because their references were always history-based; the closest
practice is "rebuild, then repair references while the model still matches",
and that is the rule here. Each unnamed pick gets the fields a pick made
TODAY would store, computed by the pick side's own code (`face_names[i]`,
`edge_names(runs=False)`, `EdgeEnds.at`), on a rebuild of the whole
tree at the part's CURRENT sizes (`POST /api/v1/ref-names`,
`geometry/features/ref_backfill.py`), and only when:

- the strict tier alone matches exactly one subshape. A pick that resolves
  only through the durable, adjacent or named tiers was made on another
  version of the part; which subshape it meant is a guess, and a stored name
  would turn that guess into the answer every later edit trusts. So it is
  reported (`not_exact:<tier>`, `unresolved`, `ambiguous`) and left unnamed;
- the round trip holds: the name alone pins the same subshape (`IsSame`,
  aliases included), and the production resolver given the named signature
  answers `exact` on it. Otherwise `name_not_unique`.

Adjacent-face and `end_a` names ride along only where they too are unique.
Every evaluation looks at a feature's unnamed picks just before it builds the
feature (`features/ref_naming.py`), so it sees exactly the body and names that
feature's resolvers see, and hands them its enumeration, so an open costs no
more. The outcomes travel with the cached prefixes, up to the first failed
feature, so the report after an open builds nothing (2026-12: it used to build
the part again from feature 0). Because a named pick is always an exact one, the
named part is the same part: the report also files what is cached under the named
tree's keys, up to the first failure or named projected sketch (its result
repeats the pick), so the next edit resumes instead of
starting over (`tests/test_ref_backfill.py` holds every golden with a pick to the
bytes of a rebuild from nothing). Documents writes under
the part-row lock, only into null fields, only while the report's
`tree_version` and each pick's signature digest still match, amends the head
history snapshot instead of adding an undo step, and journals the write.
It does NOT bump `tree_version`: the write lands in the background while the
engineer edits, and a bump refused their next save as stale (e2e lane on
67c5dc4). Names cannot change the body at the sizes they were computed at and
every geometry cache keys on params, so no reader needs the bump; the one
risk, an editor saving params it read before the write, is closed by the
feature PATCH copying the names THE BACKFILL WROTE (read from its journal,
never from the stored row) back onto any pick whose signature is unchanged
(`carry_ref_names`). Any other name stays the client's to keep or drop.
At unchanged sizes the exact tier answers before the name is read, so the
named part rebuilds byte for byte (bracket, enclosure, impeller and lip in
`tests/test_ref_backfill.py`); after the backfill the four hard-parts edits
rebuild to the freshly picked part's bytes, and without it they still fail.
Mates and drawing anchors have no named tier and are not backfilled.

## 15. Rebuild cost: one whole-body boolean per question

**Measured (2026-10-07, `housing_tree`, the 360 x 240 tray of
`tests/_big_part_builders.py`, load 4-7 on 4 cores).** At 200 features (442
faces) a cold rebuild spent its time on: OCCT's cut and fuse booleans (~28 %),
`clean_shape` (~17 %: `UnifySameDomain` again on a result build123d's boolean
already unified, plus the CM-6 guard's two volumes and a deep copy), the
"does the tool reach the body?" probe (14 %), face-reference resolution
(`planar_faces`, ~12 %, a full signature and a `Plane` for every planar face),
admission `BRepCheck` of the changed faces (~10 %, mostly the top face that
borders every pocket), and a Hole's second identical common (6 %). The probe is
a boolean COMMON: on that body it costs as much as the cut it guards (~90 ms).

**Decision.** Ask each question once, and prove "reaches" cheaply when it can.

- A Hole computes `body ∩ tool` once: it answers "reaches" (a solid in the
  common) and measures the pocket (`kernel/hole.py` `_cut_drill`), and hands
  the answer to `combine_body(..., reaches=True)`.
- `removal_reaches_body` first tries an interior-point certificate: the
  tool's center of mass, classified strictly IN the tool and strictly IN the
  body by `BRepClass3d_SolidClassifier` (tolerance `Precision::Confusion`).
  A point interior to both means the interiors meet, so the common holds a
  solid: a sufficient condition, not a metric threshold. A centroid that is
  OUT or ON proves nothing, and the boolean decides exactly as before. Single
  solids only. OCCT's own boolean classifies faces with the same classifier,
  so the two cannot disagree on a valid body; a seeded 120-tool sweep around a
  pocketed tray pins that they do not (`test_removal_probe_cost.py`).

Result: the tray's rebuild runs 4 commons for 29 features instead of 15, and
none for an extrude cut, pattern or mirror whose tool centroid is in material.
Every golden's GLB and metadata are byte-identical.

**Not changed, and why.** The cut itself, `UnifySameDomain` and BRepCheck are
OCCT's. The double clean (build123d cleans inside every boolean, then
`clean_shape` cleans again under the CM-6 guard) and the eager per-face `Plane`
in `planar_faces` are ours and are the next costs to take; both are in BACKLOG.

### 15a. PERF-REBUILD-200: what our own costs bought (2026-10-09)

**Measured.** `housing_tree(N)` cold, one fresh interpreter per sample, 0909d2b
and the change interleaved on the same host (load ~2 from other jobs; at load
0.1 the old code read 6.64 s and 24.85 s), median of 3:

| N   | before  | after   |
| --- | ------- | ------- |
| 100 | 6.98 s  | 6.26 s  |
| 200 | 29.37 s | 25.28 s |

**Taken.** The GLB and the whole result JSON are byte-identical for 79 goldens,
22 sheet-metal goldens, 3 assembly goldens, `housing_tree` 29/100/200 and
`heat_sink_tree` 32/128.

- Face resolve (`kernel/faces.py`), 12 % of the rebuild down to 5 %. A face is
  integrated once, not twice (`center(MASS)` and `area` ran the same
  `SurfaceProperties`), its `Plane` is built when read, and tiers 1-3 (normal,
  centroid, area) run before any outer boundary is built: a record is completed
  only where tier 4 reads it or it is returned. Building only the strict tier's
  matches would have bought nothing on this part: its holes resolve on the
  coplanar tier once the first pocket has changed the top face's area.
- A Hole records the volume its guarded cut measured, so the next boolean on
  the body (the next hole) and its own counterbore/countersink cut do not
  integrate the whole body again.
- The Hole's second common was already gone (above).

**Not taken: the double face-merge.** Measured, not assumed:

- The second `UnifySameDomain` is not idempotent on our bodies. Dropping it
  leaves `frame-moto-cradle-tube-od25.4-t1.6` with the same counts and the same
  JSON but a different GLB (385 of 4873 vertices move, by up to 0.025 mm, and
  the triangulation changes). On the coincident-tube frames it rewrites the
  solid (different BRep bytes, same counts). That breaks the byte-identical
  rule.
- Guarding the first merge instead (raw boolean, one guarded merge) is worse.
  On curved bodies the first merge moves the GProp volume by up to 3e-5
  relative (the quadrature over re-partitioned faces, not material), so the
  1e-9 guard would refuse it and ship unmerged faces.
- The guard cannot skip its "before" volume when the merge "did nothing". The
  CM-6 weld hands back a shape `IsSame` as its input, with its volume changed.
- A finding for the founder: without the second merge, the chain in
  `test_cm6_a_body_occt_rejects_is_an_error_not_an_artifact` (the CM-6 mirror,
  then a pocket 30 mm away) builds the analytic body (30193.6284 mm^3, off by
  4e-12, valid) instead of `invalid_body`. The in-place weld that test blames on
  the boolean is the second merge rewriting TShapes the bodies share.

**Where 200 features go now** (py-spy, 100 Hz). The OCCT boolean is 27 %, the
merge inside it 8 %, the second, guarded merge 8 %, the guard's volumes ~10 %
and its spare copy 3 %, the admission `BRepCheck` of changed faces 11 %, the
Hole's pocket common 6 %, the rebuild ladder's forks 4 %, face resolve 5 %,
edge resolve 3.5 % and tessellation 3 %. Every one of these scales with the
body (442 faces), and `BRepCheck` and the merges also scale with the wire count
of the top face every pocket borders. A feature costs 63 ms at N=100 and
126 ms at N=200.

**Plan for the rest** (largest gain first; none fits the byte-identical rule):

1. One merge per boolean (~15 % with its copy and two integrations). Drop the
   second merge on the plain paths and keep the guarded one for the fuzzy
   repair. Needs the founder to accept a new `mesh_glb_id` for the moto frame
   (same counts and properties, no tolerance touched) and the CM-6
   later-pocket chain turning from `invalid_body` into the right body.
2. Admission `BRepCheck` by changed wire, not changed face (~8 %). Drive
   `BRepCheck_Face`/`_Wire`/`_Edge` directly and reuse the verdict of every
   wire and edge whose TShape is unchanged. Prove it equal to
   `BRepCheck_Analyzer` over the suite before it replaces it.
3. Volumes per face, cached by TShape (~6 %): GProp about a fixed reference
   point, summed over faces. That changes the guard's floats, not the geometry.
4. Local features: `BRepFeat_MakeCylindricalHole` for holes and
   `BRepFeat_MakePrism` for pockets, which cost the faces they touch rather than
   the whole body. This is the structural fix that gets N=200 under 10 s, and it
   changes face splits, so it ships with new goldens.
5. Smaller, ours, safe: pattern and mirror do not record their result's volume
   yet (`guarded_variadic`, ~0.5 %).

**Pass 2 (2026-10-09).** Step 5 was taken, step 3 was not, and step 2 is still
open. Its source is not vendored, and we will not write a wire-level
`BRepCheck` from memory. Whether fetching OCCT 7.9.3's `BRepCheck_*.cxx` is
allowed is the founder's decision.

- Step 5, taken. `guarded_variadic` takes a `ChainVolume`. The feature seeds
  it with the active body's memoised volume and every guarded boolean in a
  mirror or pattern (both scopes, every group) reads its target's volume from
  it. Each one writes back the volume its guard measured on the result, and
  the feature records that volume when it installs the body. A path with no
  boolean (count 1) keeps the seed, which still describes the body it returns.
  `tests/test_body_volume_memo.py` wraps the three body funnels and checks the
  memo against a fresh integration after every install. It covers all 20
  mirror and pattern goldens and `housing_tree(29)`, and requires each of them
  to record a volume. GLB and metadata are byte-identical to 01e49e2 for 100
  goldens (`goldens/`, and the sheet-metal goldens that are tree requests),
  `housing_tree` 29/100/200 and `heat_sink_tree` 32/128.
- Step 3, refused: a volume cached by face TShape is not sound here. OCCT
  rewrites shared TShapes in place, which is the CM-6 finding. On the CM-6
  later-pocket chain, three faces keep their TShape and Location while their
  `SurfaceProperties` area goes from +201.06 to -201.06 mm^2. A cache keyed on
  the face would hand the guard the volume from before the rewrite, which is
  exactly the weld the guard exists to see. Adding the edges to the key
  (2028 face-edge uses at N=200) costs 6.4 ms of Python per walk against
  11.4 ms for the whole `VolumeProperties`. A pcurve swapped inside an
  unchanged edge would still slip past that key. Integrating about a fixed
  point would also move the floats of the 1e-9 clean guard, whose decisions
  set the goldens' bytes.
- Measured: `housing_tree(N)` cold, one fresh interpreter per sample,
  interleaved against 01e49e2 on the same host (load 1.3 to 3, from another
  agent's pytest), median of 3:

| N   | 01e49e2 | pass 2  |
| --- | ------- | ------- |
| 100 | 9.23 s  | 9.34 s  |
| 200 | 26.16 s | 25.98 s |

On the tray, patterns and mirrors are 2 of the 21 features in each
eight-site cycle, so step 5 sits inside the noise, as its ~0.5 % estimate
said it would. The target of 22 s at N=200 is not met. What is left is step 1 (founder), step 2 (founder: the source) and
step 4 (new goldens).

**Pass 2, step 2 (2026-10-15): admission `BRepCheck` by changed wire.** Built,
measured and NOT merged. A gate (`kernel/wire_check.py`, never on the branch)
gave the same verdict as `BRepCheck_Analyzer` and reused the verdict of wire
data it had already seen pass. It saved 0.6-0.7 s of ~27.4 s at N=200, about
the run-to-run spread, and the review judged that too little to justify
re-proving, on every OCCT upgrade, exactly what each OCCT check reads (one
gap: `BRepTools_WireExplorer` on BSpline, Bezier and cone faces derives a UV
tolerance from all of the face's wires). The record below stands so nobody
repeats it.

- **Source, by founder decision of 2026-10-15.** OCCT 7.9.3's `BRepCheck`
  source was read as reference only. It was fetched with
  `git clone --depth 1 --branch V7_9_3 https://github.com/Open-Cascade-SAS/OCCT.git`
  (tag `V7_9_3`, commit a016080bf673), sparse to `src/BRepCheck`, into a
  scratch directory outside the repo. It is not vendored, copied or committed.
  OCCT stays LGPL-2.1 with its exception and is linked dynamically through OCP.
  No check was rewritten in Python. The gate calls OCCT's own
  `BRepCheck_Face`, `_Wire`, `_Edge` and `_Vertex` in the analyzer's order.
- **What the analyzer decides.** On a compound of faces, `IsValid()` holds
  when every face's surface exists and every wire, edge and vertex of the face
  is clean. For each wire that means its own status and `InContext(face)`. For
  each edge it means its own status, `CheckPolygonOnTriangulation` and
  `InContext(face)`. For each vertex it means `InContext(edge)` and
  `InContext(face)`. Last, `BRepCheck_Face::OrientationOfWires` must be clean
  over all of the face's wires. (When a wire or edge fails, the analyzer marks
  the face unorientable instead of asking, but the face is invalid then
  anyway.) Every check is a pure function of the shapes, so the compound's
  verdict is the conjunction of the per-face verdicts. A wire's checks read
  only its own subtree and the face's surface, locations, orientation and
  tolerance. The one exception is `BRepCheck_Wire::Closed2d`, which reads
  every seam edge of the face. So a face with a seam edge, or with a child that
  is not a wire, still goes to the analyzer whole. An OCCT exception inside a
  check fails it, as the analyzer records it.
- **The reuse key, and why §15a's lesson does not bite.** The plan said "reuse
  the verdict of every wire whose TShape is unchanged". That is the cache §15a
  refused for volumes, and for the same reason: OCCT rewrites TShapes in place.
  The key is therefore the data, not the shape. It is the SHA-256 of the
  `BinTools` bytes of a face built by `EmptyCopied` from the face plus that
  one wire. Those bytes carry the face's surface, locations, orientation and
  tolerance, and every curve, pcurve, range, flag, tolerance, vertex point,
  point representation and polygon on triangulation, by value. `BinTools`
  indexes geometry by handle, so "this pcurve lies on the face's own surface
  object", which `BRepCheck_Edge::InContext` tests by pointer, is in the bytes
  too. A wire rewritten in place keeps its TShape but changes its bytes, so it
  misses and is checked again. `tests/test_admission_wire_check.py` edits
  each input the per-wire checks read, in place, under unchanged TShapes:
  vertex point, tolerance and point on curve; edge tolerance, the three flags
  and the range; a line's coefficients; the face's tolerance and surface
  object; the wire's edges; a mesh; a triangulation node; and the face
  location. Every edit changes the key. A wire that passed and was then broken
  in place gets the analyzer's verdict, not the memo's. Only passing verdicts
  are kept. The memo lives on `EvaluationState`, is shared by forks (a key
  names data, so that is safe) and starts again past 65536 keys.
- **Proven equal over the suite.** The always-on test compares the gate with
  the analyzer at every admission of the 115 golden trees (part, sheet-metal
  and assembly goldens) and `housing_tree(29)`. It also covers the two trees
  that end in `invalid_body`: the coincident tubes at y = 110.5, refused at
  admission, and the CM-6 later pocket, which OCCT invalidates in place and the
  publish-time re-check refuses. `LOFT_ADMISSION_CROSSCHECK=1` does the same
  for every test in the geometry suite. The whole-suite run made 10823
  admissions, 1 of them refused, reused 7005 wire verdicts and had 0
  mismatches.
- **Bytes.** The GLB and the whole result JSON are byte-identical to d2f5777
  for 88 goldens, 20 sheet-metal goldens, 7 assembly goldens, `housing_tree`
  29/100/200 and `heat_sink_tree` 32/128. No tolerance was touched.
- **Measured.** At N=200 the gate costs 1.61 s, where the analyzer cost
  2.60 s. 7282 of the 8042 wire checks come from the memo. What remains is
  `OrientationOfWires` (~0.9 s), O(wires²) on the top face, which runs over all
  of the face's wires every time. Making that incremental would mean rewriting
  `IntersectWires` and `ClassifyWires`, which is what the founder's rule rules
  out. `housing_tree(200)` cold, one fresh interpreter per sample, 01e49e2,
  d2f5777 (before) and this change interleaved on an otherwise idle host.
  Load was 0.8 to 1.2 for the first three rounds, which is our own one busy
  core, and 1.0 to 2.4 for rounds four and five:

| N=200          | 01e49e2 | d2f5777 | step 2  |
| -------------- | ------- | ------- | ------- |
| median, 3 runs | 27.81 s | 27.40 s | 26.69 s |
| median, 5 runs | 28.37 s | 27.62 s | 27.00 s |

The step bought about 0.6 to 0.7 s (2.5 %), not the ~8 % estimated. The
estimate counted the whole admission, and a third of the admission is the
face-level classification that has to stay whole. The 22 s target is not met.
What is left is step 1 (founder) and step 4 (new goldens).
Decided 2026-10-16 (delegated by the founder to the product-manager): step 1
is taken next and the 22 s target is retired; step 4 (PERF-REBUILD-LOCAL,
under 10 s) waits until a reference part needs it.

**Step 1 taken (2026-10-16): one face merge per boolean.** The plain path of
every guarded boolean (the `boolean` feature, the in-chain add/cut, and the
mirror and pattern one-shots) is the build123d call, which already runs
`UnifySameDomain`. Its result is now only measured
(`healing.measured_solid` / `measured_shape`: one integration, no copy, no
second merge). The raw fuzzy repair keeps the guarded merge
(`clean_and_read` / `clean_and_read_shape`). The unguarded sheet-metal edge
flange and corner relief still merge twice (BACKLOG note).

- **Bytes.** Fingerprinted before and after: 96 part goldens, 20 sheet-metal
  tree goldens, 12 assembly goldens, `housing_tree` 29/100/200 and
  `heat_sink_tree` 32/128. GLB and result JSON are byte-identical for all but
  `frame-moto-cradle-tube-od25.4-t1.6` (the coincident-tube frame). Its GLB
  (`mesh_glb_id`), BRep and STEP bytes change, with the same 130/308/8
  topology, the same 85304/141490 mesh counts, the volume equal in every
  printed digit (703888.3768365656) and the STEP round trip inside its
  unchanged tolerances. Two goldens change their in-memory BRep bytes only,
  with GLB, result JSON and STEP bytes identical:
  `mirror-revolve-groove-tangent-wall-40x40x10` (the CM-6 body: its second
  merge used to be refused, so the `BRepBuilderAPI_Copy` shipped) and
  `revise-width-lip-inset-projected-rim-130x80x35` (6 orphan pcurves and 1
  surface left by the second merge are gone). No tolerance was touched. Each
  changed body is byte-equal across 4 fresh processes.
- **CM-6.** The later-pocket chain now builds the analytic body,
  30193.6284 mm^3 (32000 - 384 pi - 600), one shell, valid, as pass 1
  predicted. The tree-level `invalid_body` refusal keeps its live evidence in
  the coincident tubes at y = 110.5.
- **Measured.** `housing_tree(200)` cold, one fresh interpreter per sample,
  514660d (its sources from `git archive`, same venv) and step 1 interleaved on
  an otherwise idle host, with the 1-minute load beside each run (our own busy
  core included):

| round  | 514660d             | step 1              |
| ------ | ------------------- | ------------------- |
| 1      | 30.35 s (load 0.29) | 25.65 s (load 0.55) |
| 2      | 29.35 s (load 0.82) | 25.42 s (load 0.96) |
| 3      | 28.42 s (load 1.14) | 26.40 s (load 1.08) |
| median | 29.35 s             | 25.65 s             |

Step 1 bought 3.7 s at N=200 (12.6 %), against the ~15 % estimated. The
remaining target is PERF-REBUILD-LOCAL's (step 4, under 10 s).

### 15b. PERF-REBUILD-LOCAL: a local boolean instead of BRepFeat (2026-12-17)

Step 4 planned `BRepFeat_MakeCylindricalHole` and `BRepFeat_MakePrism`. The
benchmark is now committed (`services/geometry/bench/rebuild_bench.py`: one
child process per sample, `--mode warm|fresh`, `--against PYTHONPATH` for an
interleaved A/B). A profile of `housing_tree(200)` decided against the plan.

- **Why not BRepFeat.** On the 442-face tray at N=200 a whole-body cut costs
  ~88 ms. Its pave filler (the intersection) is only ~11 ms. The rest is
  `BOPAlgo_Builder`'s build phase (`FillImagesSolids`, `BuildSplitSolids`),
  which walks every face of the body. `BRepFeat_MakeCylindricalHole` measured
  96 ms on the same hole: `BRepFeat_Form` ends in the same whole-solid builder,
  so it costs O(faces) too and the plan would not have bought anything.
- **What was built: `kernel/local_boolean.py`.** For one tool solid against a
  one-shell body, it picks the body faces whose bounding box (no
  triangulation, 1e-3 mm margin) meets the tool's box. When that is at most
  half the body, it runs General Fuse on those faces and the tool only. Each
  split piece is classified by an interior point (`PointInFace`) against the
  other solid (`BRepClass3d_SolidClassifier`, 1e-7). Same-domain pieces are
  found by `IsSame` between body and tool images and kept or dropped by
  orientation, as `BOPAlgo_BOP` does. The kept pieces and the untouched faces
  are sewn back by shared edges into one shell. The shell must pass
  `BRepCheck_Shell` (closed, oriented), every edge must have exactly two face
  uses, and the faces must form one connected set. The merge is the same
  `UnifySameDomain(True, True, True)` with internal edges off that build123d
  runs. A Hole's pocket (the material it removed) comes from the removed body
  pieces plus the tool pieces inside the body, so the hole needs no second
  `common`.
- **Soundness: it refuses rather than guesses.** It returns None, and the
  caller runs the old whole-body path, when any of these hold: no face
  touched; more than half touched; the body or tool has more than one shell
  (a void); General Fuse reports an error or a warning; a cut removes nothing;
  the result is not one closed, oriented, two-manifold connected shell (a
  severing cut, a tool that swallows the body, face-only contact); or any
  exception. Faces whose box misses the tool's box cannot meet the tool, so
  they pass through unchanged, as they do in the whole-body boolean.
  `tests/test_local_boolean.py` checks 11 shapes and a seeded sweep of 40
  random tools against the whole-body boolean: face, edge and solid counts,
  and volume, area and centroid at rel 1e-9. It also checks the 7 refusal
  cases and determinism. `LOFT_LOCAL_BOOLEAN=0` turns the path off.
- **Where it runs.** `combine_body_measured` (the in-chain add and cut of
  extrude, revolve and friends) and `hole._cut_drill`, for single-lump tools
  on a `Solid` body. The `boolean` feature, mirror and pattern keep the
  whole-body path. The `removal_reaches_body` probe (a whole-body `common`) is
  skipped when the local path answered, because a local cut that removed
  something reaches the body by construction.
- **Stored picks.** The local result keeps the whole-body result's topology,
  so face and edge names resolve as before. 197 goldens were fingerprinted
  against the base (glb and json sha, volume, topology, statuses), plus
  `housing_tree` 29/100/200 and `heat_sink_tree` 32/128. 0 topology or
  status changes. 40 change GLB or JSON bytes only,
  with volumes equal to 6e-16 relative, except
  `revise-hub-d44-blade-root-fillet` at 5.6e-13. The bytes move because the
  shell's face order moves: the local result keeps the body's face order and
  appends the new faces, where OCCT's whole-body builder reorders the shell.
  Face order is not a contract (picks resolve by signature and name, and a tie
  is refused rather than taken by index); one test that picked "the first
  face over 5000 mm²" now picks by normal. No `expected.json` was re-recorded
  and no tolerance was touched.
- **The 50x rotate that never finished.** This was ours. A body-scope
  `circular_pattern` copies the whole body, and an axisymmetric hub's copies
  coincide with the body face for face. OCCT's union handles N coincident
  copies of the same faces as N² same-domain pairs: 24 copies took 5.6 s, 50
  took 90.4 s (0.98 s in features scope). Fusing one copy at a time is no
  better (7.3 s at 24). The fix (`pattern._trimmed`) cuts each copy by the
  body before the union. B ∪ C = B ∪ (C \ B), so the result is the same set;
  only the leftover blade reaches the union. 50 copies now take 2.2 s with the
  same 203 faces and the hand-derived volume
  400π·10 + 50·6·(82 − (√399 + 400·asin(0.05))) = 25171.37249 mm³
  (`tests/test_rebuild_local_tripwire.py`). The trimmed union changed bytes
  only on `pattern-linear-3x-bar` and `revise-hub-d44-blade-root-fillet`, with
  identical volumes.
- **The 24x loft-cut gear, 3.6-19 s.** This is not a bug of ours. Reproduced
  in process: with 2 sections it takes 6.1 s and with 5 sections 11.1 s (load
  ~8), and the faces go from 146 to 506. ~41 % is OCCT's variadic B-spline cut
  and 25-29 % is the final adaptive `volume_properties` at
  `VOLUME_EPS = 1e-10` (a deliberate accuracy choice, §15). Admission is
  ~10 % and naming ~9 %. The range is the section count times host load.
- **Measured.** `rebuild_bench.py`, base a68d32c8 (its sources by
  `git archive`, same venv) and this change interleaved, 3 runs each. Warm =
  a running service, fresh = a new process. The host was shared with other
  builders. The first A/B ran before the pattern trim at load ~9. The final
  one ran at load 18-25 with memory pressure, so its outliers (76 s, 303 s)
  are the host, not the code:

| median (min..max) | base, load ~9          | local, load ~9         | base, load ~20          | final, load ~20         |
| ----------------- | ---------------------- | ---------------------- | ----------------------- | ----------------------- |
| N=100 warm        | 4.54 (4.53..5.75) s    | 4.38 (4.27..5.09) s    | 11.39 (11.15..12.19) s  | 9.12 (6.94..76.84) s    |
| N=200 warm        | 21.79 (15.80..24.15) s | 15.68 (12.95..16.84) s | 45.31 (37.11..46.62) s  | 33.84 (27.35..36.68) s  |
| N=100 fresh       |                        |                        | 20.40 (17.13..22.77) s  | 18.57 (15.10..19.85) s  |
| N=200 fresh       |                        |                        | 53.23 (42.16..125.98) s | 46.56 (43.85..303.55) s |

On an idle host the base took 7.26 s (7.15..7.35) at N=100 and 18.93 s
(17.66..19.39) at N=200 fresh. At N=200 the change saves about a quarter
(warm 21.8 -> 15.7 s at load 9, 45.3 -> 33.8 s at load 20); at N=100 it is
within the spread. Neither 10 s at N=200 nor 3 s at N=100 is reached.

- **What stands in the way of 10 s / 3 s.** Every feature still pays several
  whole-body O(faces) passes that the local boolean does not touch. At N=200,
  with the local path, a hole costs ~114 ms: General Fuse 32 %, the whole-body
  `UnifySameDomain` 19 % (not idempotent, so it cannot be limited to the
  touched faces, §15a), face resolve 25 % (`_planar_cores` integrates every
  planar face) and admission 11 %. A fillet costs ~226 ms (edge enumeration,
  `clean_shape`, admission, isolation). Pattern costs 110 ms and mirror 97 ms.
  Rung forks cost 0.84 s and publish (tessellation, the adaptive volume) about
  1.8 s. At N=100 the shell is 0.28 s, 6 fillets 0.8 s and publish 0.56 s, and
  a fresh process adds about 3 s of first-call cost (blend server spawn, lazy
  imports). Reaching 3 s at N=100 would need incremental face naming,
  admission and merging scoped to the touched faces, which means re-proving
  that the result equals OCCT's whole-body answer for each one.

### 15c. PERF-TOUCHED-SET: every pass works on what the feature touched (2026-12-25)

**Problem.** A feature changes a handful of faces, and then six passes redo the
body: at N=200 the admission check is 15.5 % of a cold rebuild (25.7 % at 500),
the face merge 13.9 %, names 11.0 %, volumes 6.9 %, the shell check 5.5 % and
classification 4.7 %. The faces near the tool are few. What grows is the ONE big
face every pocket borders: each pass walks its hole wires, and the admission
check compares them pair by pair, for every feature.

**The set** (`kernel/touched.py`). `Touched.between(body, previous)` compares the
faces before and after. OCCT keeps the face object of every face an operation
leaves alone, so identity (`IsSame`) says what was touched whatever built the
result, and no operation has to report it. The set holds:

- `made`: faces the body has and the operands had not. `gone`: the reverse. Every
  other face is the same face, so its wires, edges and vertices are too.
- For a made face on a plane, its **far wires**: the wires it has, edge for edge,
  from the one gone face on the same surface object that gave it the most, whose
  box in the plane is clear of the box of every other wire it has.

A far wire cannot cross or nest with a new wire, and it was checked against the
other old ones when they were made. The outer wire surrounds the new ones, so it
is never far. A made face without its far wires is a small face, and OCCT's own
code runs on it unchanged: no OCCT check is rewritten (founder, 2026-10-15), and
no verdict is cached by TShape (§15a).

**When it is not trusted, and the full pass runs.** A body with nothing before it
(a first body, an import), nothing made, or half of the faces made. A made face
that is not a plane, or whose surface object is new, keeps all its wires.

**How each pass uses it**, in the order they are built:

1. *Validity.* `BRepCheck_Analyzer` over the made faces without their far wires.
2. *Merge.* `UnifySameDomain` over the made faces and the faces that share an edge
   with them, with that patch's rim kept (`KeepShape`), then put back. The body
   was merged when it was admitted, so only a pair with a made face can merge.
3. *Names.* An identical face keeps its entry. Only made faces run the surface
   rules, and only names they hold are settled again.
4. *Volumes.* The volume before, less the `gone` faces' share, plus the `made`
   faces' (`VolumeProperties` about one fixed point). It feeds the guard and the
   clean check only. The published volume is still integrated whole.
5. *Shell check.* Two uses of every edge of a made face, one connected set, and
   the orientation across those edges. The rest was closed before.
6. *Classification.* One classifier per body, kept while the body is.

**What it can reach.** After the validity pass a cold N=200 costs 15.5 CPU s, and
10 s needs 35 % less. A profile (native py-spy, one run) puts names at 14.9 %, the
merge at 13.0 %, the General Fuse at 12.9 %, volumes at 7.2 %, classification at
3.8 % and the shell check at 3.1 %. The five passes left are 42 %, and none goes to
zero: the merge prototype still spends 0.8 s of 1.2 s, nearly all of it finding the
patch. An estimate of what they save is a quarter, so about 11.5 s. Going below
10 s also needs the General Fuse to get the big face without its far wires.

**What still runs in full.** The published body is checked whole
(`body_is_valid`), as today. A pass is a function of the operands alone, never of
what is cached, so a cold and a warm rebuild cannot differ.

**Proof, for each pass.** `tests/test_touched.py` runs the full pass beside the
short one and fails on any difference, over the goldens (the bike's parts are
among them), a bench tray and 12 seeded random edits of it. By default it takes
every ninth golden; `LOFT_TOUCHED_ALL=1` takes them all.

**What each pass bought** (`housing_tree`, cold, CPU seconds of the process and
its blend server, short and full pass alternating, median; 500 is one run):

| pass     | N=100      | N=200        | N=500          |
| -------- | ---------- | ------------ | -------------- |
| validity | 4.4 -> 4.3 | 17.6 -> 15.5 | 139.1 -> 105.2 |

## 16. Shell corners: sharp by default, rounded where stored

**What mainstream CAD does.** SolidWorks, Onshape and Fusion 360 shell with
sharp inside corners: behind a concave edge of the body, the two inward walls
are extended until they meet, so the wall across that corner is
`t / sin(a / 2)` thick (`t sqrt 2` at 90 deg). OCCT's `MakeThickSolid` calls
that the Intersection join. Its default, Arc, rounds the corner with a tube of
radius `t` round the edge (every wall exactly `t`). Convex edges come out sharp
either way. Loft shipped Arc only until 2026-10-07.

**Decision (SHELL-SHARP-DEFAULT).** `ShellParamsV1.shell_type` is
`sharp | rounded`. Absent reads `rounded` and `rounded` is not serialized, so
every stored shell keeps its shape and its bytes; the web authors `sharp`.

- A sharp shell of a body with no concave edge (by OCCT's own
  `BRepOffset_Analyse` at the offset's angle) takes the rounded route byte for
  byte: both joins build the same faces there.
- With a concave edge, the Intersection join is the outcome. It always runs in
  a child of the blend server (it held a cross-bored plate 68 to 133 s,
  SHELL-INTERSECTION-SLOW), on the feature's offset budget (40 s of CPU over
  all lumps), and is refused past it with `ShellTimeout`, never answered with
  Arc's shape.
- The result is checked against the sharp definition
  (`kernel/shell_walls.py`): the distance definition, less the wedge of wall
  kept behind each concave edge, with the extended walls exactly `t` inside
  their faces' untrimmed surfaces and the corner line where they meet on the
  result. A rounded result fails it, and a sharp one fails the rounded one.
- Truth for the tests is built without any offset: a convex box minus box and
  cylinder pockets, every face moved by `t` (`tests/test_shell_sharp.py`, 43
  bodies), and two goldens derived by hand
  (`shell-sharp-bored-plate-60x40x12-blind-r6-t1.5`,
  `shell-sharp-l-bracket-40x30x25-open-top-t2`).

## 17. Symmetric extrude: one prism from half the depth back

**What mainstream CAD does.** SolidWorks (End Condition "Mid Plane"), Onshape
(end type "Symmetric") and Fusion 360 (Direction "Symmetric", Measurement
"Whole length") extrude both ways from the sketch plane, the typed depth being
the whole length. The flip does nothing there, and add and cut both offer it.

**Decision (EXTRUDE-SYMMETRIC).** `ExtrudeParamsV1.extent` is
`one_side | symmetric`, a sibling of `direction` (the extent is Fusion's
Direction enum; our `direction` is its flip). Absent reads `one_side`, and
`one_side` is not serialized, so every stored extrude keeps its bytes and its
rebuild-cache key. A future `two_sides` joins the same Literal.

- The kernel slides the profile face and its plane back by half the depth
  (`kernel/extrude.py::symmetric_start`, the face regenerated, not
  re-located) and builds ONE prism of the whole depth in the row's sense. Two
  half prisms fused would leave a seam face across the sketch plane; one prism
  has a one-sided extrude's topology, and its faces are named the same way
  (the naming hook is handed the slid plane).
- `direction` changes no geometry while symmetric, but the prism runs in its
  sense from half the depth behind it, so `start` and `end` name the same sides
  as one-sided (a fillet on a reverse extrude's `end` cap survives the
  toggle). It is kept, so switching back to one
  side restores the user's side. The legacy extrude twist is refused with a
  symmetric extent (422): twist belongs on Sweep, and nothing stored combines
  them.
- Truth: the moto frame's cross tubes sketched on XZ and extruded symmetric
  208 give the frame golden's volume (the golden itself reaches them from a
  datum at y = +104), and `extrude-cut-symmetric-pocket-offset-xz-40x40x20`
  is derived by hand and against a plain build123d box-minus-box
  (`tests/test_extrude_symmetric.py`).

## 18. Plane at an angle: through a line, turned from a reference

**What mainstream CAD does.** Fusion 360 (Construct > Plane at Angle: a
linear edge, sketch line or axis plus an angle), SolidWorks (Plane, "At
angle": a plane or face plus an edge or axis) and Onshape (Plane, "Line
angle") all build the plane that contains a line and makes a typed angle with
a reference plane. Fusion takes the reference implicitly (the sketch's plane,
or a face next to the edge); SolidWorks names it. Loft names it, as
SolidWorks does, so the angle never depends on which neighbor a heuristic
chose.

**Decision (DATUM-PLANE-ANGLE).** A `datum` of `kind: "angle"`
(`loft_wire.datum_angle`): `line` is a sketch line (`{sketch, entity}`), a
picked edge (the fillet's `EdgeSubshapeRef`) or an origin axis; `reference`
takes the midplane side's three forms (origin plane, earlier datum, picked
planar face); `angle_deg` is in [-360, 360]; `flip` as for every datum. It is
additive: no stored datum changes shape or bytes.

- **Math** (`kernel/datum_angle.py::plane_at_angle`, ported to the web's
  `angleBasis`): normal = the reference normal turned `angle_deg`
  right-handed about the line direction (start to end of a sketch line,
  `end_a` to `end_b` of the edge as picked, +X/+Y/+Z for an axis); 0 is
  the plane through the line parallel to the reference. Basis:
  `x_dir` = the line direction, origin = the line's point nearest the world
  origin, `y_dir = z_dir x x_dir`. Pure and deterministic.
- **The line must be parallel to the reference** (in it or off it), to the
  midplane's documented bound (`|d . n| <= 1e-9`). A line that pierces the
  reference has no plane at a defined angle from it; that is the typed
  `datum_line_not_parallel`, never a guessed plane.
- **References follow on rebuild** through the existing funnels: the sketch
  line from the SOLVED sketch of this pass through its resolved plane; the
  edge through `resolve_edge_durable` with the active body's face names
  (strict, named, durable tiers), so a resize with nothing re-picked follows
  the edge by its history name, and its SENSE is the stored pick's (the
  canonical ends sort by raw coordinates, so ulp noise on an axis-aligned
  edge would otherwise mirror the angle after an unrelated edit); the
  reference through the midplane side's
  resolver. A lost reference makes the datum sick with a typed code
  (`reference_unresolved`, `subshape_unresolved`/`subshape_ambiguous`,
  `datum_line_invalid` for a curved or zero-length line); a sketch on it then
  fails, nothing crashes.
- **The angle is a formula like any other number** (§20): `angle_deg` is
  drivable through the envelope's `expressions` (`{"/angle_deg": "A"}`), so a
  table edit turns the plane, the sketch on it and every body after it
  (`services/gateway/tests/test_datum_angle_parameter_chain.py`), and undo
  turns them back.
- **Authoring follows Fusion's order:** Datum > "Plane at angle", then the
  line from the dropdown (axis, sketch line) or by "Pick an edge" in the
  viewport (a single-select edge pick; a curved edge is refused at the
  click), then the angle. A straight edge selected before the command still
  seeds it.
- Truth: the moto frame's steering head, sketched on a 25 deg plane about a
  construction line and extruded symmetric 160, gives the frame golden's
  volume with an empty two-way difference against the golden's independent
  twin (`tests/test_datum_angle.py`), and
  `datum-angle-head-tube-od50-id32-l160-25deg` is derived by hand and against
  a plain `Solid.make_cylinder` tube.

## 19. Closed-path sweep: G1 loop, fixed binormal, seated at the profile

**What mainstream CAD does.** Fusion 360 (Sweep, "Path" a closed chain),
SolidWorks (Swept Boss/Base along a closed sketch) and Onshape (Sweep along a
closed path) sweep a profile once around a loop into one closed solid with no
end caps: a ring of tube, a frame rail loop, a bumper. A closed path with a
sharp corner is refused or needs a fillet; the section's twist follows the
path's orientation options, with no flip on a planar path.

**Decision (SWEEP-CLOSED-PATH).** `sweep_path_closed` is gone: a closed path
wire sweeps through `kernel/sweep_closed.py::sweep_closed_profile`; an open one
is unchanged, byte for byte. No wire field was needed.

- **G1 at every joint, or a typed refusal.** OCCT's pipe shell around a sharp
  corner of a CLOSED spine returns a "valid" zero-volume solid (a 100 mm
  square loop: 3e-13 mm^3), so a joint that turns more than 1e-6 rad
  (`G1_ANGLE_TOLERANCE_RAD`; solved tangencies close to ~1e-12) is the
  per-feature error `sweep_path_not_tangent`, pinned to the path sketch, whose
  message names the two entities and the sketch point of the first bad joint
  in entity order.
- **Fixed binormal.** A sketch path is planar, so the section's frame keeps
  its binormal on the path sketch's normal (`MakePipeShell::SetMode(gp_Dir)`,
  OCCT's BinormalMode): a pure function of the tangent, so it cannot flip at
  an inflection (OCCT's Frenet sweep of an offset section around a peanut
  loop swings it to the other side of the plane and is invalid), and it
  returns to itself after one loop, so the end section lands on the start.
- **Seated at the profile.** OCCT starts the pipe at the wire's first vertex;
  the section is moved there from the path point nearest its center by the
  rigid motion between the two binormal frames. With a binormal frame every
  section is that frame times the profile, so the solid does not depend on
  where the loop's first entity begins (pinned by reordering and reversing the
  rounded-rectangle loop).
- **Refused rather than self-intersecting:** every sweep, open or closed, is
  run through `BRepAlgoAPI_Check(shape, true, true)` (self-interference) before
  it is cleaned (`kernel/sweep_check.py`); a path that crosses or comes back
  on itself is `sweep_self_intersecting`. `BRepCheck_Analyzer` passes those
  solids (a G1 figure eight swept r3 reads pi r^2 L, the crossing counted
  twice). The check does not see a spindle torus, so every sweep, open or
  closed, also refuses a bend tighter than the section reaches towards the
  INSIDE of that bend (one-sided, measured from where the section sits on the
  path; arcs and splines sampled) as `sweep_failed`; a closed sweep refuses a
  section lying along the path likewise; a twist on a closed path stays
  `twist_path_unsupported`.
- **An open path's sharp corner is mitered** (`Transition.RIGHT`), as Fusion
  360 and SolidWorks build it. OCCT's default transformed transition folded
  the next leg back through the last (an r3 L of 20 + 15: 565.5 mm^3, BRepCheck
  valid, against the miter's 315 pi = 989.6). Only a path with a non-G1 joint
  takes the miter, so every G1 sweep keeps its bytes (every sweep golden's
  BRep and GLB hashes equal dbae8f9's). A closed path still needs G1.
- Truth: `sweep-closed-torus-ring-R50-r5` (2 pi^2 R r^2, against
  `Solid.make_torus`) and `sweep-closed-rounded-rect-loop-140x100-rc20-rect10x6`
  (the prism sum, against an extruded 2D ring), each with an empty two-way
  difference (`tests/test_sweep_closed.py`); the moto frame's rail loop swept
  in one piece equals the golden's two open halves and the independent
  one-piece ring (`tests/test_moto_frame.py`). OCCT's cut of two fully
  coincident copies of the rail (same face splits and seam) is unreliable
  (4.06e5 mm^3 one way, 0 the other), so that pair is compared through the
  independent twin.

## 20. Part parameters and the one expression language

**What mainstream CAD does.** Fusion 360 (Modify > Change Parameters),
SolidWorks (Global Variables in the Equations dialog) and Onshape (Variable
features, `#name`) give a part a table of named values whose formulas any
dimension or feature field may use. Each value has a unit; a bare number takes
the document unit; trig works in degrees; a dependency loop is refused by
name. PART-PARAMETERS (BACKLOG) builds that, and absorbs SKETCH-EXPR-TRIG.

**Decisions.**

- **One grammar, standard-library only** (`loft_wire/expr.py`, step 1):
  the tokenizer, recursive-descent parser and `evaluate_driving_dimensions`
  moved out of `geometry/sketch/expression.py`, which keeps `measure_*` and
  maps every `ExpressionError` to `SketchExpressionError` (`sketch_invalid`).
  Documents, geometry and `loft-script` evaluate the same string to the same
  float. Never `eval`: anything outside the grammar is a typed error
  (`ExpressionSyntaxError`, `...LimitError`, `...UnitError`,
  `...DomainError`, `...ReferenceError`, `...CycleError`, `...NameError`, each
  with a stable `code`).
- **Language.** `+ - * /`, unary sign, parentheses, ASCII decimals (no
  exponent form), `pi`, unit suffixes on a number (`mm cm m in ft deg rad`),
  and calls on a closed whitelist: `sin cos tan` (degrees in), `asin acos atan
atan2` (degrees out), `sqrt abs min max round floor ceil`, `rad()` (degrees
  to a plain number of radians) and `deg()` (radians to an angle). `round` is
  half away from zero, as in a spreadsheet. `tan` of an odd multiple of 90
  and `atan2(0, 0)` are domain errors, not 1.6e16 and 0.
- **Units.** Kinds are length (mm), angle (degrees) and unitless; unitless
  joins either, so a bare number is mm or degrees by its field (the web
  appends the document unit's suffix in a non-mm document). Errors: length
  plus angle, a product of two unit-carrying values, a number over a length,
  trig of a length, a length in an angle field and the reverse. Int fields
  take a unitless value within 1e-9 of an integer, rounded.
- **Limits.** 256 characters, nesting depth 150 (parser and evaluator), 200
  parameters per part, finite results only. Names match
  `^[A-Za-z_][A-Za-z0-9_]{0,63}$` and are not a function, unit or constant
  word.
- **Sketch compatibility: every stored sketch evaluates as before.** A
  sketch dimension referenced by another reads its NUMBER, unitless
  (`angle = half*2` over a 20 mm `half` is still 40 degrees). Dimension names
  keep their old pattern, and a dimension's name wins over a reserved word in
  reference position (not after a number, not before `(`), where older valid
  text could only ever have put it: a dimension `rad` makes `rad*2` read it,
  and a dimension `pi` beats the constant. Sketch text keeps the old
  tokenizer (Unicode digits and whitespace, `\f`, no-break spaces) and the
  wire field's 256 cap; new parameter text is ASCII. Proven by a differential
  fuzz against the fcf0590 evaluator: 120k trials, every input it accepted
  gives the same value bit for bit, 0 crashes.
- **Where it is evaluated.** In documents, once per evaluation-request build
  (`documents/features.py`, shared by part and assembly) and on every write,
  with the resolved numbers stored back in `params`. Geometry receives
  numbers only (`expression` cleared), so rebuild-cache keys reflect resolved
  values with no kernel-boundary change.
- **Namespaces and cycles.** Parameters see parameters; feature fields see
  parameters; a sketch dimension sees its own sketch's dimensions, then
  parameters, and may not take a parameter's name (422). Ordering is an
  ITERATIVE memoised DFS (a 200-long chain never meets the recursion limit)
  that reports a loop as its chain, `a -> b -> a`.
- **Storage** (step 3, alembic `0018_part_parameters`): `parts.parameters`
  JSONB NOT NULL default `[]`, ordered `{id, name, expression, unit, comment,
value}`; `features.expressions` JSONB nullable, JSON pointer to expression,
  where the pointer must hit an int or float leaf (else 422). The wire
  envelope gains `expressions: dict[str, str] | None`, excluded when None so
  existing dumps stay byte-identical. `loft_wire/parameters.py` holds
  `PartParameter`, `PartParametersUpdate{expected_tree_version,
parameters}` and the response; `EvaluatedFeatureInput.input_error:
FeatureError | None`, excluded when None.
- **Undo and versions.** `PUT /parts/{id}/parameters` replaces the whole
  table under optimistic concurrency: one tree mutation, one history
  snapshot. Snapshots carry parameters and expressions (an old snapshot reads
  `[]`); named versions carry parameters.
- **Errors.** Syntax, unknown name, cycle, unresolvable or colliding name:
  422 at write. Deleting a referenced parameter: 409 `parameter_in_use`
  listing the features; a rename rewrites references token by token, in
  features, sketch dimensions and the other parameters (a row the PUT
  itself rewrites is taken as written). A resolved value that fails its field's validation, or an unresolved import,
  makes that feature sick with `input_error` (`parameter_value_invalid` /
  `parameter_unresolved`), keeps the last good value, and answers 200 with
  per-feature errors. Geometry (step 2, `features/tree.py::_dispatch_one`)
  builds nothing for such a feature and reports the error verbatim; it is NOT
  a strict-prefix stop: the body carries forward exactly as past a suppressed
  feature, so later features build, as Fusion and Onshape keep regenerating
  past a red feature. A later feature that references its output fails with
  the existing `reference_unresolved` (upstream id pinned), which does stop
  the prefix. Only those two codes are accepted on the wire.
- **Step 4, as built.** `loft_wire/feature_expressions.py` holds the
  envelope field and its pointer check; `loft_wire/feature_resolve.py` the
  resolution documents runs on write, per evaluation request and on a table
  PUT (shared with the golden harness). A field's unit comes from its name.
  A sketch is resolved only when a driving dimension names something outside
  the sketch. **A dimension's formula stays in its own `expression`** (the
  web sketcher saves only `{type, version, params}`, so anything kept beside
  params would be erased), with the resolved number stored in
  `value_mm`/`value_deg`. Pointers into a sketch's `constraints` or
  `entities` are refused (422): positions move when a sketch is edited.
  **Geometry boundary:** `EvaluatedFeatureInput` (every geometry request that
  carries features) drops `expressions` and the `expression` of each
  dimension that names anything outside its sketch, decided from the sketch
  alone, so the stored number stands. Same-sketch formulas still reach
  geometry. So the evaluation request, the web's measure, pick, preview and
  drawing requests (built from `GET /features`) and the reference backfill
  all solve, and all key the rebuild cache alike. A rename that would push a
  formula past 256 characters is a 422 naming the feature and pointer, with
  nothing stored. A table PUT
  keeps going when a dependent feature goes out of range: the feature keeps
  its last good numbers and is sick on evaluation. The same table again is a
  no-op. Golden kind `parametric.json` (`test_parametric_goldens.py`).
- **UI, script, file.** A Parameters panel on the command band; one
  `<ValueField>` with `parseFieldEntry` (`units/length.ts`) in every numeric
  editor, with an fx mark and autocomplete. `loft-script`: `parameters()`,
  `set_parameter`, `rename_parameter`, `delete_parameter`, numeric arguments
  accept `float | str`, and `loft.expr.evaluate`. Step 6 as built: a
  builder evaluates a str with the shared library against the part's table
  (read only when the formula names something) to fill the number the DTO
  needs beside it; documents re-resolves on write, so its number is the one
  stored. Table edits re-read and PUT the whole table, retried once on a
  stale version. `.loft` 1.2 carries the
  table and per-feature expressions in `tree.json` and version trees; 1.1
  readers degrade to numbers; frozen fixture `golden-v1.2.loft`.
- **Step 5, as built.** A dimension formula that names a parameter is
  written beside its sketch in `dimension_expressions` (pointer to the
  dimension's `expression`), with null in the dimension and the resolved
  number standing; `loft_wire/loft_formulas.py`, the geometry boundary's
  rule. Left in place, a 1.1 Loft (whose sketch formulas see only the
  sketch) would fail the sketch on `unknown dimension name` rather than
  degrade. Same-sketch formulas stay in place. docs/FILE-FORMAT.md has the
  version table.
- **Step 8, as built.** `<ValueField>` (`components/ValueField.tsx`) is an
  uncontrolled cell (the sketcher's box sits in the canvas, DIM-1). A number
  goes to the editor's form as before. A formula is shown with `fx` and its
  value (`= 10 mm`), and the form gets the resolved number, so validation,
  preview and gauges are unchanged. The formula is kept by pointer in the
  open editor's session (`features/fieldFormulas.ts`) and saved as the
  envelope's `expressions`, only for pointers that land on a number of the
  params sent. The client evaluates with a TS port of the grammar
  (`features/expr.ts`), for the hint and preview only; documents re-resolves
  on write. A gauge drag writes a number and drops the formula, as Fusion's
  manipulators do. A 422 naming a pointer goes on that field. A feature's
  `input_error` reads `Width: parameter 'W' not found.` in the tree, the
  editor and the sketch stamp. The hole's X/Y cells take formulas too (see
  HOLE-POSITION-FORMULA below). The part's measure and pick requests come from
  `GET /parts/{id}/evaluation-request` (new gateway route), so a sick feature
  builds nothing there either. Assembly overlays and drawings still build
  from `GET /features`.
- **Step 9, as built.** Three reference parts carry a table and re-drive from
  one `set_parameter`. The gear (`helical-gear.py`, default route) has 5
  inputs (`module`, `teeth`, `alpha_n`, `beta`, `face_width`) and 11 ISO
  21771 formulas over them (`rp`, `rbase`, `ra`, `rf`, `t_out`, `inv_t`,
  `gap0`, `twist`, ...). Its tooth gap places every vertex and involute fit
  point by a horizontal and a vertical `point_distance` from a fixed origin
  point, each a formula over the table: fit point i sits at radius
  `rbase*sqrt(1+t^2)` and half-gap angle `gap0 + deg(t) - atan(t)`, with
  `t = t_out*i/11`. The sketch is fully constrained without redundancy: the
  upper flank's outer point and the root arc's upper end take only their y,
  and the arc through them fixes x. The sweep twist is `twist`, the pattern
  count `teeth`, and depths are `face_width`. `--edit` is
  `set_parameter("beta", "20 deg")`. The ruled-loft route (`--ruled`) draws
  its rotated sections and refuses `--edit`. Ladder 2c (`manifold.py`, 27
  rows, edit `H` 50 -> 60) cuts each drilled hole as a revolve of its
  half-section on an offset datum through its axis. P's depth is
  `H - pass_z`, the stand-in for Hole "To" (BACKLOG HOLE-DRILL-POINT). Ladder
  3d (`knob.py`, 13 rows, edit `flutes` 18 -> 24) builds body 2 as an
  annulus plus a patterned flute fill (BOOLEAN-KEEP-TOOLS). The shared
  helper is `formula_sketch.py`. Each script's expected volumes are pure
  Python: closed-form solids of revolution, and 1D integrals of
  closed-form chord areas for the overlaps. Measured (2026-10-10): gear
  36470.392 / 38685.979 mm³ against 36470.374 / 38685.960 (+4.7e-7);
  manifold 229390.6201 / 276369.9166 (1e-11); knob 33498.2060 / 33324.8390
  (1e-11). The STEP re-reads agree to 1.3e-7: one connected P + A + plug
  cavity with four M6 holes on their grid points, two knob bodies with zero
  common volume, and the gear's twist on the true helix after the edit.
  `packages/loft-script/tests/test_reference_parts.py` runs all three builds
  and edits to 1e-4 in CI (about 40 s).
- **HOLE-POSITION-FORMULA, as built.** A hole's stored `position` is a
  world point, so no pointer could hold a formula for its face-frame X or Y.
  `HoleParamsV1` gains optional `face_x_mm`/`face_y_mm` (set together,
  omitted from a dump while null), and its after-validator derives `position`
  from them (`loft_wire/hole_placement.py`): the web's frame, kernel on-face
  axes and the part origin projected onto the face plane, from the stored
  face signature alone. Every write, table PUT and evaluation request
  validates the resolved params, so `{"/face_x_mm": "W - 20"}` moves the hole
  with W; geometry still reads only `position`. A hole stored before keeps
  its position and bytes, and a no-op Save of one sends neither field; the
  editor writes them once its placement is typed, picked or loaded that way.
  A picked point keeps full precision rather than the cell's rounding. Golden
  `parametric-hole-x-follows-w-120x40x10` (W 100 -> 80, hole x 80 -> 60).
- **Truth.** `packages/loft-wire/tests/test_expr.py` (grammar, units,
  functions, cycles, depth, hostile strings, off-whitelist names); golden
  `sketch-trig-expression-40x20tan15x10` (step 1); a new golden kind
  `parametric.json` with re-drive steps (step 4); a cache-key test;
  documents route, undo, migration and `.loft` tests; web vitest and one e2e.

## 21. Assembly joints: frames, alignment and values (S4a)

**What mainstream CAD does.** Fusion 360 joints and Onshape mate connectors
put a frame on each part (a face center, a circle center, a point on an edge),
bring the two frames together, and leave a motion free between them. A face
origin's Z is its outward normal, a circle origin's Z points out of the face
the circle bounds, and the joint seats the parts face to face. A joint has a
current value (Onshape persists it), and a driven hinge still has its 1 DOF:
you can drag it.

**Decisions** (`geometry/assembly/joint_origins.py`, `joint_math.py`).

- **Origins.** `face_centre`: the matched face's own area centroid, Z its
  outward normal. After a resilient re-match (the face was resized or moved)
  it follows the face's current center, as Fusion's does, where a sketch
  plane stays at the stored centroid.
  `circle_centre`: the `gp_Circ` center, Z along its axis, signed to the
  outward normal of a planar face the circle bounds perpendicular to that
  axis; a circle between two curved faces keeps the `gp_Circ` sense.
  `edge_point`: start / arc-length mid / end, Z the unit tangent from start
  to end. Start is the endpoint with the smaller `(x, y, z)` (the signature's
  canonical `end_a` order, with a 1e-6 mm tie band), so OCCT's edge
  orientation never matters.
  `cylinder_axis`: an end or the middle of a cylindrical face's axis (§35).
- **Resolution: origins follow the part.** In Fusion 360 a joint moves with
  its hole when the part is edited. Every joint origin and every legacy mate
  reference (`MateFaceRef`, `MateAxisRef`) resolves through the feature
  tree's tiered resolvers with the part evaluation's history-based face names:
  `resolve_edge_durable` for an edge (strict, then `topo_name`, then the
  line / circle invariants and the adjacent faces) and `resolve_faces` /
  `resolve_face_plane` for a face (strict, `topo_name`, the four geometric
  tiers). Strict alone was a defect: widening a hinge bracket 100 -> 80
  re-centered its hole, both joints went `subshape_unresolved` and every part
  dropped to its seed pose. A circle rim bounds a cylindrical face, so it
  carries no adjacency and only its name (`side:h1 | end`) re-finds it; an
  origin picked before names existed resolves as before. The same safety
  rules apply as for features: each tier runs only on an empty result from
  the one above, an edge re-found geometrically (strict tier included, §14)
  that the body names differently is refused, and zero or several candidates stay
  `subshape_unresolved` / `subshape_ambiguous`. A deleted hole therefore leaves its joint unresolved
  rather than moving it to another edge. Names are a pure function of the
  tree, so resolution stays deterministic, and an assembly computes them once
  per mated part. The six earlier assembly goldens are byte-identical
  (result-JSON sha256 against b7dcbcc).
- **X reference.** The local axis least aligned with Z, ties X < Y < Z,
  projected into the plane (`deterministic_x_dir`'s rule, with a 1e-9 tie
  band so a normal of `(1e-17, 0, 1)` still picks X). Horizontal faces get
  +X, a +X axis gets +Y. Even in Z.
- **Flip and quarter turns** (applied to whichever origin carries them; the
  PATCH route edits B's). Flip is a half turn about the frame's X: Z and Y
  reverse, X is kept, so a flip changes only which way the frame faces.
  Quarter turns then rotate X about the flipped Z by right-handed 90° steps.
- **Alignment.** `F_B = F_A ∘ Trans(0, 0, offset + lin) ∘ RotZ(angle + rot)
∘ RotX(180°)`: origins coincide, Z axes are OPPOSED and X axes aligned
  (face to face, the legacy `flush`). `offset_mm` / `angle_deg` shift along
  and turn about A's Z; `rot` / `lin` are the free motion.
- **Rows.** Rigid: position (3) plus orientation rotation vector (3). Revolute:
  position (3) plus `z_B + z_A` (rank 2). Slider: position perpendicular to
  `z_A` (rank 2) plus orientation (3). A set value adds one driving row:
  `wrap(φ - angle - rot)` in radians, or `(p_B - p_A)·z_A - offset - lin`.
  Remaining DOF and redundancy read the hard rows only (a driven hinge reports
  1 DOF, status `under_constrained`); conflicts read every row, so a value
  fighting a legacy mate names both.
- **Snap.** On a grounded tree the closed-form path places the child from its
  parent: driven axes take the value, a free axis keeps the child's seed
  position along it (so an undriven joint settles at the seed), and either
  side may be the free one. A pair whose other mates disagree falls to the
  damped LM, which also anchors free axes near the seed.
- **State.** `rot_deg = wrap(atan2(x_B·y_A, x_B·x_A) - angle_deg)` in
  (-180, 180]; `lin_mm = (p_B - p_A)·z_A - offset_mm`; `axis_world` is A's Z.
  A value of 270 reads back -90. `at_limit` came with limits (§22).
- **S4a scope.** Cylindrical, planar and ball joints were dropped as
  `mate_unsupported` until S4b (§22), which solves them.
- **Truth.** Goldens `assembly-hinge-revolute` (90° hinge through hole
  circle centers, DOF 1, far edge 28.000 from the axis along A's +Y) and
  `assembly-slider` (edge-point carriage, flipped B, value 80 moves B exactly
  80.000); `assembly-hinge-pin-moved-holes-w100-to-80` (origins picked at
  W = 100, rebuilt at W = 80: the pin sits at (40, 15, 0) and B at
  (55, -25, 10) turned 90°); `test_assembly_joint_origins.py`,
  `test_assembly_joints.py`, `test_assembly_moved_origins.py` (also the
  deleted hole, and a legacy concentric mate).

## 22. Assembly joints: the remaining motions, drives and limits (S4b)

**What mainstream CAD does.** Fusion 360's joint motions are rigid, revolute,
slider, cylindrical, pin-slot, planar and ball; Onshape's mates match all but
pin-slot (fastened, revolute, slider, cylindrical, planar, ball), and so does
Loft. A cylindrical
joint turns and slides on one axis; a planar joint keeps two faces together
and lets the part slide in that plane and turn about its normal; a ball keeps
two points together. Joint limits are a min and max per axis; a dragged part
stops at a limit, and a value outside the limits is refused when typed. A
limit stops motion; it does not remove the degree of freedom.

**Decisions** (`geometry/assembly/joint_math.py`, `solver.py`).

- **Rows.** Cylindrical: B's origin on A's axis line, `w - (w·z_A) z_A`
  (rank 2), plus `z_B + z_A` (rank 2): 4, leaving 2 DOF. Planar: `z_B + z_A`
  (rank 2) plus the normal distance `(p_B - p_A)·z_A - offset` (1): 3, leaving 3. Ball: `p_B - (p_A + offset·z_A)`: 3, leaving 3. `offset_mm` on a planar
  joint is the gap between the planes; on a ball it shifts the center along
  A's Z; a ball ignores `angle_deg`.
- **Drives.** `rot_deg` drives cylindrical and planar (as revolute), `lin_mm`
  drives cylindrical (as slider). A planar joint's in-plane slide has no
  single scalar, so it has no value (the wire refuses one). Remaining DOF
  still reads the hard rows only.
- **Stages.** The residual stacks every mate's HARD rows first (stage 1), then
  every DRIVING row (set values, then pinned limits within a joint, rot before
  lin) in `(order_index, id)` order (stage 2). The hard system is then a
  prefix of the Jacobian. Without driving rows the vector is exactly the S4a /
  legacy one, so the five earlier goldens are byte-identical (result-JSON
  sha256 checked against 35e6461).
- **Snap.** Planar keeps the seed's in-plane position `(u, v)`, measured
  along A's frame X and Y. Its turn comes from the value, or from the seed.
  It discards the seed's tilt and height. Ball keeps the child's seed
  orientation exactly (its quaternion) and translates the child onto the
  center.
- **Limits: a fixed-order active set.** Solve, then measure every FREE axis
  that has a limit, joints in `(order_index, id)` order and rot before lin.
  Pin each axis past a bound by more than `LIMIT_TOL` (1e-9 rad or mm) to
  that bound as a driving row, then re-solve from the solved poses. Repeat
  until no axis is past a bound. Pins are never released, so the loop ends
  within the count of limited axes, and the order is deterministic. A pinned
  axis that other mates hold elsewhere becomes a conflict that names both.
  `at_limit` is true when an axis is driven onto a bound, pinned, or a free
  axis sits within `LIMIT_TOL` of a bound.
- **Driven values.** Documents refuses a value outside its limits
  (`joint_value_out_of_limits`, raw degrees against raw bounds). A request
  that carries one anyway is clamped to the bound when it compiles, so
  geometry never places a joint past a limit.
- **Seam rule (rotation limits).** A measured angle is known only modulo
  360°, so it is read on a branch `(c - 180°, c + 180°]`. With both bounds,
  `c` is their midpoint. An angle outside the limits then goes to the
  NEARER bound around the circle; the point exactly opposite the midpoint
  falls on the closed end and goes to the max. Limits of [150°, 210°]
  therefore accept 190° (reported as -170°), and 0° goes to 210° (reported
  as -150°). With [-90°, 90°], 180° goes to 90° and -179° to -90°. With one
  bound, `c` is the point of the allowed side nearest 0: a lone `max 90°`
  reads on (-180°, 180°], so 120° stops at 90° and -120° is free. A span of
  360° or more never clamps. `rot_deg` is still reported on (-180°, 180°].
- **Diagnosis.** When a conflict involves a joint, the message names each
  culprit by kind and id ("rigid joint … and coincident mate … cannot all be
  satisfied"). `conflicting_mates` lists both. Legacy-only conflicts keep
  their message.
- **Truth.** Golden `assembly-ball-planar`: planar driven onto its 90° max
  (at_limit) keeps the seed's in-plane (5, -3) and drops its half-turn tilt;
  a ball keeps C's quarter turn about X and puts its rim center on
  (25, 17.5, 20); DOF 6; all hand-derived, tolerance 1e-9.
  `test_assembly_joints_solver.py` covers DOF 0/1/1/2/3/3, the stops, the
  seam, the numeric limit path and named conflicts.

## 23. Plugins and building generators

**What working users do.** Onshape custom features (FeatureScript) are the
closest model: a feature declares typed, bounded inputs from which the dialog
is generated, sits in the feature list like any other, regenerates on edit,
and is pinned to the version of the document it came from; a newer version
only shows an update badge, and the user chooses to update. SketchUp's Medeek
Wall, Truss and Deck regenerate whole framed assemblies (studs, headers,
kings, jacks, cripples, rafters, trusses) from a few parameters and print
callouts and lists. Revit doors and windows are families hosted in a wall:
placing one cuts the opening, and moving it moves the cut. Chief Architect
and SoftPlan build wall, floor and roof framing from preferences and feed a
materials list; a member marked manual is kept on rebuild. SolidWorks
weldments draw structural members from a profile library and keep a cut list
grouped by standard, size, material and length. Fusion add-ins are Python
commands in a toolbar panel, but what they make is mostly dead geometry
(Fusion's custom-feature API is still a preview). What
feels seamless: the tool is in the toolbar with no install step, a form with
units, one tree entry, regenerate on any edit, openings that cut their host
and reframe it, a material per member, and a cut list that is always current.

**Decisions.**

- **A custom feature expands into base features.** A plugin registers a
  custom feature. Its inputs are stored in the feature tree; at rebuild a
  pure function expands them into base features (sketch, extrude, cut,
  pattern, boolean, new body). A plugin runs no kernel code, so it cannot
  make geometry the base tools could not. Members are separate bodies (no
  fuse), which avoids the whole-body booleans that dominate rebuild cost
  (§15).
- **Manifest** (pydantic, in `loft-wire`): `id` (`loft.deck`), `version`
  (semver), `title`, toolbar `group` (Build), typed `inputs` (length, angle,
  count, choice, profile, material, feature reference; units, default,
  bounds; each accepts a §20 expression, so parameters drive it), `expand`,
  and per-member metadata (role, profile, material, nominal size) for the
  cut list and mass. The web renders the form from the served manifest
  (`GET /api/v1/plugins`), so no form is hand-written per plugin.
- **Where it runs.** Plugins live in a kernel-free `packages/loft-plugins`
  that depends on `loft-wire` only. Documents expands them where it already
  resolves formulas (`evaluation_features`), so geometry receives base
  features only and never learns that plugins exist; only geometry imports
  the kernel. `loft-script` uses the same package to preview and test.
- **Hosting is by inputs, never by geometry.** A window names its host wall
  feature, an offset and a head height. Expansion is one pass over every
  custom feature's inputs, so a wall frames the openings it hosts wherever
  they sit in the tree, and nothing waits on a rebuilt face. Pick-based
  inputs (a deck ledger on a picked face) resolve through §14 first.
- **Stable ids.** An expanded feature's id derives from the custom feature's
  id and the member's role and index (`<id>/joist/3`), so picks on generated
  geometry keep their names across an edit.
- **Determinism and versions.** A stored custom feature pins `plugin_id` and
  `plugin_version`. The package keeps every released version's expander;
  a release that changes the expansion for any existing inputs is a new
  version, and goldens per version prove old ones byte-identical. Updating
  is explicit (an update badge, one undo step), as in Onshape. The last
  expansion is stored with the feature, so a part whose plugin is missing
  (a `.loft` opened on another server) still rebuilds, read-only, like the
  legacy extrude twist.
- **Bounds.** An expansion is validated by the same pydantic models and
  authoring checks as a user's features, and is capped (2 s of CPU per custom
  feature, with a 10 s wall-clock backstop for a plugin that sleeps; in size, by the part's 1,000-feature tree bound counted after
  expansion); over a cap is a typed error on that feature.
- **Security.** First-party plugins are reviewed code in the repo: no I/O, no
  imports beyond `loft-wire`, run in the documents process. Third-party
  plugins are Python too (founder, 2026-10-15: "It should be python code",
  as Fusion add-ins are). Unlike a Fusion add-in, which runs on the user's
  own desktop, a Loft plugin runs on a shared server, so it runs in a
  sandbox: a separate process with no network, file system or kernel, and
  time and memory caps. It gets its inputs and returns base features through
  the same `expand` contract as a first-party plugin.
- **Lumber.** US dimensional lumber (nominal inches) is the first library;
  metric CLS and European sizes come later (founder, 2026-10-15).
- **Decided while building the registry** (PLUGIN-REGISTRY, 2026-10-16):
  - _Storage._ A custom feature is an ordinary `features` row,
    `type: "custom"`, params `{plugin_id, plugin_version, inputs, expansion}`.
    No schema change and no migration. `custom` is in the authored union
    (`FeatureCreate`/`FeatureResponse`) but not in the base `Feature` union, so
    the geometry contract did not change.
  - _Member ids._ Feature ids are UUIDs on every wire, so the stable name
    `<feature-id>/<role>/<n>` travels as `uuid5` of that string. Duplicate and
    `.loft` re-mint carry the member ids with their feature. A later pick on a
    member is validated against the member's type, and its dependency edge
    goes to the custom feature's row.
  - _Units through names._ An input's name carries its unit, as a base field's
    does (`*_mm` length, `*_deg` angle, a count is an int). That lets a §20
    formula drive `/inputs/<name>` with no change to the expression code.
  - _Re-expansion._ Documents expands on every write and in every evaluation
    request. A `.loft` export or version refreshes the stored expansion. A
    failed re-expansion at evaluation keeps the stored members and sends them
    with an `input_error`, `parameter_value_invalid` with the plugin code in
    the message. Geometry's input-error codes are unchanged.
  - _Missing plugin._ A part whose plugin or pinned version this server lacks
    rebuilds from the stored expansion. The feature can be renamed or saved
    unchanged, and any other edit is `plugin_read_only`. An imported
    expansion's ids and references are checked even without the plugin.
  - _Caps._ The effective size cap is the evaluation request's
    `MAX_TREE_FEATURES` (1,000) on the whole tree counted AFTER expansion (a
    custom feature counts its members). Every write that can grow the tree
    checks it: create and edit a feature, a `.loft` import (versions
    included) and a version restore are `feature_limit_exceeded`; a
    parameter change whose re-expansion would overflow keeps the stored
    members. The evaluation request never exceeds it, whatever is stored: a
    custom feature that does not fit is sent as one member with an
    `input_error` naming `plugin_expansion_too_large`. The per-plugin
    `MAX_PLUGIN_EXPANSION` (5,000) is moot under it and stays only as the
    wire bound on a stored expansion (lowering it is a wire change). The 2 s
    CPU cap (thread CPU time, so a loaded server does not fail a cheap
    expansion) and the 10 s wall-clock backstop are checked per member as the
    expander yields, plus a final check: an
    in-process first-party plugin cannot be pre-empted, so the third-party
    sandbox must hard-kill.
  - _Members obey the write rules._ A stored member (with or without its
    plugin) may not be an `import` after a body or a deprecated extrude
    twist, and an edit whose re-expansion drops or retypes a member a later
    feature references is the delete's 409 `feature_has_dependents`.
  - _Twisted prism 1.0.0._ It expands to `[axis_plane/0]`, `path/0` and
    `sweep/0`. The path is placed exactly, with no kernel, when the profile
    sits on an origin plane or a chain of offset planes. A profile on any
    other plane is `plugin_input_unsupported`; use Sweep with twist there.
    Stored twisted extrudes are not migrated: they stay legacy rows and
    rebuild byte-identical.
- **Decided while building the deck** (DECK, 2026-10-17; Medeek Deck, Chief
  Architect and IRC R507 prescriptive practice):
  - _Members._ Each member is a plan rectangle on a shared `XY` level datum
    (one per distinct bottom elevation) extruded up as a new body, so joists
    along either axis and blocking need no per-member datum. Roles emit in
    the cut list's order (ledger, rim, beam, joist, blocking, post, deck,
    guard).
  - _Materials._ A member's metadata material is applied to its body at
    evaluation (`loft_wire.materials.with_member_materials`): the user's
    per-body override wins, then the member's, then the part default. It is
    derived per request and never written to the stored assignment.
  - _Support._ A ledger carries joist ends, so joists along the house need a
    freestanding deck (`plugin_input_unsupported` otherwise). Freestanding
    swaps the ledger for a house-side rim and a second beam at the same
    setback. Ledger and rims are cut from the joist size, tops flush.
  - _Beam._ The setback is outer edge to beam center (the cantilever). A
    dropped beam bears the joists; a flush one is level with them and the
    joists are cut at it. Posts run grade to the beam's underside, so post
    height follows from deck height, joist and beam (footings later).
  - _Decking._ Whole boards from the house side across the joists; the count
    is the fewest covering projection + overhang, so the last board may
    overhang more (B1: 2.125 in). The overhang also runs past both end joists.
  - _Guard_ (optional, off for B1 as the spec's volume excludes it): 4x4
    posts on the decking at every corner and where a side meets the house,
    at most 6 ft on center; 2x4 rails on edge, top 36 in above the decking
    and bottom 3.5 in above it; 2x2 balusters, no clear gap over 4 in.
  - _Units._ Inputs are mm on the wire and rounded to 1e-9 in inside, so a
    width typed as "16 ft" builds exactly 192 in.
- **Decided while building the wall** (STUD-WALL, 2026-10-17; Chief
  Architect, Medeek Wall and Revit):
  - _Placement._ A wall is a start point, a direction (degrees
    counterclockwise from +X, seen from above) and a length. The line is the
    exterior framing face and the framing lies to its right, so walls drawn
    clockwise round a building have their exterior outside, as Chief
    Architect and Revit expect (Revit's "Core Face: Exterior" location line).
    A `side` choice flips it (Revit's flip arrows). A base elevation lifts a
    wall onto a floor. Multiples of 90° use exact cos and sin, so an axis
    wall carries no 1e-16 noise.
  - _Height_ is plate to plate (underside of the bottom plate to the top of
    the top plate), Chief Architect's and Medeek's measure; studs are that
    less the plates (97.125 -> the 92.625 precut). The plates and studs are
    the stud profile, so a 2x6 wall is 5.5 deep.
  - _Layout_ from the start: 0.75, then on the spacing, an end stud flush,
    a layout stud that would overlap it dropped (the deck's joist rule).
    Plates butt at corners; lapped plates and corner assemblies are later.
  - _Members_ are plan polygons on shared level datums extruded up, as the
    deck's, in the cut list's order (stud, top plate, bottom plate); PT
    bottom plate and SPF studs and top plates by default.
  - _The openings seam._ The wall is laid out as pieces in its own frame
    (`wall_pieces`: u along, v across, z up) and only then placed
    (`WallFrame`). WINDOW-DOOR adds the hosted openings to that local list
    (kings, jacks, header, cripples, sill replacing the layout studs inside
    each rough opening; a door cuts the bottom plate) and gives `expand` the
    later features that name the wall as host. No stored wall has an
    opening yet, so that is additive to 1.0.0: no stored expansion changes.
    A roof or an opening reads a wall's geometry through `WallSpec`.
  - _Cut length of a turned wall._ The cut list measures each body in its
    own frame (CUT-LIST), so a 30° wall lists the same lengths; golden
    `plugin-wall-v1-144-30deg` matches an independent build123d script. Its
    STEP round trip moves the volume by 6e-4 mm³, which is OCCT's (a plain
    build123d twin drifts the same), so it carries a reviewed round-trip
    bound.
- **Decided while building windows and doors** (WINDOW-DOOR, 2026-10-17;
  Revit, Chief Architect, common platform framing):
  - _Hosting on the wire._ A `FeatureReferenceInput` may list `plugin_ids`
    (the picked custom feature's plugin) and be the manifest's one `host`
    input, as a Revit window family's host category is Walls. The form
    offers only walls; a host that is missing, later, not custom or another
    plugin is refused before the opening's plugin runs.
  - _The wall frames, the opening does not._ As Chief Architect's wall
    framing includes its openings, `loft.wall` builds the kings, jacks,
    header, cripples and sill; `loft.window` and `loft.door` expand to no
    member (the unit body is WINDOW-DOOR-UNIT). Their own expansion only
    checks that they fit their wall, so a refusal lands on their field.
  - _Hosted inputs, not expansions._ The registry gives a host the LATER
    features naming it (`ExpandInputs.hosted`: pin, name, resolved inputs).
    Nothing crosses the other way and expansions never cross, so there is
    no cycle and the order stays the tree's. The wall sorts its openings
    along itself, so the tree order of openings changes nothing.
  - _Writes._ Creating, editing (including a change of host), suppressing
    or deleting an opening re-expands its old and new hosts in the same
    transaction; a wall that cannot frame it refuses the write (422 naming
    the opening, or the delete's 409 when a referenced member would go).
    Editing a wall re-frames its openings, so shortening it under a door is
    refused. A suppressed opening is not framed, as any suppressed feature
    has no effect. A parameter that drives a door re-frames its wall even
    when the wall reads no parameter.
  - _Inputs._ Unit width and height plus a rough-opening allowance each way
    (door 2 x 2.5, window 0.5 x 0.5: B2's 38 x 82.5 and 24.5 x 36.5), the
    offset of the unit's center from the wall's start, a 2x6 to 2x12 header,
    and for a window the head height: the rough opening's top (the header's
    underside) above the wall's base, 82.5 by default so window and door
    heads align. A door's rough opening stands on the wall's base and the
    bottom plate is cut out of it.
  - _Members._ Kings full height outside jacks; the header is two plies on
    edge over the jacks at the wall's two faces (the spacer is not a
    member); top cripples, and for a window bottom cripples under a flat
    sill, at the layout centers inside the header and the rough opening.
    Any layout stud entering the framing is dropped. In the cut list a king
    is a "Stud" (the same precut, listed with the studs as buildings.md
    does) and both cripples are "Cripple"; their roles stay distinct so
    member ids hold.
  - _Fit._ An opening must keep its kings between the wall's end studs, its
    header under the top plate and a window's sill on the bottom plate, and
    two openings' framing may touch but not overlap; each refusal names the
    opening and the field to change.
  - _No float overlaps._ Every face two members share is computed once and
    used by both, and levels are shared by height rounded to 1e-9 in, so a
    sweep over positions and sizes finds no two members overlapping at all.
  - _Version._ The opening roles were added to `loft.wall` 1.0.0 without a
    new version, because no stored wall had an opening; its no-openings
    goldens are byte-identical.
- **Decided while building the roof** (ROOF, 2026-10-17; framing-square
  practice, Chief Architect roof framing and Medeek Truss rafter roofs):
  - _Pitch._ Rise per 12 of run, as a choice of 1/12 .. 24/12 shown as
    "6/12" (Medeek's pitch list). It is the smallest honest form of
    PLUGIN-PITCH-INPUT: no wire change, and the stored value
    (`rise_6`) reads as what it is. Half pitches and a formula-driven pitch
    need a ratio input kind (a wire change), left for when a user asks.
  - _Bearing._ The roof takes its bearing as numbers: the span between the
    walls' outer faces, the length along the ridge, the plate height and the
    plate width, with the walls at Y 0 and Y span (B2's frame, as the deck
    sits at the origin). Reading them from two picked Wall features waits for
    STUD-WALL's inputs (BACKLOG note ROOF-BEARING-WALLS).
  - _Members._ Each rafter is one side profile on a `YZ` plane at its X (an
    offset datum shared by the pair at that X), extruded its thickness as
    its own body; the ridge is its section on `YZ` run the length. Layout is
    the wall's: half a thickness from X 0, then every spacing, the far end
    rafter flush, a layout rafter that would overlap it dropped.
  - _Cuts._ The overhang is level, from the wall's outer face to the tail's
    plumb cut. The birdsmouth heel is on the wall's outer face; the seat takes
    the full plate unless the heel would pass 1/3 of the depth, then shortens
    from the inside. No overhang cuts the rafter flush at the wall line.
  - _Ridge._ Its top is flush with the rafters' top edge at its face (the
    sheathing plane touches it), and it must be at least as deep as the
    rafters' plumb cut (IRC R802.3), else `plugin_input_unsupported`.
  - _Cut length._ The cut list measures a rafter's overall length from its
    body (line length + depth x rise/12, a SolidWorks weldment's length); the
    line length (79.660) is checked on the STEP's faces in the golden test.
  - _Heel rule wording._ The 1/3 rule compares the vertical heel with the
    rafter's square-cut depth (5.5), not its plumb depth (6.149), so it is
    conservative: it shortens the seat a little before a framer would have to.
- **Decided while building the hip roof** (ROOF-HIP, 2026-10-17; Chief
  Architect's roof styles, Medeek's rafter roof types, framing-square hip
  practice in buildings.md):
  - _Style, not a new tool._ `loft.roof` 1.1.0 adds Style (Gable, the
    default, or Hip) and a hip size (2x8). Gable runs 1.0.0's own expander,
    so it is B2's roof member for member under the same ids; 1.0.0 stays
    registered and every stored 1.0.0 roof expands byte-identically. New
    roofs are inserted at 1.1.0.
  - _Jacks._ A jack is its side profile, run past the hip, intersected (a
    Boolean) with a vertical prism of its plan outline whose one slanted edge
    is the hip's side face. The cheek is then a plumb plane 45 deg in plan,
    which is exactly the cut a framer makes with the saw beveled 45 deg along
    the plumb line; on the top edge it reads 48.19 deg off square at 6/12
    (50.24 at 8/12), so the compound angle is modeled, not approximated.
    Jacks are laid out on the spacing outward from the ridge-end and king
    commons and framed while their short point clears the seat; a shorter
    layout point would be a tail jack, a later rung (ROOF-TAIL-JACKS).
  - _Hips._ A hip's side profile (top centerline the drop below the planes,
    so its edges lie in them) is sketched on a midplane datum between the YZ
    and an XZ plane through its corner, extruded symmetric its thickness,
    intersected with the box its double cheeks bound (the fascia corner, and
    the inside corner of the ridge-end and king commons), less the seat:
    everything below the plate inside both walls (a double heel, 3.556 on the
    centerline at 6/12). Dropped, not backed (ROOF-HIP-BACKING). The cutters
    are consumed by their Booleans, so mass, the body list and the cut list
    see members only.
  - _Refusals._ Hips shallower than the commons' plumb cut, and a length
    under span + one rafter thickness (the ridge-end commons would overlap;
    a pyramid is ROOF-PYRAMID), are `plugin_input_unsupported`. ROOF-OVERHANG
    -MIN: in 1.1.0 the overhang is 0 or at least 1/16 in (2.54e-8 mm broke
    the kernel); 1.0.0's released manifest is unchanged.
  - _No coincident faces._ A cutter's outline and a trimmed member's uncut
    profile run 2 in past every face they do not make, so no cutter face
    coincides with a member's (DECK's float class). A kernel sweep over seven
    roofs (1/12 to 18/12, spans 48 to 200, ridge-end commons touching, 16,
    19.2 and 24 o.c., overhangs 0, 1/16 and 36, 2x8 commons) finds one solid
    per member and no overlap.
  - _Numbers._ The product manager's hand numbers were checked in a kernel
    before use: an independent build123d script that builds each member
    another way (its plan prism cut to the slab between its two planes, less
    the seat) agrees with the closed form to 1.4e-6 mm^3 and with the plugin
    to 1e-4 per body. One printed overall length was off by rounding (the
    short jack, 29.236 from summed rounded parts; exactly 29.23549) and is
    corrected in buildings.md. The STEP round trip drifts 1.2e-4 / 2.3e-4
    mm^3 (OCCT rounding sloped coordinates; the twin drifts too and its ridge
    does not), inside the roof goldens' 1e-3 (ROOF-TWIN-DRIFT-TEST).
  - _Seam for ROOF-VALLEY._ The hip is built from a `Footprint`'s eaves and
    convex corners; 1.2.0 replaces the typed rectangle with the loop of the
    picked walls' outer faces, whose reflex corners carry valleys.
- **Decided while building the valley roof** (ROOF-VALLEY, 2026-10-17;
  Revit's Roof by Footprint, Chief Architect's roof from walls,
  framing-square valley practice in buildings.md):
  - _Picking walls is a wire input kind._ `loft-wire` gains
    `FeatureListInput` (`kind: "features"`): several earlier features of
    given types and plugins, stored in pick order as a list of `FeatureRef`,
    no repeats, an empty pick stored as no value. Documents materializes one
    dependency edge per pick (slot `inputs/<name>/<i>`), so a picked wall
    cannot be deleted under its roof. The form renders it as a checklist of
    the earlier walls; the viewport pick is a later nicety.
  - _1.2.0, additive._ `walls` and a valley size join 1.1.0's inputs. With
    no walls, Hip runs on the typed rectangle; with walls, the footprint is
    the loop of their outer faces: each wall end must meet exactly one
    perpendicular wall's line within a wall thickness (butted or not), the
    framing must face in, the plates be one height and one stud size. Gable
    on picked walls is refused (it needs Revit's per-wall "defines slope").
    1.0.0 and 1.1.0 expand byte-identically (their goldens pass untouched).
  - _Canonical shapes._ A rectangle or an L is mapped by an isometry onto a
    canonical one, framed there and mapped back, so every orientation and
    mirror frames the same members (a test turns B4 through all eight). The
    skeleton is closed form: the L's wider arm is a hipped rectangle; the
    narrower arm's ridge runs from its hipped end to the valley's top. Equal
    arms (B4) meet on one node, the wing ridge butting the main ridge's
    face and the valley double-cheeked into their inside corner. Unequal
    arms (B4's 48 wing): the wing ridge runs half a common past its node N1
    (a ridge-end common bears there), a hip runs from N1 to the main ridge's
    end, its foot wrapped round the wing ridge's top corner, and the valley
    ends in the inside corner of the wing ridge's face and that hip's.
    Refused: other shapes, arms under 48 in or less than 24 in proud, arms
    differing by 0 < d < 12 in, and a wider arm shorter than its width + t.
  - _Members from the plan._ Each plane's layout lines (commons every
    spacing from each ridge-end common's center, as B4 lists them; jacks
    outward) are clipped to the plane's face less the half thicknesses of
    what bounds it, and named by their ends: common, jack, valley jack,
    cripple. A cut is a vertical prism intersected with the side profile
    (1.1.0's jack construction), its outline built from half-planes in the
    member's own frame, so cheeks, double cheeks and the valley's V notch
    are one routine. A line whose valley cheek would cut its seat, or whose
    member would be under 2 in, is not framed.
  - _ROOF-HIP-TAIL._ Hip and valley tails are ripped parallel to the top
    to the depth at which the lowest edge meets the commons' undersides:
    plumb, the commons' 6.149 less the drop 0.265 on the centerline. The
    fascia line is straight (a hip's tail point and a valley's notch edges
    sit on it), the heel on the corner becomes the commons' 1.75 (1.485 for
    the valley), and each B4 hip and the valley lose 45.967 in³, so B4 is
    29 779.071 in³ against the hand 30 054.875 (which the independent
    script reproduces without the rip). The rip steps to full depth inside
    the walls, where the seat removes the step.
  - _Bounded._ A 1.2.0 roof of more than 160 members is refused (ROOF-HIP-
    SIZE); cutters stand on a datum below the lowest tail, not on Z 0.
  - _Numbers._ The PM's closed-form B4 numbers (52 members, 30 054.875,
    valley jacks 51.641 and 24.808, the cripple 24.461) held in an
    independent build123d script before use; the plugin matches it body for
    body (symmetric differences 0, the whole within 1.1e-4 mm³). A rafter
    profile's coordinates are emitted unrounded: rounding a plumb end to
    1e-9 in tilted a jack's top enough to move it 2e-5 mm³.
- **Decided while building the floor** (FLOOR-FRAME, 2026-10-17; Chief
  Architect's floor framing, Medeek Foundation, common platform framing):
  - _A rectangle, as a wall is a line._ Start corner, direction (degrees from
    +X), width along it and depth to its left, so the default floor is
    X 0..width, Y 0..depth, B2's frame. The base elevation is the top of the
    foundation (the sills' underside). Walls stand on the floor through their
    own base elevation, set to the joists' top (B5: 8.75); no wall input
    reads the floor, as hosting by inputs keeps the order the tree's.
  - _Framing._ Joists run along the depth by default, or along the width.
    Rims run the full length across the joist ends; the end joists are the
    other two sides, flush, between the rims. Rims and end joists are cut
    from the joist size, tops flush. Layout is the deck's and the wall's
    (half a thickness, every spacing, the far end joist flush, a layout
    joist that would overlap it dropped), in the floor's own copy so a deck
    or wall change cannot move a stored floor.
  - _Sill plates_ (on by default, PT 2x6, Chief's mudsill): laid flat under
    the rims and end joists, outer edges flush, butted as wall plates are:
    full length under the rims, between them under the end joists (B5: 2 at
    144, 2 at 109). Joists and rims default to SPF, as the wall's studs.
    Anchor bolts, sill gaskets, doubled joists under walls, openings,
    blocking and beams are later rungs.
  - _Ids by slot._ Member ids are `<feature>/<role>/<n>` with an integer `n`,
    so the floor picks `n` to name the place, not the rank: `joist/0` and
    `joist/1` are the end joists and `joist/k+1` the layout joist k spacings
    from the start. Widening adds joists after the ones it had, so a hole on
    any joist stays on it (WALL-MEMBER-RENUMBER is the same bug in 1.0.0's
    wall and deck, which count by rank). It needs no wire change.
  - _No float overlaps._ A layout joist within 1e-9 in of the end joist (the
    drop rule's slack) takes the end joist's face, so the pieces never
    overlap even by 1e-10. A plugin sweep of 400 random floors (any size in
    mm, every spacing, profile and direction) finds no pair overlapping by
    any amount; a kernel sweep of six floors (turned 30, -45 and 117.3 deg,
    along the width, a joist touching the end joist, no sill, 2x6 to 2x12)
    probes every pair whose boxes overlap at all and finds none.
  - _Numbers._ The PM's B5 figures (10 joists at 117, 20 030.25 in³;
    13 and 23 847.375 at 12 in o.c.) held in an independent build123d script
    of the spec's boxes before use, with no interference; the STEP matches
    that script solid for solid. Goldens `b5-floor-2x8-16oc`, `-12oc` and
    `b5-shed-walls-on-floor` (B2's walls on it, 45 631.875 in³).
  - _The subfloor seam_ (SHEATHING). The framing is a pure list of pieces in
    the floor's frame (`floor_pieces`), placed only at emission, and
    `FloorSpec.framing_top` is the joists' top. A 1.1.0 adds a Subfloor input
    and appends its panels at that height, moving no framing member, so 1.0.0
    stays byte-identical.
- **Decided while building the timber frame** (TIMBER-FRAME, 2026-10-17;
  Cadwork's and hsbCAD's joint tools, the SketchUp timber framing
  extensions, buildings.md B6):
  - _One placement cuts both members._ A joint is emitted after the
    members as base features: one rectangle sketch extruded twice, once
    as the tenon (a `boolean` union onto the beam, which consumes it) and
    once as the mortise cutter (subtracted from the post); one Ø1 circle
    extruded three times, two bores (subtracted from the post and from the
    beam) and the peg, a white oak member. Mortise and tenon are one box,
    and the peg and its holes one cylinder, by construction: coaxial with
    no tolerance to drift (the drawbore offset is not modeled). A test
    finds, on the STEP, exactly three hole walls on each peg's axis, two
    in the post's cheeks and one in the tenon, contiguous end to end.
  - _Clearance convention: line to line._ The tenon is exactly its mortise
    and the peg exactly its holes, as hsbCAD and Cadwork draw a joint with
    their clearances at zero; mating faces coincide and touch, no two
    bodies share volume (probed pairwise), and the bodies together are
    exactly the members' shoulder boxes. That is why one joint is 8 775
    in³ and B6 56 025. A shop's clearances are a later input
    (TIMBER-CLEARANCE).
  - _Sections._ `loft-wire` gains the S4S timbers 6x8 to 12x12 at PS 20's
    green sizes, 1/2 in under nominal (8x8 is 7.5 x 7.5), and the material
    white oak (NDS G 0.73 at 12 %, 759 kg/m³). Posts are square; a beam
    lies with its larger face vertical, flush with the frame's outside (an
    inner bent's tie beam centered), and may be no wider than its posts.
  - _Joints._ Tenons 1.5 thick, the beam's depth less 1.5 wide, 4 long,
    centered; the peg 2 in from the shoulder at the tenon's mid-height,
    through the post's full depth. An inner bent's post takes a girt from
    each side at one height, so those two tenons are each half the post
    less 1/4 in (3.5 in an 8x8), and under 3 in (the peg's 2 and a
    diameter) is refused. Girts sit wholly below the tie beams, so a
    post's mortises and bores never meet (an overlap sweep of five frames,
    up to 8 bents and 12x12 posts, checks it).
  - _Cut list._ Members carry metadata as every building plugin; a beam's
    length is measured with its tenons (137 for B6's tie beam, as a
    weldment cut list measures), and the peg's section is named "Ø1" with
    no stock length.
  - _Bounded._ 2 to 8 bents, width 6 to 40 ft, length 6 to 80 ft. Eight
    bents at the largest size are 44 joints, 573 features and an 11 s
    build (the hip roof's worst was 32 s of the gateway's 90), well inside
    the 1 000-feature tree.
  - _Numbers._ The product manager's arithmetic (8 775, 56 025, 58 725
    in³) held in an independent build123d script before any golden was
    recorded; the goldens' every mass property is the closed form (area
    5 025 + 14π in² for a joint), which the kernel meets to 1.2e-6 mm³ (the
    16-body sum's round-off).
- **Decided while fixing renumbered members** (WALL-MEMBER-RENUMBER,
  2026-10-17; SolidWorks, Fusion and Onshape reference handling, Chief
  Architect's framing):
  - _The bug._ 1.0.0 names a member `<role>/<n>`, n its order of emission.
    Moving B2's door 72 -> 48 turns the front wall's `stud/6` from the stud
    at 128 along the wall into the end stud at 143.25, and widening B1 turns
    `joist/12` from the end joist into the layout joist at 192. A Boolean
    subtract whose target is that member then cuts nothing, with no error
    (measured: the part reads 8 068.5 in³, the hole gone). SolidWorks and
    Fusion flag a reference that loses its entity and never rebind it to
    another; Onshape's queries identify a patterned instance by its place in
    the pattern, not by a running count; Chief Architect keys a framing
    member to its layout position so a manual edit survives a rebuild.
  - _Names, not ordinals._ `ExpandedMember` gains an optional `name`; a
    named member's id is `uuid5(<feature-id>/<role>/<name>)`. An unnamed
    member's id is unchanged, so every stored 1.0.0 expansion and every 1.0.0
    golden is byte-identical. A name is lowercase slash-separated segments,
    the first starting with a letter, so it never reads as an index.
  - _What a name says._ Wall 1.1.0: a layout stud by its slot (`start`,
    `slot/n` at n x spacing from the start, `end`), a cripple by the slot
    it stands at, an opening's kings, jacks, header plies and sill by the
    opening's feature id and their order in it (`opening/<id>/0`), the
    bottom plate by what starts it (`start`, `opening/<door-id>`), a top
    plate by its course, a section by its member (`stud/slot/8`) and a level
    by its height (`z/94.125`). Deck 1.1.0: joists by slot (and bay when a
    flush beam cuts them), blocking by the joist it follows, plies and posts
    by beam line (`outer/ply/0`, `outer/end`), boards by row, guard members
    by side and bay. A slot depends on the spacing alone, so nothing outside
    a member renames it. Posts and guard members are equally spaced: their
    number is a share of the length, not a place, so deck 1.1.0 still lists
    `post`, `guard_post`, `rail` and `baluster` as renumbered roles and the
    guard below refuses a move of a referenced one (the end post included).
  - _Copies._ A name can hold a feature id (`opening/<door-id>/0`), so
    duplicate and `.loft` import rewrite every name segment through the id
    map, and derive the member's new id from the rewritten name; the copy's
    stored expansion is then exactly its own re-expansion.
  - _1.1.0 is 1.0.0 renamed._ Same members, same order, same geometry, so
    the cut list and every golden's bodies are unchanged; a test proves it
    member for member over 14 wall and deck cases. New walls and decks are
    inserted at 1.1.0. Stored ones stay pinned (§23 "Determinism and
    versions").
  - _The 1.0.0 guard._ A plugin release lists its renumbered roles (every
    1.0.0 wall and deck role whose ordinal can pass to another member; not
    top plates, rims, the ledger or boards). Documents compares a referenced
    member's placement before and after a re-expansion: its feature with
    every reference into the expansion replaced by the referenced member's
    placement, the extrude distance left out. A changed placement under the
    same pin is 409 `feature_has_dependents` naming the referencing features,
    on a write to the wall or deck, on a door's or window's write, suppress
    or delete (its host re-expands), and on a parameter-table `PUT`. A taller
    wall keeps its studs' placements and is allowed. The check is
    conservative: a 1.0.0 joist that only grows longer is refused too,
    because an ordinal id cannot tell growth from a renumber.
  - _Parameter edits._ The parameter `PUT` now refuses a re-expansion that
    drops or moves a referenced member, as an edit of the feature does; it
    used to store it and leave the reference to fail at rebuild.
  - _No silent upgrade._ Re-pinning a 1.0.0 wall to 1.1.0 renames every
    member, so it is refused while a member is referenced (the existing
    vanished-member 409). Rebinding by (role, index), which 1.1.0 keeps
    identical to 1.0.0's for the same inputs, is WALL-UPDATE-REBIND.
  - _Openings and roofs._ Doors, windows and the 1.2.0 roof read a wall's
    stored inputs (`WallSpec`), which 1.1.0 keeps, so they host in and bear
    on a 1.1.0 wall as on a 1.0.0 one. An opening checks its fit by its
    wall's release rules.
  - _Coincident faces._ 1.0.0 decides which layout studs an opening replaces
    with exact float comparisons, so two faces that meet exactly in decimal
    (400 mm centers, a 600 mm door) differ by an ulp and a touching stud is
    dropped or a cripple is lost: 203 of 2 044 constructed touching cases.
    1.1.0 counts faces within 1e-9 in as touching and matches exact
    arithmetic in all of them. The deck's comparisons already carried 1e-9.
  - _Goldens._ `b2-walls-v1.1-hole-stud-128` / `-door-moved-24` and
    `plugin-deck-v1.1-b1-16ft` / `-20ft-hole-end-joist` are the 1.0.0 goldens'
    bodies at 1.1.0 with the hole, derived from the base goldens' hand
    numbers and the cylinder's closed form; the kernel meets them to
    1.7e-6 mm³. The hole is a Boolean subtract because the Hole feature cuts
    the ACTIVE body (the last one built), not the picked face's body
    (HOLE-ACTIVE-BODY).
- **Decided while fixing renumbered roof members** (ROOF-MEMBER-RENUMBER,
  2026-10-18; the wall's rules above, Chief Architect's and Medeek's rafter
  layout from a ridge end, framing-square practice):
  - _The bug._ `loft.roof` 1.0.0-1.2.0 number members in emission order.
    Lengthening B3 by one spacing (144 -> 168) turns 1.2.0's `common/3` from
    the front ridge-end common at X 60 into the left king common (a back
    common is emitted first); the 1.0.0 gable's `rafter/12` passes from the
    front end rafter to a layout rafter.
  - _1.3.0 is 1.2.0 renamed._ Same inputs, members, order and geometry
    (a test proves it member for member over ten gable, hip and L cases),
    every member named; new roofs are inserted at 1.3.0.
  - _What a name says._ A PLANE by the way its wall faces in the world
    (`front` is -Y, `left` -X; `_notch` for the two walls at an L's inside
    corner), never by the canonical frame or the pick, so picking the walls
    in another order, or redrawing them, renames nothing, and no name embeds
    a feature id (copies and imports re-mint ids whole). A common by its slot
    on the ridge layout from the ridge-end common, the layout's origin as a
    framer measures it (`front/ridge/start`, `.../ridge/slot/n`,
    `.../ridge/end` for the flush far one); a king by its plane
    (`left/king`); a jack, valley jack or cripple by the hip it runs to and
    its count on the spacing from the end common (`front/left/1`); a hip,
    valley or ridge by the two planes it divides (`back/left`); the gable's
    rafters by side and slot (`front/slot/3`, `front/end`). Sections,
    cutters, trims and midplanes are named after their member, offset datums
    by base, offset (to 1e-9 in) and flip (`yz/59.25`). Nothing is numbered
    by count, so a length, overhang or pitch change keeps the name of every
    member that stays; members of the far end keep theirs and move with it.
  - _The guard._ 1.0.0-1.2.0 list their renumbered roles (1.2.0: all but the
    valley; 1.1.0: all but its four corner hips and its ridge; 1.0.0:
    planes, sections, rafters), so WALL-MEMBER-RENUMBER's placement check
    refuses an edit to an old roof that moves a referenced member. It also
    refuses a pitch edit when a rafter is referenced: its profile moves.
    A write to a wall now re-expands the roofs that pick it and runs the
    same check (a roof the new walls cannot frame still reports that at
    rebuild, so a wall can be redrawn in steps).
  - _Coincident layout lines._ An L's wing jacks are laid out from the king
    toward the narrow arm's ridge end, and where that lands on the flush
    ridge-end common (arms differing by twice a multiple of the spacing) it
    can arrive an ulp off; 1.2.0 deduplicated positions exactly and framed
    two coincident commons (25 of 64 constructed footprints). 1.3.0 counts
    lines within 1e-9 in as one, the first series (king, ridge layout,
    jacks) naming it. No other comparison in the roof layout drops or
    doubles a member: the rest carry 1e-9 or wider margins.
  - _1.2.0 fixed in place_ (ROOF-L-DOUBLED-COMMON, 2026-10-21, as
    HOLE-ACTIVE-BODY fixed stored holes): every evaluation re-expands a
    stored roof, so 1.2.0 itself now frames one common there. It still lays
    the twin out and numbers it (indices are 1.2.0's ids), then drops the
    twin's own features (its section and body), so every other member keeps
    its id and the survivor is the line 1.3.0 keeps. A feature that named
    the twin finds no body (`reference_unresolved` on the twin's id), as
    SolidWorks flags a dangling reference; it is never rebound to the
    survivor, which has its own id. A later write to that roof is refused
    (409) while the reference stands, as for any member a re-expansion
    removes. Golden `l-hip-16oc-v1.2-one-common`: 45 bodies, the old
    expansion less one common of 383.727405 in^3 (closed form and an
    independent script), no interference, one Common fewer in the cut list;
    every other roof golden byte-identical.
  - _Goldens._ `b3-hip-v1.3-hole-common` / `-168-hole-common` and
    `b3-hip-v1.3-hole-jack` / `-8-12-hole-jack`: B3 at 1.3.0 with a 1 in
    hole through the front ridge-end common (lengthened by 24) and through
    the jack at X 36 (re-pitched to 8/12). Derived from `b3-hip-6-12` and
    `-8-12` (1.1.0) less ROOF-HIP-TAIL's rip, which on B3 is a sheared prism
    under each hip's tail, vertical thickness P_hip - (P_common - drop) over
    a 1.5 x 12 sqrt 2 plan (45.967 in³ at 6/12, as B4's), plus a pair of
    commons and 24 in of ridge, and the bore; the kernel meets them to
    1.2e-7 mm³.
- **Decided while building the floor** (FLOOR-FRAME, 2026-10-17; Chief
  Architect's floor framing, Medeek Foundation, common platform framing):
  - _A rectangle, as a wall is a line._ Start corner, direction (degrees from
    +X), width along it and depth to its left, so the default floor is
    X 0..width, Y 0..depth, B2's frame. The base elevation is the top of the
    foundation (the sills' underside). Walls stand on the floor through their
    own base elevation, set to the joists' top (B5: 8.75); no wall input
    reads the floor, as hosting by inputs keeps the order the tree's.
  - _Framing._ Joists run along the depth by default, or along the width.
    Rims run the full length across the joist ends; the end joists are the
    other two sides, flush, between the rims. Rims and end joists are cut
    from the joist size, tops flush. Layout is the deck's and the wall's
    (half a thickness, every spacing, the far end joist flush, a layout
    joist that would overlap it dropped), in the floor's own copy so a deck
    or wall change cannot move a stored floor.
  - _Sill plates_ (on by default, PT 2x6, Chief's mudsill): laid flat under
    the rims and end joists, outer edges flush, butted as wall plates are:
    full length under the rims, between them under the end joists (B5: 2 at
    144, 2 at 109). Joists and rims default to SPF, as the wall's studs.
    Anchor bolts, sill gaskets, doubled joists under walls, openings,
    blocking and beams are later rungs.
  - _Ids by slot._ Member ids are `<feature>/<role>/<n>` with an integer `n`,
    so the floor picks `n` to name the place, not the rank: `joist/0` and
    `joist/1` are the end joists and `joist/k+1` the layout joist k spacings
    from the start. Widening adds joists after the ones it had, so a hole on
    any joist stays on it (WALL-MEMBER-RENUMBER is the same bug in 1.0.0's
    wall and deck, which count by rank). It needs no wire change.
  - _No float overlaps._ A layout joist within 1e-9 in of the end joist (the
    drop rule's slack) takes the end joist's face, so the pieces never
    overlap even by 1e-10. A plugin sweep of 400 random floors (any size in
    mm, every spacing, profile and direction) finds no pair overlapping by
    any amount; a kernel sweep of six floors (turned 30, -45 and 117.3 deg,
    along the width, a joist touching the end joist, no sill, 2x6 to 2x12)
    probes every pair whose boxes overlap at all and finds none.
  - _Numbers._ The PM's B5 figures (10 joists at 117, 20 030.25 in³;
    13 and 23 847.375 at 12 in o.c.) held in an independent build123d script
    of the spec's boxes before use, with no interference; the STEP matches
    that script solid for solid. Goldens `b5-floor-2x8-16oc`, `-12oc` and
    `b5-shed-walls-on-floor` (B2's walls on it, 45 631.875 in³).
  - _The subfloor seam_ (SHEATHING). The framing is a pure list of pieces in
    the floor's frame (`floor_pieces`), placed only at emission, and
    `FloorSpec.framing_top` is the joists' top. A 1.1.0 adds a Subfloor input
    and appends its panels at that height, moving no framing member, so 1.0.0
    stays byte-identical.
- **Decided while building sheathing** (SHEATHING, 2026-10-17; Chief
  Architect's wall and floor structure layers, Medeek's sheathing options):
  - _An option on the host, a new version each._ `loft.wall` 1.2.0 adds
    Exterior sheathing (None by default, 7/16 OSB, 15/32 plywood) and
    `loft.floor` 1.1.0 adds Subfloor (23/32 plywood by default, or None).
    Each new version's expansion is the previous version's, member for
    member (the wall's is WALL-MEMBER-RENUMBER's place-named 1.1.0, the
    floor's 1.0.0), then the panels on their own roles (`sheathing_plane`/
    `_section`/`sheathing`, `subfloor_level`/`_section`/`subfloor`), so
    upgrading the pin keeps every framing id and level, and an unsheathed
    1.2.0 wall is a 1.1.0 wall byte for byte. The panels read only the
    wall's spec and its openings, never the stud layout, so wall.py is
    unchanged.
  - _Panels are named by place_, as 1.1.0 names studs: `exterior/<col>/<row>`
    (the 48 in strip from the wall's start, and the piece of it from the
    bottom where an opening cuts it in two) and `row/<r>/<c>` for the
    subfloor, with their sections and planes, so moving a door keeps every
    panel's id on the panel at that place.
  - _Wall panels._ The full wall height (base of the bottom plate to the top
    of the top plate) on the exterior face, outside the framing, 48 in wide
    from the wall's start with the last cut to the end. Every hosted door's and window's rough opening is cut out; an
    opening inside a panel is a hole, one across a panel joint notches both,
    and a panel an opening cuts in two is two panels. A panel's outline is
    the panel rectangle less the openings, traced as a rectilinear region on
    the cut edges, so each corner is an input coordinate.
  - _Wall planes._ An axis wall's panels are sketched on `XZ` or `YZ` offset
    to the face (exact) and extruded outward; any other direction on a plane
    through +Z at the outward normal's angle from `YZ`, offset to the face. A
    kernel sweep (30 and 117.3 deg walls with a door and window across panel
    joints, a window hole, a left-side wall, turned and width-joisted floors)
    finds every panel valid and no shared volume with the framing.
  - _Subfloor._ 4x8 panels on the joists' top, the long edge across the
    joists, rows 48 along the joists from the start and every other row
    starting with a 48 piece (staggered 4 ft); the floor's edges cut the last
    panels. Walls standing on a sheathed floor take the subfloor's top as
    their base elevation (B5: 9.46875).
  - _Sheet goods_ (`loft_wire.sheet_goods`): a product is a material at a
    nominal thickness (APA panels are built to it), with the 4x8, 4x9 and
    4x10 sheets; OSB 641 and plywood 577 kg/m³ (40 and 36 lb/ft³). The cut
    list measures a panel (thickness its thinnest extent, net area its volume
    over that) and cuts it from the shortest sheet covering its other two
    extents; panels group by product, material and sheet, and a line buys
    ceil(net area / sheet area) sheets, Chief Architect's count.
  - _Outside corners are lapped_ (SHEATHING review, WALL-SHEATHING-CORNER):
    butted corners left 3.9375 in of bare end grain at each B2 corner and the
    count a sheet short. Where wall B butts wall T (B's end on T's interior
    face, B's face flush with T's end, square, same base), B's plane carries
    a rip T's depth plus T's sheathing thickness wide past B's end, in B's
    product, as Chief Architect runs one wall's sheathing past the corner.
    An expansion sees only earlier features, so the later wall of the two
    emits it, and the rip is the same in any tree order. Lone walls and other
    joints keep butt ends. Openings within 1/8 in of a joint snap to it (the
    trade's minimum rip).
  - _Numbers._ The BACKLOG's figures held in an independent exact-rational
    script before use (12 panels, 45 893 in², 9 sheets); with the corners
    lapped, re-derived the same way, B2's walls are 16 panels, 47 422.71875
    in², 20 747.439453125 in³ and 10 sheets of 4x9; B5's subfloor 6 panels,
    12 420 in³, 4 sheets of 4x8 (3.75). Golden `b5-shed-sheathed` (B5's
    sheathed floor and B2's sheathed walls with the door and window on it,
    82 139.814453125 in³) matches that script and
    a build123d one (panels as boxes less the openings) solid for solid, with
    no interference.
- **Decided while building the outline** (BUILDING-OUTLINE, 2026-10-22;
  Chief Architect's floors and roofs from the exterior wall loop, Revit's
  walls on picked lines and Roof by Footprint with "Defines Slope"):
  - _One sketch, read without a solver._ Plugins run in documents, which
    has no sketch solver (§2), so `loft_plugins.builtin.outline` reads the
    loop from the sketch's constraints in closed form: the non-construction
    lines close one loop (ends joined by `coincident`, read symbolically),
    each is horizontal or vertical (directly, or through parallel,
    perpendicular or collinear), and the corners are the unique solution of
    the linear system the constraints make (fixed points, the origin
    included; line lengths; horizontal and vertical point distances;
    point-to-line distances; equal; collinear; midpoint; symmetric about an
    axis line), in exact rationals of the stored values, a length's sign
    taken from the drawing as the solver keeps it. The loop must be FULLY
    DEFINED by those, or it is refused naming what to add: a solver leaves an
    under-defined sketch near its stale drawing, which no closed form can
    reproduce, and a wall off the sketch the user sees is wrong geometry.
    Other constraints are not read; with the loop fully defined they can only
    agree or make the sketch itself fail. Dimension values are the stored,
    documents-resolved ones (§20), so a dimension edit re-reads the outline
    in the same rebuild. Lines run along the sketch axes in this rung; a
    turned house needs angle dimensions read (OUTLINE-ANGLES).
  - _The outline is the framing's outside face_, walked clockwise from the
    sketch's first line (the framing on each line's right, §23 "Placement").
    `loft.wall` 1.3.0 frames one wall per line: lines along the first line's
    direction run THROUGH (to an outside corner, a wall's depth past an
    inside one), the others FIT BETWEEN (a depth short of an outside corner,
    to an inside one). B2's and B7's corners. Each wall is a 1.2.0 wall of
    its spec, its members named under its sketch line (`e3/slot/2`), so a
    member keeps its id when another wall changes, as an opening move keeps
    it (WALL-MEMBER-RENUMBER). Outline sheathing laps the fitted wall past an
    outside corner (WALL-SHEATHING-CORNER's rip) and at an inside corner stops
    the through wall's at the corner and starts the fitted wall's the
    sheathing's thickness clear, so no two panels overlap.
  - _On floor_ (SHEATHING-WALL-BASE): a wall stands on a picked
    `loft.floor`'s top, its subfloor's when it has one, read from the floor's
    inputs (hosting by inputs, no member read).
  - _Floor_ 1.2.0 fills a rectangular outline, its width along the first
    line walked counter-clockwise (the inside on its left): B7's floor is the
    typed floor exactly. Other shapes later (FLOOR-OUTLINE-SHAPES).
  - _Openings_ 1.1.0 name their wall of an outline by its line
    (`wall_segment`, a new wire input kind `segments`: sketch line ids of the
    outline another input leads to). 1.0.0 openings cannot sit in an outline
    wall; nothing stored is affected, as outline walls are new.
  - _Roof_ 1.4.0: Defines Slope is a `segments` pick of the outline wall's
    lines. Gable: two opposite walls of a rectangle, the ridge between and
    parallel to them, the plate read from the walls, placed anywhere and
    along X or Y (rafters on `XZ` planes along Y); at the origin along X it
    is 1.3.0's gable byte for byte. Hip: every wall (empty is every wall, as
    Revit's default), 1.3.0's hip on the outline's corners. One wall, two
    adjacent or three are later rungs (shed, Dutch gable, ROOF-GABLE-END-HIP).
  - _The tails cross the wall sheathing._ The heel is on the framing's
    outside face, so a 12 in tail passes through the eave wall's OSB below
    the plate's top: the round's typed B7 shares 43.1005859375 in^3 between
    its 26 tails and the OSB (36 interfering pairs). Framers notch the
    sheathing round the tails, as a Revit wall attached to the roof is cut
    by it: 1.4.0's gable cuts each tail's own side profile, its thickness,
    from exactly the panels it crosses (Objects To Cut, `cutter` members).
    The panel then meets the rafter face to face. A hip on sheathed outline
    walls is refused until its hips and jacks are notched too
    (ROOF-HIP-SHEATHING-NOTCH: 1.5.0, below).
  - _Re-expansion follows picks of picks_: a write re-expands the features
    picking it and theirs in turn, so one dimension edit stores the walls',
    floor's and roof's new expansions in the same write; every evaluation
    re-expands everything anyway.
  - _Numbers._ B7 on its outline is the QA-B7-HOUSE round's typed build
    member for member (217 bodies) but for the 26 notches: 264 895.4795 less
    43.1005859375 = 264 852.3788656 in^3 (analytic: the boxes and panels in
    exact rationals, the rafters by the shoelace), no interference, the
    round's 23 cut-list lines and $2,868.87 (§27). An independent build123d script
    of B7 typed from buildings.md matches the STEP solid for solid, at 288 and
    at 336 (234 bodies). Golden `b7-outline`.
- **Decided while measuring openings from either end** (OPENING-FROM-END,
  2026-10-23; Revit's and Chief Architect's temporary dimensions read from
  either wall end, and an opening stays put in plan when the far end moves):
  - _Measured from._ `loft.window` and `loft.door` 1.2.0 add `measure_from`
    (Start, End or Center of the host wall, or of its wall of an outline)
    before the distance, `offset_mm`, which now runs from that point to the
    unit's center: the wall's length less it from the End, half the length
    plus it from the Center (signed, positive towards the end, so its bounds
    are -960..960 in). End and Center are rounded to 1e-9 in, as every
    opening coordinate is; Start is the distance itself, so 1.0.0 and 1.1.0,
    which have no `measure_from`, frame byte-identically (`b7-outline`,
    the B2 goldens). The wall reads the reference for every hosted opening,
    and an outline wall measures on its own wall's spec (a fitted wall's
    ends are the through walls' inside faces, where its framing stops).
  - _A new opening measures from the end nearer the part origin_, so a house
    dimensioned from its origin corner keeps its openings when it grows. That
    is a WRITE-TIME choice, not a stored rule: a rule re-read on every
    rebuild would flip the reference, and move the opening, when the house
    moves past the origin. The choice is the input's default, `nearer`
    ("Nearer the origin"), and documents STORES the end it picks
    (`Plugin.settle`, `loft_plugins.settle_inputs`, run on every write after
    the formulas resolve). A tie is the start. A stored opening never holds
    `nearer`; the expander resolves it the same way if handed one (a script's
    preview), so the two can never disagree.
  - _Numbers._ B7 at 1.2.0 placed as a user does (every opening at its
    default) is `b7-outline` body for body; the left window moved 60 -> 84
    and the house grown to 336 is 1.1.0 with the three front offsets re-typed
    from X 336 (252, 192, 108), and the independent script's at 336 with the
    window at X 84: 234 bodies, 298 348.0666597928 in³ (the same members as
    at 60: the move swaps which layout studs are cripples, 272/288 for
    240/256, and which is dropped under a king, 256 for 272). Golden
    `b7-front-wall-from-end`.
- **Decided while notching hips and stored roofs** (ROOF-HIP-SHEATHING-NOTCH
  and ROOF-THROUGH-SHEATHING-UPDATE, 2026-10-23; framers' notching, Revit's
  roof cutting an attached wall, Fusion's out-of-date marker and Revit's
  family reload on request, the product manager's call of 2026-10-23):
  - _1.5.0 notches the walls it bears on._ `loft.roof` 1.5.0 is 1.4.0's
    members, then one cut per member that meets a picked wall's sheathing:
    the member's own section, extruded as the member is (one side for a
    common or jack, symmetric for a hip), cutting exactly the panels it
    overlaps (Objects To Cut). This covers a hip on an outline wall (1.4.0
    refused it) and a hip on picked single walls (1.2.0 on), as well as a
    gable on an outline (1.4.0's notches, byte for byte). A roof on its typed
    bearing picks no walls and is 1.3.0's exactly. New roofs are inserted at
    1.5.0. 1.0.0-1.4.0 are unchanged.
  - _Measured on the expansions, never the layouts._ `roof_sheathing` reads
    each roof body from its members: a side profile on an axis plane, or on
    a midplane extruded symmetric, and the plan prisms that trim it. Each
    panel is read as a box with its openings. The shared volume is exact:
    the profile clipped to the panel's height, its area across the panel's
    plan integrated over the member's thickness. That area is quadratic
    between the stations where a bound passes a profile corner, so Simpson's
    rule on each piece is exact. The same code measures any roof release on
    any wall release.
  - _Each notch removes only the overlap._ The cut is the untrimmed sweep,
    so a pair is notched only where no trim acts inside the panel's plan:
    every intersect prism holds it, and no seat meets it. Elsewhere the roof
    is refused, never notched wrong: a hip with an overhang under the
    sheathing's thickness (its cheeks then cut inside the OSB), or a valley
    cheek inside the OSB (ROOF-VALLEY-SHEATHING-NOTCH). B4-like Ls frame.
  - _Stored roofs are warned, never changed._ Documents measures every
    stored roof against every earlier wall's sheathing, less what its own
    cuts notch, and the feature carries `roof_through_sheathing`, which names
    the volume and the pairs. When the roof picks its walls and a newer
    release exists, it names that release (`update_to`). The editor shows it
    with "Update to 1.5.0": an ordinary edit of the pin with the same inputs,
    which Ctrl+Z undoes. A roof on its typed bearing (1.0 or 1.1, or any
    later release left typed) gets the warning only. The QA round's typed
    B7 gable is one of these: 43.1006 in³ over 36 pairs, warned, with no
    update; B7 on an outline is the fix.
  - _Numbers._ B3's hip on B2's sheathed walls shares 33.2551166 in³ with
    the OSB over 30 pairs: 22 tails of 1.5 x 1/2 x (3.5 x 7/16 + (7/16)² / 2)
    = 1.22021484375, and 4 corners where the hip's ripped tail crosses both
    walls' OSB, 2√2 a s heel - k s a² + √2 k a s² = 1.602597506 (a 0.75, s
    7/16, heel 1.75, k 1/2). The kernel removes 33.25511658665 against that
    closed form's 33.25511658666. Golden `b3-outline-hip-sheathed` (91
    bodies, 61 685.4948 in³) matches an independent build123d script solid
    for solid, its panels being each OSB box less the roof members that meet
    it, with no interference.
- **Decided while drawing window and door units** (OPENING-UNITS,
  2026-10-23; Chief Architect's and Revit's window and door families are
  picked by type, which for US units is the call size, and draw the unit in
  the hosted opening):
  - _Call size._ Four digits, feet and inches of the width then the height:
    `3040` is 3'0" x 4'0", `3068` 3'0" x 6'8" (`loft_wire.opening_units`;
    windows 2020-6040, doors 2068-3068 and 3080). For a window the code names
    the UNIT (B2's and B7's typed 24 x 36 and 36 x 48 units); for a door the
    SLAB a prehung unit hangs. Makers differ (some vinyl lines call a window
    by its rough opening, and some makers use their own codes), so a maker's
    catalog states its own sizes and rough openings; Loft's built-in one
    follows the B2/B7 references.
  - _Rough openings, standard framing practice:_ a window's is the unit plus
    1/2 in each way (the shim space window makers' installation instructions
    call for: 1/4 in a side), a door's the slab plus 2 in wide and 2-1/2 in
    tall (two 3/4 in jambs, shims, the head jamb and the threshold), the
    common framing rule of thumb. Sources: B2's spec (buildings.md, 24.5 x
    36.5 and 38 x 82.5) and `loft.window`/`loft.door` 1.0.0's defaults, which
    recorded the same rule (§23, WINDOW-DOOR). Because these are exactly
    1.0.0-1.2.0's default allowances, a picked size frames byte-identically
    to the same size typed.
  - _Release._ `loft.window`/`loft.door` 1.3.0 add Size (the catalog
    codes, default 3040 and 3068, and Custom, which reads the 1.2.0 typed
    size and allowances, now labeled Custom) and Unit ("Frame and glass" /
    "Frame and slab", or "Rough opening only"). The wall reads a hosted
    opening's rough opening through one function (`wall.unit_size`), so
    every wall release frames a 1.3.0 opening, and 1.0.0-1.2.0 openings
    have no `size` and frame as before.
  - _Drawing convention_ (not a maker's section, as a family's default
    geometry is not): a window is a frame 2 in wide round the glass and
    3-1/4 in deep (a vinyl new-construction frame), its outside face on the
    framing's exterior face, and one 1/4 in pane (two 1/8 in lites of glass,
    as mass) centered in that depth; the unit is centered in its rough opening.
    A door is a frame of 3/4 in jambs and head and a 1-1/4 in threshold, the
    framing's depth deep, round a 1-3/4 in slab at the exterior face, centered
    across the opening and standing on the wall's base. The unit is inside
    the rough opening with the shim gap all round (a door's at the sides and
    head), so it never touches framing or sheathing. Each body is sketched on
    a plane parallel to the wall face (the face plane offset into the wall:
    the `XZ`/`YZ` datum on an axis wall, the face's turned plane on any other)
    and extruded inward as a new body.
  - _Materials and mass:_ `pvc` (rigid PVC, 1400 kg/m³; the frame body is
    the frame's envelope, so it weighs as solid PVC, an upper bound on a
    hollow extrusion) and `glass` (soda-lime, 2500 kg/m³) join the library;
    a door's frame and slab are SPF (a solid wood slab).
  - _Cut list and price:_ a unit is bought whole, so its bodies are one
    piece: `MemberMetadata.unit` (`kind`, `key`, `counted`) marks every body,
    the cut list lists the unit on its counted body (the frame) and skips the
    rest, grouping by system (Walls, the opening plugin's, as CUT-LIST-PANEL
    lists a hosted opening's members), kind, key, size and material into one
    Each line (`Window 3040 x 3`). The price book keys it like lumber: material (the
    frame's) and profile `window_3040`, unit Each, no stock length or sheet.
    A custom size has no key and stays unpriced. The field is absent unless
    set, so every stored expansion and golden members.json reads as before.
  - _Numbers._ B7 with its six openings picked by size (3068, 3040 x 3,
    2030 x 2) frames b7-outline's 217 bodies exactly and adds 12 unit bodies,
    12 064.5 in³ by hand (3 x 1392 + 2 x 888 + 6112.5): 229 bodies,
    276 916.8788656 in³, no interference; the cut list gains Door 3068 x 1,
    Window 3040 x 3 and Window 2030 x 2, each one priced line. Golden
    `b7-units`.
  - _A maker's line_ is a catalog (`OpeningUnitSize` rows) fed to the same
    Size choice; the built-in openings read the built-in catalog. Wiring a
    maker plugin id into the wall's hosted-opening lookup is not built yet.
- **Decided while turning the floor's joists** (FLOOR-JOIST-SPAN,
  2026-10-23; Chief Architect frames a floor across its shorter span with a
  joist-direction arrow you can turn, Revit's floor has a picked span
  direction):
  - _Joists bear on._ `loft.floor` 1.3.0 replaces Joist direction, in place,
    with Joists bear on: Long walls (the default), Front and back, or Left
    and right, the walls under the rims. Long walls bears on the longer pair
    so the joists span the shorter way, as framers frame it; a square bears
    on the front and back. One input serves a typed rectangle (front and
    back are the width's edges, which is world -Y and +Y at direction 0) and
    an outline (the walls facing -Y and +Y, the world sides walls are named
    by). B5's default 144 x 120 floor is unchanged: its long walls are the
    width's.
  - _The rectangle from its corners._ 1.2.0 took the width along the
    outline's first line, so B7 drawn from a corner up its side framed 24 ft
    2x10 joists. 1.3.0 reads the start corner as the least X and Y, the
    width along +X and the depth along +Y, so every drawing of one rectangle
    (any corner, either way round) frames the same members with the same
    ids. Where 1.2.0 read B7's Rectangle-tool drawing it is 1.2.0's floor
    byte for byte.
  - _Stored floors._ 1.0.0-1.2.0 are untouched and pinned by their goldens;
    a 1.3.0 refuses the retired `joist_direction` input as any unknown
    input. A wall on a 1.3.0 floor reads its top through the same rewrite.
  - _Numbers._ B7's floor (288 x 192, 2x10 at 16, PT 2x6 sills, 23/32
    subfloor) on Long walls: 19 joists at 189, rims at 288, sills 2 at 288
    and 2 at 181, 14 panels, 105 299.625 in³. On Left and right: 13 joists
    at 285, rims at 192, sills 2 at 192 and 2 at 277, 15 panels,
    104 217.375 in³. Both by hand in exact rationals, matched by an
    independent build123d script on STEP, no interference. Goldens
    `b7-floor-long-walls` and `b7-floor-left-right`.
- **Decided while filling a 2x6 wall's header** (HEADER-PLIES, 2026-10-23;
  IRC R602.7 and Table R602.7(1), common platform framing, APA's Advanced
  Framing guide for the insulated header):
  - _Practice._ A built-up header is the wall's thickness, so both faces
    of the wall are flush for sheathing and drywall. The IRC sizes headers
    by span as plies of 2x lumber (Table R602.7(1)'s "2-2x8", "3-2x10"). In
    a 2x4 wall, two plies with a 1/2 in plywood spacer make the 3-1/2 in
    (1.5 + 0.5 + 1.5). In a 2x6 wall, framers use three plies with two
    1/2 in spacers (1.5 + 0.5 + 1.5 + 0.5 + 1.5 = 5-1/2 in), or two plies
    with rigid foam between (an insulated header, which trades a ply for
    R-value). 1.0.0-1.3.0 framed two plies at the faces in every wall,
    which is right in 2x4 and leaves a 2-1/2 in void in 2x6.
  - _Where the choice lives._ On the opening, as a Header build next to the
    header's size: Chief Architect's door and window specifications carry
    an opening's header settings, and the header's depth was already
    per opening (sized by the span). The wall still frames it, and stored
    walls need no new version. The backlog item proposed a wall option;
    an opening input pins every stored wall and opening as it is.
  - _Release._ `loft.window`/`loft.door` 1.4.0 add Header build after
    Header: "Fill the wall" (default) or "Two plies, foam between". Fill
    is as many plies as fit with at least 1/2 in between each two, the outer
    two flush with the faces and the rest evenly spaced
    (`wall.header_plies`): two in 2x4, three in 2x6, three in 2x8 (1-3/8 in
    gaps, as four need 7-1/2 in). Spacers and foam are not members. The
    face plies emit first and the inner plies after them, so a face ply
    keeps its member id when the build changes. 1.0.0-1.3.0 openings have
    no `header_build` and frame two plies, so every stored expansion and
    golden is byte-identical; in a 2x4 wall a 1.4.0 opening frames exactly
    what 1.3.0 frames.
  - _Cut list and price._ Each ply is a Header member of the header's
    profile, so a 2x6 wall's header line reads 3 per opening and the book
    prices the plies like any 2x stock.
  - _Numbers._ B2 in 2x6 (sides 109 between 5-1/2 in front and back walls)
    with its 3068 door and 2030 window at 1.4.0: 66 bodies, all 2x6, 5479 in
    of lumber, 45 201.75 in³ by hand, the headers 3 x 41 and 3 x 27.5, and
    no interference. Golden `b2-2x6-walls-header-plies`.
- **Decided while updating stored features** (OPENING-UPDATE, 2026-10-28;
  Onshape's custom-feature update and Part Studio "Update all", Fusion's
  out-of-date badge on linked content):
  - _The map is explicit, per release pair._ A released manifest is frozen,
    so "same names, defaults for the rest" would let a later default change
    what an old feature means. `loft_plugins.updates` declares each update
    a stored release may take and a pure map of its inputs. Openings
    1.0.0-1.4.0 go to 1.5.0: every input kept, and each input a later
    release added set to what the old one built (Measured from the wall
    start, a Custom size reading the typed size, Rough opening only), with
    Header build Fill the wall, the reason to update (a 2x4 wall frames
    the same either way). A 1.4.0 opening keeps its own Header build.
    Walls 1.2.0 and 1.3.0 go to 1.4.0, and roofs 1.2.0-1.4.0 to 1.5.0,
    with every input as it is. A formula keeps driving its input. A release
    with no map is offered nothing: `loft.floor` 1.2.0, whose Joist
    direction 1.3.0 replaced and which needs the outline to map, and
    `loft.wall` 1.0.0-1.1.0, whose ids 1.1.0 renamed.
  - _One edit._ `POST .../features/plugin-updates` updates the named
    features, or every one offered (`feature_ids` null), in tree order, each
    as a params edit would be: re-pinned, re-expanded against the tree as it
    now stands, then its hosts and pickers re-laid, refused (422/409) as
    that edit would be. One `tree_version` bump and one history step, so one
    Ctrl+Z restores every row byte for byte. A row's response carries
    `plugin_update` (the release and what it changes) only where a map
    exists; reading never re-pins. The tree badges each such row, its editor
    and row menu offer "Update to x.y.0", and the tree offers one "Update
    all Build features". The roof's own warning action now goes through the
    same route when the release it names is the one offered.
  - _Spacers are the opening's members._ `loft.window`/`loft.door` 1.5.0
    have 1.4.0's inputs exactly and draw what fills the gaps between the
    header's plies as their own members, since a released wall manifest
    cannot gain a role: a 1/2 in plywood spacer in each 1/2 in gap (two in
    2x6, one in 2x4), nothing in a 2x8's 1-3/8 in gaps (no stock spacer is
    that thick), and an insulated header's rigid foam (XPS, ASTM C578 Type
    IV, 23.2 kg/m³, a new library material). Each strip sits on the plies'
    own coordinates, so it meets them face to face. The wall still frames
    the plies, so every wall release frames a 1.5.0 opening, and 1.0.0-1.4.0
    openings expand byte for byte. The cut list lists the spacers as pieces
    of 1/2 plywood cut to size under Walls (no panel gap), counted by the
    sheets they are cut from. Foam is listed by its size and is not yet
    priced: no foam product is sold at a header gap's 2-1/2 in or 4-1/4 in.
  - _Numbers._ `b7-outline` updated: the walls and roof expand exactly as
    before, and the door and five windows frame 18 plies (12 before; the
    face plies keep their ids) and draw 12 spacers 5.5 wide, 2 x 41, 6 x
    39.5 and 4 x 27.5 (429 in, 2 359.5 in², 1 179.75 in³) from one 4x8:
    264 852.3789 + 1 769.625 + 1 179.75 = 267 801.7539 in³, 235 bodies, no
    interference, every line priced ($3,040.65 on B7's book with a 4x8 of
    1/2 plywood at $32.98). Golden `b7-opening-update`, matched solid for
    solid by `test_outline_b7.script` plus the 18 boxes typed by hand.
- **Decided while updating every Build release** (PLUGIN-UPDATE-ALL,
  2026-10-29; Onshape's custom-feature update, where new parameters take
  their defaults; VISION's delegated decision of the same date):
  - _Every stored release maps to its newest._ Besides the openings, walls
    and roofs above: `loft.floor` 1.2.0 -> 1.3.0 sets Joists bear on to the
    first of Long walls, Front and back, Left and right whose expansion
    frames 1.2.0's joists, rims and sills member for member (the map reads
    the outline through its context). 1.2.0 laid an outline's floor from
    its first line's corner, 1.3.0 from the lowest corner along +X, so only
    the drawings from the origin heading +X counter-clockwise or -X
    clockwise keep the floor byte for byte (4 of a rectangle's 16; B7's is
    one); on the others no choice does, and the map keeps the span 1.2.0
    framed. `loft.cabinets` 1.0.0 -> 1.1.0 (CASEWORK-B10's finished face)
    takes the face's board off the Back gap and the finished end's setback
    off the Distance, so a run keeps every panel (C2's wall run on B10's
    gypsum: gap 1/2 -> 0, Distance 21.5 -> 21); a run that stood in the
    board cannot (1.1.0's minimum is 0). `loft.deck` 1.1.0 -> 1.2.0 and
    `loft.foundation` 1.0.0 -> 1.1.0 carry every input. Still unmapped, as
    a guess could move a member: `loft.wall` 1.0.0-1.1.0 and `loft.deck`
    1.0.0 (ordinal ids), `loft.floor` 1.0.0-1.1.0 and `loft.roof`
    1.0.0-1.1.0 (typed releases from before the outline). The maps are one
    row each in `updates._TABLE`.
  - _An update never moves a member silently._ A stored member the update
    drops or builds differently, or one built on such a member, is re-laid
    (`updates.relaid`, compared by id and feature). The offer names the
    re-laid bodies (`relays`: "Re-lays 19 joists, 2 rims, 4 sills and 20
    subfloor panels from the outline's lowest corner.") and is `separate`:
    offered on its feature alone; Update all leaves it and lists it. A
    floor whose framing lands where it was but is rewritten counts as
    re-laid too: its member ids and faces are new.
  - _Update all omits and warns._ It skips a feature whose update is
    refused, with every row it touched restored, and lists it with the
    refusal (`skipped_updates`, reason `refused`), with each separate one
    (reason `separate`); the rest update in one step. Named features stay
    all or nothing.
  - _New inputs take their defaults, named._ An update may add members
    (ceiling joists, pier footings, header spacers), so the offer
    (`plugin_update`) carries `adds` ("3 pier footings", "3 post bases"),
    read by a dry run of the update against the tree as stored: the row
    re-expanded at the new release, a hosted row's host with it, and each
    body counted by its noun, with what their metadata lists (post bases,
    vents, access doors). The summary starts with them; the badge's title
    names them. An update that changes no member byte for byte is `quiet`:
    no badge, not counted by the strip, but Update all takes it.
  - _The editor asks._ Its Update re-pins the STORED feature, so with
    unsaved form edits it first asks to discard them (dismiss keeps them).
  - _Numbers._ B7 saved at batch48's releases, one Update all: nothing out
    of date, B7 built fresh today member for member, 264 852.3789 + 1 769.625
    - 1 179.75 + 22 887.596423 = 290 689.3503 in³ (the kernel's
      290 689.350289), 246 bodies, no interference. Golden `b7-update-all`.
      B1 at deck 1.1.0 gains 3 piers of 7 238.23 in³ (8 bags) and 3 post
      bases, every 1.1.0 member kept under its id; B9 at foundation 1.0.0
      lists 5 vents and 1 access door and is 1.1.0's B9 exactly.
- **Decided while naming member bodies** (BODY-NAMES, 2026-10-23; Fusion's
  browser and its STEP export, SolidWorks' multibody import):
  - _The name._ A member's body is `<feature> · <member>`, the member as the
    unfolded tree labels it: the role's title and its place, in expansion
    order, among the feature's members whose roles share that title
    (`Front wall · Stud 3`), no number when the title has one member
    (`Roof 1 · Ridge`). The wall titles two roles "Stud", so counting per
    role gave two "Stud 1" in one wall (23 duplicates in B7); counting per
    title keeps every B7 body's name unique with no manifest change. The
    same inputs expand in the same order, so the names are deterministic; a
    rename keys on the member id, never on the number. Other bodies keep
    "Body n".
  - _Renames._ A rename is stored on the part (`parts.body_names`, migration
    0026), keyed like a per-body material by the id that created the body,
    and wins over the member's name; a blank name, or the member's own,
    clears it. It is display metadata: the last evaluate stays current. A
    duplicate and a `.loft` file carry it (an optional `tree.json` field,
    absent when empty, so stored files and version digests are unchanged).
  - _STEP._ Fusion writes a component's bodies as named solids of one
    product, and SolidWorks reads them back as named bodies of one part. So
    the name goes on each body's `MANIFOLD_SOLID_BREP`, and the part stays
    one `PRODUCT` named after the part; a product per body would turn every
    multi-body part into an assembly in the receiving CAD. Only geometry's
    export names the solids (`write.stepcaf.subshapes.name`); a part with no
    named body writes the bytes it did before, and no shape moves.
- **Decided while building the slab** (SLAB, 2026-10-23; Chief Architect's
  and Revit's foundation tools build a slab from the exterior wall loop and
  list its concrete, rebar and bolts in the materials list):
  - _One pour, one body._ `loft.slab` 1.0.0 fills the outline sketch (any
    loop the outline reader accepts) or a typed rectangle placed as the
    floor's. The plate is extruded down from its top (Z 0 by default) as a
    new body; the thickened edge's ring (the outline less the outline inset
    by the edge width: every corner moved along both its lines' inward
    normals) is extruded down from the plate's underside with `merge` on, so
    the kernel fuses it into the plate's body (the active body the plate
    just started) and UnifySameDomain leaves one 11-face solid for a
    rectangle. The plate's extrude carries the metadata, since a body's id
    is the feature that started it. An outline too narrow for the ring is
    refused, never built inside out.
  - _Listed, not drawn._ Rebar and anchor bolts would sit inside the
    concrete and fail the no-interference rule, so they are member metadata
    (`MemberMetadata.rebar`, `.anchor_bolts`), never bodies. The pour carries
    its loops (2 #4 on the edge's centerline: the outline inset by half the
    edge width, P - 4w for any rectilinear loop); each bottom-plate piece on
    a slab carries `anchor_bolts`, and the cut list counts its bolts from the
    plate's MEASURED length (IRC R403.1.6), as every length is measured.
  - _Walls on a slab: `loft.wall` 1.4.0._ 1.3.0's On floor accepts
    `loft.floor` only and a released manifest is immutable, so 1.4.0 widens
    the pick to `loft.slab` (base = the slab's top, read from its inputs)
    and marks its bottom plates; with no slab it is 1.3.0 member for member.
    A 1.3.0 wall at a typed base of Z 0 also stands on the slab, but lists
    no bolts. B8's walls, openings and roof on the slab are b7-outline's
    less its floor, lowered 11.46875 in, body for body.
  - _Concrete by the yard._ A pour is listed by its measured volume (46 656
    in³ per yd³, to 2 places) and ORDERED with its waste allowance (5 % by
    default, the slab's Concrete waste input; VISION 2026-10-23) rounded up
    to 1/4 yd³; the price book's `ready_mix` is priced per `cubic_yard`, the
    extended price the yards ordered times it. #4 rebar is `rebar_4` Each at
    20 ft (a closed loop of L takes ceil(L / 18 ft) sticks), a bolt
    `anchor_bolt_1_2` Each with neither stock nor sheet (migration 0027).
    Pours, rebar and bolts list under Foundation, the first system.
  - _Numbers._ B8: 221 184 + 87 552 = 308 736 in³, 6.62 yd³ net, 6.95 with
    5 %, 7.00 ordered (6.75 with no allowance); 2 loops of 912 (76 ft),
    10 sticks; 19 bolts (3 + 3 + 5 + 4 + 4). B2's plain slab 69 120 in³,
    1.48 yd³, 1.75 ordered. Goldens `b8-slab-house` (179 bodies, the slab's
    11 faces) and `b2-slab-plain`.
- **Decided while framing partitions** (INTERIOR-WALLS, 2026-10-23; Chief
  Architect's Interior Wall tool, Revit's interior wall type and "Wall
  Centerline" location line, IRC R702.3.5 and GA-216 for the board):
  - _Two releases._ `loft.interior_wall` 1.0.0 frames one partition per
    plan line; `loft.wall` 1.4.0 is 1.3.0 member for member plus the
    backing of every partition that meets it (as it frames the openings it
    hosts) and an optional inside gypsum (None by default). A partition
    feature names the exterior walls as its HOST, so the walls receive its
    inputs and re-expand when it is written, and the hosting rule (inputs
    only, never expansions) keeps the pair acyclic. It refuses walls before
    1.4.0 rather than leave their backing out. `loft.door` 1.4.0's host may
    also be an Interior wall, its Wall then the partition's line; widening
    the host's plugins changes no stored door.
  - _Which lines._ The outline reader prunes every line with an end that
    joins no other line, and every line joined only to such lines; what is
    left is the loop, read exactly as before (`outline.read_plan`). Every
    stored outline reads the same; a sketch with stray lines, refused
    before, now reads its loop. A separate partition sketch (all its lines
    are partitions) must come before the walls, since the walls frame the
    backing from it and see only the features before them.
  - _Where a partition runs._ Its line's axis is a constraint and its
    across position is solved from the dimensions, as the outline's
    corners, and must be fully defined. Loft's sketcher has no point-on-line
    constraint, so a line's ends say nothing a solve keeps; the partition
    runs from the middle of its drawn line to the first framing each way
    (an exterior wall's inside face, a partition's near face), as Revit's
    joined walls follow each other. So 24 -> 28 ft grows P2 to the moved
    right wall with no constraint tying them. A partition stops another's
    run only where its drawn line spans the other's whole thickness, so a
    T's stem never stops the partition it meets. Studs lay out from the end
    the line was drawn from. Refused: an L or a cross between partitions
    (later rungs), a run that meets no wall, a T at a wall's end or corner,
    and backing that would land in an opening's framing.
  - _Backing._ Ladder blocking by default (flat blocks of the partition's
    stud size across the bay between the studs either side, centered every
    24 in above the bottom plate's top while they fit under the top plates:
    3 on a 92-5/8 in stud), flush with the face the partition meets; it adds
    no studs to an insulated wall, the energy-code reason framers prefer it.
    A layout stud under the partition splits the ladder. The three-stud
    choice adds two full-height studs of the wall's size flanking the
    partition and drops the layout studs they displace (never an end stud).
  - _Gypsum._ 1/2 in by default (5/8 Type X a choice), hung horizontally:
    48 in courses down from the top of the top plate, a remainder at the
    floor of 3 in or less left for the base, more a ripped course stopped
    1/2 in above the base; each face laid out from its wall's start in
    sheet lengths (4x8, 4x12 a choice), the rough openings and the
    partitions meeting it cut out. Where boards meet, the met face's board
    runs to the meeting framing and the meeting wall's stops at the met
    board, so none overlaps: a partition's stops at the wall it meets; at
    an outside corner the through wall's inside board runs to the fitted
    wall's framing; at an inside corner the through wall's runs past its end
    by the board's thickness and the fitted wall's past its own by the
    wall's depth. Gypsum is a sheet good sold in 4x8 and 4x12 only
    (`sheet_goods.SHEET_SIZES_FOR`), 846 kg/m³ (ASCE 7's 0.55 psf per
    1/8 in), listed under Walls (Chief's materials list keeps wallboard with
    the walls) and bought by area per sheet as every sheet good is.
  - _Inheritance._ A partition is as tall as its walls and on their base
    (the subfloor), with its own studs, spacing, top plate and materials
    (SPF bottom plate: it stands on a subfloor, not concrete).
  - _Numbers._ B10: B7 with P1 (X 180, Y 186.5 -> 5.5, 181 long, 13 studs)
    and P2 (Y 132, X 282.5 -> 181.75, 100.75 long) and a 2868 in P2 centered
    on X 232: 4 ladders of 3 blocks 14.5 long, 20 gypsum panels of
    48 130.5 in² (11 sheets of 4x8), 67 bodies of 45 623.25 in³ by hand on
    b7-outline's 217; no interference; 28 ft leaves P1 at X 180 and P2 at
    Y 132, 148.75 long. Golden `b10-partitions`.
- **Decided while building casework** (CASEWORK, 2026-10-23; Mozaik's and
  Cabinet Vision's runs and material lists, the 32 mm frameless box, Blum's
  hinge table, `docs/reference-parts/casework.md`):
  - _One feature, a list input._ A run is one `loft.cabinets` feature with
    an ordered list of boxes, as Mozaik places a run; a cabinet is a run of
    one. The manifest gains a generic `list` input: rows of length, angle,
    count and choice fields (never a pick, never superseded), stored as
    `[{field: value}]` with each row's fields canonical and defaulted, an
    empty optional list stored as no value, a refusal naming the row
    ("Box 2: ..."). A formula drives one row's field by pointer
    (`/inputs/boxes/0/width_mm`), resolved by documents like any input; the
    form offers plain numbers on rows, since adding or removing a row would
    move a formula to another row. The stored-value union is tried left to
    right, so a list of picks is never read as rows.
  - _Placement._ On a `loft.wall` (a line wall or one line of an outline,
    as an opening picks it), the backs on the framing's inside face plus a
    typed Back gap (1/2 in for gypsum until INTERIOR-WALLS gives walls an
    inside finish), from the wall's start or end, standing on the wall's
    base; a run that does not fit the wall is refused on Distance. Or at a
    typed X, Y, floor Z and direction, the boxes facing left of it. Panels
    are plan rectangles on shared level datums extruded up, as walls and
    decks are; a notched side is its L profile on a datum across the run
    (an offset `YZ`/`XZ` datum on the axes, an offset of one plane turned
    about Z otherwise), extruded along it. Plan points are not rounded on a
    turned run: a 1e-9 in rounding moved its volume 8.7e-4 mm^3.
  - _The box_ (frameless, full overlay; casework.md's conventions): sides
    full height, notched 3 x 4.5 for the toe kick; bottom and back between
    them, the bottom in front of the back, the back from the toe to the top;
    a base or vanity has a front and a back 4 in stretcher, a wall or tall
    box a full top; fronts 1/16 from the box's edges and 1/8 apart. A
    drawer box is 1/2 plywood on a 1/4 bottom under its sides, 1 in
    narrower than the inside, its sides 2 in shorter than the front, its
    top 3/4 under its opening's (the gap's midline, or the stretchers'
    underside), on the longest slide of 12-24 in that fits the inside
    depth. Shelves are 1/16 narrower than the inside, 1 in back from the
    front, at equal clear gaps from the bottom's top to the stretchers'
    underside, or under a drawer to the box's top less the top fronts'
    heights: C1's 16.5 in, casework.md's table. Auto doors: one to 27 in
    (C1 widened to 27 keeps one door), two above. Face frame: 1x2 white oak
    stiles over the box's height and rails at the top, between the fronts
    and at the bottom; fronts overlay 1/2 in; a drawer box 1 in inside its
    frame opening, centered; the frame covers the carcass's edges, so only
    shelves and fronts are banded. Fillers are 3/4 panels in the plane of
    their neighbor's fronts (frameless) or frame, over its front zone.
  - _What a member says._ Its sheet product, material, plywood grain as a
    world direction (along a side's, back's or front's height, along the
    run for bottoms, stretchers, shelves and toe kicks; melamine has none),
    its edge banding's length and material, and its hardware. Banding is
    the plugin's statement, not measured: the cut list cannot tell a front
    edge from a back one, and a notched side's front edge (30 in) is not an
    extent of it (34.5).
  - _Cut list._ Cabinet panels are sheet goods listed under Casework, cut
    to size: `sheets_to_cut` with no panel gap (sheathing's 1/8 in APA gap
    is not a cabinet joint), a grained panel laid with its grain along the
    sheet and never turned. C1's 3/4 plywood takes 2 sheets, its 1/2 and
    1/4 one each. Banding is one line per material, by its summed length,
    bought in whole feet; hinges and slide pairs one line per key, Each;
    all priced from the book (`edge_banding` per foot, `hinge` and
    `slide_<n>` Each, migration 0028).
  - _Numbers._ C1 3 526.66796875 in^3, 282.4375 in (23.54 ft, 24 bought)
    of banding, 2 hinges, a pair of 22 in slides; at 27 in 3 820.10546875
    in^3 and 303.4375 in; in face frame 3 561.58203125 in^3. C2 on B7's
    left wall (B10 is not built) touches nothing of B7, and B24 -> B21 ends
    the run at Y 57 moving nothing else. C3's melamine V3021 is 3 072.140625
    in^3, 343.25 in of PVC banding, 4 hinges, priced to the last line.
    Goldens `c1-*`, `c2-kitchen-b7-left-wall`, `c3-*`.
- **Decided while building the crawl space** (CRAWL-SPACE, 2026-10-23;
  Chief Architect's foundation and Revit's foundation walls follow the
  exterior wall loop, footing and wall each with its own volume):
  - _A pour each._ `loft.foundation` 1.0.0 extrudes the footing's ring
    (the outline offset out and in by the footing's reach past the stem)
    down from its top, then the stem's ring down from the stem's top to the
    footing's, each a NEW body, face to face: the footing is poured first
    and the stem formed on it (buildings.md: one body per pour). Both list
    `concrete` with the one allowance, so the cut list orders them on their
    sum (B9: 6.59 yd³, 7.00 ordered). The footing carries its rebar.
  - _The floor is unchanged._ The stem's outside face is the outline and
    its top is the picked floor's base elevation (Z 0 with none), so a
    `loft.floor` on the outline sits on it flush outside. The foundation
    picks the EARLIER floor ("Floor on it", as Chief builds the foundation
    from the floor above), refuses one on another outline, and reads its
    sills: the crawl height is measured to the joists' underside (base +
    sill), and the stem lists the sills' bolts. `AnchorBolts.plates_mm` lets
    a pour list bolts for plates another feature frames, each counted by
    R403.1.6 from its length (the floor's own piece list, the lengths the
    kernel builds); a plate's `anchor_bolts` still counts its measured
    length. No floor: a 1.5 in sill and one sill per side are assumed. No
    wall or floor release changed.
  - _Openings are scoped cuts._ Each vent and the access is a plan
    rectangle through the stem, 1 in clear of both faces and the top so no
    tool face lies on a stem face, cut DOWN from above the top with
    `cut_bodies` = the stem, so the sill above and the footing below are
    never touched. An opening below grade (R408.4 would need an areaway),
    into a corner's crossing stem, or overlapping another is refused.
  - _Vent layout_ (R408.1): `max(corners, ceil(area / 150 / net))` vents,
    the area inside the stem and the net area typed (72 in² default, a
    maker's figure). Each corner's vent sits 24 in from it on its longer
    line (ties: front or back); the rest go round the lines without the
    access, longest first, then front, back, left, right, then nearer the
    origin, spaced evenly between that line's corner vents. Vents are
    numbered by that line rank, never by the corner the sketch was drawn
    from. The access (R408.4 through a wall: 16 x 24 min) is centered on the
    longest line facing the picked side, back by default.
  - _R317.1 is advice._ A crawl under 18 in builds and carries
    `crawl_height_low` on the feature (documents, from its stored input),
    shown in its editor; the refusal is kept for geometry that would be
    wrong (an opening below grade), not for a code choice the engineer may
    meet with treated joists.
  - _Numbers._ B9: the footing 118 784 in³, the stem 196 736 - 5 x 1 024 -
    3 072 = 188 544: 307 328 in³; loops of 968 and 888, 10 sticks; 18 bolts.
    Golden `b9-crawl-space`: b7-outline's 217 bodies plus the footing (10
    faces) and the stem (33 faces), 219 in all, matched solid for solid to
    an independent build123d script on STEP.
- **Decided for the foundation takeoff** (FOUNDATION-TAKEOFF, 2026-10-28;
  Chief Architect's materials list carries foundation vents and the access
  door Each, and a crew pours and inspects the footing before the stem):
  - _A delivery per pour._ The cut list's concrete lines are one per member
    (Footing, Stem wall, Slab), and a line orders the sum of each pour's
    `net x (1 + waste)` rounded up to 1/4 yd³, never the sum rounded once,
    so a placed part's copies are a truck each too. B9: 2.55 -> 2.75 and
    4.04 -> 4.25, 7.00 in all as before; B8's one pour still 7.00.
  - _Vents and the access door are listed, by size._ `loft.foundation`
    1.1.0 builds exactly 1.0.0's members and adds `foundation_openings` to
    the stem's metadata (item, width, height, quantity per size, as cut);
    the cut list lists one Each line per item and size ("Vent 16 x 8",
    "Access door 24 x 16"), priced by the book's `foundation_vent` and
    `crawl_access_door` keys (steel, no stock or sheet; migration 0029).
    The units sit on the pour, as its bolts do, because a cut makes no body
    for the cut list to read. A stored 1.0.0 foundation is pinned byte for
    byte (`loft-plugins/tests/goldens/foundation-v1.0.0-b9-members.json`)
    and lists no units until it is updated to 1.1.0.
- **Decided while building the deck's footings** (DECK-FOOTINGS,
  2026-10-28; Chief Architect's deck room places a post footing under every
  automatic post, Deck Room Defaults; US deck builders pour round piers from
  80 lb bags):
  - _A new version._ `loft.deck` 1.2.0 is 1.1.0 plus six inputs (Footings,
    diameter, depth, concrete, waste, post bases), so a stored 1.0.0 or
    1.1.0 deck expands byte for byte (its goldens untouched) and 1.2.0 with
    Footings off emits 1.1.0's members exactly.
  - _A pier is a cylinder body._ A circle sketched on a level datum at the
    footing's bottom (Z -depth) and extruded up to grade, a NEW body: three
    faces, three edges (two circles and the seam), so the cut list measures
    its volume and the kernel runs no boolean. Its top meets its post's foot
    face to face at Z 0. It is named as its post (`outer/end`), emitted
    after the posts, and shared out with them (`renumbered_roles`). Two piers
    that would overlap are refused (`footing_diameter_mm`).
  - _Bought in bags._ An 80 lb bag yields 0.60 ft³ (as sold; independently,
    80 lb of premix and ~3 qt of water make ~86 lb of fresh concrete at
    ~144 lb/ft³: 0.599 ft³, and 27 / 0.60 = 45 bags a yd³). The cut list
    sums a line's piers and orders `ceil(ft³ x 1.05 / 0.60)` whole bags
    (B1: 4.19 ft³ -> 7.33 -> 8; 20 ft: 5.59 -> 9.77 -> 10), priced Each
    (`concrete_bag_80`). Ready-mix is the Footing concrete choice and goes
    through SLAB's 1/4 yd³ order. FOUNDATION-TAKEOFF orders each pour as its
    own delivery (a footing, then its stem), but a deck's piers fill from
    one truck, so they carry `ConcretePour.one_delivery` and their line rounds
    the sum once (B1: 0.16 -> 0.25 yd³, not 3 x 0.25).
  - _Post bases_ are listed from the pour (`ConcretePour.post_base`), one
    per pier, by post size (ABU44, ABU46, ABU66 class), priced Each in
    `steel_1018` as casework hardware is (no galvanized-steel material yet).
  - _Foundation._ Every pour lists under Foundation whichever plugin poured
    it, so a deck's piers and bases sit with a slab's concrete, before the
    Deck framing.
  - _Goldens._ `plugin-deck-v1.2-b1-footings-16ft` and `-20ft`: B1's 46 (50)
    boxes plus 3 (4) cylinders, every mass property analytic (768π in³ a
    pier) and matched to 1.7e-6 mm³; each pier meshes on 126 segments.
- **Decided while tying the gable** (CEILING-JOISTS, 2026-10-28; Chief
  Architect's Build Framing lays ceiling joists out with the roof, in the
  rafter direction; IRC R802.5.2 makes the joists at the plates the rafter
  ties):
  - _A roof option, not a feature._ `loft.roof` 1.6.0 adds Ceiling joists
    (Beside each common, the default, or None), their size (2x8) and
    material (SPF). 1.0.0-1.5.0 are unchanged and every stored roof expands
    by its pin; 1.6.0 with None, a hip, or a typed bearing is 1.5.0 member
    for member, and with joists it is 1.5.0's members, then per joist its
    datum, section and body (role `ceiling_joist`, named by the common's
    layout slot, so lengthening the roof renames none).
  - _Only on picked walls._ Chief builds ceiling joists from the rooms its
    walls enclose; a typed bearing knows no walls, so it frames none (the
    input says so). A hip frames none yet: its joists would stop at the
    hip jacks (BACKLOG note CEILING-JOISTS-HIP).
  - _Placement._ One joist per INNER common pair, face to face with the
    rafters' far face (+X for a ridge along X, +Y along Y: the side the
    rafter is extruded to), its bottom on the plates' top, one piece from
    one bearing wall's outside face to the other's. The gable-end rafters
    get none (the gable wall carries the ceiling edge). A layout common too
    near the end rafter for a joist on its far face takes it on its near
    face.
  - _A joist that cannot fit warns, never blocks_ (Chief warns). If the
    chosen joist's top would pass the ridge board's underside (a low pitch:
    B7 at 1/12 with a 2x8 under a 2x10 ridge), the roof builds without
    joists and carries `ceiling_joists_omitted`, naming both heights and the
    deepest joist that fits (a 2x6 there), or a steeper pitch or deeper
    ridge when none does. Documents raises it from the stored roof by
    re-running the pure expansion (`roof_outline.ceiling_joist_note`).
  - _An update adds the joists_ (PLUGIN-UPDATE-ALL, 2026-10-29, reversing
    the first call, that it set Ceiling joists to None). The declared update
    of a roof 1.2.0-1.5.0 to 1.6.0 carries every input as it is, so Ceiling
    joists takes its default, Beside each common, as a new roof does, and
    its offer names them ("adds 11 ceiling joists"). A joist that cannot fit
    is left out with the warning above; the update never refuses.
  - _The snip._ Each top corner is cut to the rafters' top plane, as a
    framer snips the joist so the sheathing lies flat: at the wall's outside
    face that plane is `plate - heel + plumb depth`, so the cut is `delta =
depth + heel - plumb` down the end and `delta / slope` along the top; a
    snip under 1e-6 in is left square. The joist is ONE sketched hexagon on
    its datum extruded its thickness: no boolean, no face shared with a
    cutter.
  - _Cut list._ `ceiling_joist` is a one-piece role (NO-SPLICE-SPANS): a
    joist is never spliced, and past 24 ft it lists no stock and says why.
    It is under Roof, its plugin's system.
  - _Numbers._ B7 at 6/12: delta = 29/3 - 7.25 sqrt(1.25) = 1.560920, 2
    delta along, 2 088 - 3 delta^2 = 2 080.690584 in³ a joist, 11 at X c +
    0.75 .. c + 2.25 (c = 24 .. 264): 22 887.596423 in³, on 16 ft stock;
    13 at 28 ft; 8/12 re-snips them (delta 0.953251, 1.5 delta along).
    Golden `b7-ceiling-joists`: b7-outline's 217 bodies and the 11 joists
    (228), matched solid for solid to an independent build123d script on
    STEP; no pair interferes, in B7, at 28 ft, at 8/12 and in B10 (P2's top
    plate face to face under them), probed exactly.
- **Decided while putting casework in B10** (CASEWORK-B10, 2026-10-29;
  Mozaik places a run on the room's walls, partitions among them, at their
  finished faces, and a wall's length is measured inside them):
  - _A new release for the placement only._ `loft.cabinets` 1.1.0 is 1.0.0
    box for box, panel for panel and name for name; only the run's frame
    moves. 1.0.0 keeps its own placement and expands byte for byte (its
    goldens, pinned by `test_cabinets.py`, are unchanged). The drawer boxes
    did NOT need a release: 1.0.0 already sizes them as Mozaik and Cabinet
    Vision do for side-mount slides (1/2 plywood sides, front and back on a
    1/4 bottom, 1 in narrower than the opening, as long as the longest
    slide that fits the inside depth, sides 2 in under the front), and C4's
    numbers are 1.0.0's.
  - _Wall_ may be a `loft.wall` or a `loft.interior_wall` (Wall line the
    partition, as a door picks it), and **Face** left or right of a
    partition looking along it from its start (its gypsum's `left` and
    `right`; a wall's run is on its inside face).
  - _On the finished face._ The backs sit on the face's gypsum when it has
    one (a 1.4.0 wall's Inside gypsum, a partition's Gypsum), on the framing
    otherwise, plus the Back gap (0 now means on the board, not on the
    studs). Distance runs from the end of the finished face: the face's
    board runs from the board of the wall it meets (`interior_wall`'s
    corner rules), so a run at 0 stands in the finished corner and never
    cuts the other wall's board. At a room corner the face ends at the
    finished face of the wall it meets: a through wall's own board runs on
    under the side wall's board to the framing, so its finished face stops
    a wall's depth plus that board in from its end (with no board, a wall's
    depth; 1.0.0 measured from the end). Tested with a B24 at Distance 0
    from both ends of every wall and partition face, with and without the
    walls' gypsum, probed exactly. The
    run must fit between the finished ends, and a run that would pass a
    partition meeting its face (the partition with its boards) is refused,
    naming it: Mozaik will not place a cabinet through a wall.
  - _Numbers._ C2 on B10 with the walls' gypsum: the back wall's board takes
    1/2 in of the corner, so the filler is 3 (1.0.0's on B7 was 3.5): the
    sink stays centered on the window and the run still ends at Y 54
    (casework.md corrected: 91 panels, 26 266.109375 in^3, 29.8125 less).
    C4 on P1's +X board: 6 036.17578125 in^3, 578.75 in of banding, 4
    hinges, 3 pairs of 20 in slides, its melamine on 2 sheets and its 1/2
    and 1/4 plywood on one each; V3621 ends 3/4 clear of P2's board. The
    PM's C4 numbers were re-derived by an exact-fraction script and stand.
    Goldens `c2-kitchen-b10-left-wall`, `c4-vanity-b10-p1`,
    `c4-v3621-b10-p1` and `b10-inside-gypsum` (the walls' 27 inside boards,
    typed independently); every cabinet probed exactly against every house
    solid.
  - _Pieces._ The cut list's Pieces total is every line's quantity but
    banding's: each body once and each Each item by its count. A banding
    line's quantity is the panels it bands, already counted.
- **Decided while building the stair** (STAIRS, 2026-10-29; Chief
  Architect's Stair tool and Build Framing, Revit's Stair by Component, IRC
  R311.7 and R312, AWC DCA6):
  - _One feature, hosted by a pick._ `loft.stair` 1.0.0 picks an earlier
    `loft.deck` (an optional feature input, NOT a host: the deck's stored
    manifests and expansions stay frozen and byte-identical) and reads the
    deck's stored inputs for its height, decking and the overhang at the
    picked edge (front, left or right), recomputed with the deck's own
    `board_count`. With no deck it is free, at a typed total rise, top
    nosing point, bottom elevation and direction (an interior stair). A deck
    edit re-lays the stair in the same write (documents' pickers).
  - _Counting._ Risers `ceil(rise / max riser)`, every one equal (Chief and
    Revit); treads one fewer at the tread depth, nosing to nosing. Tread
    boards are the fewest whole boards covering the depth (2 x 5/4x6 +
    1/8 = 11.125 for 11), so each nosing sits `c` past its riser line (the
    pack, plus 3/4 behind a closed riser's board), and the top riser line is
    put at `T - c` so the deck's edge to the top nosing is T too. Under a
    deck that line may not pass the rim's face; where it would, it sits on
    the face and the top step is deeper, refused past R311.7.5.2's 3/8 in.
  - _The stringer is one cut profile._ A 2x12 (2x10 an option) side
    profile on a vertical datum at its face, extruded 1.5 in: its top edge
    through every tooth point, its bottom edge the board's depth square
    below, the notches cut out, the head level under the decking and plumb
    on the rim's face (a free stair's head plumb at the top riser line, the
    header's face), the foot level on the stair's foot. Real B-rep, so the
    cut list measures the stock it is cut from (along its own frame, long
    point to long point) and the throat `d - R T / sqrt(R^2 + T^2)` can be
    measured on the export. Stringers at most 18 in o.c. with both outer
    ones flush (DCA6).
  - _Refused or warned, by name._ A layout that breaks R311.7 is refused
    on write, the message leading with its section: width under 36
    (R311.7.1), a riser over 7-3/4 (R311.7.5.1), open risers past 30 in
    whose opening passes a 4 in sphere (R311.7.5.1), a tread under 10 or a
    top step more than 3/8 off (R311.7.5.2), a nosing outside 3/4..1-1/4
    under an 11 in tread (R311.7.5.3), no handrail on 4 or more risers
    (R311.7.8), a handrail outside 34..38 (R311.7.8.1), headroom under 6 ft
    8 in below a typed stairwell opening (R311.7.2). Advice comes back as
    the stored stair's warnings: a throat under DCA6's 5 in
    (`stair_throat_thin`), cut stringers spanning over 6'-0" horizontally
    between supports (`stair_stringer_span`: the head's plumb cut to the
    bottom riser line, so B1's 35 in and the 36 in deck's 46 in pass and
    the free 107 in stair's 143 in, 11'-11", warns; the fix is a landing,
    an intermediate support or solid stringers). The 6 ft limit is AWC
    DCA6's stair detail (three cut stringers at most 18 in apart, spanning
    at most 6'-0" between supports), Fine Homebuilding on the 2013
    southern-pine design values ("stringers cut from 2x12 southern pine can
    now only span a maximum of 6 ft, down from 7 ft") and InterNACHI's
    inspector guidance (cut stringers <= 6'-0", 1 829 mm); the coordinator
    confirmed it from those, as awc.org is refused from this sandbox. Open
    sides over 30 in up with no guard, whose
    openings would stop a 4-3/8 in sphere (R312.1.1, R312.1.3:
    `stair_guard_required`), and a deck guard across its head
    (`stair_deck_guard`, on a deck before 1.3.0: DECK-GUARD-OPENING). The
    riser variance (3/8 in) is zero by construction; 4-3/8 in is the stair
    guard's sphere, not a variance (the brief had them crossed).
  - _Treads, risers, handrail._ Treads are whole boards the stair's width;
    closed risers 1x8 (added to the library) ripped to `R - t`, from the
    tread below to the one above, the top one under the decking and none
    under a free stair's floor (its header, unmodeled). The handrail is a
    2x2 (Type I: 6 in perimeter, R311.7.8.5) over the outer stringer on its
    side, its top the height above the nosing line from the top nosing to
    the lowest tread's (R311.7.8.4), on 4x4 posts outside that stringer at
    both ends and at most 6 ft apart, each up to the rail.
  - _Cut list._ A new system, Stairs, after Deck. `stringer`, `handrail`
    and `handrail_post` are one-piece roles (NO-SPLICE-SPANS).
  - _Numbers._ B1: 4 risers of 7.5, 3 treads (33 in), stringers at X 78,
    95.25, 112.5 (17.25 o.c.), throat 5.053295, stringer 602.5 /
    sqrt(177.25) = 45.2547 in on 8 ft stock (no 6 ft lumber is sold); at
    36 in, 5 of 7.2, 4 treads, throat 5.225749 (the brief's 5.2258
    mis-rounds it); free at 107.09375, 14 of 7.649554, 13 treads, throat
    4.969740 (warned). Goldens `b1-stair-30`, `-30-closed`, `-36` and
    `free-stair-107`, matched solid for solid to an independent build123d
    script on STEP, the throat measured on every exported stringer, no pair
    interfering (the deck's members among them), probed exactly.
- **Decided while opening the deck's guard at its stair**
  (DECK-GUARD-OPENING, 2026-10-29; Chief Architect's deck railing breaks
  where a stair lands on the deck's edge, newels each side):
  - _How the deck learns where the stair is: it reads its dependents'
    inputs._ The stair picks the deck, so the stair is the later feature
    and the dependency graph already runs deck -> stair. A deck that read
    the stair's MEMBERS (its stringers) would close a cycle, and one that
    owned an opening input would need a second, hand-kept copy of the
    stair's place. Instead the stair offers its INPUTS to the deck it
    picks, through the hosting channel a window uses in its wall
    (`ExpandInputs.hosted`): `Plugin.offers_inputs_to = "deck"` on
    `loft.stair` 1.0.0, a registry attribute outside the manifest, so no
    released manifest changes and the pick stays optional (a free stair
    offers nothing). The deck's expansion reads the stair's edge,
    position and width, the stair's reads the deck's stored inputs, and
    neither reads an expansion, so there is no cycle and each rebuild is
    a pure function of the two rows' inputs, in tree order. Documents
    re-expands the deck when the stair is written, moved, suppressed or
    deleted (`reexpand_hosts`) and the stair when the deck is written
    (`reexpand_pickers`), in the same write. Decks 1.0.0-1.2.0 receive the
    stair too and ignore it: frozen, byte for byte.
  - _The opening._ `loft.deck` 1.3.0 breaks the guarded side a stair lands
    on (front, left or right) between the stair's outer stringer faces,
    its position less and plus half its width (the stair's width is
    across those faces). Each run either side is laid out as a whole side
    is: posts at both ends, so one each side of the stair with its face on
    the stringer's, equally spaced at most 6 ft apart, rails and
    balusters filling the bays. A side keeps its corner posts' names
    (`front/0`, `front/end`); the rest are named by run (`front/run/1/0`).
    A run from a corner under two posts (7 in, a stair flush with the
    corner included) is the corner post alone, which is then the
    opening's post on that side; a bay no wider than 4 in (IRC R312.1.3's
    sphere) is closed by its posts and takes no rail, so no sliver rail is
    cut (Chief's own rule could not be checked from this sandbox; the
    sphere is the code's). A run between two stairs under two posts is
    refused, naming both: on the stair's write a 422, as a window past its
    wall's end is. An update whose dry run is refused says why ("Can't
    preview this update: <the refusal>"). Golden `b1-stair-30-guard-corner`
    (stair at X 18: 9 posts, rails 818 in, 72 balusters). With no stair
    1.3.0 is 1.2.0 member for member, and the stair stops warning
    `stair_deck_guard` on 1.3.0.
  - _The update._ `loft.deck` 1.2.0 -> 1.3.0 (and 1.1.0 -> 1.3.0) carry
    every input. With no stair, or no guard, nothing changes and the
    update is quiet. A guarded deck with a stair gains posts and rails at
    the opening and its front's posts, rails and balusters move, which
    `updates.relaid` counts as re-laid, so the update is `separate` and
    its badge says so (B1: "Re-lays 2 guard posts, 6 rails and 33
    balusters to open the guard at the stair. Adds 2 guard posts and 2
    rails.").
  - _Numbers._ B1 guarded, stair at X 96: posts at X 1.75, 39, 76.25 and
    115.75, 153, 190.25 on the front (faces at X 78 and 114), 10 in all
    (8 closed); rails 8 x 66.75 and 8 x 33.75, a course 402 in against
    445 (the front's 192 - 36 - 6 x 3.5 = 135 against 192 - 4 x 3.5 =
    178), 86 in less over both courses; balusters 72 (81). Golden
    `b1-stair-30-guard-opening`, 159 solids, matched solid for solid to an
    independent build123d script on STEP, 88 560.870607 in³ by hand, no
    pair interfering, probed exactly.
- **Decided while closing the gables** (GABLE-END-STUDS, 2026-10-29;
  Chief Architect's Build Framing frames a gable wall up to the roof with
  its studs in line with the wall below and carries the wall's layers up
  with it):
  - _A roof option, as the ceiling joists._ `loft.roof` 1.7.0 adds Gable
    ends (Studs and sheathing, the default, or None). 1.0.0-1.6.0 are
    unchanged and every stored roof expands by its pin; 1.7.0 with None, a
    hip or a typed bearing is 1.6.0 member for member (a typed bearing
    knows no end walls). With them it is 1.6.0's members, then per end wall
    (the outline walls that do not define the slope, clockwise from the
    first line) its face plane, its studs (role `gable_stud`, named by the
    wall's slot, `e4/slot/3`) and its panels (`gable_sheathing`, named by
    the wall's column, `e4/exterior/1`, `e4/corner/start`).
  - _The studs are the wall's._ One at each of the end wall's INNER layout
    centers (`stud_centres` from its start: the start and end studs stand
    under the eave walls' rafters, where there is no triangle), in the
    wall's stud profile and material, the wall's depth deep, on its top
    plate. Each is one quad sketched on the wall's face plane, extruded
    inward: cut on the slope to the rafters' UNDERSIDE plane, long point
    up, so the gable-end rafter (flush with the wall's outside face) bears
    on the cut tops face to face. A stud under the ridge board is cut
    square to its underside, as a ridge post; one under 1/16 in at its
    short point is not framed. The wall decides the layout, not the PM's
    guess: an outline's walls run clockwise, so B7's left wall lays out
    from the front (Y 21.5 .. 181.5) and its right wall from the BACK
    (Y 170.5 .. 10.5, the mirror); the long points sum 262.791667 either
    way.
  - _The sheathing goes to the TOP plane, not the underside_ (the PM's
    spec said the same plane as the studs). The OSB lies outside the
    framing, over the end rafter's outside face; stopped at the underside
    it would leave a 7.25 sqrt(1.25) = 8.11 in band of the end rafter bare
    on each slope, with nothing behind its top edge between studs. A
    framer sheathes a gable with no rake overhang to the top of the end
    rafter, where the roof deck laps it, and Chief's exterior layers run
    up to the roof surface. So each panel runs from the wall's top to the
    rafters' top plane (peaked at the ridge line), in the wall's own
    columns and its corner rips (a through end wall has none: its face
    is the outline's). B7: 5 705.19 in^2 a gable, not 4 155.68.
  - _Sheets._ The gable panels are separate pieces on the wall's line
    (Sheathing, 7/16 OSB); they fit 4x8 sheets, so they make a 4x8 line of
    their own beside the walls' 4x9s. `sheets_to_cut` counts them on their
    MEASURED extents, and a trapezoid's frame lies along its sloped edge
    (its second-largest face), so B7's 12 panels are cut from 6 sheets
    where bounding rectangles would nest in 4 (BACKLOG note).
  - _A joist on an end wall's plate is left off._ At 291 the layout common
    at 288 sits over the right wall and 1.6.0 laid its ceiling joist on
    that wall's plate, where the gable studs stand. With the gable ends
    framed the end wall carries the ceiling edge there, as at the end
    rafters, so 1.7.0 frames no joist that meets an end wall's extent.
  - _An update adds them, and says so._ Per VISION's 2026-10-29 call every
    roof 1.2.0-1.6.0 maps to the newest, 1.7.0, Gable ends at its default
    (one row per map in `loft_plugins.updates`), so one Update all leaves
    no roof out of date; the badge names what it adds ("adds 11 ceiling
    joists, 22 gable studs and 12 gable sheathing panels" for B7 at 1.4.0).
    A 1.6.0 roof whose joist lay on an end wall's plate (291 long) loses
    that joist: a re-lay, so its update is offered on its own. Golden
    `b7-update-all` gains the 34 bodies: 280, 299 949.387649 in^3.
  - _Numbers._ B7 at 6/12: 11 studs a gable, long points d / 2 - 29/12 at
    the higher face, 262.791667 in, 2 134 in^3 a gable; the OSB 5 705.19
    in^2 a gable, 4 992.04 in^3 for both; 8/12 re-cuts them (2d / 3 -
    29/12, 359.25 in; 7 358.36 in^2). Golden `b7-gable-ends`: 262 bodies,
    297 000.0126 in^3, matched solid for solid to an independent build123d
    script on STEP; nothing interferes, in B7, at 28 ft, at 8/12, in B10,
    at 291, on a 171 span (a ridge post each gable) and turned off the
    origin, probed exactly.
- **Decided while siding the house** (SIDING-TRIM, 2026-10-29; Chief
  Architect's wall types carry a siding layer outside the sheathing, and its
  Materials List counts siding by area net of the openings, with corner
  boards and exterior casing as lines of their own):
  - _A wall option, drawn as its layer._ `loft.wall` 1.5.0 adds Exterior
    finish (None, the default; Lap, fiber cement 8-1/4 at 7 in; Vinyl,
    double 4, by the square; Cedar bevel 1/2 x 8 at 6-1/4 in) and Siding
    waste (10 %, 0-30). Siding is a material the user picks, as Chief's
    wall type is, so a new wall and every wall update (1.2-1.4 -> 1.5.0)
    take None and are 1.4.0 member for member: an update adds no siding
    nobody asked for (VISION, 2026-10-30). With a finish it is 1.4.0's
    members, then per wall a plane on the sheathing's outer face (a wall
    with no exterior sheathing takes none and warns
    `wall_finish_no_sheathing`, "turn sheathing on") and its `siding`, `corner_board` and
    `casing` members, named under the wall's line. The siding is ONE body
    per connected region of a face at the product's own thickness (5/16,
    0.044, 15/32), not course by course (VISION 2026-10-29): what is bought
    is its measured area, and a lap course's geometry would multiply the
    bodies by 15 for no quantity a builder uses.
  - _Foundation top to plate top._ On a floor the siding starts at the
    floor's underside (its sills' bearing, Z 0 on B7), so it covers the rim;
    on a slab or no floor at the wall's base. The floor's rim has no OSB
    (SHEATHING-WALL-BASE), so over it the lap stands 7/16 in proud of the
    rim (BACKLOG note).
  - _Corners and casing are 5/4x4, 1 x 3.5, standing on the sheathing._ The
    siding butts them, as fiber-cement and cedar are installed: cut out
    round each casing's outer edge and stopped at each corner board's inner
    edge, so nothing overlaps. An outside corner is two identical boards,
    the fitted wall's lapping the through wall's 1 in edge (its sheathing's
    convention), so the faces show 3.5 and 4.5 in. Casing is a picture
    frame mitered at the corners, its inner edge on the UNIT: a window's
    frame (36 x 48 for a 3040), a door's prehung frame (37.5 x 82 for a
    3068, the slab's 36 x 80 plus its jambs and threshold), its legs on the
    sill. Inside corners get no trim; the through wall's siding runs to the
    other's OSB face and the fitted wall's starts at the through wall's
    siding face. A typed line wall is sided end to end with no boards
    (BACKLOG note). Refused, naming the opening: a casing on a corner board,
    past the siding into an inside corner, below the siding, or on another
    casing.
  - _The roof notches what it crosses._ The eave walls' siding and corner
    boards run to the plate under the rafter tails, so the tail notch every
    roof from 1.4.0 makes in the OSB now also cuts the siding and corner
    boards it crosses (listed after the OSB in its Objects To Cut). A wall
    before 1.5.0 has neither, so every stored roof expands byte for byte;
    the generic hip notch reads them the same way.
  - _Gables follow the gable ends: the roof's._ Chief's gable wall is one
    wall to the roof plane and carries its wall type's siding up; here the
    roof frames and sheathes the gable (GABLE-END-STUDS), and the wall
    cannot see the later roof's plane, so `loft.roof` 1.8.0 carries the end
    walls' finish up over the gable OSB (`gable_siding`, one body a gable,
    the wall's product and allowance). With no finish 1.8.0 is 1.7.0
    exactly (VISION delegated log).
  - _Bought by measured net area, once a line._ Siding bodies of one
    product, material and allowance are one cut-list line under a new
    system, Siding and trim (after Sheathing; the trim lumber with them),
    ordering ceil(net x (1 + waste) / coverage) boards (1 008 in^2 a 12 ft
    lap board, 900 a cedar one) or squares over the line's total. A board
    is priced Each at 12 ft or per foot, vinyl per square (a new price unit,
    migration 0031). Fiber cement weighs 75 pcf (HardiePlank's 2.3 lb/ft^2
    of wall), western red cedar 388 kg/m^3 (NDS Western Cedars, G 0.36).
  - _The PM's numbers, re-derived._ The siding drawn runs 939.5 in round B7
    between its corner boards on the OSB's face, not the framing's 960
    (which runs under the boards and ignores the OSB's 7/16 outset):
    102 023.83 in^2 gross; the cased openings are 13 565.75 (the door cased
    on its frame, 44.5 x 85.5, not 43 x 83.5); the 22 inner tails notch
    89.55 more: 88 368.53 in^2 on the walls, 97 boards. With the gables
    (2 x 5 705.19) 99 778.90 in^2: 109 boards, 8 squares of vinyl, 122
    cedar boards; 8 corner boards of 108.59375; casing 1 099.5 in (the
    PM's 1 094). Golden `b7-siding` (B7 drawn today, units drawn): 329
    bodies, 349 796.857 in^3, solid for solid against an independent
    build123d script on STEP, nothing interfering, probed exactly, in B7,
    vinyl, cedar, 28 ft, 8/12, unsheathed, an L on a hip, turned, B8, B9
    and B10.
  - _A kernel fault found on the way._ A profile's hole test used
    build123d's `Face.is_inside`, OCCT's 3D solid classifier on a bare face,
    which calls every point outside once the face's plane is about 300 in
    from the origin: B7 at 28 ft could not draw its right wall's window
    unit. The test now uses `BRepClass_FaceClassifier` (2D, any distance).
- **Decided while stacking a second story** (SECOND-FLOOR, 2026-10-30;
  Chief Architect stacks floors on levels, frames the floor of the level
  above on the walls below with Build Floor and cuts the well with Auto
  Stairwell; Revit hosts a floor on a level and cuts a shaft opening):
  - _The floor stands on picked walls, not on a level object._ `loft.floor`
    1.4.0 adds On walls, a pick of `loft.wall` features (the roof's Pick
    Walls, so the form and its picker are the roof's). Its base is their
    plate (the top of the top plate) and it has no sills: its rims and end
    joists bear on the plates. The plan stays the floor's own (outline or
    typed rectangle), every picked wall must stand under it and all at one
    plate height, or it is refused naming On walls. A level would be a new
    feature kind every Build tool must learn; the walls already carry their
    height, and walls on the new floor read its top (On floor) exactly as
    floor 1's walls do, so the roof on them is B7's raised, member for
    member. Elevation and the sill inputs are hidden while walls are
    picked.
  - _A typed stairwell, framed as R502.10 and framing guides frame one._
    Stairwell (None, or Framed opening: the clear opening's near corner
    along the floor's width and depth, and its two sizes; B7's well the
    defaults). Trimmers and headers are always doubled (R502.10 asks for it
    over a 4 ft header span; framers double them at any span). The trimmers
    run rim to rim beside the opening; a layout joist exactly where an
    outer ply goes IS that ply and keeps its id (B7's joists at X 16 and
    64, "doubled inside"); one inside the opening becomes two tail joists
    (`tail_joist/2m`, `/2m+1` for `joist/m`), from each header to its rim;
    one that would collide with a trimmer ply is left out (the trimmer
    carries its strip). Headers run between the inner trimmers. A well
    whose doubled framing would run into an end joist or rim is refused.
    The subfloor's 1.1.0 panels are cut round it with the sheathing's
    region cut, a panel split in two being two pieces (`row/r/c/k`).
    Hangers (a tail on its header, a doubled header on its trimmer: B7's 4
    single and 4 double) are not listed yet (BACKLOG FLOOR-HANGERS).
  - _Updates are quiet._ Floor 1.3.0 -> 1.4.0 carries every input, so both
    new inputs are off and the floor is 1.3.0's member for member; 1.2.0
    goes straight to 1.4.0 through 1.3.0's map. No update adds a well or
    puts a floor on walls.
  - _The stair reads the opening it is typed._ `loft.stair` 1.0.0 is
    released, so the free stair's headroom check reads its typed opening
    and floor depth (STAIRS-HEADROOM-DEFAULT stays a note). With STAIRS'
    closed treads the head is plumb 1.875 in behind the top nosing (0.75 +
    11.125 - 10), so a stair whose head is on the far header's face (Y 156)
    has its nosing at Y 154.125: the near header's face is 118.125 from it.
  - _The PM's numbers, re-derived._ Levels, the well's framing (4 tails of
    31.5, 4 headers of 43.5, 5 220 in^2 out of the subfloor) and the stair
    (14 risers of 7.649554, 13 treads of 10, Y 26 to the far header) are
    the spec's. The headroom is 97.125 - 2.1875 R = 80.3916 in, not 97.125
    - 2R = 81.83: the spec put the floor's nosing on the header's face,
      which would hang the stringers' heads 1.875 in inside the header. 80 in
      needs 117.6131 in from the nosing (the spec's 117.61), 119.4881 between
      the header faces; the 120 well passes with 0.39 to spare.
  - _The tree bound._ B7 with its second story, roof and stair sends
    1 078 features to geometry (a sketch and an extrude a body), over audit
    G2's 1000, which documents refused; `MAX_TREE_FEATURES` and
    `MAX_BODY_NAMES` are 1500 (1 078 features evaluate in 57 s cold; 2000
    would pass the gateway's 90 s timeout). Golden `b7-second-floor`: 470 bodies,
    solid for solid against an independent build123d script on STEP,
    nothing interfering, probed exactly.
- **Decided while roofing the house** (ROOFING, 2026-10-30; Chief
  Architect's roof planes carry a sheathing layer and a roofing layer, with
  fascia and rake boards, and its Materials List counts roofing in squares
  and drip edge by length; Revit's roof type is a compound of layers):
  - _A roof option, the deck drawn, the covering listed._ `loft.roof` 1.9.0
    adds Roofing (None, the default; Asphalt shingles) and Roofing waste
    (10 %, 0-30) to a gable on picked walls. Roofing is a material the user
    picks, as the wall's Exterior finish is, so a new roof and every roof
    update (1.2-1.8 -> 1.9.0) take None and are 1.8.0 member for member: no
    update adds a covering nobody asked for (VISION, 2026-10-30). The deck
    (7/16 OSB, `deck`), the fascia and the rake boards are DRAWN; shingles,
    synthetic underlayment, drip edge, starter and ridge cap are LISTED from
    the deck panels' metadata (`loft_wire.roofing`), as rebar is from a
    pour: a shingle course is thinner than any section a builder reads and
    what is bought is the deck's measured area. A hip, a typed bearing and a
    gable with no eave overhang (no tails to hang a fascia on) take none.
  - _The deck._ Square to the plane on the rafters' top plane, from the
    fascia's outer face up to the ridge line, so the two planes meet on
    that line with the vee a ridge vent leaves (a plumb cut would read
    longer than its sheet). Along the ridge it is flush with the end walls'
    sheathing face. Courses of 48 in run up from the eave, the last ripped;
    each course's sheets are at most 8 ft and every end joint is CENTERED on
    a rafter, staggered 4 ft (even courses start with up to 8 ft, odd ones
    up to 4 ft, each to the farthest rafter center it reaches, never
    leaving a piece under 12 in). APA asks a panel end to bear on framing
    with its nails 3/8 in in; the PM's sheets laid 96 in from the rake end
    at X 95.5625, 5/16 in onto the rafter at 96. B7's deck nests on 21
    sheets by the cut list's rule (the PM's layout on 19 by the same rule,
    20 by its hand count). Listed under Roof, not with the walls' OSB (`ROLE_SYSTEMS`).
  - _Fascia and rake boards._ The fascia is the smallest 1x whose width
    covers the tails' plumb cut (B7: 8.106 -> 1x10; a 1x12 at most, deeper
    is refused, a 2x fascia being a later rung), its top level with the
    rafters' top plane at its outer face so the deck rests on its edge, in
    the fewest pieces of 16 ft or less jointed on the rafter nearest an
    equal division (B7: X 144, 2 x 14 ft an eave; the PM's 12 + 14 put the
    joint 7/16 in off the rafter's center). A 1x6 rake board runs up each
    rake on the gable's outer face, its top in the deck's top plane,
    plumb-cut at the fascia's face and the ridge; the end walls' corner
    boards and siding and the gables' lap it covers are cut to it (a cut
    of its own section, Objects To Cut listing exactly the bodies it meets,
    found by clipping its section against each body's sketched loops), as a
    carpenter fits them under the rake trim. Trim takes the walls' finish's
    trim material, else SPF.
  - _Bought as a roofer buys it._ Shingles 3 bundles a square and
    underlayment by the 10-square roll, both ceil(net x (1 + waste) /
    coverage) once over the line; drip edge in 10 ft sticks lapped 2 in,
    ceil((L - 2) / 118) a run (a stick does not turn a corner); starter on
    the eaves and ridge cap by the whole foot. Bundles and rolls are priced
    Each with neither stock nor sheet (migration 0032 widens the two Each
    CHECKs), drip edge Each per 10 ft stick, starter and ridge cap per foot.
    Three library materials, listed not drawn: asphalt shingle (ASCE 7's
    asphaltum, 81 pcf, 1 300 kg/m^3), polypropylene (905) and 3105 aluminum
    (2.72 g/cm^3).
  - _Trim nested on stock (TRIM-NESTING)._ Casing, corner boards, fascia and
    rake boards are one line per member, profile and material, cut from the
    shortest stock that covers the longest piece, first fit decreasing with
    a 1/8 in kerf: B7's 23 casing pieces take 14 8 ft sticks, not 23
    (`cuts_mm` lists the cuts). Framing is not nested: a joist or stud is a
    stick of its own, as framers buy them.
  - _Gable panels by their plan rectangle (GABLE-SHEET-NESTING)._ A body's
    frame was its two largest perpendicular faces, so a gable trapezoid
    read along its sloped top. A panel (a right prism of its largest face,
    1 1/4 in thick or less) now takes the edge-face normal that boxes the
    face in the least area, keeping the largest edge face on a tie: B7's
    12 gable panels nest on 4 sheets, not 6; rectangles, boards and mitered
    casing measure as before.
  - _Numbers._ B7 at 6/12: each plane 108.75 in plan, 121.5862 on the
    slope, by 288.875: 70 246.42 in^2, 4.8782 squares, 17 bundles, 1 roll;
    drip edge 1 064.09 in, 14 sticks; starter 48.15 ft (49), ridge cap
    24.07 ft (25); 24 deck panels on 21 sheets; 4 fascia boards on 14 ft, 4
    rake boards on 12 ft. At 8/12, 130.7012 a plane, 75 512.64 in^2, 18
    bundles. Golden `b7-roofing` (B7 sided in lap and roofed): 361 bodies,
    385 860.298 in^3, solid for solid against an independent build123d
    script on STEP; nothing interferes, probed exactly, in B7, at 8/12, 28
    ft, in vinyl, unsided, unsheathed, with no gable ends and turned off
    the origin.
- **Order of work** (BACKLOG "Plugins and buildings"): registry with the
  twist as its first consumer, UI, lumber materials, cut list, then the deck,
  walls, hosted windows and doors, and roof against
  `docs/reference-parts/buildings.md`; timber frame and the house assembly
  (sub-assemblies from ASM-A3) come later.

## 24. In-context references (ASM-A3-IN-CONTEXT)

**What working users do.** Fusion 360's Edit in Place activates one component
inside the assembly; the others stay visible and pickable, and a sketch
projection or an extent taken from another component is an associative
cross-component reference. Moving or editing the referenced component
recomputes the dependent one. Break Link turns the projected curve into plain
sketch geometry where it last was. SolidWorks' Edit Part stores an external
reference (`->`) that names the assembly it was made in (the context) and the
referenced component; the part opened alone keeps the last values it was
given (`->?`, "out of context") until that assembly is opened again; Lock
freezes the values and Break removes the reference for good. A reference to a
deleted component is reported as dangling, never re-attached to whatever is
closest. Onshape keeps a snapshot of the assembly (an in-context "Context") in
the Part Studio and updates it on demand. All three refuse, or report,
circular references.

**Decisions.**

- **Edges first, through Project.** A sketch entity may be projected from an
  edge of another component (a line, an arc or a circle seen face-on), using
  the same Project tool and the same fixed, purple, Break-link-able entity as
  SKETCH-PROJECT-EDGES. Face offsets and up-to-face extents from another
  component come later (BACKLOG note); the link below is the shape they will
  reuse.
- **Storage: on the entity, in the sketch params.** A projected entity's
  `projection` holds either the same-part `edge` (as before) or an
  `in_context` link: the context `assembly_id`; `host_occurrence_id`, the
  occurrence of the edited part that the sketch was drawn in; `occurrence_id`
  and `part_id`, the referenced component and the part it was when picked;
  `edge`, the edge signature in that part's own frame; and `resolved`, the
  edge as last resolved, as a 3D line, circle or arc in the edited part's
  frame. Occurrence ids are the ASM-A3 uuid5 chain, so a reference into or
  out of a rigid sub-assembly needs no second id type. No table changes, so
  no migration: stored parts and assemblies load unchanged, and an entity
  without the link dumps byte for byte as before.
- **Who resolves what.** Geometry, inside every assembly evaluation: after the
  solve it re-finds each link's edge on the referenced occurrence's body,
  carries it through that occurrence's solved pose and the inverse of the
  host's into the host part's frame, writes it into the host's `resolved`
  and rebuilds that part, then solves again; it repeats until nothing moves
  (at most 8 passes; past that the link is `not_converged`). Only links
  whose context is the assembly being evaluated are resolved, and a part
  without links costs nothing extra. The sketch rebuild projects `resolved`
  onto the sketch plane with the kernel projector the same-part projection
  uses, so the part rebuilds the same way in and out of its context.
  Documents owns the stored link: it validates it on every feature write (the
  assembly is the caller's, the host occurrence places this part, the
  referenced occurrence places `part_id`) and stores the resolved values.
  The gateway joins the two: after `/geometry/assembly/evaluate` it writes
  changed `resolved` values back to documents as metadata (no undo step, no
  `tree_version` bump, the head history snapshot amended), the
  DESIGN-INTENT-BACKFILL rule; a later save carrying an older `resolved`
  keeps the stored one. The web talks only to the gateway.
- **Out of context (the rule).** A part opened alone, or used in another
  assembly, rebuilds from the `resolved` values its context assembly last
  wrote, and its links are reported as out of context, never as errors; they
  update the next time the context assembly is evaluated. That is
  SolidWorks' rule. A link with no `resolved` yet keeps the coordinates it
  was drawn with.
- **Errors, never re-attachment.** A link whose referenced occurrence is gone
  is `component_missing`; one whose occurrence now places another part is
  `component_replaced`; an edge that no longer resolves is `edge_unresolved`
  or `edge_ambiguous`. Each is a typed error on the dependent sketch in the
  evaluation's `in_context` list, shown on the component and on the sketch.
  The entity keeps its last resolved geometry, and nothing is ever matched
  against a different occurrence.
- **Break link** drops the link and keeps the entity where it last resolved
  (Fusion's Break Link; the same action as for a same-part projection).
- **Cycles.** A link whose referenced part is the edited part, or reaches it
  through other parts' links, is refused at write time with
  `in_context_cycle`, naming the chain. Geometry treats any cycle that gets
  through (data written before a part was swapped) as a `cycle` error on
  each link in it, and resolves none of them.
- **Edit in Place** opens the part workspace with `?context=<assembly>` and
  `&occurrence=<host>`: the other components are drawn ghosted around the
  part at their solved poses relative to it, and Project offers their edges.
  Onshape edits in-context the same way, in the part's own workspace. Fusion
  stays in the assembly, but its tools are the part's tools there too.

## 25. Pipe and Plane Along Path (PIPE-ALONG-PATH)

Fusion 360's Pipe and Plane Along Path, the two commands a tube frame is built
from (bike.md BIKE-TUBE-PLANE, BIKE-SWEEP-PATH-PICK, BIKE-NO-INCLUDE-SKETCH).
Decisions, each Fusion's unless noted:

- **A new feature type, not a Sweep option.** `pipe` takes a picked chain of
  curves (`loft_wire.pipe.PathSegment`: a sketch curve of an earlier sketch,
  construction curves included, or a model edge), an outside diameter and an
  optional wall (Fusion's _Hollow_). No profile sketch: the section is centered
  on the path's start, normal to it, so the tube is centered on the path
  everywhere. One skeleton sketch feeds any number of Pipes. Operation is the
  sketch solids' `add`/`cut` + `merge` (Join / New Body / Cut).
- **Chaining** (`kernel/path_chain.py`): picks are ordered on every rebuild,
  so pick order and drawn direction never change the tube. Three curve ends at
  one point (a branch), two separate chains, a curve picked twice, or a closed
  curve picked with others are `sweep_path_not_connected`. The chain runs so
  the first pick is traveled start to end (a model edge from `end_a` as
  picked). The same branch test now guards a Sweep's whole-sketch path, which
  used to fail as a kernel ValueError on a branched skeleton.
- **Sharp corners are mitered** (`BRepOffsetAPI_MakePipeShell` right-corner
  transition), as Fusion's Pipe and Onshape's Sweep build them. A miter cuts
  through the corner on the bisecting plane, so volume and wall area are
  exactly section x center-line length; the corner golden's centroid is
  derived in closed form (`derive.py`) and matches to 1e-10 mm. The same call
  closes a CLOSED chain with corners (a square loop), which the Sweep refuses
  (§19: OCCT's default transition sweeps it to zero volume). A bend tighter
  than the outer radius is `sweep_failed`; a self-crossing tube is
  `sweep_self_intersecting` (§19's check).
- **Face names by role**: `wall:<curve>`, `bore:<curve>`, `start`, `end`,
  where `<curve>` is `<sketch id>:<entity id>` (or `edge<i>` for a model
  edge), so a later fillet or hole keeps its reference through a diameter or
  skeleton edit.
- **Plane Along Path** (`kind: "along_path"` datum): the point at `ratio` of
  the curve's arc length or `distance_mm` along it (past the end is
  `datum_path_out_of_range`); normal = the tangent in the direction of travel;
  `x_dir` = the owning sketch's normal for a sketch curve (continuous under
  skeleton edits, so a sketch on the plane never jumps a quarter turn), else
  the on-face rule. Not Fusion-specified; recorded here.
- **The bike** (`frame-bike-4-pipes-one-skeleton-head73`): four ring Pipes on
  one fully-constrained skeleton fuse into one valid lump matching a plain
  build123d twin to 3e-9 relative (empty two-way difference), at 73 and 72 deg.
  Its STEP round trip drifts like the moto frame's (OCCT, shared by the twin).
- Not built (Fusion has them): square/triangular sections, a partial
  `distance` along the path for the Pipe itself.

## 26. Library thumbnails (LIBRARY-THUMBNAILS)

Fusion's Data Panel and Onshape's document list show a picture of each
document; the registers and the assembly Add panel now do too.

- **Rendered server-side, in geometry, from what evaluate already makes.** A
  part renders its content-addressed body GLB; an assembly the solved one-file
  `glb` export (placements baked in); a drawing its first sheet's
  `ComposedSheet` (paper, frame, title block, visible edges). Routes
  `POST /api/v1/thumbnail/{part,assembly,drawing}` take the kind's existing
  evaluation request (`geometry/thumbnail_api.py`).
- **Renderer: numpy + Pillow** (`geometry/thumbnail.py`). Back-face culling,
  painter's algorithm at 2x supersampling, a face-id buffer that draws B-rep
  edges and the silhouette wherever neighboring pixels change face, fixed
  key + fill + ambient light, Lanczos downsample on premultiplied alpha. 256 px
  RGBA PNG, transparent ground, isometric (+X, -Y, +Z eye), body in the
  viewport's `aluminum`. No GPU, OpenGL/OSMesa or headless browser, nothing
  fetched at runtime; Pillow is MIT-CMU (already in the image via reportlab).
  ~0.1 s for a simple part. Painter's ordering can misdraw interpenetrating
  geometry; acceptable at 48 px.
- **Cached by the content address of the inputs** (kind + renderer version +
  request JSON, `geometry/thumbnail_store.py`) on the drawing-artifact store
  seam: S3 prefix `thumbnails/` when `S3_URL` is set, else an in-process LRU.
  So a tree version renders once; a failure is never cached.
- **Failure is a 422, never a picture.** An errored feature is
  `thumbnail_failed` even though evaluate still has a last-good body; an
  assembly component without a body, or a failed drawing view, likewise. A
  document with nothing to draw is `thumbnail_empty`. The web shows the
  placeholder for both (flag ink for failed).
- **Never ahead of modeling** (`geometry/thumbnail_gate.py`). Thumbnails do
  not enter the modeling admission gate: a register's burst of one request
  per row would fill its queue and get other users' evaluates refused. A cache
  hit is served with no gate; a render passes a no-queue gate (1 at a time,
  `THUMBNAIL_CONCURRENCY`) that admits only while the modeling gate has
  nothing running or queued, else 503 + `Retry-After: 2`. The web loads a tile
  only as it nears the viewport (IntersectionObserver), keeps at most 4
  requests in flight, and waits out a 503 behind the placeholder.
- **Rendered lazily, on first view, not on save.** Rendering on every
  evaluate would put a render behind the admission gate after each edit,
  ahead of the modeler's next rebuild; the first library view after an edit
  pays once, usually from a warm rebuild cache (the modeler's affinity worker).
- **Gateway: owner scope and revalidation** (`gateway/thumbnails.py`). GET
  `/{parts,assemblies,drawings}/{id}/thumbnail` reads the evaluation request
  from documents with the principal (foreign id = uniform 404), then relays.
  `ETag` = hash of the same inputs, `Cache-Control: private, no-cache`; a
  matching `If-None-Match` is a 304 without a geometry hop. Not a version in
  the URL: an assembly's picture changes when a child part is edited without
  its own version moving. Own `thumbnail` rate-limit bucket at 600 per
  window (compute is 120): a register view is one request per row.
- **Web** (`components/DocumentThumbnail.tsx`): fetched as a blob through the
  typed client (an `<img>` cannot carry the bearer token), keyed by the
  document's version so an edit refetches; never shows the previous picture
  while a new version renders.
- No schema change: nothing is stored in Postgres.

## 27. Price book (PRICE-BOOK)

The founder asked for a price column on the cut sheet. Chief Architect's
Master List feeds its materials list a price per item, and SolidWorks' Cost
property feeds a BOM column; Loft's price book feeds the cut list.

- **One book per user, in documents** (`price_books`, unique per owner, with
  the ISO 4217 currency; `price_book_entries` in the user's order; migration
  0022). No workspaces yet, so a book is the caller's: there is no id in the
  route (`GET`/`PUT /api/v1/price-book`) and every query filters on the
  gateway-forwarded principal. A user who never saved one reads an empty USD
  book and nothing is written until the first `PUT`. A `PUT` replaces the
  whole book under a row lock, so two saves serialize and the later wins whole.
- **An entry is a material, a lumber profile, a unit and integer cents**
  (`loft_wire.price_book`). Units: `each` (one stock piece, with its stock
  length, one of `STOCK_LENGTHS_FT`), `linear_foot` or `board_foot`, the last
  two for any stock length. Material and profile are the library's closed
  keys (`spf_lumber`, `us_2x4`), so a typo is a 422, not a price that never
  matches. One price per (material, profile, unit, stock length); at most 500
  entries; 0 to 10,000,000 cents, a strict JSON integer (`3.98`, `398.0`
  and `"398"` are refused). The database backs the two rules a bad write
  would corrupt silently with CHECKs: no negative price, and a stock length
  exactly when the unit is `each`. Per-part prices are later.
- **Lines are priced on the stock pieces bought** (`loft_wire.cut_list.
price_lines`, pure code the gateway applies to every part and assembly cut
  list). Stock quantity is one per piece until CUT-LIST-NESTING, so the
  offcut is paid for, not credited, as a yard invoices. The unit price per
  stock piece is the `each` price for that stock length, else per foot x the
  stock length, else per board foot x nominal thickness x nominal width x
  stock length / 12 (2x4 x 8 ft = 5.333 BF; 5/4x6 counts 1.25 thick). Board
  feet use the NOMINAL size, as yards sell them, read exactly from the
  profile's name.
- **Money is integer cents, rounded once per stock piece, half up.** A
  board-foot price is the only one that can fall between cents; it is
  computed as an exact fraction and rounded once per piece, then multiplied
  by the stock quantity, as an invoice line is (10 x 533, never
  round(10 x 533.33)). No float touches money: ints and `Fraction` in
  Python, BIGINT in Postgres, JSON integers on the wire.
- **A missing price is blank, never $0.** A line with no entry, no material
  or no stock length (unclassified, or longer than any splice) has null unit and
  extended price; the response has `currency`, `total_price_cents` (the
  priced lines' sum, null when none is priced) and `unpriced_lines`. An
  assembly's list is already one grouped list across its parts, so its total
  is the sum of its lines. A deleted part an assembly still places is in
  `missing`, not a line, so it is not counted as unpriced.
- **A member longer than stock is spliced** (CUT-LIST-LONG-STOCK, after
  QA-B7 left B7's 288 in rims, sills, plates and ridge blank). A framer
  splices a long plate or rim from stock pieces, joints over studs or
  joists, and Chief Architect's materials list buys it that way. The rule
  (`stock_splices`): only a member longer than the longest stock (20 ft) is
  spliced; its stock is the combination of at most 5 pieces covering it in
  the FEWEST PIECES (joints), then with the LEAST WASTE (fewest feet bought)
  (SPLICE-FEWEST-PIECES, 2026-10-23; until then waste came first). Each
  joint must land over a stud or joist and double top-plate joints must be
  offset 24 in (IRC R602.3.2), so framers order plates and rims in the
  longest lengths and cut blocking from the offcut: 28 ft with 8, 10 and
  16 ft stock is 2 x 16 (4 ft over), not 10 + 10 + 8, and 37 ft is 2 x 20
  (3 ft over), not 14 + 12 + 12 (1 ft over).
  Ties are common (24 ft is 12 + 12, 14 + 10 or 16 + 8; 26 ft is 14 + 12 or
  16 + 10) and list most even first; for pricing, the cheapest tie whose every
  piece has an Each price wins, so the stock shown can follow the book, at
  the same piece count and waste. When no splice of the first tier is priced
  whole, the next tier is tried (CUT-LIST-SPLICE-TIES, a yard's quote): 28 ft
  with no 14 ft in the book buys 2 x 16 rather than staying unpriced, and
  only when no tier prices does the first tier's stock show unpriced.
  The line's `stock_pieces_ft` carries
  the pieces (`[12, 12]`; `[16]` unspliced), `stock_length_ft` is null for a
  splice and `waste_mm` sums the splice's offcut. Each prices only a splice
  the book prices whole (one unit per line, never Each and per foot mixed);
  else per foot prices the feet bought and per board foot each piece,
  rounded once per piece. **Every row multiplies out:** a splice row's Stock
  is per member ("16 ft + 8 ft"), its `stock_quantity` (the CSV's Stock qty)
  counts one splice SET per member, its unit price is one set's pieces
  summed, and `extended_price_cents` is unit x `stock_quantity` on every
  line, lumber and sheets alike (B7's rims: 2 x $34.44 = $68.88). A Pieces
  column was the other option; it was not added, because the buyer reads
  the pieces from the Stock cell and one more column would not fit the
  panel. Past 5 x 24 ft (120 ft; 5 x 20 ft for boards, decking and
  timbers; more often a modeling slip than a plate) a member has no stock,
  stays unpriced and its `stock_note` says why. The
  panel and CSV write the splice as a framer does (`2 × 12 ft`,
  `16 ft + 8 ft`; the CSV with an ASCII x), and a blank opens the book with a
  row for each piece length it does not price yet. B7 with the QA round's book plus an 8 ft SPF 2x10
  at $11.47 prices to the last line: $2,608.83 + $260.04 = $2,868.87
  (`packages/loft-wire/tests/test_price_book.py`). B1, B2 and B5 have no
  member over 20 ft, so their totals are unchanged.
- **Spans are one piece** (NO-SPLICE-SPANS, 2026-10-23). A splice is a
  hinge: a plate, sill or rim bears on the foundation or the joists along
  its length, a ridge board and a ledger are carried along theirs, and
  decking and rails are joined over a joist or post, so they may splice. A
  member that SPANS between bearings may not: FLOOR-JOIST-SPAN's
  left-and-right 285 in joist listed as 2 x 12 ft would be two cantilevers.
  The rule reads the member's ROLE from the plugin manifests
  (`ONE_PIECE_ROLES`): joist, beam, header, rafter, common, jack,
  valley_jack, cripple, hip, valley, tie_beam and girt span; stud, king,
  post, guard_post and baluster are columns, which are never spliced
  either. Every other role, and a body with no plugin member (role
  unknown), may splice. A deck beam is one piece too, though IRC R507.5
  allows a multi-span beam's splice over a post: the list does not know
  where the posts are. A one-piece member buys the shortest single stock
  that covers it; past the longest it has no stock, stays unpriced and
  says so (`stock_note`: "One piece, longer than 24 ft stock: a joist is
  not spliced"), in the panel's Stock tooltip and the CSV's Stock cell.
  The line carries `one_piece`.
- **Stock lengths run to 24 ft for dimension lumber.** Grading rules
  (WWPA, SPIB) sell lumber in 2 ft multiples, and US yards stock 2x
  joists and rafters to 24 ft (southern pine and Douglas fir commonly to
  24, SPF often to 20); boards, decking and timbers are listed to 20 ft.
  `STOCK_LENGTHS_FT` is 8 to 24 by 2 (18, 22 and 24 were added) and
  `stock_lengths_ft(profile)` gives a profile's. Because a book may not
  price the new lengths, pricing is a yard's quote: the line's stock; for
  18, 22 or 24 ft, which not every yard stocks, the next longer up to the
  first common length (a 17 ft rafter is 18 ft stock, 20 ft at a yard
  pricing no 18, as before); a common length stands alone, so its blank
  still asks for the price rather than buying longer; then, for a member
  that may splice and is over 20 ft
  (the longest every yard stocks), the splice tiers, so B7's 24 ft rims,
  plates and ridge are 24 ft stock but still price as 16 + 8 with the QA
  round's book, so its total is unchanged. Splices
  of dimension lumber now draw on 18 to 24 ft too (36 ft is 2 x 18).
- **CSV:** `Stock qty`, `Unit price (USD)`, `Price unit` (Each, Per ft,
  Per BF) and `Extended (USD)` as plain numbers (`28.47`, no symbol or
  separator, so a spreadsheet sums them), an unpriced line's cells blank, and
  a Total row ("Total", or "Total of priced lines, N unpriced"). A formula
  trigger after leading whitespace is escaped too (`" =1+1"` becomes
  `"' =1+1"`), closing CUT-LIST-CSV-HARDEN.
- **Checked:** B1 measured from its golden totals $943.94 with the sample
  book and $839.54 with 1 line unpriced once the 6x6 price is deleted; B2
  (walls with door and window, and the 6/12 roof) $396.07; B1 once and B2
  twice $1,736.08 (`services/geometry/tests/test_cut_list_prices.py`); the
  same B1 numbers and CSV through the three services
  (`test_cut_list_chain.py`).

## 28. Hole target body (HOLE-ACTIVE-BODY)

A Hole used to resolve its face against, and cut, the ACTIVE body: the most
recently built one. In a multi-body part (every framing plugin: one body per
stud, plate or joist) a hole on an earlier member either failed
(`hole_off_body`) or, when the active member had a congruent face, matched it
through a resilient tier and drilled that member instead. Fusion 360 and
SolidWorks cut the body the picked face belongs to.

- **The owner is the body whose face matches best.** A stored face reference
  holds a signature, not a body (its `feature_id` is the tip body feature at
  pick time), so the evaluator matches it against every body at the
  resolver's own tiers (`face_match_tier`, `face_owner_body_id`). The most
  certain tier wins (exact < named < durable), so an exact match on a stud
  beats a translated match on the last plate. A tie keeps the active body
  when it is tied (the pre-fix answer, so nothing that resolved there moves)
  and is otherwise `subshape_ambiguous`. No match anywhere falls back to the
  active body, which fails as before. A one-body part never scans.
- **The drilled body becomes active**, as a boolean's result or a new body
  does, so a following pattern or mirror of the hole repeats it in that body.
- **Feature Scope** (SolidWorks): `scope_bodies` lists further bodies,
  by base feature (the boolean operand rule), that a through-all bore also
  cuts. Absent means the owner only, which is also what keeps a through-all
  hole on a stud from drilling every member behind it (SolidWorks'
  auto-select would). One coaxial tool spans all of them; the counterbore or
  countersink seats in the owner, where its depth is validated. A scoped body
  the bore misses is `hole_off_body` pinned to it; a scope naming a body
  twice is a 422. A blind hole may keep a scope (since HOLE-SCOPE-UI) but
  drills its owner only: its depth is measured there.
- **Stored parts: fixed in place, not versioned.** The change can only alter
  a multi-body tree whose hole resolved off its owner, and every such hole
  was wrong: it failed (so nothing after it built) or drilled a member the
  user did not pick. Versioning would keep that wrong geometry for every
  stored framing part. A single-body part cannot change: all 132 tree goldens
  (the 64-body walls included) rebuild to the same GLB and BREP bytes before
  and after, and `test_single_body_hole_is_byte_identical_to_the_direct_cut`
  pins it.
- **The same rule for every picked face or edge** (`geometry/features/owner.py`):
  an `on_face` datum, a midplane or angle-datum face side, an angle datum's
  edge line and a pipe's model-edge path resolve on the owning body; a
  fillet, chamfer, shell or draft modifies the body owning its picked edges
  or faces and makes it active. Each had the same bug (a datum on a stud's
  face sat on the last plate's congruent face). One feature modifies one
  body, so picks on two bodies are `subshapes_on_several_bodies`; Fusion
  would fillet both, which is a later slice. Predicate edge selections
  (`all_edges`, `axis_parallel`) still mean the active body.
- **Not changed, by design or for later:** body-scope pattern and mirror
  repeat the active body; the sheet-metal flange, hem and relief resolve on
  the active body. (Cuts and sketch projection followed: Objects To Cut,
  below.)
- **Checked:** goldens `hole-through-r5-first-of-two-bodies-40x25x10` and
  `hole-scope-through-two-bodies-r3-40x25x10`, each equal to a direct
  build123d construction in volume, area, centroid, topology and mesh
  (`tests/test_hole_owner_body.py`).
- **Sheet goods are priced Each per sheet** (SHEATHING, migration 0023). An
  entry's profile is a lumber profile or a sheet product (`osb_7_16`); a
  sheet product's entry is `each` with its `sheet` ('4x8', '4x9', '4x10')
  and no stock length. A sheet line (one per product, material and sheet) is
  priced by that entry times its sheets: B2's OSB 10 x $24.98 = $249.80, B5's
  plywood 4 x $42.50 = $170.00 (by area; since SHEET-COUNT-PIECES, below,
  B5's walls are 12 x $24.98 = $299.76).
- **Sheets are counted by the panels cut from them** (SHEET-COUNT-PIECES,
  2026-10-23, reversing the area count). A yard sells whole sheets, and
  `ceil(net area / sheet area)` under-buys the rips and fillers that cannot
  share a sheet: B5's walls are 10 sheets by area and 12 to cut. The model
  already lays out every panel, so `sheets_to_cut` counts them under one
  deterministic rule: panels go largest face first (then longest, widest);
  each is cut from the smallest offcut of its line (same product, material
  and sheet) that covers it whole, else from a new sheet; a panel is cut
  from a corner, long side along the sheet's, leaving a full-length rip
  beside it and an end across it as offcuts. Openings are not credited
  (framers sheathe over them and cut them out), so a panel is its whole
  face (a kerf is allowed for since SHEET-KERF, below). The line carries `offcut_area_mm2`, its
  sheets' area less its net area, shown in the Stock cell's tooltip beside
  the net area. B7's OSB is 21 sheets, not 17 (18 panels 48 wide; each 37 in
  filler a sheet, whose 11 in rip holds one 5.9375 corner rip; one sheet
  for the other two rips): $2,968.79 with the QA round's book, the 28 ft
  house $3,347.92; its subfloor stays 12, B5's 4. The CHECKs became "each has a stock length
  or a sheet" and "never both". The CSV gains `Area (sq <unit>)`; a sheet
  line has its area there, `4x9 sheet` as its stock and no lengths.
- **A kerf is lost at every cut, and the panel gap absorbs it** (SHEET-KERF,
  SHEET-KERF-HALVES, SHEET-KERF-GAP; founder, 2026-10-23). `sheets_to_cut`
  takes 1/8 in (`SHEET_KERF_MM`, a circular or panel saw's blade) from each
  rip and end it leaves, and only from a side actually cut: a panel side at
  least the sheet's (or offcut's) side less APA's 1/8 in panel gap
  (`SHEET_GAP_MM`) is laid uncut and leaves no offcut. Panels are laid with
  that gap, so a piece up to 1/8 in short of its modeled size on any side
  fills the panel: a 4x8 cut in half gives two 47 15/16 in pieces that fill
  two 48 in modeled squares, and a 24 in rip's 23.875 in remainder fills
  the next 24 in rip. Kerfs still add up past the gap: three 16 in rips
  leave the third 15.75 in (1/4 in short), so they take two 48 in sheets,
  and three 32 in thirds of a 96 in sheet do not fit one. The kerf-only
  rule (SHEET-KERF alone) had bought B5's subfloor 6 sheets and B7's 14;
  with the gap the counts are SHEET-COUNT-PIECES' again: B5's plywood 4
  ($170.00), its OSB 12, B7's subfloor 12 and OSB 21 ($2,968.79), the 28 ft
  house's subfloor 14 ($3,347.92). The rule applies to every sheet line,
  floor and wall alike. Those are the two-ply house of `test_price_book.py`;
  built in the app with HEADER-PLIES' three-ply 2x6 headers (six more 8 ft
  2x6 at $6.48, $38.88), B7 prices to $3,007.67 and the 28 ft house to
  $3,386.80 (`house-b7.spec.ts`).
- **Floor panels keep the strength axis across the joists**
  (SUBFLOOR-GRAIN, 2026-10-23). APA lays floor sheathing with its strength
  axis (the sheet's 8 ft length) across the supports, so a subfloor panel
  (role `subfloor`, `GRAIN_LOCKED_ROLES`) is cut with its long side along
  the sheet's length and is never turned to fit an offcut: its offcuts
  keep the sheet's frame. Wall sheathing (role `sheathing`) may run either
  way, so its panels turn to fit. Subfloor and wall panels of one product
  are separate lines. A panel's true orientation comes from geometry:
  `/bodies/extents` now gives each extent's world direction
  (`BodyExtent.axes`), and the part's joists (role `joist`) give the joist
  direction, so a panel's across side is its face axis more nearly
  perpendicular to the joists (`_across_along`), kept as `(across, along)`
  through `sheets_to_cut`, which no longer turns a floor panel to
  `(long, short)`. A last-column panel 30 in across and 48 along is cut
  across the sheet's length (three to a 4x8, where turned they took two).
  With no joist in the part or no axes (an older geometry), the longer side
  is taken as across, as every full panel lies. B5's and B7's subfloors (both
  spans) lie 96 across, so their counts are unchanged.
- **Review fixes** (2026-10-23). The END left by a panel up to 1/8 in wider
  than its offcut records the material's width, `min(panel, offcut)`, so
  the gap's 1/8 in never compounds (96 x 24, 40 x 24, 30 x 24.125 and
  20 x 24.25 take 2 sheets, not 1). A line priced on a longer single length
  than it listed (18 ft bought as 20 ft) shows the length bought in
  `stock_length_ft`, and one bought as a splice shows none. The nesting
  moved to `loft_wire.sheet_nesting`.
- **Saves are versioned** (PRICE-BOOK-VERSION, migration 0023). The book has
  a `version`, 0 until the first save and one more per save, served in the
  body and as the `ETag`. A `PUT` sends the version its draft was read at in
  `If-Match`; documents compares it under the row lock and refuses a book
  saved since with 412 `price_book_stale` (`details.version` the current
  one), and a `PUT` with no `If-Match` with 428. Two first saves race on the
  owner unique, and the loser is a 412 too. So of two saves drafted from one
  version the second is refused and nothing is lost or merged; the dialog
  says the book changed elsewhere and Reload drafts from the stored book.
  This replaces the dialog's re-read before its `PUT` (e50182d), which a
  save landing between the read and the write could still overwrite.
  Existing books start at version 1. The downgrade drops the version and the
  sheet prices (an older Loft cannot hold them) and keeps every lumber price.

### Objects To Cut (CUT-OBJECTS-TO-CUT)

An extrude, revolve, sweep, loft or pipe CUT removed material from the active
body only, so a notch drawn across a top plate and three studs cut the plate
and left the studs whole, and a cut through an earlier stud alone was
refused (`cut_removed_nothing`). Fusion 360's Objects To Cut lists every body
the tool meets, ticked; SolidWorks' Feature Scope has _All bodies_ (applied
on every rebuild, so a body added later is cut too) and _Selected bodies_.

- **`cut_bodies` on the five cut params** (`loft_wire/cut_bodies.py`):
  `"all"` is every body the tool meets, found on each rebuild (SolidWorks'
  All bodies, Fusion's default list); a list names bodies by base feature
  (the boolean operand rule) and cuts exactly those; absent is the active
  body. A new cut stores `"all"` (web dialogs and loft-script); unticking a
  body stores the ticked list, which stays a list when a body is re-ticked
  (the rows are only the bodies met and listed, so "every row ticked" is not
  "every body"); "Cut every body it meets" is the way back to `"all"`. A
  scope on an add, an empty list or a body named twice is a 422. `"all"`
  was chosen over storing the met list because a framing edit adds and
  renumbers members, and a cut over a wall should keep cutting the studs
  under it; a list is the narrowing choice, as in both incumbents.
- **Stored cuts are versioned by absence, not fixed in place.** Unlike
  HOLE-ACTIVE-BODY, an active-body cut is not wrong for every stored part: a
  modeler may have relied on it (a cut through two bodies meant for one).
  So absent keeps today's code path exactly. All 150 stored trees (tree
  goldens, sheet-metal goldens, test fixtures) rebuild to identical GLB,
  BREP, statuses and errors before and after (hashed at the HOLE-ACTIVE-BODY
  tip and with this change). Every Save of a stored cut keeps it absent; the
  dialog offers "Cut every body it meets" to opt in.
- **What is cut:** each body (tree order) is cut by every tool that reaches
  it, through the shared guarded boolean and its CM-3 predicate. An
  axis-aligned box test (`bounds_apart`: OCCT's boxes grown by shape
  tolerance, a sufficient condition for "shares no volume") skips the
  booleans it rules out. Errors stay typed and leave every body untouched:
  nothing cut, or one region of a multi-region profile meeting no body, is
  `cut_removed_nothing`; a LISTED body the cut misses is
  `cut_removed_nothing` pinned to that body (as a scoped Hole's
  `hole_off_body`); a listed id that is not a current body is
  `reference_unresolved`. `FeatureResult.cut_bodies` reports the bodies cut,
  which the dialog's list shows.
- **The active body after a cut** stays active if it was cut, else the first
  body cut becomes active (the Hole's owner rule: the body the feature
  touched), so a pattern or mirror of the cut repeats it there. A pattern or
  mirror of a cut over several bodies repeats it in that one body (BACKLOG
  CUT-SCOPE-REPEAT).
- **Sketch edge projection follows the owner.** Each projected edge resolves
  on the body owning it (`edge_owner_body_id`), grouped so each body is
  enumerated once; an edge of an earlier member no longer comes out sick
  (or, with a congruent last member, re-found there).
- **The owner scan's exact screen.** An exact match puts the stored point
  (a face's centroid, an edge's midpoint) within 1e-6 mm of the body, so only
  a body whose box (memoised per shape by weak reference, grown 1e-3 mm)
  holds it can match exactly. Exact is the best tier, so when screened
  bodies match exactly the ranking over all bodies would return the same
  answer (the active body on a tie, else the one body, else ambiguous); when
  none does, the full scan runs as before. Measured on 200 blocks, a hole on
  the first: 0.163 s -> 0.012 s cold, 2 full matches instead of 201
  (`test_an_owner_pick_at_200_bodies_...`). B5's trees have no picks, so
  their rebuild path is unchanged (0.33 / 0.19 / 1.16 s before, within noise
  after).
- **Hole Feature Scope in the dialog (HOLE-SCOPE-UI).** The Hole dialog lists
  the part's bodies to add to a through-all bore. Switching to Blind keeps the
  ticks, SAVES them, and says "Blind cuts its own body only: N scoped bodies
  are kept, not cut". The wire accepts a scope on a blind hole and the kernel
  ignores it there (the owner is byte-identical to the same hole without one;
  `test_a_blind_hole_keeps_its_scope_but_cuts_only_its_owner`), so a switch
  back to through-all, now or after a reload, bores the same bodies.
- **Checked:** goldens `cut-objects-to-cut-b2-front-notch-studs-16-32-48`
  (B2 plus a notch 1 in deep, X 10..52, Z 88..96 in: 106.3125 in^3 from three
  studs and both top plates, hand-derived) and
  `framing-hole-d1-fillet-r0.25-first-stud-b2` (a 1 in hole and an R0.25
  fillet on B2's first stud, the first of 48 bodies), each equal member for
  member to an independent build123d construction of the 48 boxes typed
  from buildings.md (`tests/test_cut_objects_to_cut.py`, which also runs
  every cut verb across two blocks against build123d tools).

## 28. 3D sketch (SKETCH-3D)

SolidWorks' _3D Sketch_ and Fusion 360's 3D sketch, scoped to a tube frame's
skeleton (bike rounds 2 and 3: the chain and seat stays splay out of the
frame plane, so no 2D sketch can hold them). Decisions:

- **A new feature type, `sketch_3d`, not a sketch plane option.** It holds
  points (a world `position`, and an optional `snap`) and lines that join two
  of its points by id, so a chained skeleton shares its joints as SolidWorks'
  merged 3D sketch points do. No plane, no profile: it never makes a body.
  Arcs and splines are not built (Fusion has them; the bike does not need
  them).
- **Snaps are relations, not copies** (SolidWorks adds a coincident to the
  vertex; Fusion projects it): a snapped point follows the origin, a point of
  an earlier 2D or 3D sketch (through that sketch's plane), or one end of a
  model edge (a vertex is named as `end` `a`/`b` of a picked edge's
  signature, resolved through the usual edge tiers, the end nearer the
  signature's `end_a` being `a`). Snapped points are constants in the solve.
  A missing target is `reference_unresolved` / `subshape_unresolved`. Loft has
  no datum-point feature, so "datum points" are the origin and sketch points.
- **Relations** (SolidWorks' 3D sketch set, trimmed): `coincident`, `fixed`,
  `along` X/Y/Z (SolidWorks' Along X/Y/Z: the line's direction has no
  component across the axis), and two driving dimensions, `length` of a line
  and point-to-point `distance`. No angle dimension yet (a hand-worked
  coordinate, as in the bike's first round, covers it).
- **Solver: our own, not planegcs.** planegcs is 2D through and through (its
  primitives are planar points, lines and arcs); extending it to 3D would be
  a fork of a C++ library for five equations. `geometry.sketch.solver3d` is a
  small damped Gauss-Newton over the free points' coordinates with
  minimum-norm steps (`numpy.linalg.lstsq`), starting at the stored
  positions. Each step is the smallest move that zeroes the LINEARISED
  residual, so the answer stays near what was typed but is not, in general,
  the nearest solution. Consequences, stated as the behavior users see:
  - a length dimension on a line from a held point slides the free end ALONG
    the line (the residual's gradient is the line's direction), met exactly
    in one step, so a typed point plus a length lands on the reference to
    the last ulp (the bike skeleton: every point within 1e-13 of the hand
    numbers);
  - when both ends are free the move is split evenly (minimum norm), e.g. a
    130 mm distance between two dropouts typed 128 apart moves each by 1;
  - DOF is the free coordinates minus the Jacobian's rank at the solution;
    a relation whose rows add no rank is reported `redundant`; a residual
    above 1e-9 x the sketch size after the iterations is
    `sketch_conflicting` naming the worst relation; a dimensioned line of
    zero length is refused, never divided by.
  - Cost (review 2026-10-22): the Jacobian is assembled vectorized, the
    redundancy diagnosis is ONE incremental Gram-Schmidt pass in constraint
    order (the same greedy answer as one SVD per constraint prefix, which an
    oracle test checks on 40 random sketches; the first version took 118 s
    at 200 points this way), and BLAS is pinned to one thread for the solve
    (bit-stable). A work budget of 6e9 flops, counted from the sketch's size
    and never a clock, refuses a larger sketch as `sketch_too_large`. A
    200-point skeleton solves in 0.22 s; 300 points 0.76 s; a 400-point
    chain or a 1000-entity sketch is refused (in 1.5 s at most).
  - Limits: a local solver, so an under-defined sketch keeps a solution near
    what was typed (Fusion's behavior too), and a far edit can
    flip to another branch only where the relations allow two (none of the
    five relations has a fold except a length through zero, which is
    refused).
- **Pipe and Plane Along Path read its lines** through the same
  `sketch_curve` path segment, naming the 3D sketch as `sketch` (the slot
  accepts `sketch` and `sketch_3d`). A 3D line has no owning plane, so Plane
  Along Path takes the on-face `x_dir` rule for it.
- **Ids**: snaps hold a `FeatureRef` and an `EdgeSubshapeRef` (with its
  `topo_name`); Duplicate and `.loft` import rewrite them by value like every
  other ref (`test_sketch_3d_copy.py`); point and line ids are sketch-local.
- **The bike** (`frame-bike-3d-sketch-skeleton-4-pipes`): the whole skeleton
  in one 3D sketch (main triangle, both dropouts at 410 / 70 / 130), typed
  2 mm short and 1 mm in, put on the reference by three dimensions and one
  Along Y; the four main Pipes are the 2D skeleton golden's solid to 1e-10.
  The splayed chain stays match a plain build123d twin to 4.5e-9 (empty two-way
  difference). They are not in the golden: their oblique tube-tube faces move
  4e-5 mm in a STEP round trip, the twin's identically (OCCT's
  re-approximation), past the golden gates' 1e-7 centroid bound. Piping the
  seat stays too closes three internal voids in the seat cluster (a correct
  union of ring tubes; a real frame copes the stays).

## 29. Carpenter notation in length fields (B7-MIXED-FRACTION)

**Problem.** A framer typed `11-15/32` (an 11 15/32 in sheathing-plus-joist
drop) and got 11 − 15/32: the expression language (§20) has a minus and no
mixed numbers, so the wall sat in the subfloor with no warning. `11 15/32`
was refused outright.

**What the tools do** (from their documented entry behavior; not re-checked
in this sandbox). Chief Architect and SketchUp read a length the way it is
written on a tape or a plan: `11 15/32`, `5' 6 1/2"`, and the architectural
hyphen `5'-6"` / `6-1/2"`. SketchUp's Measurements box has no arithmetic, so
a hyphen there can only be a mixed number. Chief Architect does accept
arithmetic in its numeric fields, and still reads `6-1/2` as six and a half;
subtraction is written with spaces. Fusion in inch mode accepts fractions
and feet-inches and echoes what a field resolves to.

**Rule.** A whole length entry is a number when it is (optional sign)
(optional feet: a magnitude and `'`, then the inches straight on, after a
space, or after a hyphen with no spaces) then a magnitude with an optional
`"` or unit suffix. A magnitude is a decimal, `a/b`, `w a/b` or `w-a/b` with
no spaces round the hyphen. After feet, inches are inches whatever the
document unit; with no mark a magnitude is in the document unit, as a bare
number already was. So `11-15/32`, `11 15/32` and `11 15/32"` are 11.46875
in, `5' 6-1/2"` is 66.5 in and `-3/4` is −0.75 in.

- The hyphenated `w-a/b` is a mixed number only in an imperial reading: an
  inch or foot document, or an entry that says so (`11-15/32"`, `11-15/32
in`, `5' 6-1/2"`). In a metric reading (mm/cm/m documents, the sketch
  dimension box, assembly spacing and offset) `100-10/2` is far likelier
  meant as 95 than 105, so it is not a length and is refused as ambiguous
  with both readings. `100 10/2` (space) and `100 - 10/2` stay unambiguous.
  A decimal whole (`11.5-1/2`) is never a mixed number: it subtracts.
- `11 - 15/32` (spaces both sides) and `(11-15)/32` are formulas: real
  subtraction is untouched.
- A hyphenated mixed number inside a larger formula (`2*11-15/32`,
  `w + 11-15/32`) or with a space on one side only (`11 -15/32`) is
  genuinely ambiguous and is refused, naming both readings and how to write
  each (`11 - 15/32`, `11 in + 15 in/32`). Angle and count fields are
  unchanged.
- The field echoes a carpenter entry (`= 11.46875 in`, six fraction digits,
  exact to 1/64) so a typo shows before commit.

**Stored data.** The rule is entry-time only and lives in the web
(`packages/design/src/units.ts`, `apps/web/src/features/expr.ts`). The
server grammar (`loft_wire/expr.py`) is unchanged, so every stored
expression, including any old `a-b/c` that meant subtraction, evaluates
exactly as before, and the field re-opens it with the server's value; only
text typed since the field opened is checked. A number entry is stored as a
number (mm) as before (the sketch dimension box makes it a literal, in its
own mm). Where text is stored (part parameters, assembly pattern spacing), a
carpenter entry is sent spelled out with explicit units (`11 in + 15 in/32`,
`5 ft + 6 in + 1 in/2`), which the unchanged grammar reads to the same value.
A form that reopens stored text sends it back verbatim while the field still
reads what it opened with (ValueField's session seed, the dimension box's
stored expression, the parameter row's stored text, the pattern's
`spacingSeed`); a pattern spacing written out reopens looking as typed
(`11 15/32 mm`), and is still sent as stored. No wire change.

## 30. Feature patterns: the seed, two directions, picked axes (PATTERN-GRID)

From the December 2026 benchmark (top-15 item 7, enclosure note 5, shaft
note 8).

**A pattern of a pattern includes the seed.** `Pattern2 = features
[Pattern1]` used to repeat only Pattern1's copies, so a 2 x 2 boss grid
came out with three bosses and every feature `ok` (wrong geometry, blocking).
A pattern's or mirror's recorded contribution is now its seed groups (the
groups of the features it repeated, unplaced) followed by its own placed
groups. A `body`-scope pattern's seed is the predecessor cut's tool on the
cut path and the pre-pattern body on the add path. Each group carries an
`origin` (the feature that first applied it, and its index there), and a
pattern or mirror applies each origin once, so `[Hole1, Pattern1]`, the
spelling Fusion users learn ("select the seed and the pattern"), gives the
same body as `[Pattern1]` alone instead of cutting a coincident copy. The
same holds for a mirror of a mirror or of a pattern: naming the inner
feature alone now reflects its seed too. Persisted documents that named an
inner pattern or mirror without its seed change geometry; that is the fix.
Golden: `pattern-of-pattern-boss-grid-2x2-60x40x10`.

**Two directions (a grid).** A linear pattern takes an optional
`direction_2` with the same fields as the first direction, as SolidWorks'
Linear Pattern (Direction 2) and Fusion's Rectangular Pattern do. Instance
`(i, j)` sits `i` steps along direction 1 plus `j` along direction 2. Per
direction:

- `distance_type`: `spacing` (the step between neighbors, the default) or
  `extent` (seed to last instance, step = extent / (count - 1)); Fusion's
  Distance Type.
- `flip`: reverse the direction.
- `symmetric`: `count - 1` copies on each side of the seed (2 count - 1
  along that direction), with the spacing or extent per side. Fusion's
  Symmetric direction type reads Quantity and Distance per side the same
  way.

Parallel directions are `pattern_bad_direction` (the grid would collapse
onto a row). The work bound is the product of both directions' instance
counts (symmetric sides included), a parse-time 422 past 500.

**Skip instances.** `skip` lists `(i, j)` indices to leave out (SolidWorks'
Instances to Skip, Fusion's suppressed instances in the preview). The seed
`(0, 0)` and duplicates are 422s; an index past the current count names no
instance and is ignored, so lowering a count never breaks the feature.
Circular patterns take `skip` by `i` alone.

**Picked circular axis.** `axis_ref` names the axis by a pick: an origin
axis, a model edge (a straight edge's line, or a circular edge's center and
plane normal) or a cylindrical face's axis, as Fusion, SolidWorks and
Onshape all allow. It is resolved on every rebuild, so the ring follows the
part, and it replaces `axis_point`. The LINE comes from the pick; the SENSE
(which way a partial ring turns) comes from the stored `axis_direction`,
which the dialog writes from the pick, because a circle's or cylinder's
kernel orientation can reverse on an upstream edit. A cylindrical face is
matched by its axis line alone (parallel within 1e-9, coincident within the
kernel's 1e-4 mm), not its radius or centroid: a diameter or depth edit
keeps the pick, and coaxial faces name the same axis, so matches are never
ambiguous. A pick that no longer resolves is `subshape_unresolved`, never a
fallback to the typed axis. The overlay reports each cylindrical face's
signature for the dialog to store.

**Placements as data.** The kernel builds one `Placement` (an ordered list
of rigid transforms with their `(i, j)` labels) and every path places
through it: the body add and cut paths, the `features` path and the
recorded contribution. A single row with no skip enumerates `k = 1 .. n-1`
with the old arithmetic and labels (`i<k>`), so every shipped pattern is
byte-identical; grid copies are labeled `i<i>j<j>` (`m` for minus).

All of it is additive on the wire (defaults that read as before, omitted
from the stored params while they hold the default), so stored patterns load
and re-serialize unchanged with no `param_version` bump. Goldens:
`pattern-grid-holes-4x3-skip-2-100x80x10`,
`pattern-grid-bosses-flip-extent-symmetric-100x60x10`,
`pattern-circular-axis-cylinder-face-270-60x60x10`.

## 30. Extrude: several regions in one feature (MULTI-PROFILE-EXTRUDE)

Fusion 360 and SolidWorks let one extrude take several closed areas of a
sketch (Fusion's multi-profile selection, SolidWorks' Selected Contours).
Loft's cut already took them (§4.3, a ring of lightening holes); the add
refused them as `profile_unsupported`. The decisions:

- **Regions.** A region is one outer loop and the loops strictly inside it
  (its holes), found by the cut's existing partition
  (`geometry.kernel.extrude._group_regions`). One region builds exactly as
  before: every extrude golden's GLB is byte-identical (71 checked).
- **Join** fuses each region into the active body, in the order the regions
  were drawn. A region that lands clear of the body would float as a second
  lump, which the in-chain add has always refused; it is now its own code,
  `join_off_body`, naming the region ("Region 2 of 8"). Fusion would quietly
  make it a new body; Loft asks the user to say so (New Body), so a Join
  never changes the body count.
- **New Body**, and the first body of a part whatever the operation, makes
  ONE BODY PER REGION, as Fusion and SolidWorks do. Body identity (§MB-0) is
  the creating feature's id, so the region drawn first (the smallest
  sketch-entity index on its outer loop) keeps the feature id, and each other
  region is `uuid5(feature id, "region:" + its smallest entity id)`. Both keys
  survive dimension edits, a new region and a new hole; an area or position
  order would re-point a body (and its rename and material) when one region
  grows past another. A one-region extrude's body id is unchanged.
- **Crossing or touching regions** are refused for an add
  (`profile_unsupported`, "cross or touch", exact OCCT wire distance against
  the profile wire tolerance): they would make overlapping bodies, or a Join
  whose result depends on the order. Fusion splits such a sketch into its
  smaller areas; that is a sketch-region feature of its own. A cut still takes
  them (it removes their union).
- **Cut** keeps its rule: every region must remove material
  (`cut_removed_nothing`).
- Known limits (BACKLOG notes): a region body after the first is not a
  feature, so Objects To Cut lists, Boolean operands and body renames, which
  key a body by a feature id, cannot name it yet ("all" still cuts it); a
  features-scope mirror of a New Body multi-region extrude reflects nothing.
- **Revolve** takes several regions by the same rules (REVOLVE-MULTI-PROFILE:
  the same Join, New Body and Cut code, ids and refusals). The regions are tested
  against the axis together: all must lie on one side of it, and regions on
  opposite sides are refused, as one region crossing it is. Several
  half-profiles may be closed by one centerline. Golden
  `revolve-cut-two-grooves-shaft-d30x100`; its volume, area and centroid are
  derived from the rectangles alone.

## 31. Extrude end conditions (EXTRUDE-EXTENTS)

`ExtrudeParamsV1.extent` gains four values, following SolidWorks' End
Conditions and Fusion 360's Extent types; `distance_mm` stays on the row,
unused, so switching back restores it. Stored rows dump unchanged: the default
extent and an absent `to_face` are not serialized. The kernel is
`geometry.kernel.extrude_until`.

- **`through_all`, `through_all_both`: cut only** (an add has nothing to go
  through; Fusion offers All for cuts, SolidWorks Through All likewise). The
  prism runs from the sketch plane (Both: from behind every body) past the box
  of every current body plus a margin (1 mm + 1 % of the box diagonal). The
  depth is measured at every rebuild, never stored, so a cut stays through
  when the part grows. The margin cannot change a result: the cap lies outside
  all material. Through All into empty space is `cut_removed_nothing`.
- **`to_next`** (SolidWorks Up To Next): along `direction` to the next face.
  An add stops where the profile first ENTERS a body, a cut where it first
  LEAVES material, so a cut sketched outside a tube opens the near wall only.
  The end is found by casting rays (OCCT `BRepIntCurveSurface_Inter`) from
  sample points of the profile (a 5 x 5 UV grid of its interior and 8 points
  per boundary edge moved 1e-3 mm inside), classifying each crossing by the
  face's oriented normal. The whole profile must meet one end: faces on one
  plane (a square plane makes a plain prism of the exact depth; a tilted one
  trims a longer prism), or a single curved face (the prism is split by it,
  keeping the piece that holds the profile). The rays only choose the end;
  they never size the prism. The samples miss the profile's corners, so a
  tilted plane is reached at the depth of the profile box's farthest corner
  (as To Face measures it), and the prism split by a curved face runs past the
  box of the profile and that face together. Sizing from the sampled hits
  left a flat cap patch where a plane rose toward a corner (golden
  `extrude-to-next-diagonal-tilt-30deg-square-100`). Anything else, or a
  sample that meets nothing, is `extent_no_next`. Limit: a feature thinner than the sample
  spacing can be missed; SolidWorks has the same "intercepts the entire
  profile" rule.
- **`to_face`**: to the plane of `to_face`, a picked planar face, a datum or an
  origin plane, resolved through the midplane side's funnel (the stable-
  reference path; a face pick carries its signature and history name). A face
  is taken as its whole plane (Onshape's planar Up To Face; Fusion's To Object
  with faces extended). The extrude goes toward whichever side the plane lies
  on (Fusion's To Object), so `direction` changes no geometry, and a picked
  face smaller than the profile is extended to its plane rather than refused
  (product call, following Fusion; golden
  `extrude-to-face-picked-top-block-20x20x30-post-r5` puts the profile wholly
  outside the picked face). A plane parallel
  to the extrusion, or one that meets the profile itself (OCCT section of
  face and plane), is `extent_face_unreachable`.
- Every extent applies per region, so a multi-region extrude (§30) takes
  them too. The legacy twist stays one-sided only (422).
- A trimmed (tilted or curved) end has no face names yet; a plain prism
  keeps the blind extrude's names (`side:<entity>`, `start`, `end`).
- Measured accuracy: the To Face golden's elliptical top re-integrates
  -1.56e-7 mm^2 through STEP, as a plain build123d prism split by the plane
  does; its round-trip bound is 1e-6. On faces bounded by a cylinder-cylinder
  intersection, build123d's default volume rule is off by about 5e-3 mm^3
  (the precise rule agrees with the analytic value to 1e-7), which is why the
  curved To Next test integrates with `BRepGProp` at 1e-9.

## 32. Rule fillets and chamfers (FILLET-RULES, benchmark 2026-12 item 6)

The `EdgeSelector` union (`loft_wire.edge_selectors`) gains two RULES and a
tangent-chain flag, following Fusion 360's rule fillet and SolidWorks'
FilletXpert and Tangent propagation. A rule is stored as the rule, never as
the edges it found, and is resolved again on every rebuild
(`geometry.kernel.edge_rules`).

- **`between`**: every edge with one face in side `a` and the other in side
  `b` (Fusion's "Between faces/features": ribs x floor, boss x wall).
  **`feature_edges`**: every edge with a face in `source` (Fusion's "All
  edges" of a feature). Both take `convexity` `all` / `concave` / `convex`
  (Fusion's Topology option): the corner class is OCCT's own
  `ChFi3d::DefineConnectType`, the one the blend builder orients a round by.
  A tangent (smooth), seam (§40) or free edge is never taken.
- **A side** is the faces of whole features plus picked planar faces. "The
  faces of a feature" is the per-face provenance the viewport highlights a
  selected feature with (§FINDINGS #9, `kernel.provenance`: the earliest
  feature after which the face's supporting surface existed), read at the
  rule's point in the tree. So what lights in the tree is what the rule
  takes. A picked face stands for every face on its plane facing the same
  way: ribs split the floor into five pieces and the floor is still one
  side. It is resolved like every picked face (history name, then the
  signature tiers); when no single face answers, its stored plane is used.
  The enclosure needed the face form: the floor and the walls are one Shell
  feature, and "ribs x Shell" also takes the 16 rib x wall corners and the
  rib tops' wall edges (32 edges against the roots' 8,
  `tests/test_edge_rules.py`).
- **No edge is a warning, not an error.** A rule that finds nothing leaves
  the body unchanged, the feature is `ok`, and `FeatureResult.warning`
  carries `rule_no_edges` (the tree stays built, as Fusion keeps computing
  past a rule that lost its faces). The old predicates and picks keep their
  `no_fillet_edges` / `subshape_*` errors unchanged.
- **Tangent chain.** OCCT rounds a tangent chain whatever edge list it is
  given (ChFi3d contours; the kernel already expands picks to them,
  `fillet_guard.tangent_chain`). Measured 2026-12-17 on OCCT 7.9: one edge of
  a prism's top rim carries the round on across a kink of up to 5.70 deg and
  stops at 5.75 deg, at r 0.3 and 2 alike: OCCT's angular tolerance is
  0.1 rad. So `tangent_chain: true` (the dialog's default, as in SolidWorks)
  puts the chain in the selection; `false` cannot stop a round at a tangent
  vertex, and the dialog says so. Absent reads `false`: stored picks rebuild
  exactly as before.
- **Preview.** `POST /edge-preview` resolves a selector on the body before
  the feature with the same resolver, attribution and names the feature
  uses, and marks the edges the blend adds along a tangent chain as
  `chained`, so a mis-pick that runs round a loop shows before Apply
  (benchmark enclosure note 11).
- **Shaded preview.** `POST /blend-preview` builds the draft fillet or chamfer
  with the feature's own kernel call on the cached body before it, and answers
  with the mesh by content address (the same id the saved feature evaluates
  to), the faces the blend made by corner, or the feature's error with the
  edges that fail: each tangent chain is tried alone, then cumulatively, for
  at most 2.5 s. A failed blend is a 200: it is an answer about the draft. The
  viewport draws that mesh in place of the part's, which stays mounted
  undrawn, so picks resolve against the body before the feature. The web asks
  200 ms after the value rests and never while a pointer is held (a gauge
  drag, an orbit), one request at a time, aborts superseded
  ones and waits out a busy server.
- Golden `fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5`: the enclosure
  reduced to shell, ribs and bosses; one rule fillet takes exactly the 8
  roots (closed-form volume, 0 error) and a fifth rib re-resolves to 10.
- Limits: a pattern's copies are owned by the pattern (name the seed too);
  a rule acts on the active body; a feature rule needs the provenance pass,
  refused past `MAX_PROVENANCE_FACES` with `edge_rule_unavailable`; a face
  side takes planar faces only.

## 33. Drafter-grade dimensions and cut-line sections (DRAWINGS-DRAFTER)

**Problem.** Benchmark 2026-12 items 8 and 9: a linear on the R5-cornered
plate read 90.000 (the straight segment) where the print needs 100, values
were stamped across the part, every value carried three decimals, there were
no hole callouts, and a section could only cut on an origin plane, on its own
sheet, with no cutting line.

**What the tools do.** SolidWorks, Fusion and Onshape all default a metric
drawing to the ISO 129-1 rule: no trailing zeros unless a precision is set
for a toleranced size. Diameters and radii are leaders (ISO 129-1 §9.3):
arrow on the rim aimed at the center, a short shoulder, horizontal text. The
Hole Callout tool reads the hole feature and writes count, size and depth
("4X Ø9 THRU", "Ø6.6 ↧5"). The Section View tool draws a line on a parent
view, horizontal or vertical by default, snapping to a hole center; the plane
contains the line and the line of sight, so any offset is allowed; letters
skip I, O, Q (ASME Y14.3).

**Rules.**

- Number text: `precision: "auto"` (stamped by documents on every new
  dimension) is 2 places (angles 1), half-up, trailing zeros dropped; an
  explicit `precision` keeps its zeros; null (stored before precision
  existed) prints 3 places / 1 as it always did, so old prints never
  re-round. Text height 3.5 mm (ISO 3098).
- Linear placement: lane 0 on the preferred side if the text clears model
  ink (0.6 mm) and earlier values; else 7 mm lanes outward (3), then the
  other side, up to 8 lanes. Edge-to-edge is drawn outside the part, so the
  plate's overall 100 is two vertical edges, not the segment between corners.
- Diameter, radius and hole callout are leaders, trying the four diagonals
  (outward first) at increasing reach until the text is clear.
- Hole callout, positive-only: it prints what it can prove or it refuses
  (`hole_not_readable`, "dimension it by hand"); it never guesses. One
  volumetric proof: a solid cylinder 0.01 mm inside the wall, longer than the
  body, is intersected with it (all same-Ø holes in one boolean), and a
  stretch is empty when no piece reaches into it. 0.01 mm is the last printed
  place, and the largest lip the proof cannot see. The bore is the concave
  cylinders of one radius on one axis line, joined where that cylinder is
  empty between them. It is a hole only if, at some station, the wall goes
  round but for gaps of 60 degrees or less, with 265 degrees of wall (a DIN
  6885 keyway takes about 45). Slot ends, window corners and D-bores are arcs:
  refused when picked, never counted. THRU: empty along the bore and out both
  ways. DEEP: empty out one way from a plain flat mouth, and every edge at the
  other end meets one kind of bottom: a floor or step facing back up, a
  coaxial drill point (depth to the shoulder), or a corner fillet into a flat
  floor (depth to the floor). Anything else is refused. (Rejected: sampling
  lines, the axis plus eight at 0.99 r. Each review found a part between the
  lines: bars across the exit, a thin lip, a pocket at both ends.)
- A Hole feature's bore (named `<id>:hole:<n>:wall`) reads the feature's Ø,
  depth and type, as the Hole Wizard callout does (a counterbored hole's depth
  is from the face), only while the geometry agrees; a later edit that changed
  it, its recess included, is refused. The recess rides along ("Ø6.6 THRU,
  CBORE Ø11 x 6.4 DEEP", "Ø6 THRU, CSK Ø12 x 90°", one line, ASME words), and
  its rim (`cbore_wall` / `csink_cone`) reads the same callout as the bore's.
  A body-scope mirror or pattern of a cut describes its copies apart from the
  face names (`BodyNames.copies`), so a copy reads as its seed does. (Rejected:
  naming them among the face names. A copy that merges with its original
  renamed the original's face, and picks saved in unedited parts were lost.)
- The count is the holes of that Ø on a parallel axis proven to read the same
  whole callout. If one cannot be read, or differs only in a recess no Hole
  feature describes, the callout is refused: a count is right or absent. So
  does a hole broken by an edge or another cut: an arc of that Ø that a Hole
  drilled (by its name, without the suffix a split piece carries), that goes
  more than 181 degrees round, that faces another across its own axis (a slot
  split one hole), or that meets another such arc at a crease (four holes at a 4 mm pitch keep 174 degrees each). Slot
  ends, rounded corners and half-round notches do not.
- Depth is written "x 5 DEEP": the PDF base-14 font and a cp1252 DXF cannot
  carry the depth glyph. A non-hole is `dimension_wrong_type`.
- Section by cutting line: `SectionCutLine(parent, a, b, through)` in the
  parent's model frame. Default sight: a horizontal line looks up the sheet,
  a vertical one looks left (the third-angle placement); `flip` reverses it.
  The view frame follows the sight (a new `bottom` frame). `through` re-finds
  the hole each rebuild and shifts the line square to itself; a lost rim is
  `subshape_unresolved`. A slanted line is `section_plane_not_principal`.
  The line is drawn across the parent's current extents + 4 mm (chain, 0.7
  mm thick ends, arrows in the sight, letters past the tips).
- Hatch per body: 45° / 135° alternating, pitch widened every second body.
- A section's dimensions measure horizontal / vertical in the frame its cut
  is drawn in (a cut-line section looks along its sight), not the top frame;
  on a section that failed to build they are `dimension_not_placeable`.
- A section's letter is stored when it is created (the next free one, A, B,
  C, skipping I, O, Q; AA, AB, AC after Z). One stored before letters existed reads as the next
  free letter in sheet order, and the next save of the drawing stores it, so
  deleting a section never re-letters an issued sheet.
- An auto-placed section avoids the title block like any view.

**What an export prints (2026-12-24, DRAW-ERROR-PRINTS).** SolidWorks shows a
dimension that lost its reference in the dangling color and prints it with its
last value; we never print a number we cannot measure. So a lost dimension and a
failed view are flagged on screen (red, with the reason) and in the Dimensions
list, and no exporter draws them or a word about them. Leaving one off quietly
would make a print that looks complete, so the export is refused first
(`drawing_incomplete`, 422, `details.left_off`), in the app and in the API
alike; "Export without them" (`allow_incomplete=true`) writes the file with the
gaps. (Rejected: printing the error, which a shop read as drawing content;
printing the last value, which may be wrong.) A value breaks its own dimension
line and a section's hatching, never the part's outline.

**Picking on the sheet (2026-12-24, DRAW-CONCENTRIC-PICK).** The pointer picks
the nearest curve within 1.3 mm of paper, whatever is painted last; a visible
edge wins the same spot over a hidden one. A disc is not a target: only its rim
(and, separately, its center mark) is.

**References to section edges (2026-12-24, DRAW-SECTION-DIM).** SolidWorks,
Fusion and Onshape dimension a section like any other view. An edge seen whole
behind the cut is the part's own edge and carries its reference. An edge the
plane made is named, never located: the part's face it was cut from, which side
of that face's axis it is on, and a digest of the faces the outline turns onto at
each end (`section_refs.py`). So it follows a model edit and a moved line. What
must match depends on the size: a distance or an angle needs only the line, a
length needs both ends, a point needs its end; anything else is lost, or
ambiguous, and says so. A face with no history name (a pattern's copy) is named
by the surface it lies on, so it is lost, not guessed, when it moves. An edge the
plane shortened cannot be dimensioned. A bore's or boss's Ø is picked on one wall
and is the cylinder's own diameter, refused once the plane leaves the axis (the
walls are then closer together than the Ø). (Rejected: signatures of the cut
body, which any edit breaks; following by position, which can land on another
hole.) An exact geometric match is also refused now when the part names that edge
as another feature's.

**A reference follows an identity, never a place (2026-12-24, DRAW-SECTION-DIM,
HOLE-POINT-IDS).** Move a row of holes by one pitch and every hole stands where its
neighbor did, so "the edge standing there now" prints a wrong number that looks
right. A drawing reference therefore follows what a face IS: a pattern or mirror
copy's index, a sketch circle's entity id, a part's instance in an assembly (judged in
the part's own frame), and a Hole feature's point by its own `id`
(`HolePoint.id`). A copy skipped or dropped, a circle redrawn and a point removed are
lost. A face's stored name is unchanged (`hole:<n>`: fillets and mates use it); the id
goes beside it, in the reference only (`EdgeSignature.holders`, `face_identity.py`).
- The editor keeps a point's id through a move, reorder, insert and delete; documents
  fills in missing ones when a hole is saved (`hole_points.py`). A copy, an undo and a
  `.loft` file keep them. A feature nobody saves keeps its bytes.
- A point saved before ids answers to `p<n>`, its number, which the first edit in the
  app writes out. Between two lists without ids the number is believed only when the
  count is the same and every hole moved by one vector. A script that sends no ids is
  held to the same rule, or its points are new ones.
- A copy the names cannot tell (a body-scope pattern's) is described beside them.
- A reference stored with no evidence is believed only for the same number in the
  same place. (Rejected twice: following the number, and following the place. Each
  printed a neighbor's distance.)
Hole callouts, a section line through a hole and center distances use the same rule;
center marks store nothing.

**A half-hidden edge (2026-12-24).** A hidden edge partly covered by a visible line is
drawn as the piece that shows; its dimension measures and spans the whole edge
(`ProjectedViewEdge.whole_start` / `whole_end`).

**What a distance means in a view (2026-12-24, DRAW-SECTION-DIM).** On every
standard, projected and section view a distance, a length and an angle are the
ones the view draws, as SolidWorks, Fusion and Onshape measure them: never the
3D distance between edges at different depths, and so never "~". What a view
draws as a point, or two edges it draws on one line, is `dimension_not_placeable`.
An isometric view draws nothing true: an edge there reads its own length, and a
distance is accepted only along a model axis (as every size on an isometric
drawing runs) and reads the model's; any other is refused.

**"Changed: check it" (2026-12-24).** An edge found again after an edit is news
only if a reader would see a difference. `DimensionAnchor.changed` compares the
value with what the stored references measured when they were saved (by the rule
of that time), and is also set when an edge without a name was found by position.
So a dimension saved when a distance was 3D asks once; confirming stores the
current references.

**Assembly and flat-pattern sheets (2026-12-24).** A dimension on an assembly view
is measured on the solved assembly, its faces named per occurrence, and printed
like any other; a hole is called out off its own part. A flat pattern has no model
edge to measure, so a dimension there is lost, and the export says so.

**Undo in drawings (2026-12-24, DRAW-NO-UNDO).** Server-side snapshots, as
parts and assemblies: one step per gesture (`same_step` folds the writes of
one gesture together), 409 when a step would bring back a view whose part has
since been deleted.

## 34. Rib and Web (RIB-WEB, benchmark 2026-12 enclosure step 8)

One feature, `rib`, with two directions, as SolidWorks' Rib has them and
Fusion 360 splits them into two commands: `parallel` (Fusion's Rib) grows in
the sketch's plane and is thick across it; `normal` (Fusion's Web) grows along
the sketch's normal and is thick within it. The input is every non-construction
curve of one sketch; projected curves count only when nothing else is drawn.
Code: `geometry.kernel.rib`.

- **To Next is a boolean, not a search for walls.** The line is extended past
  the body, swept into a slab past the body, and cut by the body
  (`BRepAlgoAPI_Cut`, with its history). The pieces that own a face lying on
  the drawn line are the rib. So drafted walls, a rounded floor and a skew line
  need no case of their own: the rib meets them exactly because they are what
  cut it. A kept piece that still owns a face of the slab's far limit ran past
  the body, and the feature is refused.
- **Ends.** A web's end runs on along its tangent to the first wall or the
  first other web of the feature, whichever is nearer, and only where it
  carries on a piece already kept, so it cannot appear in the next compartment.
  Corners are mitered; crossings and branches merge.
- **Ends drawn on another web.** A square end is wrong there at any slant: one
  corner stops short and the other pokes through. The end is pulled back clear
  of the web it lands on and grown again to its near face
  (`geometry.kernel.web_joints` finds how far back, by sampling; the kernel
  does the trimming). When two ends lie in each other's webs, the one drawn on
  the other's line lands and the other runs on. Lines that both END on a third
  (tips in its metal) stop there, not at each other's square end as drawn, and
  that end's part beyond the third stops nothing: it left an open notch between
  staggered arms, or refused them as too short. A one-sided corner that turns
  by more than a right angle toward its thickness ends along the other line.
  An end on or in a WALL already in the body (a divider, a boss, an earlier
  web) is the same case with no curve to consult: the run-on fills the short
  side, and a corner of the square end that comes out behind the first metal
  the line meets is dropped with what would grow from it
  (`geometry.kernel.web_walls`).
  Such a wall also hides what is behind it: an arm on the far side of a divider
  whose square end reaches through (it is thinner than the web, or the arms are
  drawn to its center line) is no web to land on, so each arm lands on its own
  face of the divider. Nor does a drafted foot that comes out behind the wall
  stop anything there, since it is not built.
  An end on something narrower than the web is
  refused. A corner drawn on a wall keeps square ends, which join it to the
  wall.
  What cannot close (an end on the corner of another web, a line shorter than
  its joint, two webs meeting along an edge) is refused: the JOINED body
  must have no more edges with other than two faces than the body had, or it is
  `rib_line_contact` (a corner tip on a wall, a web tangent to a boss).
- **An end headed for another web's tip** (`geometry.kernel.web_tips`). Part of
  its width used to miss the tip and run on as a wall across the next
  compartment. The arm's LINE decides, in the sketch plane:
  - all of the arm's width lands on the other web, or its line meets that web's
    drawn metal: a tee. The arm stops there, and the other web runs on from its
    own tip, exactly as if the arm had been drawn onto it.
  - its line grazes the tip (level with it, for a square symmetric arm) or
    passes it, while part of its width still catches; or each end catches the
    other: an L corner. Each goes as far as the other's far side, trimmed to
    a miter, and neither runs on.
  - nothing catches: both run on, and cross.
  An L needs two ends: with arms on both sides of one tip they stop at the web,
  which runs on. Two lines within 30 degrees of the same direction would close
  in a long point, so one stops at the other instead. An arm drawn to the web's
  line but up to half a thickness past its tip used to run through; it is now an
  L too.
  Any other three or more ends within two thicknesses of one place meet as
  drawn, each running on to the first wall or web in its way. Resolving them as
  chains (one stops at an end that stops elsewhere) was built and measured: it
  left holes between the ends and refused layouts that were right. As it is, an
  end only ever stops at one that runs on, so no order or ring has to be solved.
  Ends are settled by where they are, never by which line was drawn first or
  from which end: a saved part must not change with the sketch's history.
- **Two ends that face each other** within 30 degrees of straight are one wall
  with a gap or a bend (`geometry.kernel.web_bends`), decided in the sketch. Run
  on, they passed each other as a fork. If their lines meet between them, both
  are drawn on to that point and mitered like any corner; if they are set off
  sideways, one is drawn on to the other's square end and neither runs on, which
  leaves the jog that was drawn. Not joined: with another line within two
  thicknesses, with a wall between, or when less than 0.05 mm of their widths
  faces (two one-sided webs either side of upright, whose thicknesses lie on
  opposite sides).
- **Cost.** An end is cut by the body, then by the other webs nearest first,
  each only if its box reaches what is left. CPU for a lattice in a tray, before
  and after: 15 lines 23 s and 1.9 s, 25 lines 135 s and 3.5 s, 50 lines over
  20 min (stopped) and 27 s. One rib takes at most 40 lines (12 s), well inside
  the gateway's 90 s.
- **Draft** (RIB-DRAFT). Both programs lean both flanks, thin at the line and
  thick at the foot, and ask where the thickness holds: SolidWorks *At Sketch
  Plane / At Wall Interface*, Fusion *Start: From Top / From Bottom*. Loft has
  `draft_angle_deg` (0 to 30) and `thickness_at` `top` (default) or `base`. A
  draft of 0 takes the old code, byte for byte.
  - A web drafts along the sketch normal, a rib square to its line's chord, as
    SolidWorks does for its reference contour. A bent or curved rib is as thick
    as asked at its line's highest point and widens evenly below, so each flank
    stays one plane. Fusion also lets the user pick another pull direction for a
    rib; Loft does not yet.
  - `base` is the deepest point the undrafted rib of that thickness reaches. The
    drafted rib lies inside that one, so nothing is thicker than asked (the sink
    mark a molder gives a base thickness to avoid). It only sets the top's
    thickness: the line stays on the top face, and `one_side` stays on its side.
  - A web's slab is a polyhedron, or a trapezoid turned about an arc's center; a
    rib's is the plain slab cut to a wedge (`kernel.rib_draft`). Nothing is
    lofted. At each depth the section is that of a plain web as wide, which is
    also how the tests get their volumes. A one-sided corner needs a miter on
    its bare side too, a pyramid with its tip on the line.
  - Where lines land is decided at the top. A foot that would pass a boss or a
    web its top stops at is refused, or stopped by that web's own run-on.
  - A corner on a wall drops its square ends behind the wall by the size of
    their TOP, so exactly as undrafted. Measured whole, a wide foot passed for a
    strip cut off lengthwise by a thin wall, which stays, and left a fin.
  - Refusals: `rib_draft_too_steep` (no top left, or an arc or a short line
    folds over inside), and `rib_opening` when the foot is wider than what it
    lands on. Past 10 degrees a web takes 25 lines.
  - Cost, 40 lines: 12 s of CPU plain, 16 s at 3 degrees, 19 s at 10; 25 lines
    at 30 degrees 12 s.
  - Goldens: `web-tee-draft2-tray-100x60x30-t2`,
    `rib-gusset-one-side-draft1.5-base3-bracket-40x20x40` (closed forms).
- **Which way it grows** is read from the geometry, never from the order the
  line was drawn in: a chain is taken towards sketch +x (+y when upright), a
  rib grows to its right (sketch -y for a level line), a web against the
  sketch's normal. `flip` reverses. `one_side` is the sketch normal's side of a
  rib and the left (+y) side of a web.
- **Refusals** (the body is left as it was): `rib_line_closed`,
  `rib_line_unsupported`, `rib_too_many_lines`, `rib_ends_open` (an end runs
  past the body), `rib_opening` (it would run out through a hole in the floor or
  a window, and something is under every side of it), `rib_line_contact`, `rib_misses_body`, `rib_no_room`, `no_prior_body`.
- **The join is checked.** The fused volume must be body + rib. The fast
  integrator is off by about 1 mm^3 on bodies with B-spline blends, so a miss
  is asked again with the exact one before it is refused.
- **A right web the boolean guard refused** (WEB-FALSE-GUARD). In a drafted,
  rounded, shelled box the floor's edges overlap by 0.00076 mm at each corner
  (Shell leaves them so, inside the vertices' tolerance). The area of a loop
  that does not close depends on where it is measured from, and OCCT measures
  each face from its own least u, so cutting the floor in two moved the body's
  volume by 0.2 mm^3 on 44 000. The geometry is right: from any one point, the
  pieces are the floor to 1e-5 mm^2. Finer integration does not help (the
  adaptive and Gauss-Kronrod rules read the same). When the reported volumes
  fail the guard's bound, or the rib's own sum, the bodies are read once more
  with every unclosed plane or quadric measured from one common point
  (`properties.common_volumes`), at the same 1e-6 slack. A union wrong by
  0.05 mm^3 on this body is still refused.
- **Names**: a rib has `top:<line>`, `back:<key>`, `front:<key>`; a web has
  one `top` and `left:<line>` / `right:<line>`; a fixed depth adds `bottom`.
  The trimmed rib is recorded as the feature's `fuse` tool, so a pattern or a
  mirror repeats it as built (it does not re-grow at the copy).
- **Preview.** `POST /rib-preview` runs the feature's own `grow_rib` on the
  body before it and returns the mesh, edges, volume or typed refusal, so the
  dialog cannot show a rib that Create would refuse. It meshes a copy: the
  trimmed rib shares faces with the cached body.
  It waits, gives up and is dropped as the fillet preview is (one ask at a
  time, two tries at a service that never answers, an abandoned ask skipped in
  geometry's queue). Create holds until the preview of these values answers.
- **Oracle.** 150 random webs and 120 random ribs in drafted, rounded cavities
  matched `cavity & strip`, which never asks where a wall is. Goldens:
  `rib-gusset-round-root-bracket-60x40x50-t4`,
  `web-3-lines-drafted-round-floor-tray-100x60x30-t1.5` (closed forms).

## 35. Cylindrical faces as assembly axes (ASM-CYL-FACE-ORIGIN)

**Problem.** A joint or a Concentric mate took its axis from a circular edge
only. Fusion 360 and Onshape snap a joint origin to the axis of the bore or
shaft under the cursor; a SolidWorks Concentric mate takes the face.

**Decisions** (`kernel/cylinder_axis.py`, `assembly/joint_origins.py`).

- **Stored.** `CylindricalFaceSignature` gains optional `axis_start`,
  `axis_end`, `concave` and `topo_name`. A joint origin of kind
  `cylinder_axis` (with `at`: start, mid or end) and either side of a
  Concentric mate take it; both require the extent. No migration: stored rows
  read and resolve as before.
- **Extent** comes from the face's boundary curves, not its UV box, which was
  7 microns out on a hole across a round bar. Lines, circles and ellipses (a
  mitered end) are solved exactly; other curves are searched, across the seam
  too. Start is the end with the smaller `(x, y, z)` when picked; on a rebuild
  the stored start-to-end sense decides, so an edit cannot swap the ends.
- **Damaged rows.** A zero, missing or non-finite extent is refused when a mate
  is created, not when one is read: a stored one loads, costs only its own mate
  (`subshape_unresolved`) and can be deleted.
- **Z** at an end is what picking its rim gives: the outward normal of the
  face that closes it there, a cone included (a blind hole's floor looks up
  the hole), else away from the middle. At the middle it runs start to end.
- **Resolution,** first tier to answer wins: the exact face; the exact history
  name (or, for a face picked whole, the pieces it was split into); then the
  same axis and side with the same extent, or with the same radius where the
  picked point is still in place. So a named face survives diameter and length
  edits together; an unnamed one a diameter edit, or a length edit at the end
  that stayed. A face the body names differently is never taken, nor an unnamed
  one while the named face stands elsewhere (a pattern's copy where its seed
  was).
- **A joint never moves to another point unsaid.** A piece of a slotted bore
  whose slot is deleted keeps its outer end and is refused at the cut end, and a
  bore picked whole and then slotted keeps its ends and loses its middle. A
  Concentric mate needs only the axis, so any piece of the same cylinder serves.
  A half round gives its own axis.
- **Picking.** A hovered cylinder offers three points, nearest the cursor.
  With Concentric armed the nearest part takes the pointer, so a face or rim
  behind another part no longer lights through it.

## 36. Fastener library (FASTENER-LIBRARY, ASM-FASTENER-CLASH)

**Problem.** Benchmark 2026-12, "Two-part bolted assembly": a bolt had to be
modeled by hand, and a screw in a tapped hole was listed among the clashes.

**What the tools do.** Fusion's Insert > Fasteners and SolidWorks' Toolbox /
Smart Fasteners take a standard, a size and the holes, seat one fastener per
hole and draw threads as cosmetic. Both default the size from the hole.
SolidWorks lists fasteners in their own folder of the interference report.

**Decision: a fastener is a part document holding one built-in plugin feature**
(`loft.fastener`, §23). It is versioned, billed, exported, copied and drawn
like any part, the generator expands to ordinary base features, and there is no
new table or migration. Its identity is read from the tree, so it survives
`.loft`, copies and versions. Its feature is read-only: an edited "ISO 4762 M6
x 20" would no longer be one. Rejected: STEP files in the repository (28 sizes
times the lengths, no provenance), and a new document kind (every register,
BOM and export path would need to learn it).

**Dimensions** are in one table, `loft_wire/fasteners.py`, whose docstring
says where each column comes from; every size was checked against a second
source and is pinned in tests. The bodies use nominal (maximum) sizes. M6 nuts
are 5.2 high (ISO 4032), not the 5.0 of DIN 934 that many shop tables print.
ISO 273 clearances have one source; they only choose a default size and tell a
clearance hole from a tapped one.

**Insert.** Each picked rim gets an instance on a rigid joint: the rim's
circle center against the fastener's seat circle. One write, one undo step.
The owner's oldest part with the same specification is reused, so three holes
are one line of quantity 3.

- Size: the Hole feature's thread if the hole was tapped; else the ISO 273
  range the diameter is in; else the tapping bore range (ISO 965-2). A
  counterbore's mouth stands for the hole at its floor.
- Length, always from the standard's list: through holes, the clamped stack
  plus a nut and two threads; tapped, at least one diameter of engagement and
  short of a blind bottom. The stack is every hole in line, up to a gap.
- The preview is the server's own solve and interference check with unstored
  fasteners appended, so a wrong size says what it runs into before OK.

**Clash.** The shank is drawn at nominal diameter, so it overlaps the bore it
is screwed into. That pair is an engagement, listed apart, only if all hold:
one part is a library screw; the bore is coaxial; the thread is the same; and
the whole overlap lies between the bore and the shank, along the threaded
length. The thread is the same in the screw's own library nut, in a hole its
Hole feature tapped for it, or, with no callout, in a bore in the 6H range that
is not an ISO 273 clearance size of the library: Ø8.4 is in M10's range, but it
is how M8 clearance is drilled. When unsure the answer is a clash: any screw or
nut in a washer, a nut on a rod that is no library screw (it may be a dowel), a
head sunk in a block, a screw bottomed out, an M6 in a hole tapped M5, a pair
whose boolean failed or came back empty.

## 37. Hole patterns find the seed's own hole (ASM-HOLE-PATTERN-SEED)

An "On holes" pattern used to trust the clicked hole as the seed's. Clicking
any other hole of the set shifted every copy by the difference: the copies
missed the plate, silently. The hole the seed fills is now read from the solved
geometry (`assembly/hole_seats.py`), but only to correct that one mistake.

- **Which hole the copies start from**, in order: (1) the stored (clicked) hole
  if any seed sits in it, never overridden; (2) else, if no seed is in line
  with it (in another plate of a stack), another hole of the set a seed sits in; (3) seeds in no hole ride along with the seated ones, keeping
  their offset (dowels, clips); (4) if no seed is seated, the stored hole, with
  the warning `pattern_seed_not_in_hole`: an offset pattern is valid. If (2)
  finds several holes, the copies start from the one most seeds share, with the
  warning `pattern_seed_in_several_holes`. Copies are never dropped over a seat.
- **"Sits in"**: a round axis of the seed runs through the hole's clearance
  (hole radius less the seed's, plus 10 % of the radius; up to 5° of lean) and
  that round part overlaps the hole's depth or touches a rim (0.1 mm). Depth is
  the whole hole's, so both rims read the same and a bolt through two plates is
  in both. Only cylinders, cones and circles of more than half a turn count, so
  a filleted corner does not; a part with none is read by its center of volume,
  within 25 % of the hole's radius (a hand-placed square nut).
- **In line but in another plate** keeps the stored hole, with a warning: a
  spacer on a washer touches the next tray and not its own, and was right.
- **A bolt through two driving plates** may start from either, and carries the
  warning `pattern_several_per_hole`: each hole gets two bolts. The copies then
  fill the same holes, but on the plate the pattern starts from the heads are
  at the bolt's own height, and on the other a plate's pitch away.
- **Patterns already saved** change only in case (2), at every evaluation (view,
  BOM, drawings, thumbnails, exports), with no migration: one would need the
  kernel for every stored assembly, which documents must not import. The stored
  row changes when the pattern is next saved, when the gateway writes the hole
  geometry found. Checked against the code before the change on 600 random
  patterns: bit-identical except case (2), where the result equals the old one
  with the right hole stored; and on 500 stacks whose stored hole is in the
  seed's column, where nothing changes.
- **Warnings are shown** in the dialog (OK stays live), on the pattern's row and
  on the export strip ("Check 1 pattern"). A pattern that places nothing is
  Partial there.
- **Preview.** The dialog evaluates the assembly with its unsaved pattern on
  every change (debounced), so the copies drawn are the server's own.

## 38. Bolted stacks, edits in place and recessed heads (FASTENER-STACKS, FASTENER-RESIZE, FASTENER-CSK-RIM)

**A stack is not a component.** Toolbox's Smart Fasteners put a "top stack"
under the head and a "bottom stack" on the far side. Here the screw, washers
and nut are ordinary library instances, each on its own rigid joint, and each
joint carries an optional `fastener: {stack_id, role}` tag. The tag is omitted
when absent, so stored assemblies and their evaluation are unchanged and no
migration was needed. A sub-assembly would have needed its own document, could
not be jointed to two plates and would bill as one line.

- **Joints go to the plates, not to each other.** The head side sits on the
  picked rim, the nut side on the rim where the hole comes out, each standing
  off by the washer under it. So both follow a plate that moves or gets
  thicker, and deleting a washer sets nothing loose.
- **Length**: head washer + every part in line + nut washer + nut + one full
  pitch, up to the next standard length (ISO 4762 M6 through 20 mm with two
  washers: 1.6 + 20 + 1.6 + 5.2 + 1 = 29.4, so 30). A tapped far part takes no
  nut: one diameter of engagement, short of a blind bottom.
- **Every hole like it** writes one hole-driven pattern (§37) with every member
  as a seed. The gateway counts the holes, as for any such pattern.

**Edit in place** (`PATCH /assemblies/{id}/fasteners`) points the instance at
another library part. Its id stays, so its mates, patterns, mirrors, BOM line
and drawing item number do. References to the seat circle are replaced; other
picks keep their face names, mapped feature by feature within one type; the
stand-off changes by the washers' and keeps what the user added. The preview
runs the same code and rolls it back. The dialog asks "This one" or "All N like
it": same size, length, type, washers and nut.

**Recessed holes.** The rim at the face is not the hole. Past a cone the bore
is read from the next coaxial rim in; past a counterbore, from its floor (§36).

- **Which head**: a countersunk screw when the cone is 90 to 92 degrees and at
  least as wide as the narrowest head the standard allows (dk actual min.); any
  narrower cone is a broken edge. A counterbore takes a cap screw. The user's
  own choice of type always wins.
- **ISO 10642 geometry**: the theoretical cone, sharp at dk. In the standard's
  own table k = (dk - d) / 2 exactly, so it is one 90 degree cone down to the
  thread. Real heads are blunt at the edge but lie on the same cone. Its seat
  plane is the head's flat top, so length includes the head, as the standard
  measures it. That face looks up, so side B of the joint is flipped.
- **Depth**: on 45 degree walls a rim D wide stops the head (dk - D) / 2 above
  the face; negative is below it. Documents works this out from the rim's own
  signature when it writes the joint, on insert and on edit.
- **Warnings**: the head stands proud by more than 0.05 mm; the angles differ;
  there is no countersink; a flat head, washer or nut is no wider than the
  countersink under it, or is wider than its counterbore. They do not block OK.

## 39. A failed feature stops only what needs it (FAIL-STOPS-ALL)

Until now the first failed feature stopped every later one. SolidWorks and
Fusion 360 mark the failed feature, build the rest, and fail only what depends
on it. So does Loft now. This section is the rule; `features/failures.py` is
the code.

**The body after a failure is the body with the failed feature suppressed**,
byte for byte (mesh and STEP). A failed OCCT operation may have rewritten its
input in place (§14), so the evaluator does not carry on from the state it
failed in: it goes back to the last ladder rung (§15), or to the start, and
replays without the failed feature. That costs at most one rung spacing of
features per failure. A tree with a failure is then an ordinary cached prefix,
keyed as before, unless the failure may not repeat (any time limit, a dead child
process, or an unexpected exception): then nothing from there on is cached. A tree with no
failure runs exactly the calls it ran before.

**What depends on a failed feature** (or on one that is waiting):

1. *It names it*: its sketch, plane, path, section, body, bend, or a feature
   listed by a pattern, mirror or edge rule.
2. *Its picked face or edge was made by it*: the stored history name (§14)
   contains the failed feature's id.
3. *Its picked face or edge cannot be found for certain without it.* While an
   earlier body feature is failed, a pick resolves on the exact signature
   (which must agree with the name) or on the name, and on nothing looser. The
   `durable` and `adjacent` tiers are best guesses, and the failed feature is
   just what could make them guess wrong. A projected sketch edge that is lost
   counts too: the sketch waits rather than keep its old coordinates.
4. *It would work on another body than in the sound part.* From the first
   failure on, the evaluator also follows the bodies the part would have had
   (`features/intact.py`): those failed features would have started, those a
   failed Combine would have used up, and which one would be active. A feature
   that joins, cuts or shells "the active body" waits while that body is not,
   for certain, the active one. A pick on a body that should have been combined
   away waits too: its face may be a face of the combined body, seen from the
   other side. So does a pick from before history names while bodies are missing.
   When in doubt it waits: a needless wait is a nuisance, a wrong body is wrong
   geometry.
5. *It finds its geometry by searching the body*: a pattern or mirror of the
   whole body, or an edge rule ("all edges", "parallel to Z", between features).
   Without the failed feature the search lands somewhere else: a rule would
   round the very edge a failed fillet was to round. To Next and Rib / Web
   search for a wall, so they wait for everything but a failed fillet, chamfer
   or draft, which make no wall.

A pick's `feature_id` is **not** a dependency. It is the last body feature at
the time of the pick, whatever the picked face belongs to, so counting it would
fail nearly every later feature again. Rules 2 and 3 ask the real question.
Suppression used to count it (`references_suppressed`). It now follows the same
rule: a pick made after a suppressed feature still builds if rules 2 and 3 find
it. A pick whose own `feature_id` is not suppressed resolves as it always has,
so trees with a suppressed feature that built before are unchanged.

**What is reported.** The failed feature is `error`. A feature that depends on
it is `skipped`, with the error `waiting_for_feature` and
`upstream_feature_id` set to the feature that FAILED, however long the chain,
because that is the one to fix. A later body feature that was tried and failed
for its own reason (a cut that now misses, say) keeps its code and message,
and also names the failed feature, which may be why. A feature whose own
sketch is at fault does not.

**Never complete.** `EvaluateTreeResult` keeps an `error` whenever anything is
missing, so the part's recorded status, the thumbnail refusal, the `.loft`
import warning and the script API behave as before. `last_good_feature_id` is
the last feature that built, no longer where the body stops, so the app says
what is LEFT OUT and never "built to". A drawing of a part with a failed
feature used to look complete; its result now carries `part_incomplete`, which
the sheet check shows. An assembly says so on the instance (`incomplete`) and,
folded by part, on its result, which a drawing of the assembly reads. A tree
whose first body failed may now have a body to export, so the server itself
puts `-partial` in the filename, for scripts and direct downloads too. Every
export route also sends `X-Loft-Incomplete` naming the parts, which `loft-script`
turns into a warning, and a drawing prints one line in the margin above its
border. The drawing store keeps bytes only, so such a drawing is not stored.
A drawing of an assembly names the parts with no body on that line too. Cut lists
and materials lists are bought from, so `/bodies/extents` says when a body may be
missing, the JSON and the panel carry it, and each CSV ends with a row that says it.

**Through All, Shell and Draft build** on the body as it is, as in SolidWorks:
they do not select anything by searching. The naming backfill (§14) still stops
at the first failure: a name read off an incomplete body is not evidence.

**Repairing it.** The features after a failure are now built, so the whole
part's faces are no longer the failed feature's to pick. Editing ANY feature,
failed or not, shows and offers the body just before it, as SolidWorks and
Fusion 360 roll the model back (`apps/web/src/features/editPreview.ts`; a view,
never a stored move). Pick lists hold only what comes before it. Face and edge
numbers index one mesh, so pick data is stamped with its mesh id and is used
only while that mesh is the one parsed and drawn
(`apps/web/src/routes/part/bodyOverlay.ts`).

**Proof.** `tests/test_failed_feature_dependents.py` breaks one feature at a
time in the goldens and in random trees. Every later feature must build
exactly as with the broken one suppressed, or name it as the cause. It must
change the same body as in the unbroken tree, and leave it at the same volume
where nothing unbuilt had worked on it. Every pick that still
resolves must land on the same face or edge as there, judged by history name (a
broken draft moves a face without making it another one).

## 40. Seams are not edges (SEAM-EDGES)

OCCT closes a cylinder, cone, sphere, torus or closed swept face on itself
along a seam edge, where the surface's parameter wraps. SolidWorks, Fusion 360
and Onshape have no such edge. Loft offered it: "Edges parallel to Z" said 10
edges on a bracket with 4.

- **The one test** is `geometry.kernel.seams`: the edge bounds one face only,
  is closed on it (`BRep_Tool::IsClosed(edge, face)`), and the face runs
  smoothly across it (`BRepLib::ContinuityOfFaces`, 1e-3 rad, the angle the
  fillet guard calls tangent). Neither half is enough alone. A face can be
  closed on an edge it shares with another face (the mirrored-groove goldens),
  and a loft or extrusion of a closed curve that starts at a corner is one face
  with a real crease along its seam (`loft-spline-sections-nurbs-h30`, 20 deg):
  both stay edges. What the kernel cannot answer for stays an edge.
- **Points.** A cone's apex and a sphere's poles are degenerate edges, which
  `body.edges()` already leaves out. A sphere and a torus have no edges.
- **Filtered from what is offered, never from what is resolved.** The
  `body.edges()` numbering, every stored signature and `/measure`'s index space
  still hold the seams. `OverlayEdge.seam` marks them and the web's
  `offeredEdges` is the one list every picker, snap, projection and joint reads,
  so an "Edge 14" on a part with 12 edges is possible: renumbering would have
  moved saved and in-flight indices.
- **Blends build as they did.** A predicate still hands its seams to the blend:
  OCCT puts a seam in no contour, so beside a real edge it changes nothing
  (byte-identical, `tests/test_seams.py`). A predicate that finds only seams
  always failed, blaming the radius; it now fails as `no_fillet_edges`. A seam
  picked by a saved feature resolves as before and keeps its row in the dialog.
- **`topology.edges`** counts what a user sees. 95 goldens recorded the kernel's
  count; each now says how many seams it dropped, checked one by one.
- **Drawings** come from exact HLR, which already leaves out an edge its faces
  are RECORDED as smooth across (`BRep_Tool::Continuity`) and draws it where it
  is the silhouette. Some seams lose that record (all the bends of
  `frame-moto-cradle-tube-od25.4-t1.6`) and were drawn. They are recorded on a
  topology copy just before the view, so silhouettes stay HLR's answer. That
  golden's four views lose 62 lines, each traced to a bend's seam.
  `tests/_seam_views.py` makes the trace for every golden: each point of a line
  no longer drawn lies on a seam, and on no real edge or outline that is not
  still drawn. A seam
  line a saved dimension measures stays drawn on that sheet. A seam that is the
  outline (a turned part from the front) can still be dimensioned: it is the
  only handle on that outline.
