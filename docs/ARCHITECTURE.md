# Architecture

The system layout. For rationale and design decisions, see
`docs/RESEARCH.md`.

## Components

```
apps/web            React 19 + Vite SPA (viewport + UI)
services/gateway    FastAPI: REST aggregation, geometry proxy, auth
services/geometry   OCCT workers (OCP + build123d): feature evaluation, tessellation, export
services/documents  Parts/assemblies, feature trees, versioning (Postgres)
packages/py-kit     Shared service kit (config, logging, health, errors, queue)
packages/loft-wire  Pydantic wire types
packages/loft-script  Public Python API (`import loft`), a client of the gateway
packages/loft-plugins  Build features (plugins): kernel-free, depend on loft-wire only
packages/contracts  Generated OpenAPI schemas (pydantic → committed)
packages/ts-client  Generated TypeScript client (never hand-edited)
packages/design     Design tokens + primitives + fonts (source-only workspace)
deploy/docker       Dockerfile + compose assets
docs-site/          The user documentation site (VitePress); not published yet
docs/               VISION, RESEARCH, ROADMAP, BACKLOG, QA reports
.claude/            AI agent team: agents, skills, workflows
```

## Service boundaries (enforced)

- Only `services/geometry` imports OCP/build123d. No kernel types cross
  service boundaries.
- `services/geometry` never touches Postgres; `services/documents` never
  imports the kernel.
- `apps/web` talks only to the gateway.
- Types flow one way: pydantic models → OpenAPI → generated TS client.

## Data flows — parametric feature evaluation

**User input → Server evaluation → Tessellation → GLB → Viewport**

1. **Browser (apps/web):** user authors a feature tree (sketch → extrude/revolve/
   sweep/loft → fillet/chamfer/shell/draft/pattern, or sheet-metal base/edge
   flange)
2. **Documents service** (services/documents): stores feature tree JSON with
   versioned param envelopes, maintains rebuild invariants (feature order,
   dependency graph)
3. **Geometry service** (services/geometry): `POST /api/v1/evaluate`
   - Ordered feature dispatch: sketch solves via planegcs, subsequent features
     build on prior bodies (extrude → sweep → fillet, etc.)
   - Each feature produces a B-rep solid or compound (multi-lump bodies)
   - Tessellates result to byte-deterministic GLB
   - Computes mass properties (volume, area, centroid) + topology counts
   - Returns GLB, properties, and mesh-store reference (content-addressed ID)
4. **Gateway** (services/gateway): proxies geometry evaluation, auth-gates routes,
   proxies mesh fetch
5. **Viewport** (apps/web): r3f scene
   - Renders three.js mesh from GLB buffers or fetched mesh-store ID
   - Displays mass properties + body tree in title block
   - On parameter edit, loop back to step 1

**Today:** pipeline is synchronous (HTTP request → OCCT evaluation → response);
geometry evaluates in-request. **Future:** async queue (Redis + arq) feeds
geometry workers.

## Datastore footprint

- **Postgres 16:** documents (parts/features/revisions), gateway (users/auth),
  alembic migrations; active since Phase 1
- **Redis 7:** rate limiting (gateway), async queue (arq workers); active since
  Phase 1; fail-open if unset
- **SeaweedFS (S3-compatible, Apache-2.0):** content-addressed store for
  meshes, drawing artifacts and thumbnails; any external S3 by `S3_URL`;
  in-memory LRU if unset. Replaced MinIO on 2026-10-21 (RESEARCH §4)
- **In-memory state:** viewport state (zustand), geometry results (per-request)

## DRY enforcement

- **One source of truth for types:** pydantic models in service code →
  generated OpenAPI schemas → generated TS client. Hand-written type duplicates
  are rejected in review.
- **Cross-service boilerplate:** config, logging, health endpoints, error
  envelopes, queue plumbing live in `py-kit` exactly once.
- **Design tokens:** `packages/design` constants drive both Tailwind preset
  (DOM) and r3f scene (WebGL); no hex values duplicated.

## Frontend module layout (apps/web)

The viewport is the hero. Panels and toolbars compose `packages/design`
primitives (tokens, UI components, fonts) and stay dense and keyboard-first.

**Gauge subsystem** — the direct-manipulation instrument: drag a value in the
viewport. Extrude, revolve, fillet, chamfer, shell, draft, hole, datum and
pattern use it. Sweep and loft do not. Three files, split across a boundary that
is load-bearing:

- **`packages/design/src/gauge.ts`** — pure tuple arithmetic. No `three`, no
  react-three-fiber import: track factories (`linearTrack`, `steppedTrack`,
  `angularTrack`), stop selection (`ladderStops`), quantization (`quantize`),
  tag placement (`placeGaugeTag`), and the ask-queue that reconciles optimistic
  drag updates against server echoes.
- **`apps/web/src/viewport/gaugePose.ts`** — the three.js pose for a track:
  arrowhead orientation, one cylinder per spine segment (so an arc track draws
  its polyline rather than a chord), and `projectedSpineLength`.
- **`apps/web/src/viewport/ParametricGauge.tsx`** — the r3f shell: grip, hit
  sleeve, tag, ladder and arrowhead, plus pointer capture, digit capture and the
  nested-Escape rung.

Why the seam is where it is: the arithmetic has no renderer dependency, so a
unit test can hold it directly. That is not a stylistic preference — the
chord-versus-polyline defect and the px/mm bias were both invisible to every
gate in this repo while they lived inside a `useMemo` in the r3f component, and
both became one-line assertions once the arithmetic moved out.

**Feature editors** — `apps/web/src/components/*Editor.tsx`. Pattern is one
editor for linear and circular, and `PluginFeatureEditor` draws the form of every
plugin from its manifest.

**Viewport infrastructure** — r3f throughout, including the sketch surface
(`SketchScene.tsx` is `@react-three/fiber` + drei `Html`, **not** an SVG
overlay; the SVG renderer in this app is the drawing sheet, which is a different
surface). Camera with ViewCube and home/iso/ortho snaps, matcap-shaded bodies,
B-rep feature edges, grid with atmospheric falloff, reference planes and axes.
Chrome and viewport read the same token palette — one palette, two renderers.

**State** — zustand, but deliberately NOT one central store: state lives beside
the feature that owns it (`viewport/armedPicks.ts`, `viewport/partView.ts`,
`viewport/proposalAnchor.ts`, `viewport/viewCommands.ts`,
`features/facePickStore.ts`, `features/preselect.ts`,
`features/commandActions.ts`, `assembly/mateStore.ts`, `auth/session.ts`).
`store/viewport.ts` is a small holder for box dimensions and is not a
general-purpose viewport store despite its name.

**Sketch solving** happens in `services/geometry`, not in the browser:
`geometry.sketch.planegcs_solver` wraps planegcs server-side, with an
independent geometric residual check beside it. The browser reaches it through
the gateway like any other geometry call. The `/sketch/*` routes on the geometry
service (`trim`, `extend`, `offset`) are curve edits, distinct from solving.

## Feature types (services/geometry)

The stored `type` of a feature (`packages/loft-wire/src/loft_wire/features.py`)
is one of: `datum`, `sketch`, `sketch_3d`, `extrude`, `revolve`, `sweep`, `pipe`,
`loft`, `rib`, `fillet`, `chamfer`, `shell`, `draft`, `hole`, `pattern`,
`mirror`, `import` (STEP), `boolean`, `sheet_metal_base_flange`,
`sheet_metal_edge_flange`, `sheet_metal_hem`, `sheet_metal_corner_relief` and
`custom`. Drawings introduce projection types: `front`, `top`, `right`, `iso`,
`section`, `flat_pattern` (the unfolded sheet-metal blank), and the house views
(`plan`, four `elevation_*`, `materials`).
A Build feature (`custom`) never reaches geometry: documents expands it into
base features first (next section).

## Build features (plugins)

The Build tools (Wall, Floor, Roof, Deck and the rest) are plugins: custom
features, as in Onshape. [`BUILDINGS.md`](./BUILDINGS.md) is the user guide;
RESEARCH §23 has the decisions.

- **Expand, never model.** A plugin is a pure function from typed inputs to
  base features (sketch, extrude, cut, datum and so on). Documents expands
  every custom feature when the tree is written and when it is evaluated, so
  geometry receives base features only. Plugins live in
  `packages/loft-plugins` and depend on `loft-wire` only
  (`tests/test_import_lint.py` enforces it). They never import the kernel.
- **Manifest.** Each release declares its id, version, title, typed inputs
  (unit, default, bounds) and member roles. The web renders the form from
  `GET /api/v1/plugins`, so no form is written by hand.
- **Storage.** A custom feature is an ordinary `features` row of type
  `custom`, with params `{plugin_id, plugin_version, inputs, expansion}`. A
  member's id is the `uuid5` of `<feature-id>/<role>/<n>`, so a pick on a
  generated member keeps its name across edits.
- **Members.** Each member is its own body, with metadata (role, profile,
  material, sheet) that the cut list and mass read. The cut list measures
  lengths from the bodies, never from the metadata.
- **Hosting by inputs.** A window names its host wall, and the wall receives
  the inputs of the features it hosts (`ExpandInputs.hosted`) and frames
  them. Only inputs cross, never expansions, so a host and its hosted
  features cannot form a cycle.
- **Versions.** A stored feature pins `plugin_version` and is always expanded
  by that release. Every released version stays registered
  (`loft_plugins.builtin.BUILTIN_PLUGINS`). A change to what existing inputs
  build is a new release, and goldens per release keep old ones
  byte-identical.
- **Updates.** `loft_plugins.updates` carries an old release's inputs to the
  newest release by an explicit map per release pair; inputs the old release
  lacked take the new defaults. The server marks each out-of-date row with
  `plugin_update`: what it adds, what it re-lays, `quiet` (it changes no
  member) and `separate` (it re-lays members, so it is offered on its own).
  `POST /api/v1/parts/{id}/features/plugin-updates` applies the named
  updates, or every offered one but the separate ones ("Update all"), as one
  edit: one `tree_version` bump and one undo step. A release with no map is
  never offered an update.
- **Warnings and refusals.** A feature's response carries `plugin_warnings`
  (`loft_wire.plugin_warning`): advice on inputs that still build
  (`crawl_height_low`, `stair_throat_thin` and others), or wrong geometry an
  older release builds, with the release that fixes it. A layout that breaks
  a rule the plugin enforces is refused instead
  (`plugin_input_unsupported`).
- **Missing plugin.** The last expansion is stored with the feature, so a
  part whose plugin or pinned release this server lacks still rebuilds from
  it. The feature can be renamed or saved unchanged; any other edit is
  `plugin_read_only`.
- **Caps.** An expansion gets 2 s of thread CPU time and a 10 s wall-clock
  backstop (`plugin_expansion_timeout`). A part is capped at
  `MAX_TREE_FEATURES` (1 500) counted after expansion; a write past it is
  refused with `feature_limit_exceeded`.

## Golden test structure

- `services/geometry/goldens/` — single-body parametric features (box, cylinder,
  extrude/revolve/sweep/loft variants, fillet/chamfer/shell/draft, patterns,
  import, boolean operations, topology-naming edge selection).
- `services/geometry/goldens-assembly/` — multi-part assembly evaluation with
  mate-solver results (instance placement, mass roll-up).
- `services/geometry/goldens-sheet-metal/` — sheet-metal-specific: base flange,
  edge flange, flat-pattern unfold, bend-table generation, STEP round-trip
  retention of bend attributes.

Each golden is a directory with `model.json` (parametric feature definition) and
`expected.json` (mass properties, topology counts, mesh statistics, bend-table
structure if applicable); the test harness is data-driven and discovers goldens
via directory scan.

## Test coverage

- **Unit tests:** pytest across geometry/documents/gateway + py-kit, vitest
  across web/design
- **Geometry QA:** golden-model suite (data-driven; mass properties, topology,
  determinism, bend-table structure), STEP round-trip fidelity test, sheet-metal
  unfold correctness
- **Web E2E:** Playwright against live geometry+gateway+documents stack (feature
  authoring, tessellation, dimension edits, assembly solve, sheet-metal flat
  pattern)
- **CI gates:** lint, typecheck, unit tests, contract drift check, compose
  config validation

## Dependency licensing

- **App:** MIT (Overcastly AI)
- **Allowed:** MIT/BSD/Apache, LGPL (dynamic linking)
- **Forbidden:** GPL/AGPL
- **Kernel:** OCCT is LGPL-2.1 with exception (safe for MIT)

## Self-hosting checks

- **The install path.** `scripts/compose-smoke.sh` (`just compose-smoke`) builds
  the images, starts the stack, migrates both databases, makes and exports a
  part through the published gateway port, then loads the web app from its own
  port. [`deploy-path.yml`](../.github/workflows/deploy-path.yml) runs it.
- **No internet at run time.** `scripts/check-air-gap.py` fails CI when the
  running product would fetch something from outside. `deploy-path.yml` runs it
  on the built web app too.
