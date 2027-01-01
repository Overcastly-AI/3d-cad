// GENERATED — do not edit; run `just gen`.
// Types for the geometry service (source contract: packages/contracts/geometry.openapi.json).
export interface paths {
    "/api/v1/appearance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Appearance
         * @description The color of every face of an evaluated feature tree's mesh.
         *
         *     Stateless: places the stored body and face appearances on the body
         *     ``request.tree`` makes, by the persistent names faces are stored under, and
         *     says for each face entry whether it still colors a face. A color is no
         *     input to the tree, so this re-evaluates nothing an ``/evaluate`` of the same
         *     tree has built. A tree that makes no body is a 422 ``tree_appearance_failed``.
         */
        post: operations["appearance_api_v1_appearance_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assembly/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Evaluate Assembly Route
         * @description Evaluate an assembly to solved placements + shared meshes (design §4).
         *
         *     Stateless (CLAUDE.md): documents sends the assembly graph — each instance's
         *     part feature list + authored placement + the ordered mates — and geometry is
         *     the sole evaluator. Each UNIQUE part is evaluated + tessellated ONCE
         *     (content-addressed; two instances of a part share one mesh), the mate solver
         *     produces a solved world :class:`Placement` per instance, and the response
         *     carries per-instance ``{shared mesh id, solved placement}`` + an analytic
         *     combined mass-property roll-up. The SOLVED transform is applied at RENDER
         *     time (per-instance transform over the shared mesh), never baked into the GLB.
         *
         *     A bad part / mate / solve is a **200 with a typed per-entry error or a
         *     non-``well_constrained`` status** (mirroring ``/evaluate``'s strict-prefix
         *     posture, §4.3); the py-kit envelope stays reserved for transport/validation
         *     failures of this call itself.
         */
        post: operations["evaluate_assembly_route_api_v1_assembly_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assembly/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Assembly Route
         * @description Evaluate an assembly and export it as ONE multi-instance CAD download.
         *
         *     Stateless (CLAUDE.md): documents sends the assembly graph (the SAME
         *     ``EvaluateAssemblyRequest`` fields the evaluate route takes, plus the export
         *     ``format``), geometry solves it through the identical pipeline
         *     (``solve_assembly`` — each unique part evaluated once, the mate graph solved
         *     to per-instance world placements), and composes every instance that produced
         *     a body into a single file. STEP writes **AP214 product structure**: each
         *     instance is a named PRODUCT at its solved placement, so a re-import recovers
         *     each part traceable to its instance; STL bakes the placements into one
         *     faceted compound. Deterministic (RESEARCH §9): the STEP timestamp is pinned
         *     and the per-occurrence ids canonicalized, so identical requests produce
         *     byte-identical files.
         *
         *     An assembly where NO instance produced a body is a clean 422
         *     ``assembly_export_no_body`` envelope (never a zero-solid file or a 500,
         *     mirroring ``/export/tree``'s no-body posture, §4.3); a bad part/mate/solve is
         *     absorbed by the solve into a best-fit placement, not a failure. An assembly
         *     where SOME occurrences produced no body is still a 200, and the file is
         *     short, so ``X-Loft-Omitted-Occurrences`` names them by part with their
         *     counts (ASM-FAILED-PART-API); a file holding every occurrence sends no such
         *     header. ``X-Loft-Incomplete`` names the parts whose body lacks features that
         *     failed. Either way the filename ends in ``-partial``. The py-kit
         *     error envelope stays reserved for transport/validation failures of this call.
         */
        post: operations["export_assembly_route_api_v1_assembly_export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assembly/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Assembly Route
         * @description Read an assembly STEP into its structured product list (BACKLOG P1, §4).
         *
         *     Stateless (CLAUDE.md): the inverse of ``/assembly/export`` — geometry walks
         *     the file's AP214 XDE product tree (``STEPCAFControl_Reader`` →
         *     ``XCAFDoc_ShapeTool``) into N positioned, NAMED products, each surfaced by
         *     reference: a content-addressed shared presentation mesh + its own mass
         *     properties (no B-rep / kernel type crosses the boundary). ``has_assembly_
         *     structure`` is true when the file carried ``NEXT_ASSEMBLY_USAGE_OCCURRENCE``
         *     product structure; a flat / single-body STEP returns false with one product
         *     at identity, the backward-compatible signal to fall back to the single-body
         *     MB-4b import (slice 2 wires that + the documents assembly-document creation).
         *     Deterministic (RESEARCH §9): units pinned to mm, per-product meshes
         *     content-addressed.
         *
         *     A malformed / bodyless / adversarial file is a clean 422
         *     (``import_parse_failed`` / ``import_no_solid`` / ``import_parse_timeout`` — the
         *     untrusted XCAF read runs under the SAME killable CPU/wall DoS bound as the
         *     single-body import, design §6), never a 500 — the same typed taxonomy the
         *     single-body import uses (design §5). The parse's OUTPUT is bounded too, against
         *     response amplification (slice-2b security review): ``import_too_many_products``
         *     (leaf-occurrence count over ``MAX_IMPORT_ASSEMBLY_PRODUCTS``, rejected inside
         *     the CPU-bounded child) and ``import_response_too_large`` (total emitted
         *     ``body_step`` bytes over ``MAX_IMPORT_RESPONSE_BYTES``, the absolute bound that
         *     also catches one large body instanced many times) — both clean 422s. The
         *     py-kit error envelope stays reserved for transport/validation failures of this
         *     call itself.
         */
        post: operations["import_assembly_route_api_v1_assembly_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assembly/interference": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Interference Route
         * @description Detect interfering instance pairs in a solved assembly (design §4).
         *
         *     Stateless (CLAUDE.md): documents sends the SAME assembly graph the evaluate
         *     route takes; geometry solves it through the identical pipeline
         *     (``solve_assembly`` — each unique part evaluated once, the mate graph solved
         *     to per-instance world placements), then runs a pairwise ``BRepAlgoAPI_Common``
         *     over the solved world-placed instance bodies. The response is the clash list
         *     ``[{instance_a, instance_b, overlap_volume_mm3}]`` (each unordered pair once,
         *     a merely-touching pair reported as NO clash) plus the solve's own status /
         *     diagnosis / per-mate errors. A non-overlapping assembly is ``clashes: []``.
         *     O(N²) over bodied instances (accepted v1 bound; broad-phase AABB pre-filter is
         *     the v2 follow-up).
         *
         *     **Per-request work bound (audit G2):** because the scan is quadratic, this
         *     route enforces a TIGHTER instance ceiling than the parse-time
         *     ``MAX_ASSEMBLY_INSTANCES`` — ``MAX_INTERFERENCE_INSTANCES`` (~19,900
         *     pairwise exact booleans at the cap; the constant's rationale comment in
         *     :mod:`loft_wire.assemblies` documents the N² math). Over the cap is a
         *     typed 422 ``interference_too_many_instances``, never an unbounded scan.
         *     Cross-field (route-specific, not a property of the shared request model),
         *     so it is a handler check rather than a Field constraint.
         *
         *     A bad part / mate / solve is a **200 with a typed status / diagnosis and a
         *     (possibly empty) clash list** (mirroring ``/assembly/evaluate``'s never-500
         *     posture, §4.3); the py-kit envelope stays reserved for transport/validation
         *     failures of this call itself.
         */
        post: operations["assembly_interference_route_api_v1_assembly_interference_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assembly/pattern-counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Pattern Counts Route
         * @description How many each component pattern of the assembly places (ASM-A3).
         *
         *     A hole-driven pattern's count is the driving part's hole count, which only
         *     an evaluation knows; the gateway asks here so the bill of materials and the
         *     instance bound count every copy. Every pattern at every level, once each,
         *     with its count per seed (the seed included) or the typed reason it places
         *     none. The same solve as ``/assembly/evaluate``, so the counts are exactly
         *     what evaluation places.
         */
        post: operations["assembly_pattern_counts_route_api_v1_assembly_pattern_counts_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/blend-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Blend Preview
         * @description The part with a draft fillet/chamfer built, before Apply.
         *
         *     **Stateless**: recomputes ``request.tree``, resolves ``request.edges`` as
         *     ``/edge-preview`` does and runs the feature's own blend at ``size_mm`` on
         *     its last-good body, returning the result's mesh by content address
         *     (``GET /meshes/{id}``) and which of its faces the blend created. Nothing is
         *     stored in the tree. A blend that cannot be built is a 200 with ``error``
         *     and, when the kernel can tell, the edges that fail. See
         *     :mod:`loft_wire.edge_preview`.
         */
        post: operations["blend_preview_api_v1_blend_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bodies/extents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Bodies Extents
         * @description Every last-good body's extents along its own axes, for the cut list.
         *
         *     Evaluates the tree as ``/evaluate`` does (the rebuild cache serves a repeat)
         *     and measures each body on the exact B-rep: its frame is the normals of its
         *     two largest perpendicular planar faces (else its principal axes), and its
         *     extents in that frame, longest first, are a straight member's length and
         *     section whatever its orientation. A tree with no body gives an empty list.
         */
        post: operations["bodies_extents_api_v1_bodies_extents_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/assembly/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Evaluate Assembly Drawing Route
         * @description Project a solved ASSEMBLY into its requested standard drawing views (§7).
         *
         *     Stateless (CLAUDE.md): documents sends INTENT — the assembly graph (the SAME
         *     ``EvaluateAssemblyRequest`` the ``/assembly/evaluate`` route takes, reused
         *     VERBATIM) plus the standard views (front/top/right/iso) + scale — and geometry is
         *     the sole evaluator. The assembly is solved ONCE (``solve_assembly`` — each unique
         *     part evaluated once, the mate graph solved to per-instance world placements),
         *     every bodied instance is placed at its solved pose and composed into one compound,
         *     then exact HLR (``HLRBRep_Algo``) runs per requested view. The projected edges are
         *     the SAME neutral :class:`ProjectedViewEdge` shape a part view emits — hidden lines
         *     dashed exactly where one instance occludes another. No kernel/OCCT type crosses
         *     the boundary.
         *
         *     A body-less assembly (no instance produced a body) is a **200 with a whole-request
         *     ``assembly_error``** (empty ``views``); a bodyless instance is a typed per-instance
         *     error (dropped, the rest still project); a per-view HLR failure that view's typed
         *     ``view_projection_failed``; a flat_pattern / section view kind a typed
         *     ``assembly_view_unsupported_projection`` — mirroring ``/drawing/evaluate`` and
         *     ``/assembly/evaluate``'s never-500 posture (§1.5/§4/§7). Identity-free: the gateway
         *     owns auth. BOM / balloons + the gateway/documents/web wiring are follow-up slices.
         */
        post: operations["evaluate_assembly_drawing_route_api_v1_drawing_assembly_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/compose": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compose Drawing Route
         * @description Compose a drawing into a placed sheet + serialized artifact (design §4.2).
         *
         *     Approach C's server-composed export: geometry OWNS drafting placement. Reuses
         *     ``evaluate_drawing_views`` VERBATIM for the projected geometry + measured values
         *     (no re-projection; an ASSEMBLY compose — ``request.assembly`` set — projects the
         *     solved compound via ``evaluate_assembly_drawing_views`` instead, design §7),
         *     places the sheet (``place_sheet`` — bounds-aware view
         *     anchoring, dimension lines/arrowheads/angular arcs, sibling-collision flip),
         *     then serializes to the requested ``format``: ``svg`` (dependency-free),
         *     ``pdf`` (reportlab base-14) or ``dxf`` (ezdxf, real model-space entities) — all
         *     deterministic. Identity-free — the gateway owns auth (same posture as
         *     ``/export``). Deterministic (RESEARCH §9): same request ⇒ identical bytes.
         *
         *     **Content-addressed cache (DE-4, drawing-export.md §8.3).** The composed bytes
         *     are stored keyed on a content address of the WHOLE request
         *     (:func:`~geometry.drawing_store.drawing_artifact_key`), so a repeat export of an
         *     unchanged drawing is served byte-identically from storage WITHOUT re-composing
         *     (``X-Loft-Artifact-Cache: hit``). Any edit — views/dimensions/title-block/sheet
         *     or the ``format`` — changes the key, misses (``miss``), and recomposes; a stale
         *     artifact is never served. The store is a cache, not state: a miss just composes.
         *
         *     A sheet with a dimension or view that cannot be drawn is refused
         *     (``drawing_incomplete``) unless ``allow_incomplete`` is set, and then prints
         *     without it: the app's error text never reaches the artifact.
         */
        post: operations["compose_drawing_route_api_v1_drawing_compose_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/compose/fit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Fit Sheet Route
         * @description The sheet size, and the standard scale, at which this drawing's views fit.
         *
         *     Same request as ``/drawing/compose/sheet`` (``format`` is inert). Changes nothing:
         *     the answer is an offer for the user to take or leave.
         */
        post: operations["fit_sheet_route_api_v1_drawing_compose_fit_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/compose/sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compose Sheet Route
         * @description Compose a drawing into the placed ``ComposedSheet`` MODEL (design §4.2, DE-1b).
         *
         *     The JSON-model sibling of ``/drawing/compose``: it runs the SAME pipeline
         *     (``evaluate_drawing_views`` VERBATIM → ``place_sheet``) but returns the placed
         *     :class:`ComposedSheet` as typed JSON instead of serializing it to
         *     ``svg``/``pdf``/``dxf`` bytes. This is the one placement source the DE-1c client
         *     cutover renders from, deleting the frontend's duplicate placement engine
         *     (``apps/web/src/drawing/{dimensions,layout}.ts``). A DEDICATED route (rather than
         *     a ``format=json`` branch on ``/compose``) keeps the bytes formats and the JSON
         *     model as separate OpenAPI operations with distinct response TYPES — codegen emits
         *     ``ComposedSheet`` + its nested unions cleanly instead of a bytes/JSON union. The
         *     request's ``format`` field is inert here (no serialization). Identity-free — the
         *     gateway owns auth. Deterministic (RESEARCH §9): same request ⇒ identical sheet.
         */
        post: operations["compose_sheet_route_api_v1_drawing_compose_sheet_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Evaluate Drawing Route
         * @description Project a part into its requested standard drawing views (design §1.2/§4).
         *
         *     Stateless (CLAUDE.md): documents sends INTENT — the referenced part's ordered
         *     feature prefix + the requested standard views (front/top/right/iso) + scale —
         *     and geometry is the sole evaluator. The part body is evaluated ONCE (reusing
         *     ``evaluate_tree``), then exact HLR (``HLRBRep_Algo``) runs per requested view,
         *     yielding per-view canonically-ordered neutral 2D edges (visible = solid, hidden
         *     = dashed; a hole projects to a real circle a Ø dimension reads off, §1.1). No
         *     kernel/OCCT type crosses the boundary — the response is pure pydantic.
         *
         *     A body-less part is a **200 with a whole-request ``part_error``** (empty
         *     ``views``); a per-view HLR failure is a **200 with that view's typed
         *     ``view_projection_failed`` error** (the other views still project) — mirroring
         *     ``/evaluate`` and ``/assembly/evaluate``'s never-500 posture (§1.5/§4.3). The
         *     py-kit error envelope stays reserved for transport/validation failures of this
         *     call itself. Identity-free: the gateway owns auth (same posture as
         *     ``/assembly/evaluate``). Sheet auto-layout, dimension measurement, and SVG
         *     export are later slices (design §7).
         */
        post: operations["evaluate_drawing_route_api_v1_drawing_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawing/flat-pattern/dxf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Flat Pattern Dxf Route
         * @description Export a sheet-metal part's flat pattern as a PROFILE-ONLY DXF (F-2a).
         *
         *     The one-action flat pattern every incumbent ships and we did not: the cut path a
         *     laser/turret/waterjet vendor's nesting and quoting software ingests unmodified.
         *     Until now the only flat pattern we could produce was a whole A4 DRAWING SHEET —
         *     the product audit measured the cut geometry at **5 of 29 entities**, extents
         *     10..287 x 10..200 mm — so an operator had to import the sheet and delete the
         *     furniture by hand for every revision.
         *
         *     Takes a PART's feature tree, not a drawing: this must be reachable without
         *     authoring a drawing sheet first. Internally it evaluates and places the pattern
         *     through the SAME ``evaluate_drawing_views`` / ``place_sheet`` pipeline the drawing
         *     uses, so the exported cut path and the drawn one are the same geometry, then
         *     serializes only that view's edges. **1:1 by construction** — the request has no
         *     scale to ask otherwise with. Identity-free (the gateway owns auth); deterministic
         *     (RESEARCH §9): same request => identical bytes.
         *
         *     A part with no developable flat pattern is a typed 422, never an empty file.
         */
        post: operations["flat_pattern_dxf_route_api_v1_drawing_flat_pattern_dxf_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/edge-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Edge Preview
         * @description The edges a fillet/chamfer selector takes, before Apply.
         *
         *     **Stateless**: recomputes ``request.tree`` and resolves ``request.edges`` on
         *     its last-good body exactly as the fillet/chamfer evaluators do (same
         *     resolver, same per-face feature attribution, same face names), returning
         *     each edge's transient ``body.edges()`` index and polyline. Edges the blend
         *     adds along a tangent chain come back marked ``chained``. A selector that
         *     cannot be resolved is a 200 with ``error``; a rule that finds nothing a 200
         *     with the feature's ``rule_no_edges`` warning. See
         *     :mod:`loft_wire.edge_preview`.
         */
        post: operations["edge_preview_api_v1_edge_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Evaluate
         * @description Evaluate an ordered feature-tree prefix (feature-tree design §4).
         *
         *     Stateless: documents sends the full ordered, validated, current-version
         *     feature list (rollback bar already applied); the response is per-feature
         *     statuses plus object-storage artifact references. A feature that fails is
         *     ``error``; a later one that needs it is ``skipped`` with
         *     ``waiting_for_feature``, and the rest still build (RESEARCH §39). A feature
         *     failure is a **200 with per-feature errors**; the py-kit error envelope
         *     stays reserved for transport/validation failures of this call itself.
         */
        post: operations["evaluate_api_v1_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export
         * @description Build a parametric shape and export it as a STEP/STL/3MF/GLB download.
         */
        post: operations["export_api_v1_export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/export/tree": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Tree
         * @description Evaluate a feature tree and export its LAST-GOOD body as a CAD file.
         *
         *     Reuses the evaluate-tree machinery verbatim (``evaluate_tree`` — the same
         *     ordered dispatch + strict-prefix rule as ``POST /api/v1/evaluate``, no
         *     duplicated logic), then exports the resulting kernel body through the
         *     SAME format dispatch parametric shapes use (``export_solid``). A tree that
         *     produces no body is a clean 422 ``tree_export_failed`` envelope (never a
         *     500); the failing ``FeatureError``, if any, rides in the envelope details.
         *     A body that lacks a failed feature, or one waiting for it, is exported with
         *     ``-partial`` in its filename and an ``X-Loft-Incomplete`` header.
         *     Deterministic: the STEP timestamp is pinned exactly as on the shape path.
         */
        post: operations["export_tree_api_v1_export_tree_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/measure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Measure
         * @description Exact nearest distance between two transient measurement targets.
         *
         *     **Stateless** (CLAUDE.md): a one-shot query, nothing persisted. Each
         *     target is either a POINT (explicit world coordinates — a picked
         *     vertex/snap point, exact on its own) or an EDGE (a transient 0-based index
         *     into the deterministic edge list of a body geometry recomputes from the
         *     supplied ``tree``). Distances come from the exact B-rep via OCCT, so every
         *     supported case — point-point, point-edge, edge-edge, straight OR curved —
         *     is EXACT; nothing is read from the tessellation. The response carries the
         *     minimum distance, its (dx, dy, dz) components, the two witness points, and
         *     (for two straight edges) the acute angle between them. See
         *     :mod:`loft_wire.measure` for the full contract + fidelity rationale.
         *
         *     A tree that recomputes to no body is a clean 422 ``tree_measure_failed``
         *     envelope; an out-of-range edge index is a 422 ``edge_index_out_of_range``.
         */
        post: operations["measure_api_v1_measure_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/meshes/{mesh_glb_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fetch Mesh
         * @description Fetch the GLB artifact a tree evaluation returned by content address.
         *
         *     The interim §7.8 mesh-delivery path: `mesh_glb_id` is a pure content
         *     address, so this route keeps the same contract when the in-process store
         *     is replaced by object storage (docs/design/feature-tree.md §7.8).
         */
        get: operations["fetch_mesh_api_v1_meshes__mesh_glb_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/overlay": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Overlay
         * @description Pickable selection geometry of an evaluated feature tree's body (#6b).
         *
         *     **Stateless** (CLAUDE.md): recomputes ``request.tree`` (the SAME ordered
         *     dispatch + strict-prefix rule as ``/evaluate`` and ``/measure``, reusing
         *     ``evaluate_tree``) and returns the last-good body's EXACT pickable geometry:
         *     ``vertices`` (world-mm snap points in ``body.vertices()`` order — echo one
         *     back as a measure ``PointTarget`` for an exact point measurement) and
         *     ``edges`` in ``body.edges()`` order — the SAME enumeration ``/measure``
         *     resolves ``EdgeTarget.index`` against, so ``edges[i]`` IS the edge
         *     ``EdgeTarget(index=i)`` measures. Each edge carries a kind tag, its two
         *     endpoint coordinates, and a polyline sampled at the tree's
         *     ``linear_deflection`` (the SAME tolerance the mesh uses — no new epsilon).
         *
         *     Both index spaces are TRANSIENT — valid for this request/tree only, NOT
         *     stable across edits (stable named references are topological naming, Phase
         *     2). A tree that recomputes to no body is a clean 422 ``tree_overlay_failed``
         *     envelope. See :mod:`loft_wire.overlay` for the full contract.
         */
        post: operations["overlay_api_v1_overlay_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ref-names": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ref Names
         * @description History names for a tree's stored picks that lack them
         *     (DESIGN-INTENT-BACKFILL; RESEARCH §14, "Backfill").
         *
         *     Reports one outcome per stored face or edge reference of the WHOLE request,
         *     noted while each feature was built, so a part that was just evaluated is
         *     answered from the rebuild cache and anything else is built first. A name
         *     is reported only for a reference the strict signature tier matches to
         *     exactly one subshape whose name alone pins it back (the round trip);
         *     never from the durable, adjacent or named tiers. Stateless and read-only:
         *     documents decides whether to write, under its part-row lock.
         */
        post: operations["ref_names_api_v1_ref_names_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/rib-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Rib Preview
         * @description The material a Rib or Web would add, before Create.
         *
         *     **Stateless**: recomputes ``request.tree`` and builds ``request.params`` on
         *     its last-good body with the rib feature's own evaluator. A rib the feature
         *     would refuse is a 200 with that typed ``error``. See
         *     :mod:`loft_wire.rib_preview`.
         */
        post: operations["rib_preview_api_v1_rib_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/chamfer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Chamfer
         * @description Bevel a sketch corner between two lines with a straight line (BACKLOG #5).
         *
         *     **Stateless** (CLAUDE.md): the corner between lines ``a`` and ``b`` is
         *     replaced by a straight chamfer line across two equal-setback points at
         *     ``distance`` along each leg: both lines are trimmed to those points (ids
         *     preserved) and the chamfer line is appended with a fresh deterministic id
         *     ``f"{a}.{n}"``. Same corner contract, result shape, and determinism as
         *     ``/sketch/fillet``. **v1 is line-line only.**
         *
         *     Errors are the same 422 codes as fillet: ``sketch_target_not_found``,
         *     ``sketch_unsupported_entity``, ``sketch_corner_not_found``,
         *     ``sketch_corner_too_large`` (distance exceeds a leg's available length),
         *     ``sketch_degenerate_result``.
         */
        post: operations["sketch_chamfer_api_v1_sketch_chamfer_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Check
         * @description Say whether a sketch is over-defined, and by which constraints together.
         *
         *     **Stateless**: the sketcher asks as a dimension or relation is added, and
         *     offers to make a dimension driven (SolidWorks, Fusion 360). Deterministic.
         *     A malformed sketch (a bad reference, an expression that does not evaluate)
         *     is a 422 ``sketch_invalid``.
         */
        post: operations["sketch_check_api_v1_sketch_check_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/extend": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Extend
         * @description Extend a sketch curve's picked end to the nearest neighbor it meets.
         *
         *     **Stateless** (CLAUDE.md): the picked end (the endpoint nearer ``pick``)
         *     grows along the target's own supporting line/circle to the closest entity
         *     in that direction. Line and arc targets are supported; a circle or point
         *     has no free end (``sketch_unsupported_entity``). Deterministic (RESEARCH
         *     §9). Errors are 422s: ``sketch_target_not_found``,
         *     ``sketch_unsupported_entity``, ``sketch_extend_no_target`` (nothing to meet
         *     in the extension direction), ``sketch_degenerate_result``.
         */
        post: operations["sketch_extend_api_v1_sketch_extend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/fillet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Fillet
         * @description Round a sketch corner between two lines with a tangent arc (BACKLOG #5).
         *
         *     **Stateless** (CLAUDE.md): a one-shot geometry edit, nothing persisted and no
         *     kernel type crosses the boundary. The corner between lines ``a`` and ``b`` is
         *     replaced by a tangent arc of ``radius``: both lines are trimmed to their
         *     tangent points (ids preserved) and the arc is appended with a fresh
         *     deterministic id ``f"{a}.{n}"`` (see
         *     :class:`loft_wire.sketch.SketchCornerResult`). Exact closed-form and
         *     deterministic (RESEARCH §9). **v1 is line-line only.**
         *
         *     Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``
         *     (a target id absent), ``sketch_unsupported_entity`` (a non-line target — a
         *     line-arc/arc-arc corner is deferred), ``sketch_corner_not_found`` (the lines
         *     are parallel/collinear or the same entity — no isolated corner),
         *     ``sketch_corner_too_large`` (radius exceeds a leg's available length),
         *     ``sketch_degenerate_result`` (a zero-length result).
         */
        post: operations["sketch_fillet_api_v1_sketch_fillet_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/mirror": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Mirror
         * @description Mirror sketch curves — reflected copies about an axis line (symmetry).
         *
         *     **Stateless** (CLAUDE.md): a one-shot geometry op, nothing persisted and no
         *     kernel type crosses the boundary. Like offset (and unlike trim), mirror
         *     **ADDS** geometry: the sources are unchanged and the response carries only
         *     the NEW reflected copies — one per ``target``, in order — each with a fresh
         *     deterministic id ``f"{source}.{n}"`` inheriting the source's construction
         *     flag. Every entity kind is reflectable; a mirrored **arc** is start/end-
         *     swapped to stay CCW (reflection reverses orientation). The axis is a line
         *     entity id or two points (see ``MirrorAxis``).
         *
         *     Distinct from the ``symmetric`` CONSTRAINT: this CREATES geometry, it does
         *     not enforce symmetry, and v1 does NOT auto-add symmetric constraints between
         *     a source and its copy (geometry-only). Exact closed-form (rational foot-of-
         *     perpendicular) and deterministic (RESEARCH §9).
         *
         *     Every entity kind (point, line, circle, arc) is reflectable, so there is no
         *     unsupported-target path. Errors are 422s with legible codes, never 500s:
         *     ``sketch_target_not_found`` (a target id — or a ``MirrorAxisEntity`` axis id
         *     — absent), ``sketch_mirror_axis_not_line`` (axis entity is not a line),
         *     ``sketch_mirror_degenerate_axis`` (zero-length axis).
         */
        post: operations["sketch_mirror_api_v1_sketch_mirror_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/offset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Offset
         * @description Offset a sketch curve — a parallel copy at a signed distance (rib/web).
         *
         *     **Stateless** (CLAUDE.md): a one-shot geometry op, nothing persisted and no
         *     kernel type crosses the boundary. Unlike trim (which rewrites the target),
         *     offset **ADDS** geometry: the source is unchanged and the response carries
         *     only the NEW offset entity, with a fresh deterministic id ``f"{target}.{n}"``
         *     inheriting the source's construction flag. Sign convention: the copy is
         *     displaced along the curve's **left-hand normal** (forward direction rotated
         *     +90° CCW), so ``+distance`` = left of the directed curve; a CCW arc/circle's
         *     left normal points inward, so ``+distance`` shrinks its radius. Line / arc /
         *     circle are supported (single-entity v1; chain offset is deferred).
         *     Exact closed-form and deterministic (RESEARCH §9).
         *
         *     Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``,
         *     ``sketch_unsupported_entity`` (a free-point target),
         *     ``sketch_offset_zero_distance`` (zero/NaN/inf distance),
         *     ``sketch_degenerate_result`` (inward offset drives an arc/circle radius ≤ 0).
         */
        post: operations["sketch_offset_api_v1_sketch_offset_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/offset-chain": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Offset Chain
         * @description Offset a chain associatively (SKETCH-OFFSET-CHAIN): the Offset tool's
         *     preview and commit, SolidWorks' Offset Entities with "Select chain".
         *
         *     **Stateless**: the chain joined to ``seed`` (or ``seed`` alone) offset by
         *     ``distance_mm`` to its default side (left of an open chain, outward for a
         *     closed one) or, with ``flip``, the other; the response is the new curves
         *     and the ``offset`` constraint that keeps them on the chain through every
         *     solve. The same kernel function places them on a rebuild. Errors are 422s:
         *     ``sketch_target_not_found``, ``sketch_unsupported_entity`` (a point or a
         *     spline), ``sketch_degenerate_result`` (the distance collapses a curve or
         *     two offsets never meet).
         */
        post: operations["sketch_offset_chain_api_v1_sketch_offset_chain_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sketch/trim": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sketch Trim
         * @description Trim a sketch curve at the pick, returning the rewritten entity list.
         *
         *     **Stateless** (CLAUDE.md): a one-shot geometry edit, nothing persisted and
         *     no kernel type crosses the boundary. The target curve is cut at its nearest
         *     intersection with the other entities on each side of ``pick`` and the picked
         *     segment removed (Onshape/Fusion "cut at intersection"); an unbounded side
         *     runs to the curve end, and a curve with no intersection at all is deleted
         *     whole. Splits may add a second entity with a fresh deterministic id (see
         *     :class:`loft_wire.sketch.SketchEditResult`). Deterministic (RESEARCH
         *     §9): identical input yields coordinate-identical output.
         *
         *     Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``
         *     (target id absent), ``sketch_unsupported_entity`` (a free-point target),
         *     ``sketch_pick_not_on_target`` (pick projects off the curve's extent).
         */
        post: operations["sketch_trim_api_v1_sketch_trim_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/step-shape": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Step Shape
         * @description The part before one step, and what the step added and cut (a read).
         */
        post: operations["step_shape_api_v1_step_shape_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tessellate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Tessellate
         * @description Build a parametric shape, tessellate it, return the GLB mesh.
         */
        post: operations["tessellate_api_v1_tessellate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tessellate/meta": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Tessellate Meta
         * @description JSON twin of ``/tessellate``: mass properties + mesh stats, no mesh.
         */
        post: operations["tessellate_meta_api_v1_tessellate_meta_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thumbnail/assembly": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Thumbnail
         * @description The isometric thumbnail of an assembly at its solved placements.
         */
        post: operations["assembly_thumbnail_api_v1_thumbnail_assembly_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thumbnail/drawing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Drawing Thumbnail
         * @description The thumbnail of a drawing sheet: paper, frame and the visible view edges.
         */
        post: operations["drawing_thumbnail_api_v1_thumbnail_drawing_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thumbnail/part": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Part Thumbnail
         * @description The isometric thumbnail of a part's current body.
         */
        post: operations["part_thumbnail_api_v1_thumbnail_part_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/warm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Warm
         * @description Speculatively cache a feature-tree prefix. **Publishes nothing.**
         *
         *     The prefetch route (docs/PERF.md PERF-1b). It returns as soon as the work is
         *     QUEUED — the warm itself runs on the worker's single speculation thread — and
         *     its reply carries no geometry at all (:class:`WarmTreeResult`), because the
         *     one thing a speculative rebuild must never become is an answer. All it can do
         *     is leave an evaluator checkpoint under the ordinary content-addressed key, so
         *     a later *real* request that hashes to the identical prefix resumes there.
         *
         *     Why it is safe to spend CPU on a guess:
         *
         *     * **one warm per worker, ever** — :class:`~geometry.rebuild_cache.WarmScheduler`
         *       holds a single slot, so speculation costs at most one core no matter how
         *       many clients ask (the reason this is not "an evaluate nobody awaits", which
         *       would scale the DoS with the client count);
         *     * **a newer ticket supersedes an older one**, and ``POST /warm/cancel``
         *       retires one outright — both observed between features, so a warm stops
         *       within one OCCT call of the editor closing or the travel stop moving;
         *     * **a spent budget just means a shorter prefix**, which is still a legitimate
         *       resume point.
         *
         *     Always a 200 with ``accepted``; a warm has no failure mode a caller could act
         *     on, since a miss is only ever slower.
         */
        post: operations["warm_api_v1_warm_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/warm/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Warm Cancel
         * @description Retire a warm ticket (the editor closed, the drag ended, the tab left).
         *
         *     Prefetch hides latency; it does not reduce work — so the intent going away
         *     must stop the speculation it funded rather than let it finish out of
         *     politeness. ``accepted=false`` simply means it had already finished or was
         *     never running.
         */
        post: operations["warm_cancel_api_v1_warm_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /**
         * AllEdgesSelector
         * @description Every edge of the target body (the whole-body round-over).
         */
        AllEdgesSelector: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "all_edges";
        };
        /**
         * AngleConstraint
         * @description Dimension: the angle between two lines (DEGREES, not mm).
         *
         *     The dimension every non-orthogonal feature needs — a gusset at 30°, a
         *     dovetail, a draft face — and the one whose absence meant such geometry could
         *     be *drawn* but never *driven*, so it drifted on every edit
         *     (docs/AUDIT-PRODUCT.md T-5). ``a`` and ``b`` are whole line entities by id,
         *     like :class:`ParallelConstraint`; both must be lines. Removes one rotational
         *     degree of freedom.
         *
         *     **Which angle: the one at the shared corner.** Two lines subtend two
         *     supplementary angles, and picking the wrong one is the difference between an
         *     acute gusset and an obtuse one. The convention, which the solver and the
         *     readout both apply and the UI should display verbatim from
         *     :class:`SolvedAngle`:
         *
         *     * If ``a`` and ``b`` are joined at an endpoint by ``coincident`` constraints
         *       (the ordinary case — two edges of a profile meeting at a corner), the
         *       angle is measured between the two lines' directions taken **away from that
         *       shared corner**. That is the INTERIOR angle a user sees and would type.
         *       The join is read from the sketch's coincidence constraints, symbolically —
         *       never from a coordinate-proximity test, which would need an epsilon
         *       (CLAUDE.md) and would silently change meaning as geometry moved.
         *     * Otherwise the lines' authored ``start -> end`` directions are used as-is.
         *
         *     ``value_deg`` is unsigned and strictly between 0 and 180: 0 and 180 are the
         *     degenerate ends where the lines are parallel (use ``parallel``), and a
         *     single unsigned number cannot say which side of ``a`` the line ``b`` sits
         *     on. The SIDE is taken from the geometry as drawn — the solver holds the
         *     angle the author already has and only resizes it — so typing a number never
         *     flips a profile inside out.
         */
        AngleConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "angle";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Value Deg
             * @description Resolved angle between the two lines, in DEGREES, measured at their shared corner when they have one. Strictly within (0, 180): the open ends are the parallel/anti-parallel degeneracies, which are the `parallel` constraint's job. The literal value when `expression` is None; otherwise the last resolved value.
             */
            value_deg: number;
        };
        /**
         * AngleMate
         * @description Two planar faces held at a fixed angle (fast-follow, design §5).
         *
         *     The angular sibling of :class:`DistanceMate`: the coincident residual with
         *     the angle between the two normals targeted at ``angle_deg`` (§2.3). In the
         *     schema now; not v1-solver scope.
         */
        AngleMate: {
            /** @description First planar face */
            a: components["schemas"]["MateFaceRef"];
            /**
             * Angle Deg
             * @description Target angle between the two face normals (degrees)
             */
            angle_deg: number;
            /** @description Second planar face */
            b: components["schemas"]["MateFaceRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "angle";
        };
        /**
         * AngularDimensionParams
         * @description An angular dimension between two straight model edges (design §3.1).
         */
        AngularDimensionParams: {
            /** @description First straight model edge */
            edge_a: components["schemas"]["EdgeSignature"];
            /** @description Second straight model edge */
            edge_b: components["schemas"]["EdgeSignature"];
            /** @description Authored 2D placement */
            placement?: components["schemas"]["DimensionPlacement"];
            /**
             * Precision
             * @description Decimal places to stamp (0-4), or 'auto' for the drafting default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', '6.6'); new dimensions get 'auto'. An explicit value stamps exactly that many places ('100.00'). Null is a dimension stored before precision existed: 3 places for a length, 1 for an angle, as it always printed.
             */
            precision?: number | "auto" | null;
            /**
             * Prefix
             * @description Text before the value ('2X')
             */
            prefix?: string | null;
            /**
             * Suffix
             * @description Text after the value ('TYP')
             */
            suffix?: string | null;
            /**
             * Tolerance
             * @description The tolerance the user set on this dimension; null = none, so the sheet's general tolerance (when it states one) applies.
             */
            tolerance?: (components["schemas"]["SymmetricTolerance"] | components["schemas"]["DeviationTolerance"] | components["schemas"]["LimitsTolerance"] | components["schemas"]["BasicTolerance"] | components["schemas"]["ReferenceTolerance"] | components["schemas"]["FitTolerance"]) | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "angular";
        };
        /**
         * AppearanceFace
         * @description Which face an appearance is for.
         */
        AppearanceFace: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description The body the face was named on, by the id of the feature or plugin member that created it, as in a body's appearance. It stays the same when that body is later joined to another
             */
            base_feature_id: string;
            /**
             * Digests
             * @description What each digest in topo_name stands for, as geometry reports it. Kept for a Loft older than `naming_ids`, which reads it when the part is copied; empty when the name has none
             */
            digests?: {
                [key: string]: string;
            };
            /**
             * Topo Name
             * @description The face's persistent name, as geometry reports it
             */
            topo_name: string;
        };
        /**
         * AssemblySolveDiagnosis
         * @description Structured diagnosis, mirroring ``SketchConstraintDiagnosis`` (design §2.4).
         *
         *     Read by field, never a parsed message. ``remaining_dof`` is first-class for
         *     the under-constrained case; ``conflicting_mates`` / ``redundant_mates`` name
         *     offending mates by id for the over/conflict cases.
         */
        AssemblySolveDiagnosis: {
            /**
             * Classification
             * @description 'redundant' (removable, still solves) or 'conflicting' (contradictory); None for a purely under-constrained diagnosis.
             */
            classification?: ("redundant" | "conflicting") | null;
            /**
             * Conflicting Mates
             * @description Ids of mutually-unsatisfiable mates (conflicting case).
             */
            conflicting_mates?: string[];
            /**
             * Message
             * @description Human-readable diagnosis.
             */
            message: string;
            /**
             * Redundant Mates
             * @description Ids of consistent-but-superfluous, removable mates.
             */
            redundant_mates?: string[];
            /**
             * Remaining Dof
             * @description Degrees of freedom left free at the seed (0 = fully located).
             * @default 0
             */
            remaining_dof: number;
            /**
             * Removable
             * @description True when the assembly still solves after removing the named redundant mates (the redundant case); False for a genuine conflict.
             * @default false
             */
            removable: boolean;
            /**
             * Suggested Fix
             * @description Actionable hint, e.g. 'Remove mate <id>'.
             */
            suggested_fix?: string | null;
        };
        /**
         * AutoDimensionPoint
         * @description A witness point of an automatic dimension, in view-plane mm at the scale.
         */
        AutoDimensionPoint: {
            /** X Mm */
            x_mm: number;
            /** Y Mm */
            y_mm: number;
        };
        /**
         * AxisOriginRef
         * @description ``kind: "origin_axis"`` — a world origin axis (the part's datum axes).
         */
        AxisOriginRef: {
            /**
             * Axis
             * @description World axis through the origin to turn about (+X, +Y or +Z).
             * @enum {string}
             */
            axis: "X" | "Y" | "Z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin_axis";
        };
        /**
         * AxisParallelEdgesSelector
         * @description Every straight edge parallel to a world axis (e.g. Z = the vertical
         *     edges of an upright prism). Curved edges never match — an arc has no
         *     single direction. Deterministic and rebuild-stable: a geometric predicate,
         *     not a stored edge id.
         */
        AxisParallelEdgesSelector: {
            /**
             * Axis
             * @enum {string}
             */
            axis: "X" | "Y" | "Z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "axis_parallel";
        };
        /**
         * BasicTolerance
         * @description A basic (theoretically exact) dimension: the value in a box.
         */
        BasicTolerance: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "basic";
        };
        /**
         * BendTableRow
         * @description One row of a flat-pattern view's bend table (sheet-metal.md §6/§7).
         *
         *     The shop's fold instructions for one bend line: a stable per-bend label
         *     (``bend_id``), its fold ``angle_deg`` and inner ``radius_mm``, the fold
         *     ``direction`` (up/down relative to the base flange), and the ``bend_allowance_mm``
         *     (``BA = angle_rad * (radius + K * thickness)``, §1 — the developed length the
         *     flat strip replaces). Every value is already computed by the unfold; documents
         *     stores none of it — it is derived geometry-side alongside the flat-pattern edges.
         *
         *     Correlation to the drawing edges is POSITIONAL, not id-based:
         *     :class:`ProjectedViewEdge` carries no id, so the i-th ``edge_role="bend"`` edge
         *     (in the view's edge-list order) is this row's fold line — both the bend edges and
         *     this table are emitted in the same deterministic fold-position order (§6). A
         *     consumer keys a table row to its fold stroke by zipping the ``"bend"`` edges with
         *     ``bend_table`` in order, never by matching ``bend_id`` against an edge field.
         */
        BendTableRow: {
            /**
             * Angle Deg
             * @description Fold angle (degrees)
             */
            angle_deg: number;
            /**
             * Bend Allowance Mm
             * @description Bend allowance BA = angle_rad * (radius + K * thickness), mm (§1)
             */
            bend_allowance_mm: number;
            /**
             * Bend Id
             * @description Stable per-bend label (e.g. 'bend-1'); NOT an edge id — bend rows correlate to 'bend' edges positionally, in fold-position order (§6)
             */
            bend_id: string;
            /**
             * Direction
             * @description Fold sense up/down (§1)
             * @enum {string}
             */
            direction: "up" | "down";
            /**
             * Radius Mm
             * @description Inner bend radius (mm)
             */
            radius_mm: number;
        };
        /**
         * BetweenEdgesSelector
         * @description BETWEEN FEATURES / FACES: every edge with one face in ``a`` and the
         *     other in ``b``.
         *
         *     Fusion 360's rule fillet "Between faces/features" (ribs x floor, boss x
         *     wall). Re-resolved each rebuild, so adding a rib adds its root edges.
         */
        BetweenEdgesSelector: {
            /** @description First set (e.g. the rib features) */
            a: components["schemas"]["EdgeRuleSide"];
            /** @description Second set (e.g. the floor face) */
            b: components["schemas"]["EdgeRuleSide"];
            /**
             * Convexity
             * @description Keep only inside corners (concave: roots), only outside corners (convex: tops), or both (all). Tangent (smooth) edges are never taken. Absent reads all.
             * @enum {string}
             */
            convexity?: "all" | "concave" | "convex";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "between";
        };
        /**
         * BlendPreviewFace
         * @description One face of the previewed body the blend created.
         */
        BlendPreviewFace: {
            /**
             * Corner
             * @description The corner it blends: ``concave`` added material, ``convex`` removed it
             * @enum {string}
             */
            corner: "concave" | "convex" | "mixed" | "other";
            /**
             * Index
             * @description Face ordinal in the previewed mesh
             */
            index: number;
        };
        /**
         * BlendPreviewRequest
         * @description Build the draft fillet/chamfer *edges* + *size_mm* on *tree*'s body.
         */
        BlendPreviewRequest: {
            /**
             * Chamfer
             * @description Read tangent chains with the chamfer builder (a chamfer dialog) rather than the fillet builder
             * @default false
             */
            chamfer: boolean;
            /**
             * Edges
             * @description The selector to preview
             */
            edges: components["schemas"]["AllEdgesSelector"] | components["schemas"]["AxisParallelEdgesSelector"] | components["schemas"]["PickedEdgesSelector"] | components["schemas"]["FeatureEdgesSelector"] | components["schemas"]["BetweenEdgesSelector"];
            /**
             * Size Mm
             * @description The fillet radius, or the chamfer distance when ``chamfer``
             */
            size_mm: number;
            /** @description The feature tree whose last-good body the selector resolves against (the tree before the fillet/chamfer) */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * BlendPreviewResult
         * @description The part with the draft blend applied, or why it cannot be built.
         */
        BlendPreviewResult: {
            /**
             * Error
             * @description Why the blend cannot be built: the message the feature's error (or a rule's no-edge warning) would carry
             */
            error?: string | null;
            /**
             * Faces
             * @description The faces the blend created, by ordinal
             */
            faces?: components["schemas"]["BlendPreviewFace"][];
            /**
             * Fail Together
             * @description Each of ``failed_edges`` builds alone at ``size_mm``; they fail as a set
             * @default false
             */
            fail_together: boolean;
            /**
             * Failed Edges
             * @description When the kernel can tell: the edges that fail, as ``PreviewEdge.index`` of the same tree and selector
             */
            failed_edges?: number[];
            /**
             * Mesh Glb Id
             * @description Content address of the previewed part's mesh (every body), fetched like any body mesh; null when the blend was not built
             */
            mesh_glb_id?: string | null;
            /**
             * Size Fit
             * @description Whether ``size_mm`` is why the blend fails: ``too_large`` (the same edges build at a small size), ``unsure`` (the kernel gave no reason), or ``unrelated`` (``error`` says another one)
             * @default unrelated
             * @enum {string}
             */
            size_fit: "too_large" | "unsure" | "unrelated";
        };
        /**
         * BodyAppearance
         * @description One body's appearance, keyed by the body's identity (multi-body §MB-0).
         */
        BodyAppearance: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature (or plugin member) that created the body
             */
            base_feature_id: string;
            /**
             * Color
             * @description The body's sRGB color, '#rrggbb'. Stored for a named finish too, so a consumer (the STEP writer) needs no copy of the palette.
             */
            color: string;
            /**
             * Finish
             * @description The named finish (how the body is shaded), or 'custom'
             * @enum {string}
             */
            finish: "plastic" | "aluminium" | "steel" | "rubber" | "custom";
            /**
             * Look
             * @description The look it is drawn with in the realistic display style, by its key in the look library ('aluminum_anodized'); left out, the finish says it. Never changes mass or shape.
             */
            look?: string | null;
            /**
             * Material Look
             * @description The body has its material's look, and only 'turned' is its own: 'finish', 'color' and 'look' are not drawn and not exported. They are what a Loft from before this field draws.
             */
            material_look?: boolean | null;
            /**
             * Turned
             * @description The grain runs across the body instead of along its length
             */
            turned?: boolean | null;
        };
        /**
         * BodyExtent
         * @description One body's measured size (geometry, ``POST /api/v1/bodies/extents``).
         *
         *     ``extents_mm`` is the body's exact extent along the three axes of its own
         *     frame (the normals of its two largest perpendicular planar faces, else its
         *     principal axes of inertia), longest first. For a straight member that is
         *     its length and its section, whatever its orientation in the part.
         */
        BodyExtent: {
            /**
             * Axes
             * @description The world direction of each extent (sign-free unit vectors), in extents_mm's order, so the cut list can tell which way a floor panel runs across the joists (SUBFLOOR-GRAIN). Absent from an older geometry service.
             */
            axes?: [
                [
                    number,
                    number,
                    number
                ],
                [
                    number,
                    number,
                    number
                ],
                [
                    number,
                    number,
                    number
                ]
            ] | null;
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature that created the body (its identity).
             */
            base_feature_id: string;
            /**
             * Extents Mm
             * @description Extents along the body's own axes (mm), longest first.
             */
            extents_mm: [
                number,
                number,
                number
            ];
            /**
             * Volume Mm3
             * @description The body's volume (mm^3).
             */
            volume_mm3: number;
        };
        /**
         * BodyExtentsResult
         * @description Every last-good body of an evaluated tree, measured, in tree order.
         */
        BodyExtentsResult: {
            /** Bodies */
            bodies?: components["schemas"]["BodyExtent"][];
            /** @description Set when features of the part failed or wait for one that did: bodies may be missing here. Omitted for a whole part. */
            incomplete?: components["schemas"]["FeatureError"] | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /** Tree Version */
            tree_version: number;
        };
        /**
         * BodyLumpInfo
         * @description Per-body lump count of an evaluated tree (docs/design/multi-body.md §MB-4).
         *
         *     The whole-part aggregate ``properties.topology.shells`` cannot tell a
         *     disjoint-union / multi-solid-import body (one body, several disjoint LUMPS)
         *     from a single-lump body: a sealed hollow inflates the shell count, and the
         *     aggregate sums across every body. This per-body entry carries the honest
         *     lump count so a consumer (the Bodies panel) can flag a multi-lump body.
         *
         *     ``base_feature_id`` is the body's identity — the id of the feature that
         *     CREATED it (§MB-0 Decision 1), the same key ``EvaluationState.bodies`` uses —
         *     so a caller maps the count back to the body/row it names. ``lumps`` is the
         *     number of disjoint connected solids (``>= 1``; a single-lump body reports
         *     ``1``), counted by ``geometry.kernel.lumps.lump_count``.
         */
        BodyLumpInfo: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature that created this body (its §MB-0 identity)
             */
            base_feature_id: string;
            /**
             * Lumps
             * @description Number of disjoint connected solids (lumps) of this body; 1 for a single-lump body, >1 for a disjoint union / multi-solid import.
             */
            lumps: number;
            /**
             * Mass G
             * @description This body's mass (g) = its volume x its material's density, or null when it has no material. The whole-part `properties.mass_g` is null as soon as ONE body is null; this says which (materials.md §4).
             */
            mass_g?: number | null;
            /**
             * Material
             * @description The material RESOLVED for this body (its own override, else the document default); null = none assigned, so no mass.
             */
            material?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener" | "aluminium_2024" | "aluminium_5052" | "aluminium_7075" | "aluminium_a356" | "steel_1045" | "steel_a36" | "steel_4130" | "steel_4140" | "stainless_303" | "stainless_316" | "stainless_17_4" | "tool_steel_a2" | "tool_steel_d2" | "tool_steel_o1" | "tool_steel_h13" | "iron_gray" | "iron_ductile" | "bronze_c932" | "bronze_c954" | "bronze_c510" | "copper_c110" | "titanium_grade_2" | "titanium_6al_4v" | "zinc_zamak_3" | "magnesium_az31b" | "acetal" | "polycarbonate" | "acrylic" | "peek" | "ptfe" | "hdpe" | "uhmw_pe" | "petg" | "tpu" | "rubber_neoprene") | string | null;
        };
        /**
         * BodyMaterialAssignment
         * @description A per-BODY material override, keyed by the body's §MB-0 identity.
         *
         *     ``base_feature_id`` is the id of the feature that CREATED the body — the
         *     same key ``EvaluationState.bodies`` and
         *     :class:`~loft_wire.features.BodyLumpInfo` use — so an override survives
         *     edits to other features the way any body reference does. An override naming
         *     a body the tree no longer produces is inert (it matches nothing); it is not
         *     an error, because a rolled-back tree legitimately hides the body for a while.
         */
        BodyMaterialAssignment: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature that created the body (its MB-0 identity)
             */
            base_feature_id: string;
            /**
             * Material
             * @description Material for THIS body only: a library key, or 'custom:<id>' for one in the assignment's `custom`
             */
            material: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener" | "aluminium_2024" | "aluminium_5052" | "aluminium_7075" | "aluminium_a356" | "steel_1045" | "steel_a36" | "steel_4130" | "steel_4140" | "stainless_303" | "stainless_316" | "stainless_17_4" | "tool_steel_a2" | "tool_steel_d2" | "tool_steel_o1" | "tool_steel_h13" | "iron_gray" | "iron_ductile" | "bronze_c932" | "bronze_c954" | "bronze_c510" | "copper_c110" | "titanium_grade_2" | "titanium_6al_4v" | "zinc_zamak_3" | "magnesium_az31b" | "acetal" | "polycarbonate" | "acrylic" | "peek" | "ptfe" | "hdpe" | "uhmw_pe" | "petg" | "tpu" | "rubber_neoprene") | string;
        };
        /**
         * BodyName
         * @description One body's name, keyed by the body's identity (multi-body §MB-0).
         */
        BodyName: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature (or plugin member) that created the body
             */
            base_feature_id: string;
            /**
             * Name
             * @description The body's name, whitespace-trimmed
             */
            name: string;
        };
        /**
         * BooleanFeature
         * @description ``{"type": "boolean", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-affecting feature that fuses two independently-built bodies
         *     (docs/design/multi-body.md §Decisions-3 / §MB-1): unlike extrude/revolve/…
         *     it consumes no sketch and produces no new primitive — it combines two
         *     existing bodies named by their base features. ``params`` is
         *     :class:`BooleanParamsV1` (``union`` wired in MB-1a; ``subtract``/``intersect``
         *     defined, wired in MB-2).
         */
        BooleanFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["BooleanParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "boolean";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * BooleanParamsV1
         * @description A boolean between two independently-built bodies (design §Decisions-3).
         *
         *     ``target`` and ``tool`` are :class:`FeatureRef`s to the BASE feature of each
         *     operand body (an ``extrude``/``revolve``/``sweep``/``loft``/``import`` — the
         *     body-CREATING features, NOT a modifier like fillet). ``target`` is the
         *     SURVIVING body (for ``subtract``, the minuend); ``tool`` is the CONSUMED body
         *     (the subtrahend). The boolean result takes over the target's identity slot and
         *     the tool body is removed from the part.
         *
         *     All three operations are wired (union MB-1a; subtract/intersect MB-2). By
         *     DEFAULT the v1 single-connected-solid-per-body invariant (§Decisions-3)
         *     governs the result: a union of non-touching bodies, or a subtract that SEVERS
         *     the target into ≥2 pieces, is a ``boolean_disjoint`` rebuild error; a subtract
         *     that removes the whole target, or an intersect with no overlap, is
         *     ``boolean_empty``.
         *
         *     MULTI-LUMP BODIES ARE OPT-IN (MB-4 / design §MB-4). Set ``allow_disjoint`` to
         *     accept a ``>1``-solid result as ONE multi-lump body — a :class:`Compound` of
         *     the disjoint lumps kept under the target's identity slot (a genuine
         *     "combine into one body" of, say, two non-touching bosses). It defaults
         *     ``False`` because a disjoint union is USUALLY a positioning bug, not an
         *     intent, so v1 keeps the safety error unless the author explicitly opts in.
         *     An EMPTY result is still ``boolean_empty`` / ``BooleanError`` regardless of
         *     the flag (there is no material to keep). The flag is additive-optional
         *     (absent reads ``False`` — the ``merge`` / ``flip`` idiom, NO ``param_version``
         *     bump).
         *
         *     v1 MULTI-LUMP LIMIT — coincident lumps are honestly ambiguous
         *     (design §MB-4, stated plainly): a downstream picked-face/edge reference on a
         *     multi-lump body resolves by ABSOLUTE-world-coordinate signature, so a lump at
         *     a distinct position resolves to exactly one subshape. But two lumps that
         *     truly COINCIDE in space (a self-union of congruent bodies) give congruent
         *     signatures and resolve to an honest ``subshape_ambiguous`` — the resolver
         *     refuses to guess, never a wrong-lump modification (topological-naming.md §5).
         *
         *     v1 TOPOLOGICAL-NAMING LIMIT (MB-3 / design §Decisions-4 — stated plainly, not
         *     oversold): a downstream feature (fillet/chamfer) CAN name an edge/face CREATED
         *     by a boolean — the fused body's subshapes get stage-1 signatures like any
         *     primitive's, so a fillet on a boolean-result edge resolves to exactly one edge
         *     on a CLEAN rebuild. But that reference is a best-effort stage-1 signature (see
         *     :class:`SubshapeRef` / :class:`EdgeSubshapeRef`), NOT structurally
         *     non-retargeting: a topology-CHANGING upstream edit that moves or removes the
         *     referenced subshape degrades to an honest ``subshape_unresolved`` /
         *     ``subshape_ambiguous`` — the SAME best-effort posture as every feature,
         *     booleans being its weakest case (a boolean seam is the documented
         *     ``subshape_ambiguous`` source). Never a wrong-edge modification or a crash;
         *     the structural fix is stage-2 provenance naming (topological-naming.md §10).
         */
        BooleanParamsV1: {
            /**
             * Allow Disjoint
             * @description Accept a >1-solid result as ONE multi-lump body (a Compound of the disjoint lumps) instead of a `boolean_disjoint` error (MB-4). Defaults False (a disjoint union is usually a positioning bug). An empty result is still `boolean_empty`. Additive — absent reads False, no param_version bump.
             * @default false
             */
            allow_disjoint: boolean;
            /**
             * Operation
             * @description Boolean operation: union (fuse), subtract (target minus tool) or intersect (common). All three wired (union MB-1a; subtract/intersect MB-2).
             * @enum {string}
             */
            operation: "union" | "subtract" | "intersect";
            /** @description Base feature of the SURVIVING body; the result takes over its identity slot so downstream refs keep resolving (design §Decisions-3) */
            target: components["schemas"]["FeatureRef"];
            /** @description Base feature of the CONSUMED body; removed from the part once the boolean succeeds (design §Decisions-3) */
            tool: components["schemas"]["FeatureRef"];
        };
        /**
         * BoundingBox
         * @description Axis-aligned bounding box (mm), exact (not mesh-inflated).
         */
        BoundingBox: {
            max: components["schemas"]["Vec3"];
            min: components["schemas"]["Vec3"];
        };
        /**
         * BoxParams
         * @description Axis-aligned box dimensions (mm); the min corner sits at the origin.
         */
        BoxParams: {
            /**
             * X
             * @description Size along X (mm)
             */
            x: number;
            /**
             * Y
             * @description Size along Y (mm)
             */
            y: number;
            /**
             * Z
             * @description Size along Z (mm)
             */
            z: number;
        };
        /**
         * CentreToCentreMeasurement
         * @description The distance between two hole centers, in the view.
         *
         *     ``orientation`` is the drafting choice the user makes by where they place the
         *     dimension: ``horizontal`` / ``vertical`` measure along the view's x / y axis (the
         *     hole-pattern pitch), ``aligned`` the straight distance between the centers.
         */
        CentreToCentreMeasurement: {
            /** @description First circular model edge (its center) */
            a: components["schemas"]["EdgeSignature"];
            /** @description Second circular model edge (its center) */
            b: components["schemas"]["EdgeSignature"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            mode: "centre_to_centre";
            /**
             * Orientation
             * @description 'horizontal' / 'vertical' measure along the view's x / y axis; 'aligned' (default) the straight in-plane distance
             * @default aligned
             * @enum {string}
             */
            orientation: "aligned" | "horizontal" | "vertical";
        };
        /**
         * ChamferFeature
         * @description ``{"type": "chamfer", "version": 1, "params": {...}}`` envelope.
         */
        ChamferFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["ChamferParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "chamfer";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * ChamferParamsV1
         * @description Bevel selected edges of the current body chain with a symmetric distance.
         *
         *     The chamfer sibling of :class:`FilletParamsV1`: it reuses the SAME
         *     :class:`EdgeSelector` predicate (the shared edge-reference plumbing —
         *     design §2.4, NOT topological naming; Phase 2 is ``SubshapeRef``), so a UI
         *     or caller names chamfer edges exactly as it names fillet edges. Like a
         *     fillet it operates on the implicit single body chain (design §7.6), so it
         *     carries no ``FeatureRef``; its dependency on the prior body-affecting
         *     feature is the tree order.
         *
         *     ``distance_mm`` is the symmetric setback measured along each of the edge's
         *     two adjacent faces (a 45° bevel): the flat chamfer face is the hypotenuse.
         */
        ChamferParamsV1: {
            /**
             * Distance Mm
             * @description Symmetric chamfer setback along each adjacent face (mm) — a 45° bevel
             */
            distance_mm: number;
            /**
             * Edges
             * @description Which edges of the current body to bevel (geometric predicate, not topological naming — design §2.4; same selector union as fillet)
             */
            edges: components["schemas"]["AllEdgesSelector"] | components["schemas"]["AxisParallelEdgesSelector"] | components["schemas"]["PickedEdgesSelector"] | components["schemas"]["FeatureEdgesSelector"] | components["schemas"]["BetweenEdgesSelector"];
        };
        /**
         * CircularComponentPattern
         * @description ``count`` copies about ``axis``, over ``angle_deg``.
         *
         *     360 degrees is a full ring: the copies are 360/count apart. A smaller
         *     angle is the angle from the seed to the last copy: they are
         *     angle/(count - 1) apart (Fusion's Full / Angle, SolidWorks' equal spacing).
         */
        CircularComponentPattern: {
            /**
             * Angle Deg
             * @description Total angle (degrees); 360 = a full, equally spaced ring
             * @default 360
             */
            angle_deg: number;
            /**
             * Angle Expr
             * @description `angle_deg` as typed (an expression), if typed
             */
            angle_expr?: string | null;
            /**
             * Axis
             * @description The axis the copies turn about
             */
            axis: components["schemas"]["OriginAxisRef"] | components["schemas"]["EdgeAxisRef"];
            /**
             * Count
             * @description How many in the pattern, the seed included
             */
            count: number;
            /**
             * Count Expr
             * @description `count` as typed (an expression), if typed
             */
            count_expr?: string | null;
            /**
             * Flip
             * @description Turn the other way
             * @default false
             */
            flip: boolean;
            /**
             * Seed Instance Ids
             * @description The instances to repeat (instances of this assembly: parts or rigid sub-assemblies), in order
             */
            seed_instance_ids: string[];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "circular";
        };
        /**
         * CircularPatternParamsV1
         * @description A circular (ring) pattern about a world-space axis.
         *
         *     ``count`` INCLUDES the seed. Instances are placed every ``angle_deg /
         *     count`` degrees about the axis for ``k = 1..count-1``, so the closing
         *     position at ``angle_deg`` is EXCLUSIVE (omitted): ``angle_deg = 360`` with
         *     ``count = 4`` yields a clean 4-up ring at 0/90/180/270° with no overlapping
         *     twin at 360° ≡ 0°. To place N instances INCLUSIVELY across a partial arc of
         *     ``a`` degrees (both ends occupied), set ``angle_deg = a * count / (count -
         *     1)``. See the module design note above for the connected-solid requirement.
         */
        CircularPatternParamsV1: {
            /**
             * Angle Deg
             * @description TOTAL sweep about the axis (degrees). Instances are spaced `angle_deg / count`, so `angle_deg = 360` is a full ring; the closing instance at `angle_deg` is EXCLUSIVE. Must be in (0, 360] when count > 1 (a `pattern_bad_angle` rebuild error otherwise).
             */
            angle_deg: number;
            /** @description Direction of the axis of rotation; only its DIRECTION is used (magnitude ignored; a zero-length vector is a `pattern_bad_axis` rebuild error) */
            axis_direction: components["schemas"]["Vec3"];
            /** @description A point on the world-space axis of rotation (mm) */
            axis_point: components["schemas"]["Vec3"];
            /**
             * Axis Ref
             * @description The picked axis: an origin axis, a model edge or a cylindrical face, resolved on every rebuild so the ring follows the part. When present it REPLACES `axis_point` / `axis_direction` (which then only record what the pick resolved to when it was made); a pick that no longer resolves is a rebuild error, never a fallback to them.
             */
            axis_ref?: (components["schemas"]["AxisOriginRef"] | components["schemas"]["EdgeSubshapeRef"] | components["schemas"]["CylinderFaceAxisRef"]) | null;
            /**
             * Count
             * @description TOTAL instances INCLUDING the seed; an integer >= 1, at most MAX_PATTERN_COUNT (work bound, audit G2 — over the ceiling is a parse-time 422). `count < 1` is a `pattern_bad_count` rebuild error; `count = 1` is a no-op.
             */
            count: number;
            /**
             * Flip
             * @description Turn the other way about the axis (negate its direction). Absent reads false.
             */
            flip?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "circular";
            /**
             * Skip
             * @description Instances to leave out (SolidWorks' Instances to Skip, Fusion's suppressed instances), by index. Not the seed; each at most once (422s). An index past the current count names no instance and is ignored, so lowering the count never breaks the feature. Absent reads none. Ring instances are `i` = 1 .. count - 1.
             */
            skip?: components["schemas"]["PatternInstance"][];
        };
        /**
         * ClashPair
         * @description One interfering instance pair + the volume of their B-rep overlap (§4).
         *
         *     ``instance_a`` / ``instance_b`` are the two clashing instances — reported as
         *     an UNORDERED pair exactly once (``instance_a`` precedes ``instance_b`` in the
         *     request's instance order, so the same physical clash is never double-listed).
         *     ``overlap_volume_mm3`` is the exact volume of the solved-world intersection
         *     solid (``BRepAlgoAPI_Common``), always positive and above the kernel-tolerance
         *     floor (a merely-touching, coincident-face pair reports NO clash, §4).
         *
         *     ``unresolved`` distinguishes a MEASURED clash from one the kernel boolean
         *     could not resolve. The exact intersection can *fail* on two deeply
         *     interpenetrating solids (an OCCT robustness limit that shares an exception
         *     surface with a harmless grazing degeneracy); reporting such a pair as "clear"
         *     would be a dangerous false negative for a collision check, so when the boolean
         *     fails but the two solved-world bounding boxes overlap, the pair is surfaced as
         *     ``unresolved: true`` for the user to inspect. For an unresolved pair
         *     ``overlap_volume_mm3`` is a COARSE magnitude hint (the overlapping-AABB volume,
         *     which bounds the true overlap from above), NOT an exact clash volume. A normal
         *     measured clash carries ``unresolved: false`` (the default) and an exact volume.
         */
        ClashPair: {
            /**
             * Instance A
             * Format: uuid
             * @description First clashing instance (request order)
             */
            instance_a: string;
            /**
             * Instance B
             * Format: uuid
             * @description Second clashing instance (later in request order)
             */
            instance_b: string;
            /**
             * Overlap Volume Mm3
             * @description Overlap magnitude (mm³): the EXACT intersection-solid volume for a measured clash (above the kernel-tolerance floor), or — when `unresolved` — the coarse overlapping-AABB volume as a hint
             */
            overlap_volume_mm3: number;
            /**
             * Unresolved
             * @description True when the exact B-rep boolean FAILED but the two solved-world bounding boxes overlap, so a real interference is possible but could not be measured — surfaced for inspection, never reported as clear. False (default) for a normally-measured clash.
             * @default false
             */
            unresolved: boolean;
        };
        /**
         * CoincidentConstraint
         * @description Two named points share a location.
         *
         *     With ``b_sharp`` set, ``b`` is an end of a line a fillet or chamfer trimmed
         *     and ``a`` sits at the **virtual sharp** instead: where ``b.entity`` and
         *     ``b_sharp`` meet. It keeps a center rectangle's diagonals on its corners
         *     after they are rounded, as SolidWorks does.
         */
        CoincidentConstraint: {
            a: components["schemas"]["EntityPointRef"];
            b: components["schemas"]["EntityPointRef"];
            /**
             * B Sharp
             * @description Join `a` to the virtual sharp of the line `b.entity` and this line (where the two meet), not to `b` itself. Absent = to `b`.
             */
            b_sharp?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "coincident";
        };
        /**
         * CoincidentMate
         * @description Two planar faces made coplanar + flush (design §2.1/§2.3).
         *
         *     ``flush`` chooses the normal sense: ``True`` = normals anti-parallel (the
         *     mating faces touch, the common bolted-flush case); ``False`` = normals
         *     parallel (faces back-to-back). The residual is a coplanar gap of zero plus
         *     the (anti)parallel normal constraint (§2.3).
         */
        CoincidentMate: {
            /** @description First planar face */
            a: components["schemas"]["MateFaceRef"];
            /** @description Second planar face */
            b: components["schemas"]["MateFaceRef"];
            /**
             * Flush
             * @description True = normals anti-parallel (mating faces touch); False = normals parallel (back-to-back)
             * @default true
             */
            flush: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "coincident";
        };
        /**
         * CollinearConstraint
         * @description Two lines lie on ONE infinite line.
         *
         *     How a stepped profile's faces are kept flush (docs/AUDIT-PRODUCT.md T-5):
         *     two edges that must read as one straight face, with a feature between them.
         *     Relates two WHOLE line entities by id like :class:`ParallelConstraint`, and
         *     is strictly stronger than one — parallel fixes only the direction, leaving
         *     the offset free, which is precisely the gap that lets a step reappear on the
         *     next edit.
         *
         *     Removes two degrees of freedom (the direction and the offset), which is why
         *     it takes two planegcs constraints: ``b``'s two endpoints are each put on
         *     ``a``'s infinite line. That is deliberately asymmetric in the WIRING and
         *     symmetric in MEANING — two lines on one infinite line is the same relation
         *     read either way — so ``a``/``b`` order is immaterial to the solution.
         *
         *     Both entities must be lines. A zero-length ``b`` is degenerate: its two
         *     endpoints are one point, so a single constraint is doing the work of two and
         *     the pair is underconstrained rather than collinear. The solver's own
         *     diagnosis reports that as the remaining degree of freedom it is.
         */
        CollinearConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "collinear";
        };
        /**
         * ComponentHold
         * @description Where a component is held: a flat face of another component.
         */
        ComponentHold: {
            /** @description The face, in its part's frame, and the occurrence that has it (a component of this assembly, or a part inside a sub-assembly) */
            face: components["schemas"]["MateFaceRef"];
            /**
             * Gap Mm
             * @description From the face to the held component's origin, along the face's outward normal (mm). It never changes; the place along the normal does.
             * @default 0
             */
            gap_mm: number;
            /**
             * Host Part Id
             * Format: uuid
             * @description The part the occurrence placed when the face was picked: another part there is an error, never a face by guess
             */
            host_part_id: string;
            /** @description The held component's last good place, in the host part's frame */
            place: components["schemas"]["Placement"];
        };
        /**
         * ComponentMirror
         * @description Reflect ``seed_instance_ids`` about ``plane`` (see the module docstring).
         *
         *     A seed listed in ``opposite_hand_instance_ids`` gets an opposite-hand
         *     version; every other seed gets a mirrored copy of itself.
         */
        ComponentMirror: {
            /**
             * Opposite Hand Instance Ids
             * @description The seeds (parts only) that get an opposite-hand version rather than a mirrored copy of themselves
             */
            opposite_hand_instance_ids?: string[];
            /**
             * Plane
             * @description The mirror plane
             */
            plane: components["schemas"]["MirrorOriginPlaneRef"] | components["schemas"]["MirrorFaceRef"];
            /**
             * Seed Instance Ids
             * @description The instances to mirror (instances of this assembly: parts or rigid sub-assemblies), in order
             */
            seed_instance_ids: string[];
        };
        /**
         * ComposeDrawingRequest
         * @description Compose a drawing into a placed sheet + serialized artifact (design §4.2).
         *
         *     Extends :class:`EvaluateDrawingViewsRequest` (the evaluate INPUTS — ``part_id``
         *     / ``tree_version`` / ``features`` / ``views`` / ``scale`` / ``dimensions`` are
         *     inherited VERBATIM, so composition reuses ``evaluate_drawing_views`` as its
         *     sole geometry source, no re-projection) with the ``layout`` (sheet + placed
         *     views) and the requested ``format``. The geometry service evaluates the part
         *     ONCE, places the sheet (``place_sheet``), and serializes to the requested
         *     artifact — deterministic (RESEARCH §9): same request ⇒ byte-identical artifact.
         *
         *     **Assembly source (design §7, Drawings #4).** A view referencing an ASSEMBLY
         *     (not a single part) carries the resolved assembly graph in ``assembly`` — the
         *     reused :class:`~loft_wire.assemblies.EvaluateAssemblyRequest` (instances +
         *     mates + version) documents resolves for the referenced assembly document. When
         *     ``assembly`` is set the geometry service projects the SOLVED assembly compound
         *     INSTEAD of a single part body and places it exactly as a part view; the inherited
         *     part fields (``part_id`` / ``tree_version`` / ``features``) then carry the
         *     assembly's echoed id/version + an empty feature list and are not evaluated.
         *     ``None`` (the default) is a PART compose.
         */
        ComposeDrawingRequest: {
            /**
             * Allow Incomplete
             * @description Export even though a dimension or view on the sheet cannot be drawn: it is left off. False (default) refuses with `drawing_incomplete`, so nothing goes missing from a print unannounced.
             * @default false
             */
            allow_incomplete: boolean;
            /**
             * Annotations
             * @description Sheet annotations (v1: free-text notes) placed at their authored sheet positions; empty by default, bounded by MAX_DRAWING_ANNOTATIONS (work bound, audit G2). Composed onto the sheet + serialized in all three formats. Part of the content-addressed artifact cache key (DE-4), so a note edit misses the cache and recomposes.
             */
            annotations?: components["schemas"]["NoteAnnotationParams"][];
            /** @description The resolved assembly graph for an ASSEMBLY-referencing view (design §7): geometry projects the solved assembly compound instead of a single part body, folding the per-view HLR edges into the sheet exactly as a part view. NULL (default) = a part compose (byte-identical to the pre-assembly contract); the inherited part fields are then ignored. */
            assembly?: components["schemas"]["EvaluateAssemblyRequest"] | null;
            /**
             * Dimensions
             * @description Dimensions to measure against the evaluated body, each tagged with its view (design §3/§5), bounded by MAX_DRAWING_DIMENSIONS (work bound, audit G2). Empty (the default) → no measurement and the response is projected edges only, byte-for-byte the slice-#3 behavior (fully backward-compatible).
             */
            dimensions?: components["schemas"]["DrawingDimensionInput"][];
            /**
             * Features
             * @description The part's ordered feature prefix (feature-tree §4 contract), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Format
             * @description Artifact format to serialize (svg | pdf | dxf)
             * @default svg
             * @enum {string}
             */
            format: "svg" | "pdf" | "dxf";
            /** @description Sheet layout (size + title block + views) */
            layout: components["schemas"]["SheetLayout"];
            /** @description The drawn part's cut list as a yard order, for a sheet with a `materials` view (the gateway prices it from the caller's book). Null for every other sheet. */
            materials?: components["schemas"]["YardOrder"] | null;
            /**
             * Members
             * @description The part's plugin members (HOUSE-DRAWINGS): a plan finds its floor, openings and framing by role. Empty: a plan is cut 48 in above the part's lowest point and draws no strings.
             */
            members?: components["schemas"]["DrawingMember"][];
            /**
             * Part Id
             * Format: uuid
             * @description The referenced part's identity (echoed)
             */
            part_id: string;
            /** @description What the drawn part's bodies are made of; geometry returns the material's name and the measured mass. Null = not asked for. */
            part_materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * @description Drawing scale of every view that has none in `view_scales`
             * @default {
             *       "denominator": 1,
             *       "numerator": 1
             *     }
             */
            scale: components["schemas"]["ViewScale"];
            /**
             * Section Params
             * @description Per-view section parameters, keyed by the INDEX into `views` of each `section` view (drawings-section.md §1). The `section` view at `views[i]` takes its cutting plane + flip from `section_params[i]`; a `section` view with no matching entry resolves to a typed `section_params_missing` (never a crash). Keyed PER-VIEW (not a single request-level value) so params bind to a SPECIFIC view and more than one section view is representable. Empty (the default) → no section view: a non-section request carries an empty map and behaves byte-for-byte as the pre-section state.
             */
            section_params?: {
                [key: string]: components["schemas"]["SectionViewParams"];
            };
            /**
             * Tree Version
             * @description Echoed back; cache/correlation key
             */
            tree_version: number;
            /**
             * View Ids
             * @description The stored ids of `views`, in the same order; each result echoes its own as `view_id`. Empty: the projection alone names a view.
             */
            view_ids?: string[];
            /**
             * View Scales
             * @description The scale of each view that has its own, keyed by its index in `views`; every other view is drawn at `scale`.
             */
            view_scales?: {
                [key: string]: components["schemas"]["ViewScale"];
            };
            /**
             * Views
             * @description The views to project, in request order; bounded by MAX_DRAWING_VIEWS (work bound, audit G2 — HLR runs per view).
             */
            views: ("front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials")[];
        };
        /**
         * ComposedArrow
         * @description A filled arrowhead triangle — tip + two barb wings, in order (SVG space).
         */
        ComposedArrow: {
            /**
             * Points
             * @description The three triangle vertices
             */
            points: components["schemas"]["ComposedPoint"][];
        };
        /**
         * ComposedBendTable
         * @description A flat-pattern sheet's placed bend-table annotation block (sheet-metal.md §6/§7).
         *
         *     The shop's fold instructions for the placed flat blank, laid out as a quiet-corner
         *     block: the rectangle it occupies (``x``/``y``/``width``/``height`` in FINAL sheet-
         *     SVG space — y-down, top-left origin, the same space every other placed primitive
         *     uses) plus the per-bend ``rows`` (the :class:`BendTableRow` data the flat-pattern
         *     :class:`DrawingViewResult` already carries, passed through unchanged). The block is
         *     placed clear of the flat blank's drawn extent so it never overlaps the geometry.
         *
         *     Correlation to the placed fold strokes is POSITIONAL (sheet-metal.md §6), never an
         *     id linkage: the i-th ``rows`` entry pairs with the i-th ``edge_role="bend"``
         *     :class:`ComposedEdge` of the flat-pattern view, both in the unfold's deterministic
         *     fold-position order. A consumer zips the ``"bend"`` edges with ``rows`` in order.
         */
        ComposedBendTable: {
            /**
             * Height
             * @description Block height (mm)
             */
            height: number;
            /**
             * Rows
             * @description Per-bend fold rows, in fold-position order (positionally paired with the flat-pattern view's `edge_role='bend'` edges, §6)
             */
            rows: components["schemas"]["BendTableRow"][];
            /**
             * Width
             * @description Block width (mm)
             */
            width: number;
            /**
             * X
             * @description Block left edge (mm, SVG space)
             */
            x: number;
            /**
             * Y
             * @description Block top edge (mm, SVG space, y-down)
             */
            y: number;
        };
        /**
         * ComposedBlockCell
         * @description One cell's box, so the sheet on screen can be edited where it is clicked.
         */
        ComposedBlockCell: {
            /**
             * Derived
             * @description True when the value was read from the part or the sheet, not typed by the user
             * @default false
             */
            derived: boolean;
            /** Height */
            height: number;
            /**
             * Key
             * @description What the cell shows: a TitleBlock field ('part_number'), 'general_tolerance', 'scale', 'size', 'sheet', 'projection', or 'revision:<row>:<field>'
             */
            key: string;
            /**
             * Value
             * @description The whole value, before wrapping
             */
            value: string;
            /** Width */
            width: number;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedBlockCircle
         * @description A circle of the projection symbol, sheet mm.
         */
        ComposedBlockCircle: {
            /** Cx */
            cx: number;
            /** Cy */
            cy: number;
            /** R */
            r: number;
        };
        /**
         * ComposedBlockLine
         * @description A rule of a block, sheet mm.
         */
        ComposedBlockLine: {
            /**
             * Role
             * @description Outer frame, or inner rule
             * @enum {string}
             */
            role: "frame" | "rule";
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * ComposedBlockText
         * @description One line of a block's text: left end of its baseline, sheet mm.
         */
        ComposedBlockText: {
            /**
             * Role
             * @enum {string}
             */
            role: "caption" | "value";
            /** Size Mm */
            size_mm: number;
            /** Text */
            text: string;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedCentreLine
         * @description One drawn segment of a center mark (final sheet-SVG space, mm).
         */
        ComposedCentreLine: {
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * ComposedCentreMark
         * @description A placed center mark on a circle seen end-on (ISO 128-20 / ASME Y14.2).
         *
         *     A thin chain-style cross: a short dash crossing at the center, a gap, then a long
         *     dash carried 3 mm past the circle on each of the four arms — or one continuous
         *     thin line per axis on a circle too small for the gap to read (ISO 128-24 permits
         *     it). The segments are explicit geometry, not a dash pattern, so SVG, PDF and DXF
         *     draw the same marks.
         *
         *     One mark per distinct center: the rims of a through hole and a counterbore's two
         *     circles share one, sized to the largest. ``edge_index`` points into the view's
         *     ``edges`` (and the canonically-aligned evaluate edges) at the circle the mark
         *     stands for — a visible, dimensionable one where there is one — which is how the
         *     sheet turns a pick on the mark into the circle's signature.
         */
        ComposedCentreMark: {
            /**
             * Cx
             * @description Center x (sheet-SVG mm)
             */
            cx: number;
            /**
             * Cy
             * @description Center y (sheet-SVG mm, y-down)
             */
            cy: number;
            /**
             * Edge Index
             * @description Index into the view's `edges` of the circle it marks
             */
            edge_index: number;
            /**
             * Lines
             * @description The mark's drawn segments, horizontal arm first
             */
            lines: components["schemas"]["ComposedCentreLine"][];
            /**
             * R
             * @description Radius of the largest circle on this center (mm)
             */
            r: number;
        };
        /**
         * ComposedCircleEdge
         * @description A placed projected circle — exact (a Ø/radius dimension reads its radius).
         */
        ComposedCircleEdge: {
            /** Cx */
            cx: number;
            /** Cy */
            cy: number;
            /**
             * Edge Role
             * @description Outline role carried through composition (sheet-metal.md §6): 'body' (default, every HLR edge) or 'bend' (a flat-pattern fold line, styled as a distinct dashed-blue stroke). Orthogonal to `visible`.
             * @default body
             * @enum {string}
             */
            edge_role: "body" | "bend";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "circle";
            /** R */
            r: number;
            /**
             * Visible
             * @description True = solid; False = hidden (dashed)
             */
            visible: boolean;
        };
        /**
         * ComposedDimLine
         * @description One straight rule of a placed dimension (extension or dimension line).
         */
        ComposedDimLine: {
            /**
             * Role
             * @description `extension` = thin witness line; `dimension` = arrowed measure; `box` = the frame round a basic size, drawn over the paper behind its text
             * @enum {string}
             */
            role: "extension" | "dimension" | "box";
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * ComposedDimText
         * @description A placed dimension's stamped value — position, upright angle, label string.
         */
        ComposedDimText: {
            /**
             * Angle
             * @description Upright text angle (degrees)
             */
            angle: number;
            /**
             * Raised Places
             * @description The decimals the size is printed with, when its tolerance needs more than the dimension's chosen precision (40.05 ±0.05 at 1 place)
             */
            raised_places?: number | null;
            /**
             * Runs
             * @description The label's pieces when it is not one line of text (stacked deviations or limits): draw these instead of `value`, which stays the plain reading ('40 +0.1/-0.05')
             */
            runs?: components["schemas"]["ComposedTextRun"][];
            /**
             * Value
             * @description Stamped label ('Ø10.000' / '~40.000' / '90.0°')
             */
            value: string;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedDimensionError
         * @description A placed dimension the model could not measure — an honest marker (§3.3).
         *
         *     The marker glyph alone was a defect (audit N1): a 2.6 mm dashed circle holding a
         *     bare ``!`` tells a machinist nothing, and the exported PDF/DXF carried the same
         *     mark. So the placed error also carries ``message`` — a SHORT, upper-case sheet
         *     caption in plain words ("LINEAR DIM: REFERENCE LOST - RE-PICK THE EDGE") — and
         *     ``text``, where the serializers stamp it beside the marker. This is the
         *     dimension-level twin of the typed per-view reason :class:`ComposedView` stamps
         *     under a failed view (FINDINGS #15): the machine-readable ``code`` plus the human
         *     sentence, on the print itself.
         */
        ComposedDimensionError: {
            /** @description Marker position (SVG space) */
            at: components["schemas"]["ComposedPoint"];
            /**
             * Code
             * @description Typed measurement-failure code (never a value)
             */
            code: string;
            /**
             * Dimension Id
             * @description Correlation id (echoes the request), or null
             */
            dimension_id?: string | null;
            /**
             * Dimension Type
             * @description linear/diameter/radius/angular
             * @enum {string}
             */
            dimension_type: "linear" | "diameter" | "radius" | "angular" | "hole_callout";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "error";
            /**
             * Message
             * @description Short plain-language sheet caption for the failure ('LINEAR DIM: REFERENCE LOST - RE-PICK THE EDGE'), stamped beside the marker so the print says WHY in words (audit N1). Empty = no caption (marker only).
             * @default
             */
            message: string;
            /** @description Where the `message` caption is stamped (SVG space, baseline-left); null when there is no caption */
            text?: components["schemas"]["ComposedPoint"] | null;
        };
        /**
         * ComposedHatch
         * @description A section view's placed crosshatch (drawings-section.md §5) — the parallel
         *     fill strokes of every cross-section face.
         *
         *     Generated by :func:`geometry.drawings.compose.place_sheet`'s section branch: a set
         *     of parallel lines at the ANSI 45° angle and a fixed sheet-mm spacing, analytically
         *     clipped (even-odd scanline) to each face's outer loop minus its interior loops — so
         *     the hole is left blank. Every coordinate is in FINAL sheet-SVG space (mm, y-DOWN,
         *     top-left origin — the same space every other placed primitive uses), so a
         *     serializer draws each ``lines`` segment verbatim. Deterministic (§6): the loops,
         *     angle, spacing, and clip origin are pure functions of the projected geometry, so
         *     the same section ⇒ byte-identical strokes. Export-only in v1 (§5): the DOM sheet
         *     shows the section's edges + cut-face outline but no on-screen crosshatch.
         */
        ComposedHatch: {
            /**
             * Lines
             * @description Clipped 45° crosshatch strokes (sheet-SVG space), scanline order
             */
            lines: components["schemas"]["ComposedHatchLine"][];
        };
        /**
         * ComposedHatchLine
         * @description One crosshatch stroke of a placed section face (final sheet-SVG space).
         */
        ComposedHatchLine: {
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * ComposedLayoutIssue
         * @description Two placed views that collide or nearly do, or one view whose ink leaves the
         *     drafting border (audit N2, LAYOUTISSUE-OFFSHEET-1).
         *
         *     Auto-layout used to pack the standard quartet to near-tangency and then export
         *     the collision that the next design change produced — an overlapping print,
         *     silently, in SVG/PDF/DXF alike. Composition now MEASURES every pair of placed
         *     views and reports what it found here, in millimeters, and the serializers stamp
         *     the issues as a banner on the sheet so a colliding print is never silent.
         *
         *     ``views`` names the two projections; ``overlap_x_mm``/``overlap_y_mm`` are the
         *     signed gaps between their ink boxes on each axis — POSITIVE where the boxes
         *     overlap on that axis, NEGATIVE (a clearance) where they do not. Boxes overlap
         *     only when BOTH are positive; ``clearance_mm`` is then 0.0 and otherwise the true
         *     (smallest-axis) white gap between them.
         *
         *     For ``off_sheet``, ``views`` names the one offending view, and the x/y fields
         *     keep the same positive-is-bad sign: how far its ink crosses the worse of the
         *     left/right borders and the worse of the top/bottom borders (negative = that
         *     much clearance). ``clearance_mm`` is 0.0. The distance past the paper edge, when
         *     the ink leaves the paper too, is in ``message``.
         */
        ComposedLayoutIssue: {
            /** @description Where the serializers stamp this line of the sheet banner (SVG space, baseline-left) — placement stays the composer's job (design §4.2) */
            at: components["schemas"]["ComposedPoint"];
            /**
             * Clearance Mm
             * @description White gap between the two boxes (mm); 0.0 when they overlap, and 0.0 for off_sheet
             */
            clearance_mm: number;
            /**
             * Code
             * @description views_overlap | views_crowded | off_sheet
             * @enum {string}
             */
            code: "views_overlap" | "views_crowded" | "off_sheet";
            /**
             * Message
             * @description Plain-language sheet caption ('TOP / ISOMETRIC VIEWS OVERLAP BY 6.33 x 60.00 MM - REPOSITION BEFORE RELEASE')
             */
            message: string;
            /**
             * Overlap X Mm
             * @description Signed X-axis overlap (mm): positive = the boxes overlap in X (off_sheet: the ink crosses a left/right border by this much), negative = that much X clearance
             */
            overlap_x_mm: number;
            /**
             * Overlap Y Mm
             * @description Signed Y-axis overlap (mm): positive = overlap (off_sheet: the ink crosses a top/bottom border by this much), negative = clearance
             */
            overlap_y_mm: number;
            /**
             * Severity
             * @description error | warning
             * @enum {string}
             */
            severity: "error" | "warning";
            /**
             * Views
             * @description The two colliding/crowded projections in canonical order, or the one view (or the view of the one dimension or section mark) that is off the border or on the title block; empty for a note
             */
            views: ("front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials")[];
        };
        /**
         * ComposedLineEdge
         * @description A placed straight projected edge (sheet-mm SVG space).
         */
        ComposedLineEdge: {
            /**
             * Edge Role
             * @description Outline role carried through composition (sheet-metal.md §6): 'body' (default, every HLR edge) or 'bend' (a flat-pattern fold line, styled as a distinct dashed-blue stroke). Orthogonal to `visible`.
             * @default body
             * @enum {string}
             */
            edge_role: "body" | "bend";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "line";
            /**
             * Visible
             * @description True = solid; False = hidden (dashed)
             */
            visible: boolean;
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * ComposedMaterialsTable
         * @description The placed materials list (Chief's Materials List on a sheet).
         *
         *     A bordered table in sheet-mm SVG space: the column x positions and
         *     alignments, a header row, then the rows. A table taller than the drawing
         *     area flows into further columns of the same width, each with its header.
         */
        ComposedMaterialsTable: {
            /**
             * Align
             * @description Text alignment
             */
            align: ("left" | "right")[];
            /**
             * Blocks
             * @description The table's blocks, left to right
             */
            blocks: components["schemas"]["ComposedTableBlock"][];
            /**
             * Column Dx
             * @description Each column's left edge from its block's left edge (mm)
             */
            column_dx: number[];
            /**
             * Column W
             * @description Each column's width (mm)
             */
            column_w: number[];
            /**
             * Columns
             * @description Column headings
             */
            columns: string[];
            /** Height */
            height: number;
            /** Row Height */
            row_height: number;
            /** Text Mm */
            text_mm: number;
            /** Width */
            width: number;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedMeasuredDimension
         * @description A placed, measured dimension: rules + arrowheads + the stamped value.
         */
        ComposedMeasuredDimension: {
            /**
             * Arrows
             * @description Filled arrowhead triangles
             */
            arrows: components["schemas"]["ComposedArrow"][];
            /**
             * Dimension Id
             * @description Correlation id (echoes the request), or null
             */
            dimension_id?: string | null;
            /**
             * Dimension Type
             * @description linear/diameter/radius/angular
             * @enum {string}
             */
            dimension_type: "linear" | "diameter" | "radius" | "angular" | "hole_callout";
            /**
             * Foreshortened
             * @description True: model-true value, foreshortened drawn length (§3.2)
             * @default false
             */
            foreshortened: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "measured";
            /**
             * Lines
             * @description Extension + dimension lines
             */
            lines: components["schemas"]["ComposedDimLine"][];
            /** @description The point `DimensionPlacement.offset_mm` is measured from; null for a dimension without a dimension line to move */
            offset_anchor?: components["schemas"]["ComposedPoint"] | null;
            /** @description The stamped value */
            text: components["schemas"]["ComposedDimText"];
            /** @description The point `DimensionPlacement.text_offset` is measured from; null for a linear dimension whose text sits on its line */
            text_anchor?: components["schemas"]["ComposedPoint"] | null;
        };
        /**
         * ComposedNote
         * @description A placed free-text note annotation (design §2.2 v1 — text at a sheet point).
         *
         *     The composed twin of :class:`NoteAnnotationParams`: the note ``text`` and its
         *     anchor ``x``/``y`` in FINAL sheet-SVG space (mm, y-DOWN, top-left origin — the
         *     same space every other placed primitive on :class:`ComposedSheet` uses), so a
         *     serializer stamps it verbatim (no re-reasoning about axes). The three serializers
         *     render it as left-anchored graphite-ink text, consistent with the title-block
         *     stamped values. Additive to the sheet: an empty ``notes`` list emits nothing, so a
         *     sheet with no notes composes byte-identically to its pre-notes golden. A note whose
         *     anchor falls outside the sheet is placed verbatim (clipped by the viewer), the same
         *     honest posture as a title-block text run — never a crash.
         */
        ComposedNote: {
            /**
             * Text
             * @description The note body, rendered verbatim
             */
            text: string;
            /**
             * X
             * @description Note anchor X (mm, SVG space)
             */
            x: number;
            /**
             * Y
             * @description Note anchor Y (mm, SVG space, y-down)
             */
            y: number;
        };
        /**
         * ComposedPoint
         * @description A 2D point in FINAL sheet-SVG space (mm, y-DOWN, top-left origin).
         */
        ComposedPoint: {
            /**
             * X Mm
             * @description X on the sheet (mm, SVG space)
             */
            x_mm: number;
            /**
             * Y Mm
             * @description Y on the sheet (mm, SVG space, y-down)
             */
            y_mm: number;
        };
        /**
         * ComposedPolylineEdge
         * @description A placed sampled edge (arc / free-form) as a polyline (sheet-mm SVG space).
         */
        ComposedPolylineEdge: {
            /**
             * Edge Role
             * @description Outline role carried through composition (sheet-metal.md §6): 'body' (default, every HLR edge) or 'bend' (a flat-pattern fold line, styled as a distinct dashed-blue stroke). Orthogonal to `visible`.
             * @default body
             * @enum {string}
             */
            edge_role: "body" | "bend";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "polyline";
            /**
             * Points
             * @description Ordered vertices (SVG space)
             */
            points: components["schemas"]["ComposedPoint"][];
            /**
             * Visible
             * @description True = solid; False = hidden (dashed)
             */
            visible: boolean;
        };
        /**
         * ComposedSectionLine
         * @description A cutting line placed on its parent view (ISO 128-40 / ASME Y14.3).
         *
         *     ``chain`` is the thin chain line along the cut (long dash, short dash);
         *     ``thick`` the two thick end strokes; ``arrows`` the two filled arrowheads at
         *     the ends, pointing in the direction of sight, each on a thin shaft in
         *     ``shafts``; ``letters`` where the section letter is stamped beside each arrow.
         *     Everything is in final sheet-SVG space (mm, y down).
         */
        ComposedSectionLine: {
            /**
             * Arrows
             * @description Filled arrowhead triangles (three points each)
             */
            arrows: components["schemas"]["SectionSheetPoint"][][];
            /**
             * Chain
             * @description Thin chain-line dashes
             */
            chain: components["schemas"]["SectionStroke"][];
            /** Label */
            label: string;
            /**
             * Letters
             * @description Where the section letter is stamped (text center)
             */
            letters: components["schemas"]["SectionSheetPoint"][];
            /**
             * Shafts
             * @description Thin arrow shafts
             */
            shafts: components["schemas"]["SectionStroke"][];
            /**
             * Thick
             * @description Thick strokes at the ends
             */
            thick: components["schemas"]["SectionStroke"][];
        };
        /**
         * ComposedSheet
         * @description A fully placed drawing sheet — the model the three serializers render (§4.2).
         *
         *     Every coordinate is sheet-mm in final SVG space (y-down, top-left origin). The
         *     product of ``geometry.drawings.compose.place_sheet`` — a pure function of the
         *     evaluated geometry + the :class:`SheetLayout` (deterministic, RESEARCH §9). The
         *     paper + border rectangles are pure functions of ``width_mm``/``height_mm``/
         *     ``margin_mm`` (the serializer derives them), keeping this model lean.
         */
        ComposedSheet: {
            /** @description A flat-pattern sheet's placed bend-table block (rows + anchor rect, sheet-metal.md §7); null for every standard (HLR) sheet — additive, so a standard sheet composes byte-identically. */
            bend_table?: components["schemas"]["ComposedBendTable"] | null;
            /**
             * Blocks
             * @description Placed full title block and revision table. When a `title_block` block is here it is drawn instead of the short `title_block`.
             */
            blocks?: components["schemas"]["ComposedSheetBlock"][];
            /**
             * Height Mm
             * @description Sheet height (mm) — the SVG viewBox height
             */
            height_mm: number;
            /**
             * Layout Issues
             * @description Measured layout diagnostics (audit N2): overlapping or sub-clearance view pairs, then any single view whose ink leaves the drafting border (off_sheet), each with millimeter numbers and a plain-language message. EMPTY for a clean sheet — additive, so a clean sheet composes byte-identically. Non-empty ⇒ the serializers stamp a banner on the print.
             */
            layout_issues?: components["schemas"]["ComposedLayoutIssue"][];
            /**
             * Margin Mm
             * @description Border inset from the sheet edge (mm)
             */
            margin_mm: number;
            /** @description The placed materials list (HOUSE-DRAWINGS); null on a sheet with no `materials` view. */
            materials_table?: components["schemas"]["ComposedMaterialsTable"] | null;
            /**
             * Notes
             * @description Placed free-text note annotations (design §2.2), each stamped at its sheet anchor; empty for a sheet with no notes — additive, so a note-free sheet composes byte-identically to its pre-notes golden.
             */
            notes?: components["schemas"]["ComposedNote"][];
            /**
             * Scale Label
             * @description The sheet scale label ('1:1')
             */
            scale_label: string;
            /** @description The placed THREAD SCHEDULE block (BACKLOG #50) — one row per distinct tapped-hole designation in the part, with its quantity and tap drill. Null for a part with no tapped hole — additive, so an untapped sheet composes byte-identically to its pre-thread golden. */
            thread_schedule?: components["schemas"]["ComposedThreadSchedule"] | null;
            /**
             * Title
             * @description Drawing name (metadata / accessible label)
             */
            title: string;
            /** @description The placed title block */
            title_block: components["schemas"]["ComposedTitleBlock"];
            /**
             * Views
             * @description Placed views in canonical (front/top/right/iso) order
             */
            views?: components["schemas"]["ComposedView"][];
            /**
             * Width Mm
             * @description Sheet width (mm) — the SVG viewBox width
             */
            width_mm: number;
        };
        /**
         * ComposedSheetBlock
         * @description A placed title block or revision table: every renderer draws these lines,
         *     circles and texts as they are, so the screen, SVG, PDF and DXF cannot differ.
         */
        ComposedSheetBlock: {
            /** Cells */
            cells: components["schemas"]["ComposedBlockCell"][];
            /** Circles */
            circles?: components["schemas"]["ComposedBlockCircle"][];
            /** Height */
            height: number;
            /**
             * Kind
             * @enum {string}
             */
            kind: "title_block" | "revision_table";
            /** Lines */
            lines: components["schemas"]["ComposedBlockLine"][];
            /** Texts */
            texts: components["schemas"]["ComposedBlockText"][];
            /** Width */
            width: number;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedTableBlock
         * @description One column-flow block of the materials table: its frame and rows.
         */
        ComposedTableBlock: {
            /**
             * Header Y
             * @description Header text baseline (mm)
             */
            header_y: number;
            /** Height */
            height: number;
            /** Rows */
            rows: components["schemas"]["ComposedTableRow"][];
            /** Width */
            width: number;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedTableRow
         * @description One placed row of the materials table.
         */
        ComposedTableRow: {
            /**
             * Cells
             * @description One string per column (a group: one)
             */
            cells: string[];
            /**
             * Kind
             * @enum {string}
             */
            kind: "group" | "line" | "total";
            /**
             * Y
             * @description Text baseline (mm, SVG space)
             */
            y: number;
        };
        /**
         * ComposedTextRun
         * @description One piece of a dimension's text, centered on (dx, dy) from the text's center
         *     before the text is turned by its angle (dx along it, dy down).
         */
        ComposedTextRun: {
            /** Dx */
            dx: number;
            /** Dy */
            dy: number;
            /**
             * Size Mm
             * @description Text height (mm)
             */
            size_mm: number;
            /** Text */
            text: string;
        };
        /**
         * ComposedThreadSchedule
         * @description The placed thread-schedule block — anchor rect + rows (BACKLOG #50).
         *
         *     The bottom-left twin of the flat-pattern bend table (top-left) and the title
         *     block (bottom-right): a bordered box of derived rows, in sheet-mm SVG space,
         *     rendered identically by all three serializers.
         */
        ComposedThreadSchedule: {
            /**
             * Height
             * @description Block height (mm)
             */
            height: number;
            /**
             * Rows
             * @description One row per distinct designation, in the part's TREE order of first appearance (never request-array order — RESEARCH §9)
             */
            rows: components["schemas"]["ThreadCalloutRow"][];
            /**
             * Width
             * @description Block width (mm)
             */
            width: number;
            /**
             * X
             * @description Block left edge (mm, SVG space)
             */
            x: number;
            /**
             * Y
             * @description Block top edge (mm, SVG space, y-down)
             */
            y: number;
        };
        /**
         * ComposedTitleBlock
         * @description The placed bottom-right title block (drawing-export.md §4.2).
         *
         *     Geometry (box + the two internal rules) plus the stamped values: the always-on
         *     drawing ``title`` (truncated to fit), ``scale`` label and ``size`` display, plus
         *     the OPTIONAL free-text :class:`TitleBlock` fields ``author`` / ``date`` / ``notes``
         *     (each truncated to fit its cell, ``None`` when unset). The fixed captions ("TITLE" /
         *     "SCALE" / "SIZE" / the ``kind`` caption ("LOFT · PART DRAWING" or "LOFT · ASSEMBLY
         *     DRAWING", :data:`DRAWING_KIND_CAPTION`) and, for the optional fields, "DRAWN" /
         *     "DATE" / "NOTES") are the serializer's rendering constants (matching the on-screen
         *     title block). A ``None`` optional field is stamped by NO serializer — caption and
         *     value both omitted — so a title block with no free-text composes byte-identically to
         *     its pre-free-text golden (the additive posture the notes/bend-table fields carry).
         */
        ComposedTitleBlock: {
            /**
             * Author
             * @description Author/drafter, truncated to fit; None (stamps nothing) when the authored field is unset or blank
             */
            author?: string | null;
            /**
             * Date
             * @description Free-text date, truncated to fit; None (stamps nothing) when the authored field is unset or blank
             */
            date?: string | null;
            /** Height */
            height: number;
            /**
             * Kind
             * @description What the sheet drafts; the title block's kind caption reads 'LOFT · PART DRAWING' or 'LOFT · ASSEMBLY DRAWING'
             * @default part
             * @enum {string}
             */
            kind: "part" | "assembly";
            /**
             * Mid Y
             * @description Y of the horizontal rule in the right cell
             */
            mid_y: number;
            /**
             * Notes
             * @description Free-text notes, truncated to fit; None (stamps nothing) when the authored field is unset or blank
             */
            notes?: string | null;
            /**
             * Scale
             * @description Scale label ('1:1')
             */
            scale: string;
            /**
             * Size
             * @description Sheet size, display form ('A4', 'ANSI A')
             */
            size: string;
            /**
             * Split X
             * @description X of the vertical rule (left | right cells)
             */
            split_x: number;
            /**
             * Title
             * @description Drawing title, truncated to fit the cell
             */
            title: string;
            /** Width */
            width: number;
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * ComposedView
         * @description One placed view on the sheet — its edges, dimensions, caption (design §4.2).
         *
         *     ``failed`` marks a view with no projection (an HLR failure or an absent
         *     result): the serializer stamps a "VIEW FAILED" placeholder at ``anchor`` and
         *     ``edges``/``dimensions`` are empty. ``anchor`` is the view-center in SVG space
         *     (the placeholder + caption reference it); ``label``/``label_pos`` are the
         *     stamped caption ("FRONT") and its position.
         *
         *     ``error`` carries the TYPED per-view failure through composition (FINDINGS #15):
         *     the :class:`~loft_wire.features.FeatureError` (code + human message) from the
         *     source :class:`DrawingViewResult` — a ``view_projection_failed`` /
         *     ``section_plane_not_principal`` / ``section_empty`` /
         *     ``flat_pattern_not_sheet_metal`` / ``section_params_missing`` — so the sheet/print
         *     can show WHY a view is empty instead of a bare "VIEW FAILED". Null on success and
         *     on an ABSENT result (a requested view with no evaluation, ``failed`` set but no
         *     typed reason to carry).
         */
        ComposedView: {
            /**
             * Aligned Axis
             * @description The sheet axis on which the view is held in line with the view it projects from; null = it can be moved freely
             */
            aligned_axis?: ("x" | "y") | null;
            /** @description View-center in SVG space */
            anchor: components["schemas"]["ComposedPoint"];
            /**
             * Centre Marks
             * @description Automatic center marks, one per circle center seen end-on (QA-DRAWING-CENTRE-MARKS); empty for a view with no circles.
             */
            centre_marks?: components["schemas"]["ComposedCentreMark"][];
            /**
             * Dimensions
             * @description Placed dimensions
             */
            dimensions?: (components["schemas"]["ComposedMeasuredDimension"] | components["schemas"]["ComposedDimensionError"])[];
            /**
             * Edges
             * @description Placed projected edges
             */
            edges?: (components["schemas"]["ComposedLineEdge"] | components["schemas"]["ComposedCircleEdge"] | components["schemas"]["ComposedPolylineEdge"])[];
            /** @description Typed per-view failure carried through composition (FINDINGS #15): the source view's FeatureError (code + message), so a failed view prints its reason instead of a bare 'VIEW FAILED'. Null on success or when the view had no evaluated result at all (no typed reason to carry). */
            error?: components["schemas"]["FeatureError"] | null;
            /**
             * Failed
             * @description True when the view has no projected geometry
             */
            failed: boolean;
            /** @description A section view's placed crosshatch (drawings-section.md §5); null for every non-section view — additive, so a standard/flat-pattern view composes byte-identically (the `bend_table` pattern). */
            hatch?: components["schemas"]["ComposedHatch"] | null;
            /**
             * Label
             * @description Caption text (e.g. 'FRONT')
             */
            label: string;
            /** @description Caption position (SVG space) */
            label_pos: components["schemas"]["ComposedPoint"];
            /**
             * Projection
             * @description Projection direction
             * @enum {string}
             */
            projection: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * Scale Label
             * @description The view's scale ('1:2') when it is not the sheet's; it is printed in the caption
             */
            scale_label?: string | null;
            /**
             * Section Lines
             * @description Cutting lines of the sheet's sections drawn on this view
             */
            section_lines?: components["schemas"]["ComposedSectionLine"][];
            /**
             * View Id
             * @description The stored view's id; several sections share one projection, and this tells them apart. Null: the projection alone names the view.
             */
            view_id?: string | null;
        };
        /**
         * ConcentricConstraint
         * @description Two circles/arcs share a center point.
         *
         *     Relates two whole circle/arc entities by id (order immaterial); the solver
         *     ties their centers together (there is no separate radius relation — use
         *     :class:`EqualConstraint` for that). Removes two degrees of freedom. Both
         *     entities must be a circle or an arc; a line has no center and is rejected.
         */
        ConcentricConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "concentric";
        };
        /**
         * ConcentricMate
         * @description Two axes (circular edges or cylindrical faces, mixed freely) made collinear.
         *
         *     The bolt/pin half of the canonical joint: hole and shaft axes aligned. The
         *     residual makes the two directions parallel and the two lines coincident
         *     (§2.3).
         */
        ConcentricMate: {
            /** @description First axis */
            a: components["schemas"]["MateAxisRef"];
            /** @description Second axis */
            b: components["schemas"]["MateAxisRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "concentric";
        };
        /**
         * CopySource
         * @description A part this one was copied from, itself or through other copies.
         */
        CopySource: {
            /**
             * Ids
             * @description That part's feature (or generated member) id -> this part's
             */
            ids: {
                [key: string]: string;
            };
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
        };
        /**
         * CustomMaterial
         * @description The copy a document holds.
         */
        CustomMaterial: {
            /**
             * Density Kg M3
             * @description The typed density in kg/m^3
             */
            density_kg_m3: number;
            /**
             * Density Text
             * @description The density as typed, a plain number: '0.101'
             */
            density_text: string;
            /**
             * Density Unit
             * @description The unit it was typed in
             * @enum {string}
             */
            density_unit: "kg/m3" | "g/cm3" | "lb/in3";
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Look
             * @description The look it is drawn with, by its key
             */
            look: string;
            /** Name */
            name: string;
            /**
             * Source Text
             * @description Where the density is from, in the person's words
             * @default
             */
            source_text: string;
        };
        /**
         * CylinderFaceAxisRef
         * @description ``kind: "cylinder_face"`` — the AXIS of a picked cylindrical face.
         *
         *     Fusion, SolidWorks and Onshape all take a hole's or shaft's cylindrical face
         *     as a circular pattern's axis. ``signature`` is the stage-1
         *     :class:`~loft_wire.signatures.CylindricalFaceSignature` the overlay reports
         *     for the face, resolved against the body on every rebuild (exactly one match,
         *     or ``subshape_unresolved`` / ``subshape_ambiguous``). ``anchor`` is the
         *     body-affecting feature the pick was made on; it joins the dependency graph
         *     like an edge reference's ``feature_id``.
         */
        CylinderFaceAxisRef: {
            /** @description The body-affecting feature whose body the face was picked on. */
            anchor: components["schemas"]["FeatureRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "cylinder_face";
            /** @description The picked face's stage-1 cylinder signature (axis, radius, centroid). */
            signature: components["schemas"]["CylindricalFaceSignature"];
        };
        /**
         * CylinderParams
         * @description Right circular cylinder (mm): base disc centered at the origin in the
         *     XY plane, axis along +Z.
         */
        CylinderParams: {
            /**
             * Height
             * @description Height along +Z (mm)
             */
            height: number;
            /**
             * Radius
             * @description Radius (mm)
             */
            radius: number;
        };
        /**
         * CylindricalFaceSignature
         * @description §5 stage-1 geometric fingerprint of a CYLINDRICAL face — typed, kernel-free.
         *
         *     The bend-provenance sibling of :class:`PlanarFaceSignature`
         *     (docs/design/sheet-metal.md §5): a sheet-metal **bend region** is a cylindrical
         *     face, and the planar signature cannot name one — an outward *normal* and an
         *     in-plane *centroid* are meaningless for a curved surface, so reusing it would
         *     be a type error, not a DRY win. This additive schema pins the bend's exact
         *     B-rep geometry to full precision (§7.2 forbids quantizing the stored identity):
         *     a point on the bend ``axis_origin`` + the unit ``axis_dir`` + the ``radius_mm``
         *     + the area ``centroid`` (all world mm). The geometry service EMITS it off a
         *     cylindrical face at edge-flange construction time
         *     (:func:`geometry.sheet_metal.resolve.cylindrical_face_signature`) and MATCHES
         *     it back to the bend face on a rebuilt body
         *     (:func:`geometry.sheet_metal.resolve.resolve_cylindrical_face`,
         *     nearest-within-tolerance, exactly one or an honest ``subshape_unresolved`` —
         *     the same best-effort stage-1 posture as the planar/edge signatures) so the
         *     unfold pass finds the bend by PROVENANCE, never blind geometric detection
         *     (§2.2 recognition-vs-provenance).
         *
         *     ``surface`` is the ``"cylinder"`` discriminator mirroring
         *     :class:`PlanarFaceSignature`'s structurally-inert ``surface: "plane"`` — the
         *     seam §5 anticipates for a future ``SelectorV1.signature`` widening to a
         *     ``Field(discriminator="surface")`` union. v1 keeps the shared planar
         *     ``SubshapeRef``/``Selector`` machinery unchanged (no feature persists a
         *     cylindrical SubshapeRef yet — the signature is geometry-internal unfold
         *     provenance), so this schema is a pure additive sibling: it destabilizes no
         *     persisted planar face reference (DRY — extract the union member on the second
         *     real consumer, not the first imagined one).
         */
        CylindricalFaceSignature: {
            /** @description Unit vector along the bend axis (full precision) */
            axis_dir: components["schemas"]["Vec3"];
            /** @description Where the face ends along its axis, as `axis_start` */
            axis_end?: components["schemas"]["Vec3"] | null;
            /** @description A point on the bend axis line, world mm (full precision) */
            axis_origin: components["schemas"]["Vec3"];
            /** @description Where the face starts along its axis: the axis point level with its boundary's far end on one side, world mm. The end with the smaller (x, y, z), so it does not depend on the kernel's axis sense. Absent on signatures stored before assembly axes used them (ASM-CYL-FACE-ORIGIN). */
            axis_start?: components["schemas"]["Vec3"] | null;
            /** @description Area centroid of the cylindrical face, world mm (full precision) */
            centroid: components["schemas"]["Vec3"];
            /**
             * Concave
             * @description True for a bore (the face points at its axis), false for a shaft. Absent on older signatures.
             */
            concave?: boolean | null;
            /**
             * Radius Mm
             * @description Cylinder radius (mm) — the bend's inner radius, full precision
             */
            radius_mm: number;
            /**
             * Subshape Type
             * @default face
             * @constant
             */
            subshape_type: "face";
            /**
             * Surface
             * @default cylinder
             * @constant
             */
            surface: "cylinder";
            /**
             * Topo Name
             * @description History-based name of the picked subshape (DESIGN-INTENT-REFS): which feature made it and from what, never where it is, so it survives a dimension edit that moves it. The resolver tries it after the exact signature and before the geometric tiers, and only when exactly one current subshape holds it. Absent on selectors authored before 2026-10-01 and on subshapes the kernel could not name; resolution is then unchanged.
             */
            topo_name?: string | null;
        };
        /**
         * DatumAlongPathParams
         * @description A plane normal to a curve at a point along it (``kind: "along_path"``).
         *
         *     Fusion 360's *Plane Along Path* (SolidWorks' Plane "normal to curve"):
         *     the plane passes through the point of ``path`` at ``ratio`` of its length
         *     (``measure: "ratio"``) or ``distance_mm`` along it (``"distance"``),
         *     measured from the curve's start (a sketch curve's own start; for an edge,
         *     ``end_a`` of the signature AS PICKED, kept on rebuild), and its normal is
         *     the curve's tangent there, in the direction of travel. ``x_dir`` is pinned
         *     from the normal (the on-face rule) and ``flip`` negates the normal,
         *     keeping ``x_dir``, as for every datum kind. A distance past the curve's
         *     end is the typed rebuild error ``datum_path_out_of_range``.
         */
        DatumAlongPathParams: {
            /**
             * Distance Mm
             * @description Distance along the curve from its start (mm); used when `measure` is `distance`.
             * @default 0
             */
            distance_mm: number;
            /**
             * Flip
             * @description Reverse the plane normal (negate z_dir, keeping x_dir) — the same rule as `offset`.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "along_path";
            /**
             * Measure
             * @description `ratio`: place the plane at `ratio` of the curve's length; `distance`: at `distance_mm` along it from its start.
             * @default ratio
             * @enum {string}
             */
            measure: "ratio" | "distance";
            /**
             * Path
             * @description The curve the plane is normal to: a sketch curve of an earlier sketch, or a model edge.
             */
            path: components["schemas"]["PathSketchCurve"] | components["schemas"]["EdgeSubshapeRef"];
            /**
             * Ratio
             * @description Fraction of the curve's length from its start (0..1); used when `measure` is `ratio`.
             * @default 0
             */
            ratio: number;
        };
        /**
         * DatumAngleParams
         * @description A plane through a line, turned about it from a reference (``kind: "angle"``).
         *
         *     See the module docstring for the conventions. Failures are all typed and
         *     leave the datum sick rather than crash the rebuild: a missing sketch or
         *     entity is ``reference_unresolved``, a curved entity or edge (or a line of
         *     zero length) is ``datum_line_invalid``, an edge or face that no longer
         *     resolves is ``subshape_unresolved`` / ``subshape_ambiguous``, and a line
         *     that is not parallel to the reference is ``datum_line_not_parallel``.
         */
        DatumAngleParams: {
            /**
             * Angle Deg
             * @description Angle from the reference plane (degrees). 0 is parallel to the reference; positive turns the reference normal right-handed about the line direction.
             */
            angle_deg: number;
            /**
             * Flip
             * @description Reverse the plane normal (negate z_dir, keeping x_dir so sketch +u is unchanged and +v flips) — the same rule as `offset`.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "angle";
            /**
             * Line
             * @description The line the plane passes through and turns about: a sketch line, a straight model edge, or an origin axis.
             */
            line: components["schemas"]["DatumSketchLineRef"] | components["schemas"]["DatumOriginAxisRef"] | components["schemas"]["EdgeSubshapeRef"];
            /**
             * Reference
             * @description The plane the angle is measured from: an origin datum, an earlier `datum` feature, or a picked planar face. The line must be parallel to it.
             */
            reference: components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"] | components["schemas"]["SubshapeRef"];
        };
        /**
         * DatumFeature
         * @description ``{"type": "datum", "version": 1, "params": {...}}`` envelope.
         *
         *     A non-body-affecting feature that produces a plane a later sketch sits on
         *     (docs/design/datum-planes.md §2b). ``params`` is the discriminated
         *     :data:`DatumParams` union — an ``offset`` plane (§3), an ``on_face`` plane
         *     (§7), an ``offset_from`` chained plane, a ``midplane`` (§7a), or a plane
         *     at an ``angle`` about a line (:mod:`loft_wire.datum_angle`). Every
         *     variant after ``offset`` is ADDITIVE with NO ``param_version`` bump: legacy
         *     offset params (persisted before ``on_face`` existed) carry no ``kind``
         *     discriminator, so :meth:`_legacy_offset_kind` injects ``"offset"`` before
         *     validation and every existing datum row/golden validates unchanged
         *     (datum-planes §4/§7).
         */
        DatumFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            /** Params */
            params: components["schemas"]["DatumOffsetParams"] | components["schemas"]["DatumOnFaceParams"] | components["schemas"]["DatumOffsetFromParams"] | components["schemas"]["DatumMidplaneParams"] | components["schemas"]["DatumAngleParams"] | components["schemas"]["DatumAlongPathParams"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "datum";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * DatumMidplaneParams
         * @description A plane midway between two references (``kind: "midplane"``).
         *
         *     The midplane slice of docs/design/datum-planes.md §7: each side resolves to
         *     a plane through the same funnels the sketch plane and the ``on_face`` datum
         *     use, and the datum bisects them. Conventions (documented in datum-planes §7a
         *     and implemented by ``geometry.kernel.datum.midplane_between`` — DETERMINISTIC,
         *     RESEARCH §9):
         *
         *     * PARALLEL sides (incl. anti-parallel normals, e.g. a box's top + bottom
         *       faces): the plane midway between them; normal = side ``a``'s normal;
         *       origin = the midpoint of the two resolved origins. Identical/coplanar
         *       sides degenerate cleanly to the plane itself.
         *     * NON-PARALLEL sides: the angular-bisector plane through their intersection
         *       line; normal = ``normalize(n_a + n_b)`` (well-defined for any non-parallel
         *       pair, perpendicular included — the documented normal-sign rule; flipping a
         *       side's normal selects the other bisector); origin = the point of the
         *       intersection line nearest the world origin (the minimum-norm solution —
         *       a pure closed form of the two planes).
         *     * Basis: ``z_dir`` = the convention normal above, ``x_dir`` pinned from it
         *       by ``geometry.kernel.faces.deterministic_x_dir`` (the on_face rule), so
         *       the 2D→3D mapping is stable across rebuilds.
         *
         *     A midplane over two RESOLVED sides is total — parallel, angular, and
         *     identical inputs all yield a valid plane — so its only failures are
         *     reference resolution: ``reference_unresolved`` (a side names a missing/
         *     later/non-datum feature) or ``subshape_unresolved``/``subshape_ambiguous``
         *     (a picked-face side, exactly the ``on_face`` taxonomy).
         */
        DatumMidplaneParams: {
            /**
             * A
             * @description First reference: an origin datum name, an earlier `datum` feature, or a picked planar face. Its normal signs the parallel-case midplane.
             */
            a: components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"] | components["schemas"]["SubshapeRef"];
            /**
             * B
             * @description Second reference (same forms as `a`).
             */
            b: components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"] | components["schemas"]["SubshapeRef"];
            /**
             * Flip
             * @description Reverse the plane normal (negate z_dir, keeping x_dir so sketch +u is unchanged and +v flips) — the same rule as `offset`.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "midplane";
        };
        /**
         * DatumOffsetFromParams
         * @description An EARLIER datum feature's plane slid along its normal (``kind: "offset_from"``).
         *
         *     Offset CHAINING (docs/design/datum-planes.md §7): ``base`` is a
         *     :class:`FeatureRef` to an earlier ``datum`` feature, and the plane is that
         *     datum's RESOLVED plane slid ``offset_mm`` along its normal, with the same
         *     optional ``flip`` an origin offset has. Chains compose left-to-right: origin
         *     → datum A → datum B resolves to the analytic composite (each hop is a pure
         *     ``Plane.offset``). The strict-backward rule (feature-tree §2.2) means the
         *     parent always evaluated first — a self/forward reference NEVER resolves (a
         *     write-time 422; the eval-time backstop is ``reference_unresolved``), so
         *     resolution is a single dict lookup, never a recursion.
         *
         *     DESIGN DECISION — a SEPARATE ``kind``, not a widened ``base`` union on
         *     :class:`DatumOffsetParams` (datum-planes §7 sketched the union): widening
         *     ``base`` to ``Literal[...] | FeatureRef`` changes the GENERATED ts-client
         *     type of every existing offset datum, breaking each consumer that reads
         *     ``params.base`` as a plane name (the viewport derives the offset basis
         *     client-side from it). A new discriminated kind is the established additive
         *     idiom (``on_face`` proved it): existing ``offset`` payloads stay
         *     byte-identical on the wire AND type-identical in the generated client, and
         *     NO ``param_version`` bump is needed.
         */
        DatumOffsetFromParams: {
            /** @description EARLIER `datum` feature whose resolved plane this plane offsets from (its orientation and origin). */
            base: components["schemas"]["FeatureRef"];
            /**
             * Flip
             * @description Reverse the plane normal (negate z_dir, keeping x_dir so sketch +u is unchanged and +v flips) — the same rule as `offset`.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "offset_from";
            /**
             * Offset Mm
             * @description Signed distance along the base datum's normal (mm). 0 coincides with the base datum; +/- selects side. Any finite value is valid.
             */
            offset_mm: number;
        };
        /**
         * DatumOffsetParams
         * @description An origin datum slid ``offset_mm`` along its normal (``kind: "offset"``).
         *
         *     The v1 face-free slice (docs/design/datum-planes.md §3): ``base`` is one of
         *     the three stable origin datums, ``offset_mm`` slides the plane along that
         *     datum's normal, and ``flip`` optionally reverses the normal. No picked
         *     geometry, no reference to another feature's output — so this is independent
         *     of topological naming (#1), exactly like revolve's world-axis or a pattern's
         *     world-vector. A datum is NOT body-affecting: it produces a plane, contributes
         *     no body, and is TOTAL — any finite ``offset_mm`` yields a valid plane, so an
         *     offset datum never carries an ``error`` status (§3b). A non-finite offset is
         *     a parse-time 422 (``allow_inf_nan=False``), never a rebuild error.
         *
         *     ``kind`` defaults to ``"offset"`` so LEGACY params (persisted before the
         *     ``on_face`` variant, which carry no discriminator) validate here unchanged —
         *     :class:`DatumFeature`'s before-validator injects it (additive, NO
         *     ``param_version`` bump — datum-planes §4/§7).
         */
        DatumOffsetParams: {
            /**
             * Base
             * @description Origin datum this plane is parallel to (its orientation).
             * @enum {string}
             */
            base: "XY" | "XZ" | "YZ";
            /**
             * Flip
             * @description Reverse the plane normal (negate z_dir, keeping x_dir so sketch +u is unchanged and +v flips). Additive-optional; absent reads as False. Position is fully covered by signed `offset_mm`; `flip` only chooses which way 'normal' points for authoring/extrude-side.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "offset";
            /**
             * Offset Mm
             * @description Signed distance along `base`'s normal (mm). 0 coincides with the origin datum; +/- selects side. Any finite value is valid.
             */
            offset_mm: number;
        };
        /**
         * DatumOnFaceParams
         * @description A datum plane adopted from a picked PLANAR face (``kind: "on_face"``).
         *
         *     The v2 on-a-face slice (docs/design/datum-planes.md §7): the datum's plane
         *     resolves to the plane of a planar face of an EARLIER body-affecting feature's
         *     result, named by a stage-1 :class:`SubshapeRef` signature
         *     (docs/design/topological-naming.md), with an optional ``offset_mm`` along the
         *     face normal. This is the sketch-on-a-face foundation — a sketch sits on this
         *     datum by the SAME ``FeatureRef`` it uses for an offset datum, so on-face
         *     reuses the datum node rather than a new mechanism (datum-planes §2b/§7).
         *
         *     The derived sketch basis is DETERMINISTIC (RESEARCH §9): origin at the face
         *     area centroid (plus ``offset_mm`` along the normal), ``z_dir`` the outward
         *     face normal, and an ``x_dir`` pinned from the normal
         *     (``geometry.kernel.faces.deterministic_x_dir``) so the 2D→3D mapping is
         *     stable across rebuilds, independent of OCCT's face parametrization.
         *
         *     HONEST v1 limits: the face reference is a stage-1 signature — best-effort,
         *     NOT structurally non-retargeting (see :class:`SubshapeRef`). A rebuild that
         *     removes the face is an honest ``subshape_unresolved`` on this datum; a
         *     congruent twin is ``subshape_ambiguous``; a drastic change can (rarely)
         *     retarget to a congruent face. Only PLANAR faces carry a signature, so a
         *     non-planar face cannot be referenced (the pick UI omits them from the
         *     sketchable set — a non-planar pick is rejected before a datum is authored).
         */
        DatumOnFaceParams: {
            /** @description Planar face of an earlier body-affecting feature whose plane this datum adopts (stage-1 signature reference) */
            face: components["schemas"]["SubshapeRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "on_face";
            /**
             * Offset Mm
             * @description Signed offset along the face normal (mm); 0 sits on the face. Optional (datum-planes §7).
             * @default 0
             */
            offset_mm: number;
        };
        /**
         * DatumOriginAxisRef
         * @description ``kind: "origin_axis"`` — one of the world axes through the origin.
         */
        DatumOriginAxisRef: {
            /**
             * Axis
             * @description World origin axis the plane passes through and turns about.
             * @enum {string}
             */
            axis: "X" | "Y" | "Z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin_axis";
        };
        /**
         * DatumPlaneRef
         * @description One of the three origin datum planes.
         */
        DatumPlaneRef: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "datum_plane";
            /**
             * Plane
             * @enum {string}
             */
            plane: "XY" | "XZ" | "YZ";
        };
        /**
         * DatumSketchLineRef
         * @description ``kind: "sketch_line"`` — a LINE entity of an EARLIER sketch feature.
         *
         *     ``sketch`` is a whole-feature :class:`FeatureRef` (it materializes into
         *     ``feature_dependencies`` like an extrude's profile); ``entity`` is the
         *     sketch-local id of a line in it, a construction line being the natural
         *     choice. The line is read from the SOLVED sketch at rebuild, so dragging or
         *     re-dimensioning it moves the plane. A missing sketch or entity, or an
         *     entity that is not a line, is a typed rebuild error on the datum.
         */
        DatumSketchLineRef: {
            /**
             * Entity
             * @description Sketch-local id of a LINE entity of that sketch (a construction line is ideal).
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "sketch_line";
            /** @description The EARLIER sketch feature that owns the line. */
            sketch: components["schemas"]["FeatureRef"];
        };
        /**
         * DecimalPlaceRow
         * @description ``.XX ±.01``: the tolerance of sizes printed with ``places`` decimals.
         */
        DecimalPlaceRow: {
            /**
             * Places
             * @description Decimal places printed
             */
            places: number;
            /** Plus Minus */
            plus_minus: number;
        };
        /**
         * DecimalPlaceTolerance
         * @description Tolerances by decimal places, as inch drawings state them (ASME Y14.5).
         */
        DecimalPlaceTolerance: {
            /**
             * Angle Deg
             * @description ± on angles (degrees), or none stated
             */
            angle_deg?: number | null;
            /** Rows */
            rows: components["schemas"]["DecimalPlaceRow"][];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "decimal_places";
            /**
             * Unit
             * @description Unit of the ± values
             * @default in
             * @enum {string}
             */
            unit: "mm" | "in";
        };
        /**
         * DeviationTolerance
         * @description ``40 +0.1/-0.05``: two signed deviations.
         */
        DeviationTolerance: {
            /**
             * Lower
             * @description Lower deviation from the size (signed)
             */
            lower: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "deviation";
            /**
             * Unit
             * @description The unit the numbers were typed in ('deg' on an angle)
             * @default mm
             * @enum {string}
             */
            unit: "mm" | "in" | "deg";
            /**
             * Upper
             * @description Upper deviation from the size (signed)
             */
            upper: number;
        };
        /**
         * DiameterConstraint
         * @description Dimension: the DIAMETER of a circle or arc (mm).
         *
         *     Holes are specified by diameter on every drawing, every fastener table and
         *     every drill chart, so a sketcher that offers only a radius forces the
         *     engineer to halve the number they were given — and the number on screen then
         *     never matches the number on the drawing (docs/AUDIT-PRODUCT.md T-5).
         *
         *     Internally this drives the SAME radius parameter a
         *     :class:`RadiusConstraint` does (planegcs's ``circle_diameter`` /
         *     ``arc_diameter`` constrain the radius against half the value), so the two are
         *     interchangeable as constraints and differ only in the number the user reads
         *     and types. That also means a diameter and a radius on one circle are
         *     redundant with each other, exactly as two radii would be.
         */
        DiameterConstraint: {
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "diameter";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * DiameterDimensionParams
         * @description A diameter dimension on a circular model edge (design §3.1).
         *
         *     ``edge`` must resolve to a CIRCULAR edge (``curve == "circle"``) — the
         *     identical reuse a ``concentric`` mate makes for its axis (design §3.3), so one
         *     signature names a hole for both mating and dimensioning. The measured value
         *     (2·radius) is computed geometry-side.
         */
        DiameterDimensionParams: {
            /** @description Circular model edge (curve == 'circle'), or a section view's straight `round_wall` edge (the diameter across a cut bore) */
            edge: components["schemas"]["EdgeSignature"];
            /** @description Authored 2D placement */
            placement?: components["schemas"]["DimensionPlacement"];
            /**
             * Precision
             * @description Decimal places to stamp (0-4), or 'auto' for the drafting default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', '6.6'); new dimensions get 'auto'. An explicit value stamps exactly that many places ('100.00'). Null is a dimension stored before precision existed: 3 places for a length, 1 for an angle, as it always printed.
             */
            precision?: number | "auto" | null;
            /**
             * Prefix
             * @description Text before the value ('2X')
             */
            prefix?: string | null;
            /**
             * Suffix
             * @description Text after the value ('TYP')
             */
            suffix?: string | null;
            /**
             * Tolerance
             * @description The tolerance the user set on this dimension; null = none, so the sheet's general tolerance (when it states one) applies.
             */
            tolerance?: (components["schemas"]["SymmetricTolerance"] | components["schemas"]["DeviationTolerance"] | components["schemas"]["LimitsTolerance"] | components["schemas"]["BasicTolerance"] | components["schemas"]["ReferenceTolerance"] | components["schemas"]["FitTolerance"]) | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "diameter";
        };
        /**
         * DimensionAnchor
         * @description Where a measured dimension's reference(s) landed on the CURRENT body (§11).
         *
         *     The re-anchoring result: ``tier`` says whether the stored stage-1 signature
         *     matched verbatim (``exact``) or had to be re-anchored on its curve-kind
         *     invariant (``durable``), and ``primary``/``secondary`` carry the CURRENT
         *     signatures of the edges the dimension now names — the primary being the
         *     dimension's main edge (the measured edge / the circle / ``edge_a`` / the first
         *     point-to-point endpoint's edge) and the secondary the second one where the
         *     dimension type has one (``edge_b``, the second endpoint's edge).
         *
         *     The composer places the annotation by them. A client may store them to heal the
         *     reference; ``changed`` says when a person should look first.
         */
        DimensionAnchor: {
            /**
             * Changed
             * @description Reads differently than stored
             * @default false
             */
            changed: boolean;
            /** @description Current signature of the dimension's primary edge, or null when the dimension names no edge */
            primary?: components["schemas"]["EdgeSignature"] | null;
            /** @description Current signature of the dimension's second edge (angular `edge_b` / the second point-to-point endpoint's edge); null otherwise */
            secondary?: components["schemas"]["EdgeSignature"] | null;
            /**
             * Tier
             * @description 'exact' (stored signature matched verbatim) or 'durable' (re-anchored on the curve-kind rebuild invariant, §11)
             * @enum {string}
             */
            tier: "exact" | "durable";
        };
        /**
         * DimensionEndpointRef
         * @description One canonical endpoint of a model edge (design §3.3 point-to-point linear).
         *
         *     ``endpoint`` selects ``end_a`` or ``end_b`` of the ``signature``'s
         *     canonically-ordered pair — a vertex named through an EDGE, so v1 needs no
         *     (unshipped) bare-vertex signature (topological-naming Open Q 10).
         */
        DimensionEndpointRef: {
            /**
             * Endpoint
             * @description Which canonical end of the edge (end_a / end_b)
             * @enum {string}
             */
            endpoint: "end_a" | "end_b";
            /** @description The model edge whose endpoint this names (reused EdgeSignature) */
            signature: components["schemas"]["EdgeSignature"];
        };
        /**
         * DimensionPlacement
         * @description Authored 2D placement of a dimension on the sheet (design §3.1).
         *
         *     Placement is AUTHORED data (which side of the geometry the dimension line +
         *     witness lines sit, and the text position); the measured VALUE is always taken
         *     from the model, never typed (a v1 drawing dimension is driven-by-geometry,
         *     never driving — design §3.1). ``offset_mm`` is the signed distance of the
         *     dimension line from the geometry in the view plane; ``text_pos`` optionally
         *     overrides the text placement (for a diameter, radius or hole callout it is
         *     where the leader's text sits).
         */
        DimensionPlacement: {
            /**
             * Offset Mm
             * @description Signed offset of the dimension line from the geometry (mm)
             * @default 0
             */
            offset_mm: number;
            /** @description The way a positive `offset_mm` goes on the paper: a direction (x right, y down), of which only the side of the dimension line counts. Null: away from the view's center, which is no answer for a size whose middle is that center. */
            offset_toward?: components["schemas"]["SheetPoint"] | null;
            /** @description Where `text_pos` would be if the sheet were large enough; set while a smaller sheet holds it at the border, so a larger one puts it back. */
            text_home?: components["schemas"]["SheetPoint"] | null;
            /** @description Where the text sits from what it measures: millimeters of paper (x right, y down) from the circle's center, from an angle's corner, or from where a linear value sits by itself. It follows the view when the view moves or changes scale, and wins over `text_pos`, which is a fixed point of the sheet. */
            text_offset?: components["schemas"]["SheetPoint"] | null;
            /** @description Optional text-position override (sheet mm) */
            text_pos?: components["schemas"]["SheetPoint"] | null;
        };
        /**
         * DimensionPointRef
         * @description One point operand of a point dimension: a named point, or a virtual sharp.
         *
         *     With ``sharp`` absent this is exactly an :class:`EntityPointRef`. With
         *     ``sharp`` set, ``entity`` and ``sharp`` are two lines and the operand is
         *     their **virtual sharp** (where their infinite supports meet), named from
         *     ``entity``'s ``point`` end: the corner a sketch fillet or chamfer trimmed
         *     away. It is :class:`DistanceConstraint`'s ``start_sharp``/``end_sharp``
         *     applied to one point, so a dimension to a corner survives the fillet that
         *     removes the corner, as in SolidWorks and Fusion 360.
         *
         *     Any entity's named points qualify, a projected edge's included
         *     (SKETCH-PROJECT-EDGES keeps projected geometry as ordinary entities), so no
         *     new kind is needed for them.
         */
        DimensionPointRef: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /** Point */
            point: ("start" | "end" | "center" | "position") | string;
            /**
             * Sharp
             * @description Measure to the virtual sharp of `entity` (a line) and this line instead of to the named point. `point` must then be `start` or `end`: the end of `entity` the sharp stands in for. None = the point.
             */
            sharp?: string | null;
        };
        /**
         * DistanceConstraint
         * @description Dimension: the length of a line (mm). Driving by default; see
         *     :class:`DimensionConstraint` for the expression/name/driving fields.
         *
         *     **Virtual sharps** (SKETCH-FILLET-KEEP-DIMS). Either end may be measured to
         *     a *virtual sharp* instead of the line's own endpoint: the point where the
         *     infinite supports of ``entity`` and another line meet. A sketch fillet or
         *     chamfer trims a leg back from its corner, and SolidWorks and Fusion 360 keep
         *     the leg's dimension to the corner that is gone, so the rectangle's typed W
         *     and H still drive its size and an R edit cannot grow the outline. Both
         *     fields are additive (absent = the endpoint, the former meaning), so every
         *     stored sketch parses, dumps and solves exactly as before.
         */
        DistanceConstraint: {
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * End Sharp
             * @description Measure the END side to the virtual sharp of `entity` and this line instead of to `entity`'s end point. None = the end point.
             */
            end_sharp?: string | null;
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "distance";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Start Sharp
             * @description Measure the START side to the virtual sharp of `entity` and this line (where their infinite supports meet) instead of to `entity`'s start point. None = the start point.
             */
            start_sharp?: string | null;
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * DistanceMate
         * @description Two planar faces held a fixed distance apart (fast-follow, design §5).
         *
         *     ``coincident`` with a non-zero offset in the residual (§2.3) — the same
         *     solver, one extra scalar. In the schema now so it joins the solver
         *     additively; not v1-solver scope.
         */
        DistanceMate: {
            /** @description First planar face */
            a: components["schemas"]["MateFaceRef"];
            /** @description Second planar face */
            b: components["schemas"]["MateFaceRef"];
            /**
             * Distance Mm
             * @description Signed gap between the two faces along the normal (mm)
             */
            distance_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "distance";
        };
        /**
         * DraftFeature
         * @description ``{"type": "draft", "version": 1, "params": {...}}`` envelope.
         */
        DraftFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["DraftParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "draft";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * DraftNeutralPlaneV1
         * @description v1 draft neutral plane = a principal origin datum, offset + flipped.
         *
         *     The plane that stays FIXED under the draft (picked faces rotate about their
         *     intersection with it), and — because build123d's ``Solid.draft`` derives the
         *     PULL DIRECTION from ``neutral_plane.z_dir`` — also the pull direction (its
         *     normal). Reuses the datum machinery (``geometry.kernel.build_datum_plane``,
         *     the same ``base``/``offset_mm``/``flip`` an offset ``datum`` feature uses), so
         *     the plane is a DETERMINISTIC pure function of its params (RESEARCH §9), needs
         *     no picked geometry, and carries NO feature reference (independent of
         *     topological naming #1).
         *
         *     ``kind`` defaults to ``"datum"`` and seeds a future additive union (a face-
         *     picked or datum-feature-referenced neutral plane joins as another ``kind``
         *     with NO ``param_version`` bump — the :data:`PatternGeometry` / RevolveAxis
         *     idiom).
         */
        DraftNeutralPlaneV1: {
            /**
             * Base
             * @description Origin datum the neutral plane is parallel to; its normal is the PULL direction (out of the mold). +Z for the default XY base.
             * @enum {string}
             */
            base: "XY" | "XZ" | "YZ";
            /**
             * Flip
             * @description Reverse the pull direction (negate the plane normal) — the OTHER mold half. Additive-optional; absent reads as False.
             * @default false
             */
            flip: boolean;
            /**
             * Kind
             * @default datum
             * @constant
             */
            kind: "datum";
            /**
             * Offset Mm
             * @description Signed distance along `base`'s normal (mm) to the neutral plane; 0 sits on the origin datum (the base). Any finite value is valid.
             * @default 0
             */
            offset_mm: number;
        };
        /**
         * DraftParamsV1
         * @description Taper picked faces of the current body by a constant angle (design §4.3).
         *
         *     The molding/casting RELEASE primitive (also tapered bosses/walls): the faces
         *     named by ``faces`` are tilted by ``angle_deg`` about their intersection with
         *     the ``neutral_plane``, so a body pulls cleanly from a mold along the neutral
         *     plane's normal. Like a fillet/chamfer/shell it modifies the implicit single
         *     body chain (design §7.6), so it carries no whole-feature ``FeatureRef`` — its
         *     dependency on the prior body-affecting feature is tree order. The picked faces
         *     ARE named references, though: each :class:`SubshapeRef` in ``faces``
         *     materializes into ``feature_dependencies`` exactly like a shell opening or an
         *     ``on_face`` datum's face ref, so deleting the referenced body feature is a
         *     write-time 409-with-dependents and a reorder re-checks strict-backward.
         *
         *     ``faces`` reuses the SAME :class:`FaceSelector` shell uses (topo-naming §4).
         *     Unlike shell — where an EMPTY selection is a meaningful sealed hollow — a
         *     draft with NO faces has nothing to taper, so an empty selection is a
         *     ``no_draft_faces`` rebuild error (draft must pick at least one face), never a
         *     silent no-op.
         *
         *     SIGN CONVENTION (measured against OCCT, docs/GEOMETRY-QA.md 2026-07-13): a
         *     POSITIVE ``angle_deg`` tapers each face INWARD toward the pull direction —
         *     the top (the ``neutral_plane``-normal end) NARROWS, the standard mold
         *     release. A NEGATIVE angle tapers OUTWARD (the far end widens — the opposite
         *     mold half). An angle too large for the geometry (the tapered faces collapse
         *     to zero width / self-intersect) is a ``draft_failed`` rebuild error — OCCT
         *     RAISES on that path, it never silently returns a bad body (unlike shell, so
         *     no material-validity guard is needed — investigation recorded in
         *     docs/GEOMETRY-QA.md), so ``draft_failed`` is never a silently wrong solid.
         *
         *     v1 limits (documented scope, not bugs): ONE constant angle, principal-datum
         *     neutral plane only (see :class:`DraftNeutralPlaneV1`), planar/cylindrical/
         *     conical faces only (a face OCCT cannot draft is a ``draft_failed``). NO
         *     variable-angle, NO parting-line, NO face-picked neutral plane (all later,
         *     additive — no ``param_version`` bump).
         */
        DraftParamsV1: {
            /**
             * Angle Deg
             * @description Draft angle (degrees). POSITIVE tapers INWARD toward the pull direction (top narrows — mold release); NEGATIVE tapers outward. An angle too large for the geometry is a `draft_failed` rebuild error.
             */
            angle_deg: number;
            /** @description The faces to TAPER (a picked-face selector, the SAME stage-1 signature shell/on_face use). Must name at least one face — an empty selection is a `no_draft_faces` rebuild error (draft is not a no-op). */
            faces: components["schemas"]["FaceSelector"];
            /** @description The fixed plane the picked faces rotate about; its normal is the pull direction (:class:`DraftNeutralPlaneV1`). */
            neutral_plane: components["schemas"]["DraftNeutralPlaneV1"];
        };
        /**
         * DrawingDimensionInput
         * @description A dimension to MEASURE against a view in a drawing-evaluate request (§3/§5).
         *
         *     The evaluate-request analog of a persisted :class:`DimensionResponse`: it
         *     pairs the authored dimension params with the ``view`` whose projection frame
         *     supplies the §3.2 foreshortening reference — the geometry-request twin of the
         *     ``view_id`` a stored dimension carries (here the standard :data:`ViewProjection`
         *     direction the evaluate request already projects). ``id`` is an OPTIONAL
         *     correlation token echoed back on the matching :class:`MeasuredDimensionResult`
         *     so the client maps a measured value onto the dimension it authored (documents'
         *     dimension id); a transient/library measurement may omit it. The measured VALUE
         *     is taken from the MODEL, never the projection (design §3.1) — ``view`` only sets
         *     the foreshortening flag, it never changes the value.
         */
        DrawingDimensionInput: {
            /**
             * Dimension
             * @description The dimension to measure (discriminated on `type`)
             */
            dimension: components["schemas"]["LinearDimensionParams"] | components["schemas"]["DiameterDimensionParams"] | components["schemas"]["RadiusDimensionParams"] | components["schemas"]["AngularDimensionParams"] | components["schemas"]["HoleCalloutDimensionParams"];
            /**
             * Id
             * @description Optional correlation id echoed on the result (the stored dimension id); null for a transient/library measurement
             */
            id?: string | null;
            /**
             * View
             * @description Which requested view's frame measures it — supplies the §3.2 foreshortening reference only; the value is model-true regardless (§3.1)
             * @enum {string}
             */
            view: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * View Id
             * @description The stored view's id; several sections share one projection, and this tells them apart. Null: the projection alone names the view.
             */
            view_id?: string | null;
        };
        /**
         * DrawingMember
         * @description One plugin member of the drawn part: which body plays which role.
         *
         *     Documents knows each base feature's plugin and role (the cut list's
         *     ``CutListMember``); geometry only receives base features, so the request
         *     names them. The plan finds its floor from the subfloor or slab, the
         *     dimension strings their openings from the headers, and the elevations
         *     their plate from the top plates.
         */
        DrawingMember: {
            /**
             * Feature Id
             * Format: uuid
             * @description The base feature that builds the body
             */
            feature_id: string;
            /**
             * Plugin Id
             * @description The plugin whose member it is
             */
            plugin_id?: string | null;
            /**
             * Role
             * @description The member's manifest role ('header')
             */
            role: string;
        };
        /**
         * DrawingViewResult
         * @description One requested view's projection outcome inside a 200 (design §1.3/§1.5).
         *
         *     On success, ``edges`` carries the view's canonically-ordered visible+hidden 2D
         *     edges and ``error`` is null. On an exact-HLR failure (a fragile body — tangent
         *     edges, self-intersections, §1.5), ``edges`` is empty and ``error`` is a typed
         *     ``view_projection_failed`` (the boundary form of
         *     ``geometry.drawings.ViewProjectionError``) — never a 500, never a silently
         *     empty success. A per-view failure NEVER fails the whole request; the other
         *     requested views still project (mirroring the per-feature/per-mate posture).
         *
         *     For a ``flat_pattern`` view (sheet-metal.md §7) the SAME ``edges`` list carries
         *     the unfold's outline — cut edges as ``edge_role="body"``, fold lines as
         *     ``edge_role="bend"`` — and ``bend_table`` carries the per-bend fold data the
         *     frontend renders as an annotation table. ``bend_table`` is empty for every
         *     standard HLR view (additive — a non-sheet-metal consumer is unaffected). A
         *     ``flat_pattern`` asked of a non-sheet-metal body is a typed per-view
         *     ``flat_pattern_not_sheet_metal`` error, and an unresolvable bend a
         *     ``subshape_unresolved`` (never a wrong flat pattern — §5).
         */
        DrawingViewResult: {
            /**
             * Auto Dimensions
             * @description Automatic dimensions (HOUSE-DRAWINGS): a plan's exterior strings, an elevation's head and plate heights. Empty for every other view.
             */
            auto_dimensions?: components["schemas"]["ViewAutoDimension"][];
            /**
             * Bend Table
             * @description Per-bend fold rows for a flat_pattern view (sheet-metal.md §6/§7); empty for every standard HLR view and on error
             */
            bend_table?: components["schemas"]["BendTableRow"][];
            /**
             * Edges
             * @description Canonically-ordered visible+hidden 2D edges (empty on error)
             */
            edges?: components["schemas"]["ProjectedViewEdge"][];
            /** @description Typed per-view failure (`view_projection_failed` for HLR, `flat_pattern_not_sheet_metal` / `subshape_unresolved` for a flat pattern, `section_plane_not_principal` / `section_plane_misses_body` / `section_empty` for a section), or null on success (design §1.5 / §7) */
            error?: components["schemas"]["FeatureError"] | null;
            /** @description The scale applied (echoes the request) */
            scale: components["schemas"]["ViewScale"];
            /**
             * Section Faces
             * @description Cross-section boundary loops for a `section` view (drawings-section.md §5) — the region the compose layer hatches; empty for every standard HLR / flat_pattern view and on error (additive, existing views unaffected — the `bend_table` pattern).
             */
            section_faces?: components["schemas"]["SectionFaceLoop"][];
            /**
             * Section Label
             * @description A section view's letter (SECTION A-A); null for other views
             */
            section_label?: string | null;
            /** @description A cut-line section's line, for its parent view to draw */
            section_line?: components["schemas"]["SectionLineResult"] | null;
            /**
             * View
             * @description The projection direction of this view
             * @enum {string}
             */
            view: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * View Id
             * @description The stored view's id; several sections share one projection, and this tells them apart. Null: the projection alone names the view.
             */
            view_id?: string | null;
        };
        /**
         * EdgeAxisRef
         * @description An axis picked on an instance's part: a straight edge (its line, pointing
         *     from its canonical start toward its end) or a circular edge (the axis
         *     through its center, pointing out of the face it bounds).
         *
         *     ``instance_id`` may be an instance of this assembly or a part inside one of
         *     its sub-assemblies (an occurrence id, as joints use). It may not be a copy
         *     placed by another pattern.
         */
        EdgeAxisRef: {
            /**
             * Instance Id
             * Format: uuid
             * @description The instance (or nested occurrence) whose part carries the edge
             */
            instance_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "edge";
            /** @description Stage-1 signature of the picked edge (curve 'line' or 'circle') */
            signature: components["schemas"]["EdgeSignature"];
        };
        /**
         * EdgeHolder
         * @description Which face beside a drawing's edge is meant, where its name does not say.
         *
         *     A history name says how a face was made. A hole's place in its feature's list of
         *     points is a NUMBER in it, and removing or reordering a point renumbers the others,
         *     so this carries the points' ids beside the name; and what an unnamed copy of a cut
         *     is a copy of (docs/RESEARCH.md section 33). Only drawings read it: fillets and
         *     mates resolve by the name.
         */
        EdgeHolder: {
            /**
             * Face
             * @description Which of the edge's two faces this describes: its place in `topo_name`, or in this list when the edge has none
             * @enum {integer}
             */
            face: 0 | 1;
            /**
             * Hidden
             * @description For a name that holds a digest of other names: digest of every Hole feature's list of points
             */
            hidden?: string | null;
            /**
             * Numbering
             * @description For points saved without ids: digest of how their list was laid out, the same while it only moves as a whole. Null when ids say it all
             */
            numbering?: string | null;
            /**
             * Points
             * @description The ids of the Hole points the face's name numbers, in order (`p<n>` for the n-th point of a feature saved without ids)
             */
            points?: string[] | null;
            /**
             * Radius Mm
             * @description A cylinder's radius; null for any other face
             */
            radius_mm?: number | null;
            /**
             * Topo Name
             * @description What the face is a copy of, when the edge has no `topo_name`
             */
            topo_name?: string | null;
        };
        /**
         * EdgeLengthMeasurement
         * @description Measure the length of a single model edge (design §3.1 linear).
         */
        EdgeLengthMeasurement: {
            /** @description The model edge whose length is measured */
            edge: components["schemas"]["EdgeSignature"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            mode: "edge_length";
        };
        /**
         * EdgePreviewRequest
         * @description Resolve *edges* on the last-good body of *tree*.
         */
        EdgePreviewRequest: {
            /**
             * Chamfer
             * @description Read tangent chains with the chamfer builder (a chamfer dialog) rather than the fillet builder
             * @default false
             */
            chamfer: boolean;
            /**
             * Edges
             * @description The selector to preview
             */
            edges: components["schemas"]["AllEdgesSelector"] | components["schemas"]["AxisParallelEdgesSelector"] | components["schemas"]["PickedEdgesSelector"] | components["schemas"]["FeatureEdgesSelector"] | components["schemas"]["BetweenEdgesSelector"];
            /** @description The feature tree whose last-good body the selector resolves against (the tree before the fillet/chamfer) */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * EdgePreviewResult
         * @description The edges a selector takes, or why it takes none.
         */
        EdgePreviewResult: {
            /**
             * Edges
             * @description Selected edges then chained ones, body.edges() order within each group
             */
            edges: components["schemas"]["PreviewEdge"][];
            /**
             * Error
             * @description Why the selector cannot be resolved (a picked edge that no longer exists, a predicate that matches nothing): the message the feature's error would carry
             */
            error?: string | null;
            /** @description Set when a RULE finds no edge (rule_no_edges): the same warning the feature would carry */
            warning?: components["schemas"]["FeatureWarning"] | null;
        };
        /**
         * EdgeRuleSide
         * @description A set of faces a rule is about: the faces of whole features, plus
         *     picked faces. The two are unioned.
         *
         *     ``features``: every face of the body that the per-face provenance gives to
         *     one of these features (the faces the tree lights when the feature is
         *     selected). Naming a pattern names its copies; name the seed feature too
         *     for the original.
         *
         *     ``faces``: picked planar faces. A picked face stands for every face of
         *     the body on the SAME plane, facing the same way, so a floor that later
         *     ribs split into pieces is still the whole floor. Each is resolved as any
         *     picked face is (history name first, then the signature tiers). A face
         *     known by name that is gone is an error; one saved without a name stands for
         *     the plane it was picked in.
         */
        EdgeRuleSide: {
            /**
             * Faces
             * @description Picked planar faces; each takes every face of the body on its plane (a floor split by ribs stays one floor).
             */
            faces?: components["schemas"]["SubshapeRef"][];
            /**
             * Features
             * @description Earlier body-affecting features whose faces this side takes (per-face provenance).
             */
            features?: components["schemas"]["FeatureRef"][];
        };
        /**
         * EdgeSelectorV1
         * @description Stage-1 edge selector payload: the geometric signature alone (§3, §4).
         *
         *     The edge sibling of :class:`SelectorV1`. ``selector_version`` is the
         *     discriminator of the (currently single-member) edge selector union,
         *     decoupled from feature ``param_version`` (§4); stage 2 adds a signature +
         *     provenance member additively, with no change to persisted v1 rows.
         */
        EdgeSelectorV1: {
            /**
             * Selector Version
             * @default 1
             * @constant
             */
            selector_version: 1;
            signature: components["schemas"]["EdgeSignature"];
        };
        /**
         * EdgeSignature
         * @description §2b stage-1 geometric fingerprint of an EDGE — typed, kernel-free.
         *
         *     Full-precision invariants (§7.2 forbids quantizing the stored identity),
         *     chosen to distinguish the edges of a manifold solid: the ``curve`` family
         *     (line/circle/other — a straight edge and an arc of equal length never
         *     collide), the two canonically-ordered endpoints ``end_a``/``end_b`` (sorted
         *     lexicographically so the signature is INDEPENDENT of the topological edge
         *     orientation OCCT happens to assign), the ``midpoint`` (curve param 0.5 — it
         *     separates two collinear edges that share an endpoint, and pins a full-circle
         *     seam edge whose endpoints coincide), and the ``length_mm``. Two DISTINCT
         *     edges of an authored part differ in at least one field (endpoints/midpoint
         *     by whole mm, or length, or curve kind) — including the mirror-congruent
         *     edges of a symmetric part, which have DISTINCT absolute positions and so do
         *     NOT tie. Only edges that truly coincide in space (a boolean seam, a
         *     non-manifold duplicate) resolve to an honest ``subshape_ambiguous`` (§5),
         *     never a guess. Matching is nearest-within-tolerance at the documented
         *     subshape tolerance (geometry.kernel.edges / docs/GEOMETRY-QA.md), never an
         *     ad-hoc epsilon.
         *
         *     ADJACENCY (§14 — the ``adjacent_faces`` field). Every field above is an
         *     ABSOLUTE WORLD COORDINATE, so a dimension edit that RESIZES the part — the
         *     single most ordinary thing anyone does to a model — translates the edge off
         *     every one of them, and §13's durable tier cannot help because it re-matches a
         *     straight edge on its own SUPPORTING LINE, which a translation leaves behind.
         *     §13 recorded the reason that looked unfixable: *"a face's area and in-plane
         *     centroid carry an identity that an edge's direction and length do not."* True
         *     of an edge's OWN geometry, and the escape is that an edge of a manifold solid
         *     is the intersection of exactly TWO FACES — and a face's identity survives,
         *     through four tiers, precisely because it has an area and an in-plane centroid.
         *     So the identity an edge lacks in itself, it borrows from its neighbors: this
         *     field stores the two adjacent planar faces' full
         *     :class:`PlanarFaceSignature`\ s, canonically ordered, and the resolver's tier
         *     3 re-resolves THEM through the face matcher and takes the edge they share.
         *
         *     OPTIONAL, for the same dual-read reason as the ``outer_*`` face fields: every
         *     edge selector persisted before this field existed must keep resolving, and it
         *     does — tiers 1 and 2 are untouched, and tier 3 simply does not fire for a
         *     signature that carries no adjacency. Emitted by the pick side (the selection
         *     overlay) from 2026-09-18 on, and ONLY when the edge has exactly two DISTINCT
         *     PLANAR neighbors: a cylinder's seam (one face twice), a non-manifold edge, or
         *     any edge bounded by a curved face carries no adjacency and is honestly left
         *     without it rather than given a partial one.
         */
        EdgeSignature: {
            /**
             * Adjacent Faces
             * @description The two PLANAR faces this edge bounds, canonically ordered by (normal, centroid) — the identity the edge's own absolute coordinates lose when a dimension edit RESIZES the part (topological-naming §14). The resolver's tier 3 re-resolves both through the four-tier face matcher and takes the edge they share, requiring exactly one. Absent on selectors authored before 2026-09-18, and on any edge without exactly two distinct planar neighbors; tier 3 then does not fire and the older tiers are unchanged.
             */
            adjacent_faces?: components["schemas"]["PlanarFaceSignature"][] | null;
            /**
             * Curve
             * @description Curve family — line | circle | other (spline/ellipse/…)
             * @enum {string}
             */
            curve: "line" | "circle" | "other";
            /** @description One endpoint, world mm; the lexicographically SMALLER of the two so the pair is orientation-independent (full precision) */
            end_a: components["schemas"]["Vec3"];
            /**
             * End A Topo Name
             * @description The history-based name of the ONE face this edge ends on at end_a (the face at that vertex other than the edge's own two), or null. A partial edge flange measures its offset from end_a; an edit that turns the edge can move end_a to the other end, so on a re-found edge the offset is measured from whichever end still touches this face (DESIGN-INTENT-REFS). Absent on older selectors and on ends without one named face.
             */
            end_a_topo_name?: string | null;
            /** @description The other endpoint, world mm; the lexicographically LARGER. Equals end_a for a closed edge (a full circle's coincident seam). */
            end_b: components["schemas"]["Vec3"];
            /**
             * Holders
             * @description Set on an edge picked in a drawing: what tells its faces apart from their siblings (empty when their names do). Null on edges picked elsewhere, and on dimensions made before distances were measured in the view plane.
             */
            holders?: components["schemas"]["EdgeHolder"][] | null;
            /**
             * Length Mm
             * @description Edge arc length (mm), full precision
             */
            length_mm: number;
            /** @description Curve midpoint (param 0.5), world mm (full precision) */
            midpoint: components["schemas"]["Vec3"];
            /**
             * Subshape Type
             * @default edge
             * @constant
             */
            subshape_type: "edge";
            /**
             * Topo Name
             * @description History-based name of the picked subshape (DESIGN-INTENT-REFS): which feature made it and from what, never where it is, so it survives a dimension edit that moves it. The resolver tries it after the exact signature and before the geometric tiers, and only when exactly one current subshape holds it. Absent on selectors authored before 2026-10-01 and on subshapes the kernel could not name; resolution is then unchanged.
             */
            topo_name?: string | null;
        };
        /**
         * EdgeSubshapeRef
         * @description Stage-1 reference to ONE edge of a body-affecting feature's result.
         *
         *     The edge sibling of :class:`SubshapeRef` (topological-naming.md §4/§10).
         *     ``feature_id`` is the stage-1 anchor — "the prior body-affecting feature
         *     whose body I signature-match against" (§4) — and materializes into
         *     ``feature_dependencies`` like a :class:`SubshapeRef`/:class:`FeatureRef` (via
         *     the widened :func:`iter_feature_refs` / :func:`feature_references`), so
         *     deleting that feature is a write-time 409-with-dependents and a reorder
         *     re-checks strict-backward. ``subshape_type`` is ``"edge"``. A pick UI echoes
         *     a picked edge's ``/overlay`` :class:`EdgeSignature` straight into ``selector``.
         */
        EdgeSubshapeRef: {
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "subshape";
            selector: components["schemas"]["EdgeSelectorV1"];
            /**
             * Subshape Type
             * @constant
             */
            subshape_type: "edge";
        };
        /**
         * EdgeTarget
         * @description A measurement endpoint that is a B-rep edge of the recomputed body.
         *
         *     ``index`` is a TRANSIENT 0-based index into the recomputed body's
         *     deterministic edge list (build123d ``.edges()`` / OCCT exploration order —
         *     the same order the B-rep edge overlay enumerates). It is meaningful only
         *     against the ``tree`` sent in the SAME request and is NOT stable across
         *     edits (stable named references are topological naming, Phase 2 —
         *     feature-tree design §2.4). Requires :attr:`MeasureRequest.tree`.
         */
        EdgeTarget: {
            /**
             * Index
             * @description 0-based index into the recomputed body's deterministic edge list (transient — valid for this request/tree only, not stable across edits)
             */
            index: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "edge";
        };
        /**
         * EdgeToCentreMeasurement
         * @description The perpendicular distance from a straight edge to a hole center, in the view.
         *
         *     The hole-position dimension: the plate's left edge to the hole's center. Measured
         *     in the VIEW PLANE (the module docstring says why), perpendicular to the edge as
         *     the view draws it, so a vertical edge gives a horizontal dimension and a
         *     horizontal edge a vertical one — the Fusion behavior for a line-to-point
         *     dimension. An edge seen end-on in the view has no direction there, and is refused
         *     as ``dimension_not_placeable`` rather than measured.
         */
        EdgeToCentreMeasurement: {
            /** @description The circular model edge (a hole rim) whose CENTER is measured to */
            centre: components["schemas"]["EdgeSignature"];
            /** @description The straight model edge measured from */
            edge: components["schemas"]["EdgeSignature"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            mode: "edge_to_centre";
        };
        /**
         * EdgeToEdgeMeasurement
         * @description Measure the PERPENDICULAR distance between two parallel model edges (FB-10).
         *
         *     The wall-thickness dimension: a shelled housing's outer and inner wall project
         *     as two parallel straight edges, and the number a machinist needs is the
         *     perpendicular distance across them. Neither shipped linear mode expresses it —
         *     ``edge_length`` measures one edge, and ``point_to_point`` measures the two
         *     ENDPOINTS the user picked, which is the thickness only when they happen to be
         *     aligned across the wall and is silently wrong the moment they are not (a
         *     staggered rim, a wall that steps). Naming the two EDGES states the intent, so
         *     the value cannot drift with which vertex was clicked.
         *
         *     Names its pair the same way :class:`AngularDimensionParams` does (``edge_a`` /
         *     ``edge_b``) — the shipped two-edge pattern, not a parallel one — and joins the
         *     :data:`LinearMeasurement` union additively (feature-tree.md §1.4), so a client
         *     that does not know this mode reads every older dimension unchanged.
         *
         *     DEFINED ONLY FOR PARALLEL STRAIGHT EDGES. Two skew or converging lines have a
         *     shortest distance that is a real number and a lie on a print — it is not the
         *     thickness of anything and a shop cannot use it — so geometry REFUSES with the
         *     typed ``dimension_not_parallel`` error rather than stamping it (design §3.3
         *     error taxonomy; the same posture as ``dimension_wrong_type``). Parallelism is a
         *     property of the CURRENT body, not of the authored signatures: a draft angle
         *     applied later makes two once-parallel walls diverge, so the check lives with
         *     the measurement (geometry) and re-runs on every rebuild, and a dimension that
         *     stops being meaningful says so on the sheet instead of quietly changing meaning.
         */
        EdgeToEdgeMeasurement: {
            /** @description First straight model edge */
            edge_a: components["schemas"]["EdgeSignature"];
            /** @description Second straight model edge, PARALLEL to `edge_a` (a non-parallel pair is refused with `dimension_not_parallel`) */
            edge_b: components["schemas"]["EdgeSignature"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            mode: "edge_to_edge";
        };
        /**
         * EntityPointRef
         * @description Names one point of one entity, e.g. ``{"entity": "e1", "point": "end"}``.
         *
         *     ``point`` is a fixed named point (``start``/``end``/``center``/``position``)
         *     for a line/arc/circle/point entity, or a spline fit point (``"fit0"``,
         *     ``"fit1"``, …) for a :class:`SketchSpline` — a constraint addresses a
         *     spline's Nth fit point exactly as it addresses a line's endpoint. A
         *     spline's ``start`` and ``end`` name its first and last fit point.
         */
        EntityPointRef: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /** Point */
            point: ("start" | "end" | "center" | "position") | string;
        };
        /**
         * EqualConstraint
         * @description Two entities of the same class have equal size.
         *
         *     Two lines get equal length; two circles, two arcs, or a circle-and-arc
         *     pair get equal radius. Relates two **whole** entities by id (order is
         *     immaterial — equality is symmetric); the solver dispatches to the matching
         *     planegcs variant from the resolved entity kinds. A mismatched pair
         *     (e.g. a line and a circle) has no equal-size relation and is rejected at
         *     solve time. Removes one degree of freedom.
         */
        EqualConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "equal";
        };
        /**
         * EvaluateAssemblyDrawingViewsRequest
         * @description Project a solved ASSEMBLY into its requested standard drawing views (§7).
         *
         *     documents sends INTENT — the assembly graph (via the reused
         *     :class:`~loft_wire.assemblies.EvaluateAssemblyRequest`: each instance's
         *     part feature prefix + authored/grounded placement + the mate graph) plus the
         *     standard views to project and the drawing scale. geometry is the sole evaluator:
         *     it solves the assembly ONCE (``solve_assembly`` — each unique part evaluated
         *     once, the mate graph solved to per-instance world placements), places every
         *     bodied instance at its SOLVED world pose, composes them into one compound, and
         *     runs exact HLR (``project_view``) per requested view. No kernel/OCCT type crosses
         *     the boundary — the response is the same pure-pydantic :class:`ProjectedViewEdge`
         *     list a part view emits. Deterministic (RESEARCH §9): the BLAS-pinned solve + the
         *     canonical HLR edge order yield byte-identical projected edges for the same request,
         *     in-process AND across an interpreter restart.
         */
        EvaluateAssemblyDrawingViewsRequest: {
            /** @description The assembly graph to project (reused VERBATIM — instances + mates + version); geometry solves it with the SAME solve_assembly the evaluate/interference/export routes use */
            assembly: components["schemas"]["EvaluateAssemblyRequest"];
            /**
             * @description Drawing scale of every view that has none in `view_scales`
             * @default {
             *       "denominator": 1,
             *       "numerator": 1
             *     }
             */
            scale: components["schemas"]["ViewScale"];
            /**
             * View Scales
             * @description The scale of each view that has its own, keyed by its index in `views`; every other view is drawn at `scale`.
             */
            view_scales?: {
                [key: string]: components["schemas"]["ViewScale"];
            };
            /**
             * Views
             * @description The standard views to project (subset of front/top/right/iso); processed and returned in request order, bounded by MAX_DRAWING_VIEWS (work bound, audit G2). `flat_pattern` / `section` are part-body view kinds — a typed per-view error for an assembly (§7)
             */
            views: ("front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials")[];
        };
        /**
         * EvaluateAssemblyDrawingViewsResult
         * @description Per-view projected geometry for an assembly, plus the solve context (§7).
         *
         *     ``views`` carries one :class:`DrawingViewResult` per requested view, in request
         *     order — each either the assembly's canonically-ordered visible+hidden 2D edges
         *     (the union of every placed instance's silhouettes, hidden lines where one
         *     instance occludes another) or a typed per-view error (``view_projection_failed``
         *     for an HLR failure, ``assembly_view_unsupported_projection`` for a flat_pattern /
         *     section view kind). ``assembly_error`` is set ONLY when NO instance produced a
         *     body (nothing to project); ``views`` is then empty (the assembly analog of the
         *     part ``part_error``). ``status`` / ``diagnosis`` / ``instance_errors`` /
         *     ``mate_errors`` echo the SAME solve context ``evaluate_assembly`` reports, so a
         *     bad instance or mate is a typed per-entry error inside a 200 — never a 500, never
         *     a silently-empty view (design §4/§7).
         */
        EvaluateAssemblyDrawingViewsResult: {
            /** @description Set when NO instance produced a body (nothing to project); `views` is then empty (the assembly analog of the part `part_error`) */
            assembly_error?: components["schemas"]["FeatureError"] | null;
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /** @description Under/over-constrained diagnosis, or null */
            diagnosis?: components["schemas"]["AssemblySolveDiagnosis"] | null;
            /** @description The parts drawn without some of their features, which failed or wait for one that did. Omitted when every part is whole. */
            incomplete?: components["schemas"]["OmittedOccurrences"] | null;
            /**
             * Instance Errors
             * @description Per-instance body-evaluation failures (a bodyless part is DROPPED from the projection, the rest still project) — typed, never a 500
             */
            instance_errors?: components["schemas"]["InstanceEvaluationError"][];
            /**
             * Mate Errors
             * @description Per-mate resolution failures dropped from the solve (design §4)
             */
            mate_errors?: components["schemas"]["MateEvaluationError"][];
            /**
             * Status
             * @description The mate-solve status (echoes the evaluate route, design §4)
             * @enum {string}
             */
            status: "well_constrained" | "under_constrained" | "over_constrained" | "conflicting" | "not_converged";
            /**
             * Version
             * @description Echoed back; cache/correlation key
             */
            version: number;
            /**
             * Views
             * @description One result per requested view, in request order (empty when `assembly_error` is set)
             */
            views?: components["schemas"]["DrawingViewResult"][];
        };
        /**
         * EvaluateAssemblyRequest
         * @description Evaluate an assembly graph to solved placements + shared meshes (§4).
         *
         *     A rigid sub-assembly rides NESTED (``EvaluatedInstance.sub_assembly``):
         *     geometry solves it in its own frame, then moves it as one body. A mate may
         *     name a part inside a sub-assembly by its occurrence id (``occurrence_id``).
         *     Deterministic (RESEARCH §9): the same request yields an identical
         *     result — bitwise-stable mesh ids AND solved transforms — in-process and
         *     across an interpreter restart.
         */
        EvaluateAssemblyRequest: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Instances
             * @description The assembly's instances (result order preserved), bounded by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)
             */
            instances: components["schemas"]["EvaluatedInstance"][];
            /**
             * Linear Deflection
             * @description Presentation tessellation parameter (mm), never persisted. Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /**
             * Mates
             * @description The mate graph; processed in order_index order (determinism), bounded by MAX_ASSEMBLY_MATES (work bound, audit G2)
             */
            mates?: components["schemas"]["EvaluatedMate"][];
            /**
             * Mirrors
             * @description Component mirrors (ASM-MIRROR-COMPONENT), placed after the patterns in order_index order. Omitted while empty.
             */
            mirrors?: components["schemas"]["EvaluatedMirror"][];
            /**
             * Part Copies
             * @description Parts that are copies of others: a reference picked on one is read on the other (:mod:`loft_wire.part_copies`). Omitted while empty.
             */
            part_copies?: components["schemas"]["PartCopy"][];
            /**
             * Patterns
             * @description Component patterns (ASM-A3), expanded after the solve in order_index order. Omitted while empty, so a request without patterns dumps exactly as before they existed.
             */
            patterns?: components["schemas"]["EvaluatedPattern"][];
            /**
             * Version
             * @description Echoed back; cache/correlation key
             */
            version: number;
        };
        /**
         * EvaluateAssemblyResult
         * @description Per-instance shared-mesh + solved transform, plus the analytic roll-up (§4).
         *
         *     The output is per-instance ``{content-addressed mesh, solved transform}``,
         *     NOT a baked combined GLB (design §4): the viewport instances the shared part
         *     meshes with the solved transforms (r3f instancing). ``properties`` /
         *     ``bounding_box`` are a closed-form roll-up over instances (Σ volumes,
         *     mass-weighted centroid, transformed-bbox union — no re-meshing, no boolean),
         *     ``None`` when no instance produced a body. A feature/mate failure is a 200
         *     with typed per-entry errors; the envelope stays reserved for
         *     transport/validation failures (design §4).
         */
        EvaluateAssemblyResult: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /** @description Combined assembly AABB (transformed-bbox union) */
            bounding_box?: components["schemas"]["BoundingBox"] | null;
            /** @description Remaining DOF + offending mate ids; None for a clean well_constrained solve (design §2.4) */
            diagnosis?: components["schemas"]["AssemblySolveDiagnosis"] | null;
            /**
             * Holds
             * @description Each component of this assembly held on a face: found, or why not. The placements above already follow. Omitted while empty.
             */
            holds?: components["schemas"]["HoldStatus"][];
            /**
             * In Context
             * @description Each in-context link whose context is this assembly (ASM-A3-IN-CONTEXT): resolved, or why not. The meshes above already use the resolved values. Omitted while empty.
             */
            in_context?: components["schemas"]["InContextStatus"][];
            /** @description The parts that are placed WITHOUT some of their features, which failed, by part, with how many occurrences each. Omitted when every placed part is whole. */
            incomplete?: components["schemas"]["OmittedOccurrences"] | null;
            /**
             * Instances
             * @description One row per placed part, in request order; a sub-assembly contributes a row per part inside it (with a `path`), depth first
             */
            instances: components["schemas"]["InstancePlacementResult"][];
            /**
             * Joint States
             * @description Solved position of each joint mate. Omitted while empty, so an assembly without joints dumps exactly as before joints existed.
             */
            joint_states?: components["schemas"]["JointState"][];
            /**
             * Mate Errors
             * @description Per-mate resolution failures (dropped from the solve, §4)
             */
            mate_errors?: components["schemas"]["MateEvaluationError"][];
            /**
             * Mirror States
             * @description Each component mirror of this assembly: the twins it placed, which copies are not mirror images, or why it placed none. Omitted while empty.
             */
            mirror_states?: components["schemas"]["MirrorState"][];
            /** @description The parts that produced no body, by part, with how many occurrences each — exactly those an export of this assembly leaves out (ASM-FAILED-PART-API). Omitted when every occurrence has a body. */
            omitted?: components["schemas"]["OmittedOccurrences"] | null;
            /**
             * Pattern States
             * @description Each component pattern of this assembly: how many it placed per seed, or why it placed none. Omitted while empty.
             */
            pattern_states?: components["schemas"]["PatternCount"][];
            /** @description Combined assembly mass properties (roll-up, §4) */
            properties?: components["schemas"]["ShapeProperties"] | null;
            /**
             * Status
             * @description Assembly-level solve outcome
             * @enum {string}
             */
            status: "well_constrained" | "under_constrained" | "over_constrained" | "conflicting" | "not_converged";
            /**
             * Sub Assemblies
             * @description Solved pose of each top-level sub-assembly instance; its parts are in `instances` with a `path`. Omitted while empty.
             */
            sub_assemblies?: components["schemas"]["SubAssemblyPlacement"][];
            /**
             * Sub Assembly Faults
             * @description Sub-assemblies, at any depth, whose own mates or patterns failed: `status` and `mate_errors` cover this assembly's own mates only, so a `well_constrained` assembly with an entry here is not sound. Omitted while empty.
             */
            sub_assembly_faults?: components["schemas"]["SubAssemblyFault"][];
            /** Version */
            version: number;
        };
        /**
         * EvaluateDrawingViewsRequest
         * @description Project a part into its requested standard drawing views (design §1.2/§4).
         *
         *     documents sends INTENT — the referenced part's ordered, rollback-applied
         *     feature prefix (reusing the feature-tree §4 contract VERBATIM, so geometry
         *     stays the sole evaluator and no kernel body crosses) plus the standard views to
         *     project, the drawing scale, and (optionally) the drawing's dimensions to
         *     measure. geometry evaluates the part body ONCE (``evaluate_tree``) then runs
         *     exact HLR per requested view AND measures each dimension off the SAME exact body
         *     (design §3.1 — model-true, never the projection). Deterministic (RESEARCH §9):
         *     the same request yields byte-identical projected edges + measured values,
         *     in-process AND across an interpreter restart.
         */
        EvaluateDrawingViewsRequest: {
            /**
             * Dimensions
             * @description Dimensions to measure against the evaluated body, each tagged with its view (design §3/§5), bounded by MAX_DRAWING_DIMENSIONS (work bound, audit G2). Empty (the default) → no measurement and the response is projected edges only, byte-for-byte the slice-#3 behavior (fully backward-compatible).
             */
            dimensions?: components["schemas"]["DrawingDimensionInput"][];
            /**
             * Features
             * @description The part's ordered feature prefix (feature-tree §4 contract), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Members
             * @description The part's plugin members (HOUSE-DRAWINGS): a plan finds its floor, openings and framing by role. Empty: a plan is cut 48 in above the part's lowest point and draws no strings.
             */
            members?: components["schemas"]["DrawingMember"][];
            /**
             * Part Id
             * Format: uuid
             * @description The referenced part's identity (echoed)
             */
            part_id: string;
            /** @description What the drawn part's bodies are made of; geometry returns the material's name and the measured mass. Null = not asked for. */
            part_materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * @description Drawing scale of every view that has none in `view_scales`
             * @default {
             *       "denominator": 1,
             *       "numerator": 1
             *     }
             */
            scale: components["schemas"]["ViewScale"];
            /**
             * Section Params
             * @description Per-view section parameters, keyed by the INDEX into `views` of each `section` view (drawings-section.md §1). The `section` view at `views[i]` takes its cutting plane + flip from `section_params[i]`; a `section` view with no matching entry resolves to a typed `section_params_missing` (never a crash). Keyed PER-VIEW (not a single request-level value) so params bind to a SPECIFIC view and more than one section view is representable. Empty (the default) → no section view: a non-section request carries an empty map and behaves byte-for-byte as the pre-section state.
             */
            section_params?: {
                [key: string]: components["schemas"]["SectionViewParams"];
            };
            /**
             * Tree Version
             * @description Echoed back; cache/correlation key
             */
            tree_version: number;
            /**
             * View Ids
             * @description The stored ids of `views`, in the same order; each result echoes its own as `view_id`. Empty: the projection alone names a view.
             */
            view_ids?: string[];
            /**
             * View Scales
             * @description The scale of each view that has its own, keyed by its index in `views`; every other view is drawn at `scale`.
             */
            view_scales?: {
                [key: string]: components["schemas"]["ViewScale"];
            };
            /**
             * Views
             * @description The views to project, in request order; bounded by MAX_DRAWING_VIEWS (work bound, audit G2 — HLR runs per view).
             */
            views: ("front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials")[];
        };
        /**
         * EvaluateDrawingViewsResult
         * @description Per-view projected geometry for a part, with an honest whole-part failure
         *     channel (design §1.5/§4).
         *
         *     ``views`` carries one :class:`DrawingViewResult` per requested view, in request
         *     order — each either its canonically-ordered 2D edges or a typed per-view
         *     projection error. ``part_error`` is set ONLY when the part tree produced no
         *     body: nothing to project, so ``views`` is empty and the failing feature's error
         *     rides here (the analog of the assembly per-instance ``no_body``). A feature/HLR
         *     failure is a 200 with a typed error, never a 500 — the py-kit error envelope
         *     stays reserved for transport/validation failures of this call itself.
         */
        EvaluateDrawingViewsResult: {
            /**
             * Dimensions
             * @description One measured result per requested dimension, in request order (design §3/§5). Empty when no dimensions were requested or when `part_error` is set (no body to measure against).
             */
            dimensions?: components["schemas"]["MeasuredDimensionResult"][];
            /** @description For a drawing of an assembly: the parts drawn without some of their features, then those left out because they have no body. */
            incomplete_parts?: components["schemas"]["OmittedOccurrences"] | null;
            /**
             * Mass G
             * @description Measured mass (g); null when a body has no material
             */
            mass_g?: number | null;
            /**
             * Material
             * @description Name of the part's material ('Steel / Brass' when its bodies differ); null when none is assigned
             */
            material?: string | null;
            /** @description Set when the part evaluated to no body (nothing to project or measure); `views` and `dimensions` are then empty (design §4) */
            part_error?: components["schemas"]["FeatureError"] | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /** @description Set when some of the part's features failed or wait for one that did: the views and dimensions show the part without them (none at all when `part_error` is set too). Omitted for a whole part. */
            part_incomplete?: components["schemas"]["FeatureError"] | null;
            /** Tree Version */
            tree_version: number;
            /**
             * Views
             * @description One result per requested view, in request order (empty when `part_error` is set)
             */
            views?: components["schemas"]["DrawingViewResult"][];
        };
        /**
         * EvaluateTreeRequest
         * @description Evaluate an ordered, validated, current-version feature list (§4.2).
         *
         *     Documents applies the rollback bar BEFORE sending.
         */
        EvaluateTreeRequest: {
            /**
             * Features
             * @description Ordered prefix (rollback already applied), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Linear Deflection
             * @description Presentation parameter (mm), NEVER persisted per feature (design §8.3). Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /** @description What the part's bodies are made of (docs/design/materials.md): a document default plus per-body overrides. Omitted / null = no material, so the result reports NO mass (absent, not zero). Unlike length units — presentation metadata the kernel never sees — material is an INPUT to evaluation, because mass is derived from it. */
            materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Tree Version
             * @description The part tree_version documents composed this request from. Echoed back on the result as the PROVENANCE stamp of the returned body.
             */
            tree_version: number;
        };
        /**
         * EvaluateTreeResult
         * @description Statuses plus object-storage references — never kernel types, never
         *     inline meshes (§4.1). A feature failure is a 200 with per-feature errors;
         *     the envelope stays reserved for transport/validation failures (§4.3).
         */
        EvaluateTreeResult: {
            /**
             * Bodies
             * @description Per-body lump count of the last-good body set (§MB-4), tree-ordered by the feature that created each body. Lets a consumer flag a multi-lump (disjoint-union / multi-solid-import) body the whole-part `properties.topology.shells` aggregate cannot distinguish. Additive: absent/empty for a tree with no body-affecting feature.
             */
            bodies?: components["schemas"]["BodyLumpInfo"][];
            /**
             * Features
             * @description Same order as the request
             */
            features: components["schemas"]["FeatureResult"][];
            /**
             * Last Good Feature Id
             * @description The last feature that built. Earlier ones may have failed: read `features` for what the artifact leaves out
             */
            last_good_feature_id: string | null;
            /**
             * Mesh Glb Id
             * @description Content-addressed artifact key (sha256:<hex>) of the LAST-GOOD body mesh; fetch via the geometry service's GET /api/v1/meshes/{mesh_glb_id} (interim §7.8 path — the key becomes the object-storage key when that successor lands)
             */
            mesh_glb_id: string | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /** @description Mass properties of the last-good body */
            properties: components["schemas"]["ShapeProperties"] | null;
            /**
             * Tree Version
             * @description PROVENANCE: the part tree_version this result — every `features` status, `mesh_glb_id`, and `properties` — was BUILT FROM (echoed from the request documents composed off that exact tree). A consumer compares it against the part's current `PartResponse.tree_version` (the shared `is_stale_for_tree` rule) to know whether the body it is displaying still reflects the tree, instead of inferring currency from whether a request is in flight.
             */
            tree_version: number;
        };
        /**
         * EvaluatedFeatureInput
         * @description One ordered entry of an evaluation request.
         */
        EvaluatedFeatureInput: {
            /** Feature */
            feature: components["schemas"]["DatumFeature"] | components["schemas"]["SketchFeature"] | components["schemas"]["Sketch3DFeature"] | components["schemas"]["ExtrudeFeature"] | components["schemas"]["RevolveFeature"] | components["schemas"]["SweepFeature"] | components["schemas"]["PipeFeature"] | components["schemas"]["RibFeature"] | components["schemas"]["LoftFeature"] | components["schemas"]["FilletFeature"] | components["schemas"]["ChamferFeature"] | components["schemas"]["ShellFeature"] | components["schemas"]["DraftFeature"] | components["schemas"]["HoleFeature"] | components["schemas"]["PatternFeature"] | components["schemas"]["MirrorFeature"] | components["schemas"]["ImportFeature"] | components["schemas"]["SheetMetalBaseFlangeFeature"] | components["schemas"]["SheetMetalEdgeFlangeFeature"] | components["schemas"]["SheetMetalHemFeature"] | components["schemas"]["SheetMetalCornerReliefFeature"] | components["schemas"]["BooleanFeature"];
            /**
             * Id
             * Format: uuid
             * @description Feature identity for refs + result keying
             */
            id: string;
            /** @description Set by documents when this feature's inputs could not be resolved (`parameter_value_invalid`, `parameter_unresolved`). Geometry does not build the feature: its result is this error, and later features build against the body before it. Null (omitted) for a buildable feature. */
            input_error?: components["schemas"]["FeatureError"] | null;
            /**
             * Naming Id
             * @description The id this feature had in the part it was copied from, when its faces were first named. Digests inside face names are computed from it, so a copy's stored picks still match. Null (omitted): its own id.
             */
            naming_id?: string | null;
        };
        /**
         * EvaluatedInstance
         * @description One assembly instance as the evaluator sees it (design §4).
         *
         *     ``part_key`` is the DEDUP key — ``f"{ref_document_id}@{version-or-tip}"`` —
         *     so two instances of the SAME part evaluate once and share one
         *     content-addressed mesh (the central perf win, design §4 step 1). ``features``
         *     is the part's ordered feature prefix (reuses the feature-tree §4 contract
         *     VERBATIM), so geometry stays the sole evaluator and documents sends intent,
         *     never a kernel body. ``placement`` is the authored seed pose the solver
         *     starts from; ``grounded`` fixes it at that pose (0 DOF — the solver anchor).
         */
        EvaluatedInstance: {
            /** @description Set when the part is a library fastener (FASTENER-LIBRARY): its designation and thread. Omitted otherwise. */
            fastener?: components["schemas"]["FastenerInfo"] | null;
            /**
             * Features
             * @description The part's ordered feature prefix (feature-tree §4 contract), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Grounded
             * @description Fix this instance at its placement (0 DOF) — the solver anchor; an assembly with none grounded floats (under_constrained, §1.2)
             * @default false
             */
            grounded: boolean;
            /** @description The face this component is held on, if any: it then moves with that component, and `placement` is only where it stands without it */
            hold?: components["schemas"]["ComponentHold"] | null;
            /**
             * Instance Id
             * Format: uuid
             * @description Instance identity (result keying)
             */
            instance_id: string;
            /** @description The instanced PART's material assignment (docs/design/materials.md), forwarded verbatim into that part's evaluation so the assembly rolls up a real mass. Null = the part has no material, so it contributes no mass and the assembly total is null (never zero). Two instances share a part_key and therefore a part, so they share this. */
            materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * Name
             * @description Human-readable instance name ('Bracket <1>'), threaded into the STEP export as the PRODUCT name so a Loft->STEP->Loft round trip preserves part identity instead of writing the instance UUID (FINDINGS #7). Optional: evaluate/interference ignore it; the export path falls back to the instance id when absent (a nameless request stays valid).
             */
            name?: string | null;
            /**
             * Part Key
             * @description Dedup key f'{ref_document_id}@{version-or-tip}': instances sharing it evaluate once and share one content-addressed mesh (§4)
             */
            part_key: string;
            /**
             * @description Authored seed pose (§2.3)
             * @default {
             *       "orientation": {
             *         "w": 1,
             *         "x": 0,
             *         "y": 0,
             *         "z": 0
             *       },
             *       "position": {
             *         "x": 0,
             *         "y": 0,
             *         "z": 0
             *       }
             *     }
             */
            placement: components["schemas"]["Placement"];
            /** @description Set when this instance is a RIGID SUB-ASSEMBLY: that assembly's own evaluation request (its instances and mates, nested to any depth). Geometry solves it in its own frame first, then places it as one rigid body (SolidWorks' rigid sub-assembly); its parts come back as occurrences (see `occurrence_id`). `features` is ignored and should be empty. Omitted for a part instance, so a request without sub-assemblies dumps exactly as before they existed. */
            sub_assembly?: components["schemas"]["EvaluateAssemblyRequest"] | null;
        };
        /**
         * EvaluatedMate
         * @description One mate plus the persisted-row identity the solver + diagnosis need.
         *
         *     ``mate_id`` names the mate in the diagnosis (offending / redundant sets) and
         *     in a per-mate resolution error; ``order_index`` fixes the deterministic
         *     processing order (design §2.2). ``mate`` is the discriminated
         *     :data:`Mate` union member. Mirrors :class:`MateResponse` minus the
         *     assembly id (the request already scopes one assembly).
         */
        EvaluatedMate: {
            /**
             * Mate
             * @description The mate (discriminated on `type`)
             */
            mate: components["schemas"]["CoincidentMate"] | components["schemas"]["ConcentricMate"] | components["schemas"]["DistanceMate"] | components["schemas"]["AngleMate"] | components["schemas"]["LockMate"] | components["schemas"]["JointMate"];
            /**
             * Mate Id
             * Format: uuid
             * @description Persisted mate id (names it in diagnosis)
             */
            mate_id: string;
            /**
             * Order Index
             * @description Deterministic processing order (design §2.2)
             */
            order_index: number;
        };
        /**
         * EvaluatedMirror
         * @description One mirror as the evaluator sees it: its stored id names its twins.
         */
        EvaluatedMirror: {
            mirror: components["schemas"]["ComponentMirror"];
            /**
             * Mirror Id
             * Format: uuid
             */
            mirror_id: string;
            /**
             * Order Index
             * @description Expansion order (determinism)
             */
            order_index: number;
        };
        /**
         * EvaluatedPattern
         * @description One pattern as the evaluator sees it: its stored id names its copies.
         */
        EvaluatedPattern: {
            /**
             * Order Index
             * @description Expansion order (determinism)
             */
            order_index: number;
            /** Pattern */
            pattern: components["schemas"]["LinearComponentPattern"] | components["schemas"]["CircularComponentPattern"] | components["schemas"]["HoleComponentPattern"];
            /**
             * Pattern Id
             * Format: uuid
             */
            pattern_id: string;
        };
        /**
         * ExportAssemblyRequest
         * @description Evaluate an assembly graph and export it as one multi-instance CAD file.
         *
         *     Extends :class:`EvaluateAssemblyRequest` (the solver runs the identical
         *     evaluate pipeline — same solved world placements), adding only the export
         *     ``format`` and the STL faceting parameter. STEP exports the exact B-rep as
         *     **AP214 product structure**: every instance that produced a body becomes a
         *     named PRODUCT positioned at its SOLVED world placement, so a downstream tool
         *     (or a re-import) recovers each part traceable to its instance. The three
         *     mesh formats bake the solved placements in, and differ in how much of the
         *     structure survives: **3MF keeps one NAMED OBJECT per instance** (the closest
         *     a mesh format gets to the STEP product structure), while STL and GLB flatten
         *     to a single faceted compound. Byte-deterministic for identical requests
         *     (RESEARCH §9): the STEP creation timestamp is pinned kernel-side, the
         *     assembly's per-occurrence ids are canonicalized, and 3MF's per-object UUIDs
         *     are pinned, so the same graph in yields identical bytes out, in-process and
         *     across an interpreter restart.
         */
        ExportAssemblyRequest: {
            /**
             * Angular Deflection
             * @description Facet angular deflection (rad) between adjacent segments for STL and 3MF; ignored for STEP (exact B-rep), and fixed service-wide for GLB. Floored at MIN_ANGULAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            angular_deflection: number;
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Format
             * @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, meters and Y-up per the glTF spec - the same payload the viewport is served)
             * @enum {string}
             */
            format: "step" | "stl" | "3mf" | "glb";
            /**
             * Instances
             * @description The assembly's instances (result order preserved), bounded by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)
             */
            instances: components["schemas"]["EvaluatedInstance"][];
            /**
             * Linear Deflection
             * @description Presentation tessellation parameter (mm), never persisted. Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /**
             * Mates
             * @description The mate graph; processed in order_index order (determinism), bounded by MAX_ASSEMBLY_MATES (work bound, audit G2)
             */
            mates?: components["schemas"]["EvaluatedMate"][];
            /**
             * Mirrors
             * @description Component mirrors (ASM-MIRROR-COMPONENT), placed after the patterns in order_index order. Omitted while empty.
             */
            mirrors?: components["schemas"]["EvaluatedMirror"][];
            /**
             * Name
             * @description The assembly's human-readable document name. Names the exported STEP's ROOT PRODUCT and the download filename; omitted / null falls back to the assembly id. Export-only (see DocumentName): a name must never be an input to the solve.
             */
            name?: string | null;
            /**
             * Part Appearances
             * @description The colors of the parts (APPEARANCE-ASSEMBLY-MIXED), one entry per part_key, at any depth. Parts left out carry no color. The gateway fills it in from the stored parts when it is omitted.
             */
            part_appearances?: components["schemas"]["PartAppearances"][];
            /**
             * Part Copies
             * @description Parts that are copies of others: a reference picked on one is read on the other (:mod:`loft_wire.part_copies`). Omitted while empty.
             */
            part_copies?: components["schemas"]["PartCopy"][];
            /**
             * Patterns
             * @description Component patterns (ASM-A3), expanded after the solve in order_index order. Omitted while empty, so a request without patterns dumps exactly as before they existed.
             */
            patterns?: components["schemas"]["EvaluatedPattern"][];
            /**
             * Version
             * @description Echoed back; cache/correlation key
             */
            version: number;
        };
        /**
         * ExportRequest
         * @description Build a parametric shape and export it as a downloadable CAD file.
         *
         *     STEP exports the exact B-rep — the deflection fields are meaningless for
         *     it and ignored. STL, 3MF and GLB are faceted approximations; their quality
         *     fields default to the tessellation defaults so the exported mesh matches
         *     what the viewport shows. GLB is in fact the *identical* payload the
         *     viewport receives, which is why it takes ``linear_deflection`` only (the
         *     angular setting is fixed service-wide on the tessellation path).
         */
        ExportRequest: {
            /**
             * Angular Deflection
             * @description Facet angular deflection (rad) between adjacent segments for STL and 3MF; ignored for STEP (exact B-rep), and fixed service-wide for GLB so an exported GLB is byte-identical to the viewport mesh. Floored at MIN_ANGULAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            angular_deflection: number;
            /**
             * Format
             * @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, meters and Y-up per the glTF spec - the same payload the viewport is served)
             * @enum {string}
             */
            format: "step" | "stl" | "3mf" | "glb";
            /**
             * Linear Deflection
             * @description Facet linear deflection (mm) for STL / 3MF / GLB, same semantics as tessellation; ignored for STEP (exact B-rep). Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /**
             * Params
             * @description Parameters of the selected shape kind
             */
            params: components["schemas"]["BoxParams"] | components["schemas"]["CylinderParams"];
            /**
             * Shape
             * @description Shape kind; must match the params model
             * @enum {string}
             */
            shape: "box" | "cylinder";
        };
        /**
         * ExportTreeRequest
         * @description Evaluate a feature tree and export its LAST-GOOD body as a CAD file.
         *
         *     Extends :class:`EvaluateTreeRequest` — the SAME ordered, rollback-applied
         *     feature list the evaluate endpoint takes (DRY: one tree contract,
         *     evaluated then exported) — with the export format selection. The geometry
         *     service reuses the evaluate-tree dispatch to produce the body, then exports
         *     THAT body (never a re-modeled shape).
         *
         *     STEP exports the exact B-rep, so the deflection fields are meaningless for
         *     it and ignored. STL, 3MF and GLB are faceted approximations;
         *     ``linear_deflection`` (inherited) and ``angular_deflection`` default to the
         *     tessellation defaults so the exported mesh matches what the viewport shows.
         *
         *     If the tree produces no body — a strict-prefix failure (§4.3) or a tree
         *     with no body-affecting feature — export is a clean error, never a file:
         *     the geometry service answers a 422 ``tree_export_failed`` envelope, not a
         *     partial download.
         */
        ExportTreeRequest: {
            /**
             * Angular Deflection
             * @description Facet angular deflection (rad) between adjacent segments for STL and 3MF; ignored for STEP (exact B-rep), and fixed service-wide for GLB. Floored at MIN_ANGULAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            angular_deflection: number;
            /**
             * Appearances
             * @description The part's body appearances (APPEARANCE): each colors the body its id created. EXPORT-only: a color is never an input to geometry.
             */
            appearances?: components["schemas"]["BodyAppearance"][];
            /**
             * Body Names
             * @description The part's named bodies (BODY-NAMES): each names the STEP solids of the body its id created. A body left out keeps no name of its own. EXPORT-only, like `name`: a name is never an input to geometry.
             */
            body_names?: components["schemas"]["BodyName"][];
            /**
             * Face Appearances
             * @description The part's face appearances (APPEARANCE-PER-FACE): each overrides the color of the body it is on. Never an input to geometry.
             */
            face_appearances?: components["schemas"]["FaceAppearance"][];
            /**
             * Features
             * @description Ordered prefix (rollback already applied), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Format
             * @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, meters and Y-up per the glTF spec - the same payload the viewport is served)
             * @enum {string}
             */
            format: "step" | "stl" | "3mf" | "glb";
            /**
             * Linear Deflection
             * @description Presentation parameter (mm), NEVER persisted per feature (design §8.3). Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /** @description What the part's bodies are made of (docs/design/materials.md): a document default plus per-body overrides. Omitted / null = no material, so the result reports NO mass (absent, not zero). Unlike length units — presentation metadata the kernel never sees — material is an INPUT to evaluation, because mass is derived from it. */
            materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * Name
             * @description The part's human-readable document name. Names the exported STEP PRODUCT / 3MF object and the download filename; omitted / null falls back to the part id. EXPORT-only on purpose (see DocumentName) — it is not on EvaluateTreeRequest, because a name must never be an input to geometry.
             */
            name?: string | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Tree Version
             * @description The part tree_version documents composed this request from. Echoed back on the result as the PROVENANCE stamp of the returned body.
             */
            tree_version: number;
        };
        /**
         * ExtrudeFeature
         * @description ``{"type": "extrude", "version": 1, "params": {...}}`` envelope.
         */
        ExtrudeFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["ExtrudeParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "extrude";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * ExtrudeParamsV1
         * @description Linear extrusion of an earlier sketch feature's profile.
         *
         *     With a nonzero ``twist_angle_deg`` it is a TWISTED extrusion: the profile
         *     rotates uniformly about an axis parallel to the extrusion direction while it
         *     travels, so every point of it traces a true helix and the far-end section is
         *     the profile rotated by the full twist (docs/design/twisted-extrude.md).
         *
         *     **The extrude twist is DEPRECATED (read-only legacy).** Twist is authored
         *     on :class:`SweepParamsV1` (``twist_angle_deg``, "twist along path" as in
         *     Fusion 360 and SolidWorks). These two fields stay so that every stored
         *     twisted extrude loads and rebuilds exactly as before, but a write that
         *     sets or changes one is refused (:mod:`loft_wire.legacy_twist`); a twisted
         *     sweep along the matching straight path builds the SAME solid.
         *     Both fields are additive-optional, null by default and OMITTED from a dump
         *     while null, so an extrude with no twist serializes byte-for-byte as it did
         *     before they existed (stored row, response, rebuild-cache key) and rebuilds
         *     on the unchanged prism path — no ``param_version`` bump. A client that edits
         *     a stored twisted extrude must carry both fields through unchanged.
         */
        ExtrudeParamsV1: {
            /**
             * Cut Bodies
             * @description CUT only: the bodies the cut removes material from (Fusion 360's Objects To Cut, SolidWorks' Feature Scope). "all" cuts every body the tool meets, found on each rebuild (what a new cut stores); a list of bodies, each by its base feature, cuts exactly those, and one the tool misses is `cut_removed_nothing` pinned to it. Absent (every cut saved before Objects To Cut) cuts the ACTIVE body only, as it always did. Must be absent on an add.
             */
            cut_bodies?: "all" | components["schemas"]["FeatureRef"][] | null;
            /**
             * Direction
             * @default normal
             * @enum {string}
             */
            direction: "normal" | "reverse";
            /**
             * Distance Mm
             * @description Extrusion depth (mm)
             */
            distance_mm: number;
            /**
             * Extent
             * @description How far the extrude reaches on each side of the sketch plane. `one_side` (absent; every extrude stored before the field existed) sweeps `distance_mm` along `direction`. `symmetric` sweeps `distance_mm / 2` each way, so the distance is the WHOLE length (SolidWorks Mid Plane, Onshape and Fusion Symmetric); `direction` then changes no geometry, only which cap is `start` and which `end` (as one-sided). `through_all` (cut only) cuts along `direction` through every body, `through_all_both` (cut only) through everything on both sides, both measured from the bodies at every rebuild; `to_next` runs along `direction` to the next face (an add stops on reaching a body, a cut on leaving material: `extent_no_next` when there is none); `to_face` runs to the plane of `to_face`, toward the side it lies on (`extent_face_unreachable` when the plane crosses the profile or is parallel to the extrusion). `distance_mm` is kept but unused by the last four. Not combinable with the legacy twist (422). `one_side` is not serialized, so stored rows stay byte-identical.
             * @enum {string}
             */
            extent?: "one_side" | "symmetric" | "through_all" | "through_all_both" | "to_next" | "to_face";
            /**
             * Merge
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behavior / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
             * @default true
             */
            merge: boolean;
            /**
             * Operation
             * @enum {string}
             */
            operation: "add" | "cut";
            /** @description Must resolve to an EARLIER sketch feature (design §2.2) */
            profile: components["schemas"]["FeatureRef"];
            /**
             * To Face
             * @description With `extent: "to_face"` (required then, refused otherwise): the plane the extrude runs to, as an origin datum plane, an earlier `datum` feature or a picked planar face (the midplane side's forms). A picked face is taken as its whole plane, as Fusion extends faces and Onshape takes a planar face's plane. Absent is not serialized.
             */
            to_face?: (components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"] | components["schemas"]["SubshapeRef"]) | null;
            /**
             * Twist Angle Deg
             * @description DEPRECATED, read-only legacy: kept so stored extrudes load and rebuild unchanged; creating or changing it is refused with `extrude_twist_deprecated` (use a Sweep's `twist_angle_deg`). Twist over the whole extrusion distance (degrees). The profile rotates uniformly about the twist axis as it travels, a true helical sweep. Positive is RIGHT-HANDED about the extrusion direction (a right-hand helix whichever way `direction` points); negative is left-handed. None (the default), 0, or any |twist| below 1e-9 deg is NO twist: it is normalized to absent, and the extrude is a plain prism, byte-identical to one with no twist. A twist too tight for the profile, or with too many turns for it to build in reasonable time, is a `twist_failed` rebuild error.
             */
            twist_angle_deg?: number | null;
            /** @description DEPRECATED with `twist_angle_deg` (read-only legacy). Where the twist axis pierces the sketch plane, in the profile sketch's own (x, y) mm; the axis runs parallel to the extrusion direction. None is the sketch origin; dropped when there is no twist. */
            twist_center?: components["schemas"]["Point2D"] | null;
        };
        /**
         * FaceAppearance
         * @description One face's appearance. It overrides its body's.
         */
        FaceAppearance: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description The body the face was named on, by the id of the feature or plugin member that created it, as in a body's appearance. It stays the same when that body is later joined to another
             */
            base_feature_id: string;
            /**
             * Color
             * @description The face's sRGB color, '#rrggbb'
             */
            color: string;
            /**
             * Digests
             * @description What each digest in topo_name stands for, as geometry reports it. Kept for a Loft older than `naming_ids`, which reads it when the part is copied; empty when the name has none
             */
            digests?: {
                [key: string]: string;
            };
            /**
             * Finish
             * @description The named finish (how the face is shaded), or 'custom'
             * @enum {string}
             */
            finish: "plastic" | "aluminium" | "steel" | "rubber" | "custom";
            /**
             * Look
             * @description The look it is drawn with in the realistic display style, by its key in the look library ('aluminum_anodized'); left out, the finish says it. Never changes mass or shape.
             */
            look?: string | null;
            /**
             * Topo Name
             * @description The face's persistent name, as geometry reports it
             */
            topo_name: string;
        };
        /**
         * FaceSelector
         * @description The faces to REMOVE (leave open) in a shell, named by stage-1 signatures.
         *
         *     Each ref is a :class:`SubshapeRef` — the SAME planar-face signature the
         *     ``on_face`` datum uses (topo-naming §4), resolved against the current body
         *     nearest-within-tolerance, exactly one or an honest error. The face
         *     signatures the geometry service resolves are the ones a pick UI echoes
         *     straight from ``/overlay`` (the sketch-on-face pick set).
         *
         *     DESIGN DECISION (v1, docs/GEOMETRY-QA.md 2026-07-13): an EMPTY ``refs`` list
         *     is a valid, meaningful selection — a **fully-enclosed hollow** (the standard
         *     "hollow but sealed" case: a closed shell with a uniform-thickness cavity and
         *     NO opening). A non-empty list opens exactly those faces. So — unlike the
         *     picked-EDGE selector, whose empty list is a request-validation 422 (an empty
         *     fillet is a silent no-op) — an empty picked-FACE list is a real operation and
         *     carries no ``min_length``. Duplicate refs that resolve to the same face
         *     collapse to one (idempotent) at resolution.
         */
        FaceSelector: {
            /**
             * Kind
             * @constant
             */
            kind: "faces";
            /**
             * Refs
             * @description The planar faces to leave OPEN (each a stage-1 face SubshapeRef resolved against the current body), bounded by MAX_SELECTOR_REFS (work bound, audit G2). EMPTY = a fully-enclosed hollow (no opening) — a valid selection, not a 422 (design decision).
             */
            refs?: components["schemas"]["SubshapeRef"][];
        };
        /**
         * FastenerInfo
         * @description What a library fastener part is: read from its feature tree, never
         *     stored beside it, so it cannot disagree with the body.
         */
        FastenerInfo: {
            /** Designation */
            designation: string;
            spec: components["schemas"]["FastenerSpec"];
            /** @description Null for a washer, which has none. */
            thread?: components["schemas"]["FastenerThread"] | null;
        };
        /**
         * FastenerMember
         * @description Marks a joint as holding one member of a bolted stack.
         */
        FastenerMember: {
            /**
             * Role
             * @enum {string}
             */
            role: "screw" | "head_washer" | "nut_washer" | "nut";
            /**
             * Stack Id
             * Format: uuid
             * @description The same for every member of one stack
             */
            stack_id: string;
        };
        /**
         * FastenerSpec
         * @description One fastener of the library: a type, a size and, for a screw or bolt, a
         *     length its standard lists.
         */
        FastenerSpec: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "socket_head_cap_screw" | "countersunk_screw" | "hex_bolt" | "hex_nut" | "plain_washer";
            /**
             * Length Mm
             * @description Nominal length under the head (mm), or of the whole screw when its head is countersunk: one the standard lists for the size. Required for a screw or bolt; null for a nut or washer.
             */
            length_mm?: number | null;
            /**
             * Size
             * @enum {string}
             */
            size: "m3" | "m4" | "m5" | "m6" | "m8" | "m10" | "m12";
        };
        /**
         * FastenerThread
         * @description A library fastener's thread, in its part's own frame (axis Z through the
         *     origin): what the clash check needs to tell a threaded engagement from a
         *     collision (ASM-FASTENER-CLASH).
         */
        FastenerThread: {
            /**
             * External
             * @description True on a screw's shank, false in a nut.
             */
            external: boolean;
            /**
             * Minor Max Mm
             * @description Largest 6H bore (ISO 965-2).
             */
            minor_max_mm: number;
            /**
             * Minor Min Mm
             * @description Smallest 6H bore (ISO 965-2).
             */
            minor_min_mm: number;
            /** Nominal Diameter Mm */
            nominal_diameter_mm: number;
            /** Pitch Mm */
            pitch_mm: number;
            /**
             * Z Max Mm
             * @description Where the thread ends along Z.
             */
            z_max_mm: number;
            /**
             * Z Min Mm
             * @description Where the thread starts along Z.
             */
            z_min_mm: number;
        };
        /**
         * FeatureEdgesSelector
         * @description ALL EDGES OF A FEATURE: every edge with at least one face in ``source``.
         *
         *     Fusion 360's rule fillet "All edges" of a selected feature, with the
         *     concave/convex filter of its Topology option: ``concave`` rounds a rib's
         *     roots, ``convex`` its top edges. Re-resolved each rebuild.
         */
        FeatureEdgesSelector: {
            /**
             * Convexity
             * @description Keep only inside corners (concave: roots), only outside corners (convex: tops), or both (all). Tangent (smooth) edges are never taken. Absent reads all.
             * @enum {string}
             */
            convexity?: "all" | "concave" | "convex";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "feature_edges";
            /** @description The features/faces whose edges are taken */
            source: components["schemas"]["EdgeRuleSide"];
        };
        /**
         * FeatureError
         * @description Why one feature failed to evaluate (§4.3).
         */
        FeatureError: {
            /**
             * Code
             * @description Machine-readable: "profile_not_closed", "boolean_failed", "reference_unresolved", ...
             */
            code: string;
            /**
             * Message
             * @description Human-readable, kernel detail sanitized
             */
            message: string;
            /** @description Typed over-constraint classification for the "sketch_conflicting" code: which constraints conflict vs. are redundant, so the sketcher reads the diagnosis by field instead of parsing ``message`` (BACKLOG #6). None for non-sketch-conflict errors. */
            sketch_diagnosis?: components["schemas"]["SketchConstraintDiagnosis"] | null;
            /**
             * Upstream Feature Id
             * @description Set when the root cause is an earlier feature's output
             */
            upstream_feature_id?: string | null;
        };
        /**
         * FeatureRef
         * @description A whole earlier feature of the same part (e.g. a sketch).
         */
        FeatureRef: {
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "feature";
        };
        /**
         * FeatureResult
         * @description Per-feature evaluation status. A failed feature is ``error`` and stops only
         *     what depends on it (RESEARCH §39): a dependent is ``skipped``, with the error
         *     ``waiting_for_feature`` whose ``upstream_feature_id`` is the feature that FAILED.
         *     ``suppressed`` (§4.3a) is a deliberate skip, which the tree UI shows dimmed.
         */
        FeatureResult: {
            /**
             * Cut Bodies
             * @description For every ok extrude, revolve, sweep, loft or pipe CUT, whatever its cut_bodies (absent included, so a stored cut reports its active body, and a plugin member's cut reports too): the bodies (by base feature id, tree order) it removed material from on this rebuild, which the dialog's Objects To Cut list shows. Absent for every other feature.
             */
            cut_bodies?: string[] | null;
            /**
             * Data
             * @description Typed per-feature payload for ok features that produce one (§7.10): solved sketch geometry today; future feature types add kind-tagged variants additively.
             */
            data?: (components["schemas"]["SolvedSketchData"] | components["schemas"]["SolvedSketch3DData"]) | null;
            error?: components["schemas"]["FeatureError"] | null;
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /** @description For an ok on_face datum: where its plane and its face are on this rebuild. Absent for every other feature. */
            seated_face?: components["schemas"]["SeatedFace"] | null;
            /**
             * Status
             * @enum {string}
             */
            status: "ok" | "error" | "skipped" | "suppressed";
            /** @description For an ok feature that names picked edges/faces: which tier re-found them on this rebuild, else null. A worst_tier other than 'exact' is a best-effort re-match: a warning, never a refusal. */
            subshape_resolution?: components["schemas"]["SubshapeResolutionSummary"] | null;
            /** @description A non-fatal finding on an ok feature: today a fillet or chamfer RULE that found no edge on this rebuild and left the body unchanged (rule_no_edges). Absent when there is nothing to say. */
            warning?: components["schemas"]["FeatureWarning"] | null;
        };
        /**
         * FeatureWarning
         * @description A non-fatal finding on an ``ok`` feature, for the tree and the dialog.
         *
         *     ``rule_no_edges``: a fillet/chamfer rule found no edge on this rebuild, so
         *     the feature left the body unchanged. Expected after some edits (the ribs it
         *     named were deleted), and never silent.
         */
        FeatureWarning: {
            /**
             * Code
             * @constant
             */
            code: "rule_no_edges";
            /** Message */
            message: string;
        };
        /**
         * FilletFeature
         * @description ``{"type": "fillet", "version": 1, "params": {...}}`` envelope.
         */
        FilletFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["FilletParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "fillet";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * FilletParamsV1
         * @description Round selected edges of the current body chain with a constant radius.
         *
         *     ``edges`` is a geometric :class:`EdgeSelector` predicate over the body that
         *     exists at this feature's point in the tree — NOT a topological-naming
         *     reference (design §2.4; that is Phase 2). No feature reference: like an
         *     extrude ``cut``, a fillet operates on the implicit single body chain
         *     (design §7.6), so its dependency on the prior body-affecting feature is the
         *     tree order, not a ``FeatureRef``.
         */
        FilletParamsV1: {
            /**
             * Edges
             * @description Which edges of the current body to round (geometric predicate, not topological naming — design §2.4)
             */
            edges: components["schemas"]["AllEdgesSelector"] | components["schemas"]["AxisParallelEdgesSelector"] | components["schemas"]["PickedEdgesSelector"] | components["schemas"]["FeatureEdgesSelector"] | components["schemas"]["BetweenEdgesSelector"];
            /**
             * Radius Mm
             * @description Fillet radius (mm)
             */
            radius_mm: number;
        };
        /**
         * FitTolerance
         * @description ``Ø10 H7``: an ISO 286 class, alone or with its deviations or limits.
         */
        FitTolerance: {
            /**
             * Fit
             * @description Tolerance class: capital for a hole ('H7')
             * @enum {string}
             */
            fit: "D9" | "D10" | "E8" | "E9" | "F7" | "F8" | "G6" | "G7" | "H6" | "H7" | "H8" | "H9" | "H10" | "H11" | "JS6" | "K6" | "K7" | "M7" | "N7" | "N9" | "P7" | "P9" | "R7" | "S7" | "c11" | "d9" | "d10" | "e8" | "f6" | "f7" | "g5" | "g6" | "h5" | "h6" | "h7" | "h8" | "h9" | "h10" | "h11" | "js6" | "k5" | "k6" | "m5" | "m6" | "n6" | "p6" | "r6" | "s6" | "u6";
            /**
             * Show
             * @description Print the class alone ('Ø10 H7'), with its deviations ('Ø10 H7 (+0.015/0)') or with its limits ('Ø10 H7 (10.015/10)')
             * @default class
             * @enum {string}
             */
            show: "class" | "deviations" | "limits";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "fit";
        };
        /**
         * FixedConstraint
         * @description Anchor a named point at its current (input) coordinates.
         *
         *     Every fully-constrained sketch needs an anchor — without one, a rigid
         *     solution still floats with two translational degrees of freedom.
         */
        FixedConstraint: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "fixed";
            point: components["schemas"]["EntityPointRef"];
        };
        /**
         * FlatPatternDxfRequest
         * @description Export a sheet-metal part's flat pattern as a PROFILE-ONLY DXF.
         *
         *     The artifact a laser/turret/waterjet vendor asks for by name: the cut outline
         *     and the fold lines at 1:1 in millimeters, and nothing else — no sheet border,
         *     no title block, no bend table, no dimensions. Distinct from
         *     :class:`ComposeDrawingRequest`'s ``format="dxf"``, which serializes a whole
         *     DRAWING SHEET; there the cut geometry is a handful of entities inside an A4
         *     page of furniture an operator has to delete by hand, every revision.
         *
         *     Takes a PART's feature tree, not a drawing: a fabricator's flat pattern must be
         *     reachable from the part without authoring a drawing sheet first, which is how
         *     every incumbent ships it. Extends :class:`EvaluateTreeRequest` VERBATIM (the same
         *     ordered, rollback-applied prefix the evaluate/export routes take — one tree
         *     contract) and adds only the download name, exactly as
         *     :class:`~loft_wire.features.ExportTreeRequest` does.
         *
         *     There is deliberately NO scale field. A flat pattern is a cut path, not a
         *     picture, so 1:1 is not a default here — it is the only representable answer
         *     (AUDIT-PRODUCT F-1, where a 1:2 drawing sheet shipped a half-size blank).
         */
        FlatPatternDxfRequest: {
            /**
             * Features
             * @description Ordered prefix (rollback already applied), bounded by MAX_TREE_FEATURES (work bound, audit G2)
             */
            features: components["schemas"]["EvaluatedFeatureInput"][];
            /**
             * Linear Deflection
             * @description Presentation parameter (mm), NEVER persisted per feature (design §8.3). Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /** @description What the part's bodies are made of (docs/design/materials.md): a document default plus per-body overrides. Omitted / null = no material, so the result reports NO mass (absent, not zero). Unlike length units — presentation metadata the kernel never sees — material is an INPUT to evaluation, because mass is derived from it. */
            materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * Name
             * @description The part's human-readable document name. Names the download filename; omitted / null falls back to the part id. EXPORT-only on purpose (see DocumentName) — it is not on EvaluateTreeRequest, because a name must never be an input to geometry.
             */
            name?: string | null;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Tree Version
             * @description The part tree_version documents composed this request from. Echoed back on the result as the PROVENANCE stamp of the returned body.
             */
            tree_version: number;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /**
         * HoldStatus
         * @description How one component's hold resolved. ``error`` keeps its last good place.
         */
        HoldStatus: {
            /**
             * Changed
             * @description Whether `place` differs from the one sent
             * @default false
             */
            changed: boolean;
            /**
             * Host Instance Id
             * Format: uuid
             * @description The occurrence it is held on
             */
            host_instance_id: string;
            /**
             * Instance Id
             * Format: uuid
             * @description The held component
             */
            instance_id: string;
            /** Message */
            message?: string | null;
            /** @description Its place in the host part's frame */
            place: components["schemas"]["Placement"];
            /** @description The same place in the assembly */
            placement: components["schemas"]["Placement"];
            /** Reason */
            reason?: ("host_missing" | "host_replaced" | "host_failed" | "face_gone" | "face_tilted" | "face_split" | "cycle") | null;
            /**
             * State
             * @enum {string}
             */
            state: "ok" | "error";
        };
        /**
         * HoleBlindDepth
         * @description A blind hole drilled ``depth_mm`` into the material (``kind: "blind"``).
         *
         *     ``depth_mm`` is measured from the placement face INTO the solid along the
         *     (inward) drill axis. A depth that exceeds the available material — the drill
         *     would break through the far side — is a per-feature ``hole_too_deep`` rebuild
         *     error (use a through-all hole instead), never a silently wrong body.
         */
        HoleBlindDepth: {
            /**
             * Depth Mm
             * @description Depth of the blind hole from the face into the material (mm)
             */
            depth_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "blind";
        };
        /**
         * HoleCallout
         * @description What a hole callout measured off the body (the stamped text's facts).
         *
         *     ``count`` is how many holes in the part share this hole's diameter, axis
         *     direction and depth (the ``4X``); ``thru`` is true when the bore runs out of
         *     the material at both ends, and ``depth_mm`` (null when ``thru``) is the
         *     bore's length along its axis otherwise (a Hole feature's depth from its
         *     face). A Hole feature's counterbore or countersink rides along, so the
         *     callout reads as the Hole Wizard's does.
         */
        HoleCallout: {
            /**
             * Cbore Depth Mm
             * @description Counterbore depth from the face (mm), or null
             */
            cbore_depth_mm?: number | null;
            /**
             * Cbore Diameter Mm
             * @description Counterbore diameter (mm) of a Hole feature's counterbore; null when the hole has none
             */
            cbore_diameter_mm?: number | null;
            /**
             * Count
             * @description Identical holes in the part (the 'NX')
             */
            count: number;
            /**
             * Csink Angle Deg
             * @description Countersink included angle (degrees), or null
             */
            csink_angle_deg?: number | null;
            /**
             * Csink Diameter Mm
             * @description Countersink mouth diameter (mm) of a Hole feature's countersink; null when the hole has none
             */
            csink_diameter_mm?: number | null;
            /**
             * Depth Mm
             * @description Bore depth along its axis (mm); null when THRU
             */
            depth_mm?: number | null;
            /**
             * Diameter Mm
             * @description Bore diameter (mm)
             */
            diameter_mm: number;
            /**
             * Thru
             * @description True when the bore runs through the material
             */
            thru: boolean;
        };
        /**
         * HoleCalloutDimensionParams
         * @description A hole callout on one rim of a hole: ``4X Ø9 THRU`` / ``Ø6.6 ↧ 10``.
         *
         *     ``edge`` is the circular rim the user picked (any rim of the hole; the
         *     callout is a property of the cylindrical bore it bounds). Geometry measures
         *     the diameter, the depth or THRU, and the count of identical holes in the
         *     part (same diameter, same axis direction, same depth) off the current body.
         */
        HoleCalloutDimensionParams: {
            /** @description A circular rim of the hole */
            edge: components["schemas"]["EdgeSignature"];
            /** @description Authored 2D placement */
            placement?: components["schemas"]["DimensionPlacement"];
            /**
             * Precision
             * @description Decimal places to stamp (0-4), or 'auto' for the drafting default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', '6.6'); new dimensions get 'auto'. An explicit value stamps exactly that many places ('100.00'). Null is a dimension stored before precision existed: 3 places for a length, 1 for an angle, as it always printed.
             */
            precision?: number | "auto" | null;
            /**
             * Prefix
             * @description Text before the value ('2X')
             */
            prefix?: string | null;
            /**
             * Suffix
             * @description Text after the value ('TYP')
             */
            suffix?: string | null;
            /**
             * Tolerance
             * @description The tolerance the user set on this dimension; null = none, so the sheet's general tolerance (when it states one) applies.
             */
            tolerance?: (components["schemas"]["SymmetricTolerance"] | components["schemas"]["DeviationTolerance"] | components["schemas"]["LimitsTolerance"] | components["schemas"]["BasicTolerance"] | components["schemas"]["ReferenceTolerance"] | components["schemas"]["FitTolerance"]) | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "hole_callout";
        };
        /**
         * HoleComponentPattern
         * @description Pattern-driven: one copy at every hole like ``seed_hole`` (Replicate).
         *
         *     The holes are every circular edge of the driving part with the seed hole's
         *     radius whose center lies on the seed hole's plane, with a parallel axis:
         *     the rims of one hole feature on one face. The seed is at one of them; a
         *     copy goes to each of the others, and to every such hole on each instance in
         *     ``also_on`` (further instances of the SAME part, such as the second rail).
         *     The count is whatever the part has when it is evaluated.
         *
         *     ``seed_hole`` names the set of holes and the one the copies start from. If
         *     no seed sits in it but one sits in another hole of the set, they start from
         *     that one instead, and the gateway stores it (:func:`with_seed_hole`), unless
         *     it is in line with the named one (stacked plates). Seeds
         *     in no hole keep their offset; when that is all of them the pattern carries
         *     the warning ``pattern_seed_not_in_hole``.
         */
        HoleComponentPattern: {
            /**
             * Also On
             * @description Further instances (or nested occurrences) of the driving part whose matching holes also get a copy
             */
            also_on?: string[];
            /** @description A hole of the set: the seed's own, or any other like it */
            seed_hole: components["schemas"]["HoleRef"];
            /**
             * Seed Instance Ids
             * @description The instances to repeat (instances of this assembly: parts or rigid sub-assemblies), in order
             */
            seed_instance_ids: string[];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "hole";
        };
        /**
         * HoleCounterbore
         * @description A larger coaxial CYLINDRICAL recess at the face (``kind: "counterbore"``).
         *
         *     Seats a socket-head cap screw: a flat-bottomed cylinder of
         *     ``cbore_diameter_mm`` sunk ``cbore_depth_mm`` from the placement face, coaxial
         *     with the bore, subtracted ALONGSIDE the bore. The recess diameter must exceed
         *     the bore ``diameter_mm`` and its depth must fit within the body's thickness —
         *     an invalid recess degrades to a typed ``hole_cbore_invalid`` (diameter) /
         *     ``hole_too_deep`` (depth) rebuild error, never a raise or a silently wrong
         *     body (the never-500 posture the simple hole already holds).
         */
        HoleCounterbore: {
            /**
             * Cbore Depth Mm
             * @description Depth of the counterbore recess from the face into the material (mm); must fit the body thickness (a `hole_too_deep` otherwise)
             */
            cbore_depth_mm: number;
            /**
             * Cbore Diameter Mm
             * @description Counterbore recess diameter (mm); must EXCEED the bore `diameter_mm` (a `hole_cbore_invalid` rebuild error otherwise)
             */
            cbore_diameter_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "counterbore";
        };
        /**
         * HoleCountersink
         * @description A coaxial CONICAL recess at the face (``kind: "countersink"``).
         *
         *     Seats a flat-head screw: a truncated cone — ``csink_diameter_mm`` wide at the
         *     surface, tapering at the ``csink_angle_deg`` INCLUDED angle (82° and 90° are
         *     the fastener standards) down to the bore diameter — subtracted alongside the
         *     bore. The mouth diameter must exceed the bore ``diameter_mm`` and the cone
         *     depth the angle implies must fit the body — an invalid recess degrades to a
         *     typed ``hole_csink_invalid`` (diameter) / ``hole_too_deep`` (depth) rebuild
         *     error, never a raise.
         */
        HoleCountersink: {
            /**
             * Csink Angle Deg
             * @description INCLUDED cone angle (degrees); 82 and 90 are the flat-head fastener standards. The cone tapers from the mouth diameter down to the bore diameter over a depth the angle implies.
             */
            csink_angle_deg: number;
            /**
             * Csink Diameter Mm
             * @description Countersink mouth diameter at the face surface (mm); must EXCEED the bore `diameter_mm` (a `hole_csink_invalid` otherwise)
             */
            csink_diameter_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "countersink";
        };
        /**
         * HoleFeature
         * @description ``{"type": "hole", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-MODIFYING feature (design §7.6): it drills a cylinder into the current
         *     body at a point on a picked planar face (through-all or blind). ``params`` is
         *     :class:`HoleParamsV1`.
         */
        HoleFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["HoleParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "hole";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * HoleParamsV1
         * @description A face-placed cylindrical hole — through-all or blind, plain or recessed.
         *
         *     The dedicated Hole feature (BACKLOG P2): drill a straight cylinder of
         *     ``diameter_mm`` into the body that OWNS the planar ``face`` (in a multi-body
         *     part, the body whose face was picked — not the last one built), at ``position``,
         *     cutting INTO the material (opposite the face's outward normal — the correct
         *     direction, chosen automatically, no direction knob to get wrong). Like a
         *     fillet/shell/draft it modifies the implicit single body chain (design §7.6),
         *     so it carries no whole-feature ``FeatureRef`` — its dependency on the prior
         *     body-affecting feature is tree order. The placement face IS a named reference,
         *     though: ``face`` is the SAME stage-1 planar-face :class:`SubshapeRef` the
         *     ``on_face`` datum / shell openings resolve, so it materializes into
         *     ``feature_dependencies`` (deleting that body feature is a 409-with-dependents;
         *     a reorder re-checks strict-backward).
         *
         *     ``position`` is a WORLD point, projected onto the resolved face plane to fix
         *     the drill axis; with ``face_x_mm``/``face_y_mm`` it is derived from them
         *     (:mod:`loft_wire.hole_placement`). Off the body is ``hole_off_body``.
         *
         *     ``depth`` is a :data:`HoleDepth`: ``through_all`` cuts fully through;
         *     ``blind`` drills a ``depth_mm`` pocket. A blind depth that exceeds the
         *     available material is ``hole_too_deep``. A non-planar / missing / congruent
         *     face reference degrades exactly as the ``on_face`` datum does
         *     (``subshape_unresolved`` / ``subshape_ambiguous``) — planar faces only carry a
         *     signature, so a non-planar pick cannot be authored.
         *
         *     ``type`` is a :data:`HoleType`: ``simple`` (the default when omitted — the
         *     slice-1 plain bore) or a bore PLUS a coaxial recess at the face —
         *     ``counterbore`` (a larger cylinder) or ``countersink`` (a cone). A recess
         *     whose diameter does not exceed the bore is ``hole_cbore_invalid`` /
         *     ``hole_csink_invalid``; a recess deeper than the material is ``hole_too_deep``.
         *
         *     ``thread`` (optional, ``None`` = an untapped hole) makes the hole TAPPED: a
         *     cosmetic :class:`IsoMetricThread` callout over the tap-drill bore, ORTHOGONAL
         *     to ``type`` (a counterbored tapped hole sets both). It adds NO geometry, so a
         *     tapped hole mirrors, patterns, shells and exports exactly as its bore does.
         *     ``hole_thread_unsupported`` / ``hole_thread_mismatch`` refuse a bad callout.
         */
        HoleParamsV1: {
            /**
             * Depth
             * @description Through-all, or a blind pocket depth (:data:`HoleDepth`)
             */
            depth: components["schemas"]["HoleThroughAll"] | components["schemas"]["HoleBlindDepth"];
            /**
             * Diameter Mm
             * @description Hole diameter (mm)
             */
            diameter_mm: number;
            /**
             * Extra Positions
             * @description Further drill points on the same face (SolidWorks Hole Wizard positions): world mm, each projected onto the face plane like `position`, each drilled with the same diameter, depth, type and thread. `null`/omitted is a single hole at `position`. Each point is checked on its own: a point off the body is `hole_off_body`
             */
            extra_positions?: components["schemas"]["HolePoint"][] | null;
            /** @description Planar face of an earlier body-affecting feature to drill into (the SAME stage-1 signature reference the on_face datum uses) */
            face: components["schemas"]["SubshapeRef"];
            /**
             * Face X Mm
             * @description Drill X in the face's frame (mm): origin at the part origin projected onto the face plane, axes the kernel's on-face axes. Set together with the other coordinate; `position` is then derived from them on every write, so an expression at `/face_x_mm` moves the hole. Omitted on holes placed by world `position` alone.
             */
            face_x_mm?: number | null;
            /**
             * Face Y Mm
             * @description Drill Y in the face's frame (mm): origin at the part origin projected onto the face plane, axes the kernel's on-face axes. Set together with the other coordinate; `position` is then derived from them on every write, so an expression at `/face_y_mm` moves the hole. Omitted on holes placed by world `position` alone.
             */
            face_y_mm?: number | null;
            /** @description World-space placement point, projected onto the face plane to fix the drill axis (mm) */
            position: components["schemas"]["HolePoint"];
            /**
             * Scope Bodies
             * @description Feature Scope (SolidWorks): further bodies a THROUGH-ALL bore also cuts, each named by its base (body-creating) feature. `null`/omitted cuts only the body that owns `face` (the Fusion 360 / SolidWorks default). The bore cuts each listed body coaxially; a counterbore / countersink recess seats in the owner only. A listed body the bore cannot reach is `hole_off_body`. A BLIND hole keeps its scope (so switching back to through-all restores it) but cuts only its owner: the scope is not read while the depth is blind
             */
            scope_bodies?: components["schemas"]["FeatureRef"][] | null;
            /** @description Optional COSMETIC thread callout making this a TAPPED hole (`null`/omitted = untapped). Carries the designation for drawing/BOM callouts; adds no geometry — `diameter_mm` is the tap-drill bore (:class:`IsoMetricThread`) */
            thread?: components["schemas"]["IsoMetricThread"] | null;
            /**
             * Type
             * @description Hole type: a plain bore (`simple`, the default when omitted — slice-1 behavior) or a bore plus a coaxial counterbore / countersink recess at the face (:data:`HoleType`)
             */
            type?: components["schemas"]["HoleSimple"] | components["schemas"]["HoleCounterbore"] | components["schemas"]["HoleCountersink"];
        };
        /**
         * HolePoint
         * @description One drill point: a world point (mm) and, once saved, its own id.
         *
         *     The id is what a drawing's dimension follows: a point's place in the list changes
         *     when another is removed, inserted or reordered, its id never does. Omitted from a
         *     dump while null, so a hole saved before ids keeps its bytes; such a point answers
         *     to :func:`implied_point_id` until the feature is next saved.
         */
        HolePoint: {
            /**
             * Id
             * @description The point's own id, kept while it is moved or the list around it changes. Omit it for a new point: saving fills it in
             */
            id?: string | null;
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Z */
            z: number;
        };
        /**
         * HoleRef
         * @description The hole a hole-driven pattern's seed sits at: a circular edge (a hole
         *     rim) of a part instance in this assembly, or of a part inside one of its
         *     sub-assemblies.
         */
        HoleRef: {
            /**
             * Instance Id
             * Format: uuid
             * @description The driving part's instance (or nested occurrence)
             */
            instance_id: string;
            /** @description Stage-1 signature of the seed hole's rim (curve 'circle') */
            signature: components["schemas"]["EdgeSignature"];
        };
        /**
         * HoleSimple
         * @description A plain straight drilled hole — no recess (``kind: "simple"``, the default).
         *
         *     The slice-1 shape: the bore alone (``diameter_mm`` + the through-all|blind
         *     ``depth``), with no counterbore/countersink recess at the face. ``kind``
         *     DEFAULTS to ``"simple"`` so a legacy :class:`HoleParamsV1` that carries NO
         *     ``type`` validates unchanged — the discriminated :data:`HoleType` is a purely
         *     ADDITIVE member (NO ``param_version`` bump; the RevolveAxis / DatumParams
         *     idiom).
         */
        HoleSimple: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "simple";
        };
        /**
         * HoleThroughAll
         * @description A hole that cuts fully THROUGH the body (``kind: "through_all"``).
         *
         *     No depth to specify — the drill clears the body on both sides regardless of
         *     the local wall thickness (the geometry service spans the bounding box). The
         *     default ``kind`` makes ``{"kind": "through_all"}`` explicit while a future
         *     additive depth mode joins the discriminated union without a bump.
         */
        HoleThroughAll: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "through_all";
        };
        /**
         * HorizontalConstraint
         * @description A line is parallel to the sketch X axis.
         */
        HorizontalConstraint: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "horizontal";
        };
        /**
         * ImportFeature
         * @description ``{"type": "import", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-affecting BASE feature (docs/design/step-import.md §1): it produces
         *     the imported solid as the part's base body, rather than modifying a prior
         *     one. ``params`` is :class:`ImportParamsV1` (inline STEP text in v1).
         */
        ImportFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["ImportParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "import";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * ImportParamsV1
         * @description Bring an external STEP solid in as the part's base body (v1, inline).
         *
         *     ``data`` is the STEP AP214 part-21 TEXT inline (docs/design/step-import.md
         *     §2b), bounded by :data:`MAX_INLINE_STEP_CHARS` — an oversize or empty payload
         *     is a request-validation 422 at the boundary (§6), never a per-feature rebuild
         *     error. The geometry service reads it deterministically through a pinned
         *     ``STEPControl_Reader`` (units pinned to mm, RESEARCH §9): the same bytes yield
         *     a byte-identical body/mesh across rebuilds and interpreter restarts.
         *
         *     A file with ONE solid becomes a bare solid body; a file with TWO OR MORE
         *     solids becomes ONE multi-lump body — a lump-sorted compound of its disjoint
         *     solids (docs/design/multi-body.md §MB-4), not several bodies. STEP import is
         *     not a boolean: the file's solids are preserved AS AUTHORED (touching or
         *     overlapping solids are kept as separate lumps, never silently fused). Only a
         *     file that yields ZERO solids (open shells / surfaces-only / wireframe) is an
         *     honest ``import_no_solid`` rebuild error whose message carries the shape
         *     stats, and unparseable bytes are ``import_parse_failed`` (§5). Sewing/repair,
         *     IGES, and a positioned insert against an existing body are deferred (§7).
         *
         *     ``kind``/``format`` default so a future blob-ref source (§2a) and IGES join
         *     additively with no ``param_version`` bump.
         */
        ImportParamsV1: {
            /**
             * Data
             * @description STEP AP214 part-21 file text (inline). Bounded/non-empty at parse time (422); parsed to one or more solids by the geometry service (multi-solid → one multi-lump body, MB-4b; 0 solids → import_no_solid).
             */
            data: string;
            /**
             * Format
             * @default step
             * @constant
             */
            format: "step";
            /**
             * Kind
             * @default inline
             * @constant
             */
            kind: "inline";
        };
        /**
         * ImportedProduct
         * @description One product recovered from an assembly STEP — name + placement + body.
         *
         *     ``name`` is the STEP PRODUCT name (``None`` when the file names no product —
         *     the caller supplies a fallback instance name). ``placement`` is the
         *     product's WORLD pose (reusing :class:`~loft_wire.assemblies.Placement` —
         *     identity for a flat single-body STEP), matched to the exported placement
         *     within the kernel round-trip tolerance.
         *
         *     Two body surfaces, both referenced by CONTENT ADDRESS and SHARED across
         *     repeated occurrences of one part (the dedup contract, as slice 1 does for
         *     meshes) — neither is inlined per occurrence:
         *
         *     * ``body_step_id`` — the address (``sha256:<hex>``) of the product's editable
         *       **LOCAL-frame B-rep**: a STEP AP214 part-21 fragment with the instance
         *       placement STRIPPED (that is ``placement``, kept separate), stored ONCE under
         *       this key in :attr:`StepAssemblyImportResult.bodies`. The text is exactly what
         *       the single-body ``import`` feature ingests
         *       (:class:`~loft_wire.features.ImportParamsV1` ``data``), so the documents
         *       service seeds each part with ``ImportParamsV1(data=<resolved body>)`` — ZERO
         *       new ingest path. A mesh is not editable geometry; this is what lets 2b build
         *       a REAL part per instance. ``None`` when the product produced no solid.
         *       Because the id is EQUAL for two occurrences of one part, the caller groups
         *       products by it to create ONE stored B-rep (one part) with N instances.
         *     * ``mesh_glb_id`` — a content-addressed presentation mesh for the viewport.
         *
         *     ``properties`` are the body's OWN (local-frame) mass properties for BOM /
         *     inspection.
         *
         *     ``body_step`` is a PRODUCER-SIDE construction convenience only: a producer may
         *     pass the body text alongside the product and the parent result hoists it into
         *     its shared ``bodies`` map (so the geometry reader needs no separate bookkeeping),
         *     but the field is NEVER serialized — the wire form carries each body once.
         *     Consumers MUST resolve through
         *     :meth:`StepAssemblyImportResult.body_step_for`.
         */
        ImportedProduct: {
            /**
             * Body Step Id
             * @description Content address (sha256:<hex>) of this product's LOCAL-frame B-rep, whose text lives ONCE under this key in the result's `bodies` map. EQUAL across repeated occurrences of one part, so the caller creates ONE part and N instances (the dedup key, as meshes share mesh_glb_id). Null when the product produced no solid.
             */
            body_step_id?: string | null;
            /**
             * Mesh Glb Id
             * @description Content-addressed shared presentation mesh (sha256:<hex>), or null when the product produced no mesh
             */
            mesh_glb_id: string | null;
            /**
             * Name
             * @description STEP PRODUCT name, or null when the file names no product
             */
            name: string | null;
            /** @description World placement of this product (identity for a flat STEP) */
            placement: components["schemas"]["Placement"];
            /** @description The product body's own (local-frame) mass properties */
            properties?: components["schemas"]["ShapeProperties"] | null;
        };
        /**
         * InContextArc
         * @description A resolved circular arc through three of its points, in curve order.
         */
        InContextArc: {
            end: components["schemas"]["Vec3"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "arc";
            mid: components["schemas"]["Vec3"];
            start: components["schemas"]["Vec3"];
        };
        /**
         * InContextCircle
         * @description A resolved full circle.
         */
        InContextCircle: {
            center: components["schemas"]["Vec3"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "circle";
            /** @description Unit axis of the circle */
            normal: components["schemas"]["Vec3"];
            /**
             * Radius
             * @description Radius (mm)
             */
            radius: number;
        };
        /**
         * InContextLine
         * @description A resolved straight edge: ``start`` is the end the entity's ``start``
         *     follows.
         */
        InContextLine: {
            end: components["schemas"]["Vec3"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "line";
            start: components["schemas"]["Vec3"];
        };
        /**
         * InContextLink
         * @description An associative reference to an edge of another component.
         *
         *     ``assembly_id`` is the context: only an evaluation of that assembly
         *     resolves the link. ``host_occurrence_id`` is the occurrence of the edited
         *     part the sketch was drawn in (the part may be placed more than once; this
         *     one is the frame). ``occurrence_id`` is the referenced component and
         *     ``part_id`` the part it placed when picked, so a replaced component is an
         *     error, never a silent re-attachment. Occurrence ids are the ASM-A3 chain
         *     (:func:`loft_wire.assemblies.occurrence_id`). ``edge`` is the picked
         *     edge's signature in the referenced part's own frame.
         */
        InContextLink: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            edge: components["schemas"]["EdgeSignature"];
            /**
             * Host Occurrence Id
             * Format: uuid
             */
            host_occurrence_id: string;
            /**
             * Occurrence Id
             * Format: uuid
             */
            occurrence_id: string;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Resolved
             * @description The edge as the context assembly last resolved it, in the edited part's frame. The sketch rebuild projects it, in and out of context. Written by the assembly evaluation (through the gateway); absent until the first one, when the entity keeps the coordinates it was drawn with.
             */
            resolved?: (components["schemas"]["InContextLine"] | components["schemas"]["InContextCircle"] | components["schemas"]["InContextArc"]) | null;
        };
        /**
         * InContextStatus
         * @description How one in-context link resolved in this assembly evaluation.
         *
         *     ``error`` keeps the entity at its last resolved geometry; the dependent
         *     sketch (``feature_id``) shows it. ``changed`` says ``resolved`` differs
         *     from what the request carried, so the gateway writes it back.
         */
        InContextStatus: {
            /**
             * Changed
             * @default false
             */
            changed: boolean;
            /** @description The link's edge, as stored */
            edge: components["schemas"]["EdgeSignature"];
            /** Entity Id */
            entity_id: string;
            /**
             * Feature Id
             * Format: uuid
             * @description The dependent sketch
             */
            feature_id: string;
            /**
             * Host Occurrence Id
             * Format: uuid
             * @description The link's host occurrence (part of its identity)
             */
            host_occurrence_id: string;
            /** Message */
            message?: string | null;
            /**
             * Occurrence Id
             * Format: uuid
             * @description The referenced component
             */
            occurrence_id: string;
            /**
             * Part Id
             * Format: uuid
             * @description The edited (dependent) part
             */
            part_id: string;
            /** Reason */
            reason?: ("component_missing" | "component_replaced" | "component_failed" | "host_missing" | "edge_unresolved" | "edge_ambiguous" | "unsupported_curve" | "cycle" | "not_converged") | null;
            /**
             * Referenced Part Id
             * Format: uuid
             * @description The part the link names at `occurrence_id`
             */
            referenced_part_id: string;
            /** Resolved */
            resolved?: (components["schemas"]["InContextLine"] | components["schemas"]["InContextCircle"] | components["schemas"]["InContextArc"]) | null;
            /**
             * State
             * @enum {string}
             */
            state: "ok" | "error";
        };
        /**
         * InstanceEvaluationError
         * @description A per-instance evaluation failure inside a 200, keyed by instance (design §4).
         *
         *     The instance analog of :class:`MateEvaluationError`: an instance whose part
         *     produced no body (its failing feature error, or an honest ``no_body``) is
         *     reported here and DROPPED from the placed set, so the assembly still renders /
         *     projects every instance it can (degrading rather than failing whole, design §4).
         *     Distinct from :class:`InstancePlacementResult.error` (which folds the same
         *     failure into a per-instance mesh+placement row): this is the lean {instance, error}
         *     shape a consumer that carries no mesh — e.g. an assembly DRAWING projection — needs,
         *     mirroring ``MateEvaluationError``'s lean {mate, error}.
         */
        InstanceEvaluationError: {
            /** @description Typed per-instance failure (the part's failing feature error / no_body) */
            error: components["schemas"]["FeatureError"];
            /**
             * Instance Id
             * Format: uuid
             */
            instance_id: string;
        };
        /**
         * InstancePlacementResult
         * @description One instance's evaluation output: its shared mesh + solved pose (§4).
         *
         *     ``part_mesh_glb_id`` is a content address SHARED across every instance of a
         *     part (the dedup contract, §4/§6.4) — ``None`` only when the instance's part
         *     produced no body (``error`` then explains why). ``placement`` is the SOLVED
         *     world pose (the authored seed for a failed / un-solved instance).
         *     ``properties`` are the part's OWN mass properties (for BOM / inspection).
         *     ``error`` is a typed per-instance failure inside a 200 (design §4, mirroring
         *     feature-tree §4.3) — e.g. the part's failing feature error — never a 4xx.
         */
        InstancePlacementResult: {
            /** @description Typed per-instance failure inside a 200 (the part's failing feature error / no_body), never a transport 4xx (design §4) */
            error?: components["schemas"]["FeatureError"] | null;
            /** @description Set when the part HAS a body but some of its features failed or wait for one that did (`part_incomplete`): the mesh, the properties and any file show the part without them. Omitted for a whole part. */
            incomplete?: components["schemas"]["FeatureError"] | null;
            /**
             * Instance Id
             * Format: uuid
             */
            instance_id: string;
            /** @description Set when this row is a twin placed by one of THIS assembly's component mirrors (for a twin of a sub-assembly seed, on each of its parts). Omitted otherwise. */
            mirror?: components["schemas"]["MirrorCopyRef"] | null;
            /**
             * Part Mesh Glb Id
             * @description Content-addressed shared part mesh (sha256:<hex>), or null when the part produced no body
             */
            part_mesh_glb_id: string | null;
            /**
             * Path
             * @description For a part placed inside a sub-assembly: the instance ids from the top-level sub-assembly instance down to this part instance, and `instance_id` is then the occurrence id of that path. Omitted for a part instanced directly in the assembly.
             */
            path?: string[];
            /** @description Set when this row is a copy placed by one of THIS assembly's component patterns (for a copy of a sub-assembly seed, on each of its parts). Omitted otherwise. */
            pattern?: components["schemas"]["PatternCopyRef"] | null;
            /** @description SOLVED world pose (seed if unsolved) */
            placement: components["schemas"]["Placement"];
            /** @description The part's own mass properties (BOM/inspection) */
            properties?: components["schemas"]["ShapeProperties"] | null;
        };
        /**
         * InterferenceResult
         * @description Pairwise clash list over a solved assembly's instances (§4).
         *
         *     The output of ``POST /api/v1/assembly/interference``: the SAME solve as
         *     ``evaluate_assembly`` (so ``status`` / ``diagnosis`` / ``mate_errors`` carry
         *     the identical solve context — why the instances sit where they do), plus the
         *     ``clashes`` — every unordered instance pair whose solved-world part bodies
         *     interfere with non-trivial volume. A non-overlapping assembly is
         *     ``clashes: []``. Deterministic (RESEARCH §9): the pairwise scan runs in a
         *     fixed request-instance order over the BLAS-pinned solve, so identical graphs
         *     yield an identical clash list. A bad part/mate/solve is a typed per-entry
         *     error or a non-``well_constrained`` status inside a 200 (never a 4xx/5xx),
         *     consistent with ``evaluate_assembly``; the envelope stays reserved for
         *     transport/validation failures of the call itself.
         */
        InterferenceResult: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Clashes
             * @description Interfering instance pairs (request-order, each pair once); empty for a clash-free assembly. Includes any `unresolved` pairs whose exact boolean failed but whose bounding boxes overlap (surfaced, not hidden as clear).
             */
            clashes: components["schemas"]["ClashPair"][];
            /** @description Remaining DOF + offending mate ids; None for a clean well_constrained solve (design §2.4) */
            diagnosis?: components["schemas"]["AssemblySolveDiagnosis"] | null;
            /**
             * Engagements
             * @description Threaded engagements (ASM-FASTENER-CLASH): a library fastener's thread in the hole tapped for it, or in its nut. Intended, so never in `clashes`. Omitted while empty.
             */
            engagements?: components["schemas"]["ClashPair"][];
            /**
             * Mate Errors
             * @description Per-mate resolution failures (dropped from the solve, §4)
             */
            mate_errors?: components["schemas"]["MateEvaluationError"][];
            /**
             * Status
             * @description Assembly-level solve outcome
             * @enum {string}
             */
            status: "well_constrained" | "under_constrained" | "over_constrained" | "conflicting" | "not_converged";
            /** Version */
            version: number;
        };
        /**
         * Iso2768Tolerance
         * @description ``ISO 2768-mK``: the general tolerance classes of ISO 2768-1 and -2.
         */
        Iso2768Tolerance: {
            /**
             * Geometric
             * @description ISO 2768-2 geometrical class, or none
             */
            geometric?: ("H" | "K" | "L") | null;
            /**
             * Linear
             * @description ISO 2768-1 class: fine, medium, coarse, very coarse
             * @enum {string}
             */
            linear: "f" | "m" | "c" | "v";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "iso2768";
        };
        /**
         * IsoMetricThread
         * @description An ISO 261 metric thread callout on a hole (``standard: "iso_metric"``).
         *
         *     The COSMETIC thread representation: the kernel cuts the tap-drill bore only
         *     (``diameter_mm``) and carries this designation as metadata for drawing/BOM/
         *     export callouts — it does NOT model helical geometry (decision + rationale +
         *     the upgrade path in ``geometry.kernel.threads``). ``standard`` is required so
         *     a future thread standard (UNC/UNF, NPT) joins as a discriminated union member
         *     without a ``param_version`` bump.
         *
         *     The pair (``nominal_diameter_mm``, ``pitch_mm``) must be a real ISO 261
         *     combination — M10 x 1.5 (coarse) or M10 x 1.25/1/0.75 (fine), say — and the
         *     hole's ``diameter_mm`` must be a hole the tap can actually cut, i.e. within
         *     ``[D - 1.0825*P, D)``. The ISO recommended tap drill is ``D - P`` (5.0 mm for
         *     M6 x 1, 8.5 mm for M10 x 1.5 — the published tables' values). Violations are
         *     the typed rebuild errors ``hole_thread_unsupported`` / ``hole_thread_mismatch``
         *     — never a silent fallback to an untapped hole.
         */
        IsoMetricThread: {
            /**
             * Nominal Diameter Mm
             * @description Nominal (major) thread diameter — the `M` number, mm: 10.0 for M10x1.5. Must be an ISO 261 size (a `hole_thread_unsupported` rebuild error otherwise)
             */
            nominal_diameter_mm: number;
            /**
             * Pitch Mm
             * @description Thread pitch (mm): 1.5 for M10x1.5. Must be a standard pitch for that nominal diameter (a `hole_thread_unsupported` otherwise)
             */
            pitch_mm: number;
            /**
             * Standard
             * @constant
             */
            standard: "iso_metric";
        };
        /**
         * JointLimits
         * @description Optional travel limits. Each bound is optional; a min may not exceed
         *     its max. Which bounds apply depends on the motion (see :class:`JointMate`).
         */
        JointLimits: {
            /**
             * Lin Max Mm
             * @description Highest offset
             */
            lin_max_mm?: number | null;
            /**
             * Lin Min Mm
             * @description Lowest offset
             */
            lin_min_mm?: number | null;
            /**
             * Rot Max Deg
             * @description Highest angle
             */
            rot_max_deg?: number | null;
            /**
             * Rot Min Deg
             * @description Lowest angle
             */
            rot_min_deg?: number | null;
        };
        /**
         * JointMate
         * @description A joint between two instance frames (``type="joint"``).
         *
         *     ``offset_mm`` / ``angle_deg`` are the fixed relation between the two frames
         *     (B's frame sits ``offset_mm`` along A's Z and turned ``angle_deg`` about
         *     it) at a zero ``value``. Limits and value fields must suit the motion:
         *     rotation for revolute / cylindrical / planar, translation for slider /
         *     cylindrical; rigid and ball take neither. A value outside its limits is
         *     refused by the documents service (``joint_value_out_of_limits``), not here,
         *     so a stored row always parses.
         */
        JointMate: {
            /** @description Frame on the first (anchor) instance */
            a: components["schemas"]["JointOrigin"];
            /**
             * Angle Deg
             * @description Fixed turn of B's frame about A's Z axis (deg)
             * @default 0
             */
            angle_deg: number;
            /** @description Frame on the second (moving) instance */
            b: components["schemas"]["JointOrigin"];
            /** @description Set when the joint seats a member of a bolted stack (FASTENER-STACKS): which stack, and what it is there. Omitted on every other joint. It has no part in the solve. */
            fastener?: components["schemas"]["FastenerMember"] | null;
            /** @description Optional travel limits; null = unlimited */
            limits?: components["schemas"]["JointLimits"] | null;
            /**
             * Motion
             * @description The motion left free between A and B
             * @enum {string}
             */
            motion: "rigid" | "revolute" | "slider" | "cylindrical" | "planar" | "ball";
            /**
             * Offset Mm
             * @description Fixed offset of B's frame along A's Z axis (mm)
             * @default 0
             */
            offset_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "joint";
            /** @description Current position along the free axes (the persisted truth) */
            value?: components["schemas"]["JointValue"];
        };
        /**
         * JointOrigin
         * @description One side of a joint: a frame on an instance's part body.
         *
         *     The origin is a point on picked geometry; the frame's Z axis is the face
         *     normal (``face_centre``), the circle's axis (``circle_centre``), the edge
         *     direction (``edge_point``) or the cylinder's axis (``cylinder_axis``: at an
         *     end, the way that end's rim would point; at the middle, from start to end).
         *     ``flip`` reverses Z, and ``quarter_turns`` rotates the frame about Z in 90
         *     degree steps (Onshape's "reorient").
         */
        JointOrigin: {
            /**
             * At
             * @description Which point of the edge or of the cylinder's axis, for `edge_point` and `cylinder_axis` only (required there, rejected on the other kinds)
             */
            at?: ("start" | "mid" | "end") | null;
            /**
             * Flip
             * @description Reverse the frame's Z axis
             * @default false
             */
            flip: boolean;
            /**
             * Instance Id
             * Format: uuid
             * @description The instance whose part body carries this origin
             */
            instance_id: string;
            /**
             * Kind
             * @description `face_centre` (a planar face, `signature` is a face signature), `circle_centre` (a circular edge), `edge_point` (any edge, at `at`) or `cylinder_axis` (a cylindrical face, inside or outside, at `at` along its axis)
             * @enum {string}
             */
            kind: "face_centre" | "circle_centre" | "edge_point" | "cylinder_axis";
            /**
             * Quarter Turns
             * @description Rotate the frame about its Z axis by 90 degree steps (0-3)
             * @default 0
             */
            quarter_turns: number;
            /**
             * Signature
             * @description Stage-1 signature of the picked face or edge (reused from features)
             */
            signature: components["schemas"]["PlanarFaceSignature"] | components["schemas"]["EdgeSignature"] | components["schemas"]["CylindricalFaceSignature"];
        };
        /**
         * JointState
         * @description A solved joint's position, reported with an assembly evaluation.
         */
        JointState: {
            /**
             * At Limit
             * @description True when the joint sits on one of its limits
             * @default false
             */
            at_limit: boolean;
            /** @description The joint Z axis in world coordinates */
            axis_world: components["schemas"]["Vec3"];
            /**
             * Lin Mm
             * @description Solved translation; null when the motion has none
             */
            lin_mm?: number | null;
            /**
             * Mate Id
             * Format: uuid
             */
            mate_id: string;
            /**
             * Rot Deg
             * @description Solved rotation; null when the motion has none
             */
            rot_deg?: number | null;
        };
        /**
         * JointValue
         * @description A joint's current position along its free axes (the persisted truth).
         */
        JointValue: {
            /**
             * Lin Mm
             * @description Translation along the joint Z axis (mm)
             */
            lin_mm?: number | null;
            /**
             * Rot Deg
             * @description Rotation about the joint Z axis (degrees)
             */
            rot_deg?: number | null;
        };
        /**
         * LimitsTolerance
         * @description ``40.1/39.95``: the largest and smallest size, from two signed deviations.
         *
         *     The deviations are stored, not the sizes, so the limits follow the model.
         */
        LimitsTolerance: {
            /**
             * Lower
             * @description Lower deviation from the size (signed)
             */
            lower: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "limits";
            /**
             * Unit
             * @description The unit the numbers were typed in ('deg' on an angle)
             * @default mm
             * @enum {string}
             */
            unit: "mm" | "in" | "deg";
            /**
             * Upper
             * @description Upper deviation from the size (signed)
             */
            upper: number;
        };
        /**
         * LinearComponentPattern
         * @description ``count`` copies, ``spacing_mm`` apart along ``direction``.
         */
        LinearComponentPattern: {
            /**
             * Count
             * @description How many in the pattern, the seed included
             */
            count: number;
            /**
             * Count Expr
             * @description `count` as typed (an expression), if typed
             */
            count_expr?: string | null;
            /**
             * Direction
             * @description The direction the copies run in
             */
            direction: components["schemas"]["OriginAxisRef"] | components["schemas"]["EdgeAxisRef"];
            /**
             * Flip
             * @description Run the other way
             * @default false
             */
            flip: boolean;
            /**
             * Seed Instance Ids
             * @description The instances to repeat (instances of this assembly: parts or rigid sub-assemblies), in order
             */
            seed_instance_ids: string[];
            /**
             * Spacing Expr
             * @description `spacing_mm` as typed (an expression), if typed
             */
            spacing_expr?: string | null;
            /**
             * Spacing Mm
             * @description Distance between neighboring copies (mm)
             */
            spacing_mm: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "linear";
        };
        /**
         * LinearDimensionParams
         * @description A linear dimension — an edge length, a point-to-point or an edge-to-edge
         *     perpendicular distance (§3.1).
         */
        LinearDimensionParams: {
            /**
             * Measurement
             * @description What is measured (an edge's length, two endpoints, the perpendicular distance between two parallel edges, or a hole center's)
             */
            measurement: components["schemas"]["EdgeLengthMeasurement"] | components["schemas"]["PointToPointMeasurement"] | components["schemas"]["EdgeToEdgeMeasurement"] | components["schemas"]["EdgeToCentreMeasurement"] | components["schemas"]["CentreToCentreMeasurement"];
            /** @description Authored 2D placement */
            placement?: components["schemas"]["DimensionPlacement"];
            /**
             * Precision
             * @description Decimal places to stamp (0-4), or 'auto' for the drafting default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', '6.6'); new dimensions get 'auto'. An explicit value stamps exactly that many places ('100.00'). Null is a dimension stored before precision existed: 3 places for a length, 1 for an angle, as it always printed.
             */
            precision?: number | "auto" | null;
            /**
             * Prefix
             * @description Text before the value ('2X')
             */
            prefix?: string | null;
            /**
             * Suffix
             * @description Text after the value ('TYP')
             */
            suffix?: string | null;
            /**
             * Tolerance
             * @description The tolerance the user set on this dimension; null = none, so the sheet's general tolerance (when it states one) applies.
             */
            tolerance?: (components["schemas"]["SymmetricTolerance"] | components["schemas"]["DeviationTolerance"] | components["schemas"]["LimitsTolerance"] | components["schemas"]["BasicTolerance"] | components["schemas"]["ReferenceTolerance"] | components["schemas"]["FitTolerance"]) | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "linear";
        };
        /**
         * LinearPatternDirection
         * @description A linear pattern's SECOND direction (SolidWorks' Direction 2, the second
         *     axis of Fusion's Rectangular Pattern).
         *
         *     The same fields as the first direction. Instances are the product of the two
         *     directions' instance sets: instance ``(i, j)`` sits at ``i`` steps along
         *     direction 1 plus ``j`` steps along this one. The total instance count (both
         *     directions, symmetric sides included) is capped at MAX_PATTERN_COUNT.
         */
        LinearPatternDirection: {
            /**
             * Count
             * @description Instances along this direction INCLUDING the seed's row; >= 1 (a `pattern_bad_count` rebuild error otherwise).
             */
            count: number;
            /** @description World-space direction of the second row; only its DIRECTION is used (a zero-length vector is a `pattern_bad_direction` rebuild error). It may be any direction not parallel to direction 1. */
            direction: components["schemas"]["Vec3"];
            /**
             * Distance Type
             * @description How `spacing_mm` is read: `spacing` (the default) is the step between neighboring instances; `extent` is the distance from the seed to the last instance on one side, so the step is `spacing_mm / (count - 1)`.
             * @enum {string}
             */
            distance_type?: "spacing" | "extent";
            /**
             * Flip
             * @description Reverse the direction (the copies go the other way). Absent reads false.
             */
            flip?: boolean;
            /**
             * Spacing Mm
             * @description The spacing or extent along this direction (mm), per `distance_type`; must be > 0 (a `pattern_bad_spacing` rebuild error).
             */
            spacing_mm: number;
            /**
             * Symmetric
             * @description Place `count - 1` copies on EACH side of the seed (2 * count - 1 instances along this direction), Fusion's Symmetric direction type; `spacing_mm` is then per side. Absent reads false.
             */
            symmetric?: boolean;
        };
        /**
         * LinearPatternParamsV1
         * @description A linear (row/grid-line) pattern along a world-space direction.
         *
         *     ``count`` INCLUDES the seed (instance 0 = the existing body), so a row of
         *     N total bodies is ``count = N``; ``count = 1`` is a no-op (seed only).
         *     Copies are placed at ``spacing_mm * k`` along the unit ``direction`` for
         *     ``k = 1..count-1``. See the module design note above for what "the body"
         *     means and the connected-solid requirement.
         */
        LinearPatternParamsV1: {
            /**
             * Count
             * @description TOTAL instances INCLUDING the seed (instance 0); an integer >= 1, at most MAX_PATTERN_COUNT (work bound, audit G2 — over the ceiling is a parse-time 422). `count < 1` is a `pattern_bad_count` rebuild error; `count = 1` is a no-op (the body is unchanged).
             */
            count: number;
            /** @description World-space direction of the row; only its DIRECTION is used (magnitude ignored; a zero-length vector is a `pattern_bad_direction` rebuild error) */
            direction: components["schemas"]["Vec3"];
            /** @description A second direction, making a 2D grid (SolidWorks' Direction 2, Fusion's Rectangular Pattern). Absent reads a single row. */
            direction_2?: components["schemas"]["LinearPatternDirection"] | null;
            /**
             * Distance Type
             * @description How `spacing_mm` is read: `spacing` (the default) is the step between neighboring instances; `extent` is the distance from the seed to the last instance on one side, so the step is `spacing_mm / (count - 1)`.
             * @enum {string}
             */
            distance_type?: "spacing" | "extent";
            /**
             * Flip
             * @description Reverse the direction (the copies go the other way). Absent reads false.
             */
            flip?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "linear";
            /**
             * Skip
             * @description Instances to leave out (SolidWorks' Instances to Skip, Fusion's suppressed instances), by index. Not the seed; each at most once (422s). An index past the current count names no instance and is ignored, so lowering the count never breaks the feature. Absent reads none.
             */
            skip?: components["schemas"]["PatternInstance"][];
            /**
             * Spacing Mm
             * @description Center-to-center step between consecutive instances along `direction` (mm); must be > 0 (a `pattern_bad_spacing` rebuild error otherwise). Validated at rebuild, not at parse (see module note).
             */
            spacing_mm: number;
            /**
             * Symmetric
             * @description Place `count - 1` copies on EACH side of the seed (2 * count - 1 instances along this direction), Fusion's Symmetric direction type; `spacing_mm` is then per side. Absent reads false.
             */
            symmetric?: boolean;
        };
        /**
         * LockMate
         * @description Rigidly fix two instances' relative pose — 0 DOF (design §2.1/§2.3).
         *
         *     Trivial for the solver (it fixes a relative pose, 0 iterative work) and
         *     covers weldments/press-fits. References two instances directly by id (no
         *     picked geometry) — the relative-pose residual drives ``b``'s pose to a fixed
         *     transform of ``a``'s (§2.3).
         */
        LockMate: {
            /**
             * A Instance Id
             * Format: uuid
             * @description First (anchor) instance
             */
            a_instance_id: string;
            /**
             * B Instance Id
             * Format: uuid
             * @description Second (locked) instance
             */
            b_instance_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "lock";
        };
        /**
         * LoftFeature
         * @description ``{"type": "loft", "version": 1, "params": {...}}`` envelope.
         */
        LoftFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["LoftParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "loft";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * LoftParamsV1
         * @description Blend a solid THROUGH two or more ordered section sketches (design §4.3).
         *
         *     The loft sibling of :class:`SweepParamsV1` and the second non-prismatic
         *     body-affecting feature: where sweep drives ONE profile along a path, a loft
         *     skins a solid through an ORDERED list of cross-section sketches (the
         *     transitional-solid / cone / adapter primitive named in the Part-modeling
         *     scorecard notes). It shares the SAME ``add``/``cut`` boolean against the body
         *     chain as extrude/revolve/sweep; the new ingredient is ``profiles``, a list
         *     of ``FeatureRef``s (min 2) to earlier sketch features, blended in list order.
         *
         *     Section representation (v1 DESIGN DECISION — docs/GEOMETRY-QA.md
         *     2026-07-12): each ``profiles`` entry is a whole earlier SKETCH feature
         *     referenced by id — the same stable-feature-id mechanism the extrude/revolve
         *     ``profile`` and sweep ``profile``/``path`` slots use. This is NOT topological
         *     naming (#1): it references a whole feature's evaluated wire, never a picked
         *     sub-edge. A section's non-construction entities form either a single CLOSED
         *     profile wire (built by the shared ``build_profile_face``) OR a single POINT,
         *     interpreted as an APEX vertex (the standard loft-to-a-point tip); an apex may
         *     appear only as the FIRST or LAST section.
         *
         *     Why apex support in v1 (honest limit, not gold-plating): datum planes are
         *     origin-only and mutually perpendicular (never parallel), so two parallel
         *     offset circular sections — a cylinder/frustum — are not authorable until
         *     offset datum planes land. A closed section lofted to an apex point IS
         *     authorable and gives an analytic solid (a pyramid/cone), which is the loft
         *     golden's mass-property anchor.
         *
         *     v1 limits (stated plainly — documented scope, not bugs):
         *
         *     * a RULED (straight) loft through the sections in list order — NO guide
         *       rails, NO tangency/normal end conditions, NO periodic (closed) loft, NO
         *       per-section twist/alignment control (all later, additive params — no
         *       ``param_version`` bump);
         *     * sections are coplanar-or-parallel profiles as authored (each sketch
         *       carries its own plane); an open/non-closed section is a
         *       ``profile_not_closed`` rebuild error, a multi-loop section is
         *       ``profile_unsupported``, and a section ref that is not an earlier ok
         *       sketch is ``reference_unresolved`` (exactly like extrude/sweep);
         *     * incompatible sections (crossed rails), an apex wedged between two wire
         *       sections, or a skin OCCT cannot reduce to exactly one solid is a kernel
         *       ``loft_failed`` rebuild error, never a silently bad body.
         */
        LoftParamsV1: {
            /**
             * Cut Bodies
             * @description CUT only: the bodies the cut removes material from (Fusion 360's Objects To Cut, SolidWorks' Feature Scope). "all" cuts every body the tool meets, found on each rebuild (what a new cut stores); a list of bodies, each by its base feature, cuts exactly those, and one the tool misses is `cut_removed_nothing` pinned to it. Absent (every cut saved before Objects To Cut) cuts the ACTIVE body only, as it always did. Must be absent on an add.
             */
            cut_bodies?: "all" | components["schemas"]["FeatureRef"][] | null;
            /**
             * Merge
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behavior / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
             * @default true
             */
            merge: boolean;
            /**
             * Operation
             * @enum {string}
             */
            operation: "add" | "cut";
            /**
             * Profiles
             * @description Ordered earlier sketch features (>= 2, bounded by MAX_LOFT_SECTIONS — work bound, audit G2) to blend through; each forms a single closed profile wire or a single apex point (design §2.2). Fewer than 2 is a request-validation 422.
             */
            profiles: components["schemas"]["FeatureRef"][];
        };
        /**
         * MateAxisRef
         * @description An axis of an instance's part body: a circular edge's or a cylinder's.
         *
         *     ``signature`` is either a circular edge (``curve == "circle"``, a hole or
         *     shaft rim), whose center and plane give the axis, or a cylindrical face (a
         *     bore or a shaft; ASM-CYL-FACE-ORIGIN), whose own axis it is. The two shapes
         *     share no required field, so rows stored with an edge load unchanged.
         */
        MateAxisRef: {
            /**
             * Instance Id
             * Format: uuid
             * @description The instance whose part body carries this axis
             */
            instance_id: string;
            /**
             * Kind
             * @default axis
             * @constant
             */
            kind: "axis";
            /**
             * Signature
             * @description Stage-1 signature of a circular edge (curve == 'circle') or of a cylindrical face; its axis is the mate's
             */
            signature: components["schemas"]["EdgeSignature"] | components["schemas"]["CylindricalFaceSignature"];
        };
        /**
         * MateEvaluationError
         * @description A per-mate resolution failure inside a 200 (design §4).
         *
         *     A mate whose geometry could not be resolved against the evaluated bodies —
         *     ``subshape_unresolved`` / ``subshape_ambiguous`` (from the reused stage-1
         *     resolver, #3's chained error) or a reference to an unavailable instance — is
         *     reported here and DROPPED from the solve (the assembly still renders every
         *     instance it can place, degrading to under-constrained rather than failing
         *     the whole evaluation, design §4). A CONFLICTING (unsatisfiable) mate is not
         *     here — it is named in :attr:`AssemblySolveDiagnosis.conflicting_mates`.
         */
        MateEvaluationError: {
            /** @description Typed per-mate failure (code + message) */
            error: components["schemas"]["FeatureError"];
            /**
             * Mate Id
             * Format: uuid
             */
            mate_id: string;
        };
        /**
         * MateFaceRef
         * @description A planar face of an instance's part body (design §1.5/§2.1).
         *
         *     ``signature`` is the SAME :class:`~loft_wire.features.PlanarFaceSignature`
         *     the ``on_face`` datum resolves (topological-naming.md §9) — reused verbatim,
         *     not a parallel taxonomy. ``instance_id`` scopes the face to one instance's
         *     resolved part body (the geometry service resolves the signature against that
         *     body in the part's local frame, §4).
         */
        MateFaceRef: {
            /**
             * Instance Id
             * Format: uuid
             * @description The instance whose part body carries this face
             */
            instance_id: string;
            /**
             * Kind
             * @default face
             * @constant
             */
            kind: "face";
            /** @description Stage-1 planar-face signature (reused from features) */
            signature: components["schemas"]["PlanarFaceSignature"];
        };
        /**
         * MaterialAssignment
         * @description What a document is made of: one default + per-body overrides (design §2).
         *
         *     A multi-body part legitimately mixes materials (a steel pin in an aluminum
         *     housing), so a single document-level material would be wrong for exactly the
         *     parts mass matters most on. The resolution rule is one line — an override
         *     wins over the default (:func:`resolve_body_material`) — and lives here so
         *     every consumer resolves identically.
         *
         *     ``default_material: None`` with no overrides is the HONEST empty state a new
         *     document starts in: no material anywhere, therefore no mass anywhere.
         */
        MaterialAssignment: {
            /**
             * Bodies
             * @description Per-body overrides; at most one entry per base_feature_id.
             */
            bodies?: components["schemas"]["BodyMaterialAssignment"][];
            /**
             * Custom
             * @description A whole copy of every material of the user's own that is named above; left out while there is none. An edit of the original does not change it.
             */
            custom?: components["schemas"]["CustomMaterial"][];
            /**
             * Default Material
             * @description Material for every body without an override; null means the document has no material, so its mass is UNKNOWN (not zero).
             */
            default_material?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener" | "aluminium_2024" | "aluminium_5052" | "aluminium_7075" | "aluminium_a356" | "steel_1045" | "steel_a36" | "steel_4130" | "steel_4140" | "stainless_303" | "stainless_316" | "stainless_17_4" | "tool_steel_a2" | "tool_steel_d2" | "tool_steel_o1" | "tool_steel_h13" | "iron_gray" | "iron_ductile" | "bronze_c932" | "bronze_c954" | "bronze_c510" | "copper_c110" | "titanium_grade_2" | "titanium_6al_4v" | "zinc_zamak_3" | "magnesium_az31b" | "acetal" | "polycarbonate" | "acrylic" | "peek" | "ptfe" | "hdpe" | "uhmw_pe" | "petg" | "tpu" | "rubber_neoprene") | string | null;
        };
        /**
         * MeasureRequest
         * @description Measure the nearest distance between two targets (stateless, one-shot).
         *
         *     ``tree`` is required iff either target is an edge — geometry recomputes
         *     that feature tree (reusing the ``POST /api/v1/evaluate`` machinery, so the
         *     same ordered dispatch + strict-prefix rule applies) and measures the exact
         *     B-rep edge. For point-point, ``tree`` is omitted and no body is built.
         */
        MeasureRequest: {
            /**
             * A
             * @description First measurement target
             */
            a: components["schemas"]["PointTarget"] | components["schemas"]["EdgeTarget"];
            /**
             * B
             * @description Second measurement target
             */
            b: components["schemas"]["PointTarget"] | components["schemas"]["EdgeTarget"];
            /** @description Feature tree to recompute for edge targets (required iff a or b is an edge); ignored for point-point. Its linear_deflection is unused — measurement reads the exact B-rep, never the mesh. */
            tree?: components["schemas"]["EvaluateTreeRequest"] | null;
        };
        /**
         * MeasureResult
         * @description Nearest distance between the two targets plus its components.
         *
         *     ``distance`` is the exact minimum distance; ``delta`` are the signed
         *     component distances from the nearest point on A to the nearest point on B
         *     (its magnitude equals ``distance``). ``point_on_a``/``point_on_b`` are the
         *     witness points (what a UI draws the measurement line between). ``angle_deg``
         *     is the acute angle between the two targets, reported only for edge-edge
         *     where BOTH edges are straight lines (else null — no single direction).
         */
        MeasureResult: {
            /**
             * Angle Deg
             * @description Acute angle between the two targets in degrees [0, 90], reported only for edge-edge where both edges are straight lines; null otherwise (a point or a curved edge has no single direction)
             */
            angle_deg?: number | null;
            /** @description Component distances from the nearest point on A to the nearest point on B (mm): (dx, dy, dz); |delta| == distance */
            delta: components["schemas"]["Vec3"];
            /**
             * Distance
             * @description Exact nearest (minimum) distance between the targets (mm)
             */
            distance: number;
            /**
             * Kind
             * @description Which pair of target flavors was measured
             * @enum {string}
             */
            kind: "point_point" | "point_edge" | "edge_edge";
            /** @description Nearest point on target A (mm) */
            point_on_a: components["schemas"]["Vec3"];
            /** @description Nearest point on target B (mm) */
            point_on_b: components["schemas"]["Vec3"];
        };
        /**
         * MeasuredDimension
         * @description A dimension's value measured from the MODEL, or a typed resolution error.
         *
         *     On success ``value`` + ``unit`` carry the model-true measurement and ``error``
         *     is null; ``foreshortened`` flags a feature not parallel to the view plane
         *     (design §3.2 — the value is still model-true). On failure ``value``/``unit``
         *     are null and ``error`` is a typed ``subshape_unresolved`` / ``subshape_ambiguous``
         *     / ``dimension_wrong_type`` / ``dimension_not_parallel`` (never a 500 — design
         *     §3.3). Mirrors the per-view :class:`DrawingViewResult` success/error envelope for
         *     a single dimension.
         */
        MeasuredDimension: {
            /** @description Where the dimension's reference(s) landed on the CURRENT body (topological-naming §11) — the re-anchored signatures + whether the match was `exact` or `durable`. Null when the dimension could not be resolved at all (`error` set) or for a caller-synthesized value. Additive: a consumer that ignores it reads the same value it always did. */
            anchor?: components["schemas"]["DimensionAnchor"] | null;
            /** @description Typed resolution failure (`subshape_unresolved` / `subshape_ambiguous` / `dimension_wrong_type` / `dimension_not_parallel`), or null on success */
            error?: components["schemas"]["FeatureError"] | null;
            /**
             * Foreshortened
             * @description True when the measured feature is not parallel to the view plane (design §3.2). The value is STILL model-true; the flag warns the UI to dimension it in a true-size view.
             * @default false
             */
            foreshortened: boolean;
            /** @description A hole callout's measured facts; null otherwise */
            hole?: components["schemas"]["HoleCallout"] | null;
            /**
             * Unit
             * @description 'mm' or 'deg'; null when `error` is set
             */
            unit?: ("mm" | "deg") | null;
            /**
             * Value
             * @description Model-true measured value (mm for linear/diameter/radius, degrees for angular); null when `error` is set
             */
            value?: number | null;
        };
        /**
         * MeasuredDimensionResult
         * @description One requested dimension's measured outcome inside a 200 (design §3/§5).
         *
         *     Pairs the echoed correlation ``id`` + the ``view`` it was measured in with the
         *     model-true :class:`MeasuredDimension` (value + unit + ``foreshortened``, OR a
         *     typed ``subshape_unresolved`` / ``subshape_ambiguous`` / ``dimension_wrong_type``
         *     / ``dimension_not_parallel`` error on its ``error`` channel). A per-dimension
         *     measurement failure is THAT
         *     dimension's typed error — never a 500, never a failure of the whole request or
         *     of any OTHER dimension/view — the same never-500 posture as the per-view
         *     :class:`DrawingViewResult` and the per-feature/per-mate strict-prefix rule.
         */
        MeasuredDimensionResult: {
            /**
             * Id
             * @description Echoed correlation id (matches the request input), or null
             */
            id?: string | null;
            /** @description Model-true value + unit + foreshortened flag, or a typed error */
            measured: components["schemas"]["MeasuredDimension"];
            /**
             * View
             * @description The view direction this dimension was measured in
             * @enum {string}
             */
            view: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
        };
        /**
         * MeshStats
         * @description Statistics of the tessellated GLB artifact.
         */
        MeshStats: {
            /**
             * Glb Bytes
             * @description Size of the binary glTF payload in bytes
             */
            glb_bytes: number;
            /** Triangles */
            triangles: number;
            /** Vertices */
            vertices: number;
        };
        /**
         * MidpointConstraint
         * @description A point sits at the MIDDLE of a line.
         *
         *     The constraint that places a hole on the center of an edge, and one of the
         *     four an incumbent sketcher has that this one did not
         *     (docs/AUDIT-PRODUCT.md T-5). ``point`` names a single point — a point
         *     entity's ``position``, a line's endpoint, a circle's or arc's ``center``, a
         *     spline fit point — exactly as :class:`CoincidentConstraint`'s ``a``/``b`` do;
         *     ``line`` is the whole line entity it is centered on.
         *
         *     It is NOT the same as coincident-to-a-midpoint-vertex: a line has no
         *     midpoint vertex to reference, and the whole value of the constraint is that
         *     the point TRACKS the middle as the line's ends move. Removes two degrees of
         *     freedom (the point is fully determined by the line), which is why it takes
         *     two planegcs constraints — on the line, and on its perpendicular bisector —
         *     whose intersection is the midpoint exactly.
         */
        MidpointConstraint: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "midpoint";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
            point: components["schemas"]["EntityPointRef"];
        };
        /**
         * MirrorAxisEntity
         * @description Mirror axis named by an existing **line** entity id.
         *
         *     The cleanest "mirror about this construction centerline" case: ``entity``
         *     must resolve to a :class:`SketchLine` in the request's ``entities`` (else
         *     ``sketch_target_not_found``; a non-line axis entity is
         *     ``sketch_mirror_axis_not_line``). The line's start/end define the axis.
         */
        MirrorAxisEntity: {
            /**
             * Entity
             * @description Id of the line entity to mirror about; must be in `entities`.
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "entity";
        };
        /**
         * MirrorAxisPoints
         * @description Mirror axis given directly as the infinite line through two points.
         *
         *     More general than :class:`MirrorAxisEntity` — no axis entity need exist in
         *     the sketch. ``a`` and ``b`` must be distinct (a zero-length axis is
         *     ``sketch_mirror_degenerate_axis``).
         */
        MirrorAxisPoints: {
            /** @description First point on the mirror axis line (mm). */
            a: components["schemas"]["Point2D"];
            /** @description Second point on the mirror axis line (mm). */
            b: components["schemas"]["Point2D"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "points";
        };
        /**
         * MirrorBodyScope
         * @description ``scope: {"kind": "body", "whole": true}`` — reflect the CURRENT BODY.
         *
         *     Without ``whole`` this is the v1 reading, kept verbatim (design §3.1, §6.1) and
         *     cut-aware: when the active body carries a recorded cut whose reflected tool still
         *     reaches it the mirror reflects that REMOVAL, otherwise the whole body.
         */
        MirrorBodyScope: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "body";
            /**
             * Whole
             * @description Copy the whole body, whatever came before. Send `true` on every new feature. Absent reads false, the older rule: a pattern right after a cut, or a mirror of a body with a cut, copies that cut instead of the body.
             */
            whole?: boolean;
        };
        /**
         * MirrorCopyRef
         * @description Marks a result row as a mirror twin: which mirror, which seed, and
         *     whether it is an opposite-hand version (its mesh is then the reflected
         *     part's own).
         */
        MirrorCopyRef: {
            /**
             * Mirror Id
             * Format: uuid
             */
            mirror_id: string;
            /**
             * Opposite Hand
             * @description An opposite-hand version, not a copy
             * @default false
             */
            opposite_hand: boolean;
            /**
             * Seed Instance Id
             * Format: uuid
             */
            seed_instance_id: string;
        };
        /**
         * MirrorFaceRef
         * @description A planar face picked on a part of the assembly: the plane it lies in.
         *
         *     ``instance_id`` may be a part instance of this assembly or a part inside one
         *     of its sub-assemblies (an occurrence id, as joints use). It may not be a copy
         *     placed by a pattern or a mirror.
         */
        MirrorFaceRef: {
            /**
             * Instance Id
             * Format: uuid
             * @description The instance (or nested occurrence) whose part carries the face
             */
            instance_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "face";
            /** @description Stage-1 signature of the picked planar face */
            signature: components["schemas"]["PlanarFaceSignature"];
        };
        /**
         * MirrorFeature
         * @description ``{"type": "mirror", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-affecting feature (design §7.6): it reflects the current body about a
         *     plane and boolean-unions the reflection into the single body chain — the
         *     reflective sibling of :class:`PatternFeature`. ``params`` is
         *     :class:`MirrorParamsV1`.
         */
        MirrorFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["MirrorParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "mirror";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * MirrorFeaturesScope
         * @description ``scope: {"kind": "features", "features": [...]}`` — reflect these features.
         *
         *     The v2 reading (design §2b/§4): each selected feature's RECORDED RIGID TOOL
         *     SOLID(S) are reflected about the plane and that feature's OWN operation
         *     (``fuse``/``cut``) is re-applied to the active body, in TREE order — never array
         *     order (§8.1: array order is UI-incidental, so honoring it would make identical
         *     models tessellate to different bytes). Parameters are never re-derived: a
         *     reflected circular pattern is correct precisely because its PLACEMENTS are
         *     reflected, where re-deriving the axis would wind the ring backwards (§4.5).
         *
         *     ``features`` names :class:`FeatureRef`s rather than bare UUIDs so each selection
         *     materializes into ``feature_dependencies`` for free (feature-tree §2.3): deleting
         *     a mirrored feature is a 409-with-dependents, a reorder re-checks the
         *     strict-backward rule, and a forward/self reference is a write-time 422. A
         *     non-body-affecting or non-reflectable kind (``sketch``/``datum``, and every
         *     MODIFIER — fillet/chamfer/shell/draft and the sheet-metal family, which have a
         *     RESULT and no tool, §4.3) is refused with the typed per-feature
         *     ``mirror_feature_unsupported`` at rebuild.
         *
         *     ``min_length=1`` because an empty selection is authoring nonsense, not a no-op
         *     mirror (§3.1), and duplicate ids are a 422 rather than silently deduplicated —
         *     naming a feature twice leaves the intent (twice? once?) unstated, which is the
         *     mistake v1 made.
         */
        MirrorFeaturesScope: {
            /**
             * Features
             * @description The features to reflect, each a `FeatureRef` to an earlier body-affecting feature of this tree. Applied in TREE order (the array order is ignored — design §8.1); at least one, at most MAX_MIRROR_SCOPE_FEATURES (work bound); duplicates are a 422.
             */
            features: components["schemas"]["FeatureRef"][];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "features";
        };
        /**
         * MirrorOriginPlaneRef
         * @description An origin plane of the assembly, moved ``offset_mm`` along its normal.
         */
        MirrorOriginPlaneRef: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin_plane";
            /**
             * Offset Mm
             * @description Distance (mm) the plane is moved along its normal (+Z for XY, +X for YZ, +Y for ZX)
             * @default 0
             */
            offset_mm: number;
            /**
             * Plane
             * @description 'xy', 'yz' or 'zx'
             * @enum {string}
             */
            plane: "xy" | "yz" | "zx";
        };
        /**
         * MirrorParamsV1
         * @description Reflect the current body about a plane and union the reflection in.
         *
         *     The mirror feature (BACKLOG P2): a whole-body reflection about ``plane``,
         *     boolean-unioned into the single body chain (design §7.6) — the reflective
         *     sibling of the ADD pattern (see the module note for the shared "replicate the
         *     current body + union" semantics). Like a fillet/chamfer/pattern it carries NO
         *     source ``FeatureRef``: it mirrors the implicit body chain that exists at its
         *     point in the tree, so its dependency on the prior body-affecting feature is
         *     tree order.
         *
         *     ``plane`` is a :data:`GeomRef` — the SAME plane reference a sketch uses (no
         *     new plane taxonomy, DRY): a :class:`DatumPlaneRef` (an origin datum XY/XZ/YZ)
         *     or a :class:`FeatureRef` to an earlier ``datum`` feature (an offset / on-face
         *     / midplane plane). A ``FeatureRef`` that does not resolve to a ``datum`` of
         *     this prefix is a write-time 422 (the eval-time backstop is
         *     ``reference_unresolved``, pinned to the referenced feature).
         *
         *     The reflection is a true handedness-reversing isometry, NOT a translation
         *     (proven by the ``mirror-triangle-prism-2x`` golden). It handles every case
         *     sanely: a body that CLEARS the plane mirrors to a disjoint TWO-lump body
         *     (volume ``2V``); an OVERLAPPING reflection merges to one solid; a SYMMETRIC
         *     body is unchanged. A degenerate/failed reflection is a per-feature
         *     ``mirror_failed`` rebuild error; a mirror with no prior body is
         *     ``no_target_body`` — never a silently wrong body.
         *
         *     ``scope`` (v2, design §3) states WHAT is reflected — the whole ``body`` (the
         *     reading above, kept verbatim) or an explicit selection of ``features``. It
         *     defaults to ``body`` and a persisted params blob with no ``scope`` key reads as
         *     ``body`` (:meth:`_legacy_body_scope`), so every mirror authored before v2
         *     evaluates on unchanged code.
         */
        MirrorParamsV1: {
            /**
             * Plane
             * @description Mirror plane — an origin datum (XY/XZ/YZ `DatumPlaneRef`) or an earlier `datum` feature (`FeatureRef`); the SAME plane vocabulary a sketch uses (discriminated on `kind`)
             */
            plane: components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"];
            /**
             * Scope
             * @description WHAT to reflect (discriminated on `kind`): `body` reflects the current body (the v1 reading — cut-aware, with the reflect-and-union fallback), `features` reflects the recorded tool solids of an explicit tree-ordered selection and re-applies each feature's own boolean. Absent reads `body`, so pre-v2 mirrors are unchanged (design §3.2).
             */
            scope?: components["schemas"]["MirrorBodyScope"] | components["schemas"]["MirrorFeaturesScope"];
        };
        /**
         * MirrorState
         * @description How a mirror evaluated: the twins it placed, or why it placed none.
         */
        MirrorState: {
            /**
             * Asymmetric
             * @description Seeds mirrored as copies whose part (or sub-assembly) is not symmetric about any of its own mid-planes (checked by reflecting it): the copy is not a mirror image, and the seed wants an opposite hand instead
             */
            asymmetric?: string[];
            /**
             * Error Code
             * @description Why the mirror placed nothing, if it did not
             */
            error_code?: string | null;
            /**
             * Error Message
             * @description The same, in words
             */
            error_message?: string | null;
            /**
             * Mirror Id
             * Format: uuid
             */
            mirror_id: string;
            /**
             * Placed
             * @description Twins placed (one per seed), or 0
             */
            placed: number;
        };
        /**
         * NoteAnnotationParams
         * @description A free text note placed on the sheet (design §2.2 v1 minimal).
         *
         *     v1 ships the ``note`` kind only (text + sheet position); a ``leader`` (a note
         *     with a pointer) joins additively later — hence :data:`Annotation` is a plain
         *     alias today (pydantic forbids a single-member discriminated union), promoted
         *     to a ``type``-discriminated union when the second kind lands.
         */
        NoteAnnotationParams: {
            /** @description Where the note would be if the sheet were large enough; set while a smaller sheet holds it at the border, so a larger one puts it back. */
            home?: components["schemas"]["SheetPoint"] | null;
            /** @description Anchor position on the sheet (mm) */
            position: components["schemas"]["SheetPoint"];
            /**
             * Text
             * @description The note body
             */
            text: string;
            /**
             * Type
             * @default note
             * @constant
             */
            type: "note";
        };
        /**
         * OffsetConstraint
         * @description An ASSOCIATIVE offset of a chain of curves (SKETCH-OFFSET-CHAIN).
         *
         *     SolidWorks' Offset Entities and Fusion 360's Offset: ``entities`` are
         *     parallel copies of the chain ``source`` at the distance ``value_mm`` (a
         *     driving dimension: it takes an expression and a name like any other), one
         *     per source curve in the same order, and they follow the chain on every
         *     solve. The offset entities are held fixed by the solver (0 DOF), like a
         *     projected entity; the offset pass places them from the solved chain. A
         *     source may be a projected entity (the lip case: project the rim, offset
         *     it).
         *
         *     ``source`` is the chain in order, each curve joined end to end to the next
         *     (and the last to the first when the chain is closed; a lone circle is a
         *     closed chain of one). Lines, arcs and circles only.
         *
         *     Sides: an OPEN chain offsets to the left of its direction (the first
         *     source curve's direction as it runs into the second; a lone line or arc
         *     its own start to end); a CLOSED chain offsets OUTWARD. ``flip`` takes the
         *     other side. Joins follow SolidWorks and Fusion 360: where two curves meet
         *     tangent their offsets still meet; at a sharp corner both offsets are
         *     extended or trimmed to where they cross, so a rectangle offsets to a
         *     rectangle; an arc offsets to a concentric arc. When the offset cannot be
         *     built (an arc or a segment collapses, two offsets never meet, the chain is
         *     no longer joined) the offset entities keep their last positions and the
         *     solved payload's ``offsets`` says why: the sketch never fails for it.
         */
        OffsetConstraint: {
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Entities
             * @description The offset curves, one per source curve, in the same order.
             */
            entities: string[];
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * Flip
             * @description Offset to the other side: right of an open chain, inward for a closed one.
             * @default false
             */
            flip: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "offset";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Source
             * @description The chain to offset, in chain order.
             */
            source: string[];
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * OmittedOccurrences
         * @description The occurrences an assembly's export or drawing leaves out, by part.
         */
        OmittedOccurrences: {
            /**
             * Complete
             * @description False when `parts` was cut to fit the header bound; `count` is still the total
             * @default true
             */
            complete: boolean;
            /**
             * Count
             * @description Total occurrences left out
             */
            count: number;
            /**
             * Parts
             * @description One entry per part, in the order the solve first meets them
             */
            parts: components["schemas"]["OmittedPart"][];
        };
        /**
         * OmittedPart
         * @description One PART that produced no body, folded over everywhere it occurs.
         *
         *     The same fold the web's assembly Partial gate makes (``partFailures.ts``):
         *     one entry per part document, named as the user knows the part ("Crank arm",
         *     the instance's ``<n>`` stripped), counting its occurrences at any depth:
         *     directly, inside sub-assemblies, and as component-pattern copies.
         */
        OmittedPart: {
            /**
             * Code
             * @description The kernel's typed code (`no_body`, …)
             */
            code: string;
            /**
             * Message
             * @description The kernel's sentence. Empty in the export header, which carries only names, codes and counts.
             * @default
             */
            message: string;
            /**
             * Name
             * @description The part's name as the user knows it ("Crank arm")
             */
            name: string;
            /**
             * Occurrences
             * @description Occurrences the file leaves out
             */
            occurrences: number;
            /**
             * Part Document Id
             * @description The part document (the `part_key` before `@`); null if unknown
             */
            part_document_id?: string | null;
        };
        /**
         * OriginAxis
         * @description ``kind: "origin_axis"`` — one of the three WORLD origin axes (X, Y, Z).
         *
         *     The always-available axis (REVOLVE-1): a part that has no construction
         *     centerline drawn still has X, Y and Z through the world origin, so a plain
         *     closed profile can be turned without first learning the centerline idiom.
         *     The reference is a pure enum — no sketch entity, no picked sub-geometry —
         *     so it is the most rebuild-stable axis there is: nothing upstream can move,
         *     rename or delete it, and it is wholly independent of topological naming (#1).
         *
         *     The axis must LIE IN the profile's sketch plane, exactly as a sketch-line
         *     axis does by construction. Revolving a planar profile about an axis that
         *     leaves its plane sweeps material out of the profile's own cross-section, so
         *     an out-of-plane pick is the per-feature ``axis_not_in_sketch_plane`` error,
         *     never a silently wrong solid. Concretely: a sketch on the ``XY`` origin
         *     datum turns about ``X`` or ``Y`` and REFUSES ``Z`` (its normal); ``XZ``
         *     turns about ``X`` or ``Z`` and refuses ``Y``; ``YZ`` turns about ``Y`` or
         *     ``Z`` and refuses ``X``. A sketch on an OFFSET datum refuses every origin
         *     axis that its offset has lifted the plane away from (RESEARCH §12 — the
         *     plane slides along its own normal), which is honest: the origin axis is no
         *     longer in that plane.
         */
        OriginAxis: {
            /**
             * Axis
             * @description World origin axis (through 0,0,0) to revolve about. It must lie in the profile's sketch plane — an out-of-plane choice (e.g. Z for a sketch on the XY datum) is an `axis_not_in_sketch_plane` rebuild error.
             * @enum {string}
             */
            axis: "X" | "Y" | "Z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin_axis";
        };
        /**
         * OriginAxisRef
         * @description One of the assembly's origin axes (X, Y or Z through the origin).
         */
        OriginAxisRef: {
            /**
             * Axis
             * @description 'x', 'y' or 'z'
             * @enum {string}
             */
            axis: "x" | "y" | "z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin_axis";
        };
        /**
         * OverlayEdge
         * @description One pickable B-rep edge of the evaluated body (transient index).
         *
         *     The list position of this edge in :attr:`OverlayResult.edges` is its
         *     transient 0-based index — the SAME ordinal ``body.edges()`` yields, so
         *     passing it as :class:`~loft_wire.measure.EdgeTarget` ``index`` measures
         *     THIS edge. The transient index is for MEASUREMENT; the STABLE, rebuild-
         *     surviving reference is :attr:`signature` (topological naming) — echo it into
         *     an ``EdgeSubshapeRef`` to fillet/chamfer exactly this edge.
         */
        OverlayEdge: {
            /** @description Edge end vertex, world mm (curve param 1); equals start for a closed edge such as a full circle */
            end: components["schemas"]["Vec3"];
            /**
             * Kind
             * @description Curve family (line/circle/other) — a rendering hint only; measurement reads the exact B-rep, never this tag
             * @enum {string}
             */
            kind: "line" | "circle" | "other";
            /**
             * Polyline
             * @description Ordered world-mm points to draw the edge as a polyline (>= 2 points, start..end inclusive). A straight edge is exactly [start, end]; a curved edge is sampled to the request tree's linear_deflection — the SAME tolerance policy as the mesh, no new epsilon.
             */
            polyline: components["schemas"]["Vec3"][];
            /**
             * Seam
             * @description This is not an edge of the part but the seam where a closed face (a cylinder, a sphere, a closed sweep) meets itself. It holds its place in the list so indices do not shift, and it resolves if a saved feature names it, but a client must not draw it, count it or offer it.
             * @default false
             */
            seam: boolean;
            /** @description Stage-1 edge signature (curve/endpoints/midpoint/length) — the SAME fingerprint the fillet/chamfer picked-edge resolver matches against (one enumeration: pick side == resolve side, an order-equality gate proves it). Echo it into an EdgeSubshapeRef to round THIS edge. Unlike the transient index, it survives rebuilds (best-effort, stage 1). */
            signature: components["schemas"]["EdgeSignature"];
            /** @description Edge start vertex, world mm (curve param 0) */
            start: components["schemas"]["Vec3"];
        };
        /**
         * OverlayFace
         * @description One face of the evaluated body — pickable for a sketch datum-on-a-face.
         *
         *     A PLANAR face carries a stage-1
         *     :class:`~loft_wire.features.PlanarFaceSignature` — the SAME fingerprint
         *     a datum-on-face ``SubshapeRef`` stores and the geometry resolver matches
         *     against (one enumeration: the pick side and the resolve side share
         *     ``geometry.kernel.faces.planar_faces``; an order-equality gate proves it). To
         *     place a sketch on a face, echo its ``signature`` into a ``SubshapeRef`` — the
         *     same round-trip a vertex makes into a ``PointTarget``. A NON-planar face has
         *     ``signature = null`` and is not sketchable in v1 (topological naming's face
         *     signatures are planar-only until edge/curved-surface support lands).
         *
         *     ``index`` is TRANSIENT — the ``body.faces()`` position for THIS tree only,
         *     not stable across edits (the persisted reference is the signature, never the
         *     index — topological naming, feature-tree design §2.4).
         */
        OverlayFace: {
            /** @description Axis, radius and centroid of a CYLINDRICAL face (a hole wall, a shaft), null for any other face. Echo it into a circular pattern's `cylinder_face` axis reference to turn about this face's axis (PATTERN-GRID). */
            cylinder?: components["schemas"]["CylindricalFaceSignature"] | null;
            /**
             * Feature Id
             * @description Feature that OWNS this face (created it, or last modified it into its current form) — the tree feature id (FeatureResult.feature_id / the evaluate request's feature.id), for feature-localized selection highlighting (FINDINGS #9). Map a selected feature id to its faces by collecting every OverlayFace whose feature_id equals it; each face's `index` is its body.faces() ordinal (== the GLB primitive ordinal, one glTF primitive per B-rep face), so those indices are the mesh face set to highlight. Best-effort provenance for RENDERING (a cylindrical hole wall attributes to the hole, the untouched base faces to the extrude); NOT a rebuild-surviving reference (that is the signature). Null when the server did not compute attribution: an older payload, a body with no body-affecting feature, or a body past MAX_PROVENANCE_FACES (work bound, audit H4 — attribution degrades to null rather than pinning a worker; clients must handle null and fall back to whole-body selection).
             */
            feature_id?: string | null;
            /**
             * Index
             * @description Transient 0-based body.faces() index (this tree only; NOT stable across edits — the stored reference is the signature)
             */
            index: number;
            /**
             * Planar
             * @description True if the face is planar (sketchable — carries a signature)
             */
            planar: boolean;
            /** @description Stage-1 face signature (normal/centroid/area) for a planar face; null for a non-planar face. Echo it into a SubshapeRef to place a datum-on-a-face sketch here. */
            signature?: components["schemas"]["PlanarFaceSignature"] | null;
        };
        /**
         * OverlayRequest
         * @description Request the pickable selection geometry of an evaluated feature tree.
         *
         *     ``tree`` is recomputed with the SAME ordered dispatch + strict-prefix rule
         *     as ``POST /api/v1/evaluate`` / ``/measure`` (reusing ``evaluate_tree``); the
         *     overlay is built from the last-good body. Its ``linear_deflection`` also
         *     fixes the curved-edge polyline sampling (one tolerance, no ad-hoc epsilon).
         *     A tree that recomputes to no body is a clean 422 ``tree_overlay_failed``.
         */
        OverlayRequest: {
            /** @description Feature tree to recompute; the overlay describes its last-good body */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * OverlayResult
         * @description Pickable selection geometry of the evaluated body (all coords world mm).
         *
         *     ``vertices`` and ``edges`` are index-aligned with the recomputed body's
         *     deterministic ``.vertices()`` / ``.edges()`` lists. A client snaps to a
         *     vertex (exact point-point / point-edge) by echoing its coordinates as a
         *     ``PointTarget``, and measures an edge by sending its list index as an
         *     ``EdgeTarget``. Both index spaces are TRANSIENT — this request/tree only.
         */
        OverlayResult: {
            /**
             * Edges
             * @description Edges in body.edges() order — the SAME enumeration measure resolves EdgeTarget.index against. Offer the ones that are not a `seam`
             */
            edges: components["schemas"]["OverlayEdge"][];
            /**
             * Faces
             * @description Faces in body.faces() order; each planar face carries the SAME stage-1 signature the datum-on-face resolver matches against — echo a planar face's signature into a SubshapeRef to sketch on it
             */
            faces: components["schemas"]["OverlayFace"][];
            /**
             * Vertices
             * @description Exact world-mm snap points in body.vertices() order; echo one back as a measure PointTarget for an exact point measurement
             */
            vertices: components["schemas"]["Vec3"][];
        };
        /**
         * ParallelConstraint
         * @description Two lines have equal direction.
         *
         *     Relates two **whole** line entities (by id, not by endpoint) — contrast
         *     with :class:`CoincidentConstraint`, whose ``a``/``b`` name single points.
         *     Removes one rotational degree of freedom. Both entities must be lines.
         */
        ParallelConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "parallel";
        };
        /**
         * PartAppearances
         * @description One part's colors in an assembly export, for every occurrence of it.
         */
        PartAppearances: {
            /** Appearances */
            appearances?: components["schemas"]["BodyAppearance"][];
            /** Face Appearances */
            face_appearances?: components["schemas"]["FaceAppearance"][];
            /**
             * Part Key
             * @description The ``part_key`` of the occurrences it colors
             */
            part_key: string;
        };
        /**
         * PartCopy
         * @description A part made by copying another into a design, and what it was copied from.
         */
        PartCopy: {
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /** Sources */
            sources: components["schemas"]["CopySource"][];
        };
        /**
         * PathSketchCurve
         * @description ``kind: "sketch_curve"``: one curve entity of an EARLIER sketch.
         *
         *     ``sketch`` may also name a 3D sketch (:mod:`loft_wire.sketch_3d`), whose
         *     lines are already in model space; ``entity`` is then a line id.
         *
         *     ``sketch`` materializes into ``feature_dependencies`` like an extrude's
         *     profile; ``entity`` is the sketch-local id of a line, arc, circle or spline
         *     (a construction curve counts: it is what a skeleton is drawn in). The curve
         *     is read from the SOLVED sketch on every rebuild, so re-dimensioning the
         *     skeleton moves every pipe on it.
         */
        PathSketchCurve: {
            /**
             * Entity
             * @description Sketch-local id of a line, arc, circle or spline in it.
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "sketch_curve";
            /** @description The EARLIER sketch that owns the curve. */
            sketch: components["schemas"]["FeatureRef"];
        };
        /**
         * PatternBodyScope
         * @description ``scope: {"kind": "body", "whole": true}`` — repeat the CURRENT BODY.
         *
         *     Without ``whole`` this is the v1 reading, NAMED rather than implied (design §2):
         *     both inference rules above run verbatim, on the same code path, producing the
         *     same bytes — so the shipped pattern goldens' byte identity is STRUCTURAL, not
         *     measured. That reading still flips as §1 measures, which is why the UI writes
         *     ``whole`` on every new pattern.
         */
        PatternBodyScope: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "body";
            /**
             * Whole
             * @description Copy the whole body, whatever came before. Send `true` on every new feature. Absent reads false, the older rule: a pattern right after a cut, or a mirror of a body with a cut, copies that cut instead of the body.
             */
            whole?: boolean;
        };
        /**
         * PatternCopyRef
         * @description Marks a result row as a pattern copy: which pattern, which seed.
         */
        PatternCopyRef: {
            /**
             * Index
             * @description 1 = the first copy after the seed
             */
            index: number;
            /**
             * Pattern Id
             * Format: uuid
             */
            pattern_id: string;
            /**
             * Seed Instance Id
             * Format: uuid
             */
            seed_instance_id: string;
        };
        /**
         * PatternCount
         * @description How many a pattern places when evaluated, the seed included, or why it
         *     places none. ``count`` is per seed.
         */
        PatternCount: {
            /**
             * Count
             * @description Copies per seed, the seed included; null when the pattern could not be resolved (see `error`)
             */
            count: number | null;
            /**
             * Error Code
             * @description Why the pattern did not resolve, if it did not
             */
            error_code?: string | null;
            /**
             * Error Message
             * @description The same, in words
             */
            error_message?: string | null;
            /**
             * Pattern Id
             * Format: uuid
             */
            pattern_id: string;
            /** @description A hole pattern only: the hole the seed sits in, when that is not the stored `seed_hole`. The copies are placed from this one. Omitted when they start from the stored hole. */
            seed_hole?: components["schemas"]["HoleRef"] | null;
            /**
             * Warning Code
             * @description The copies are placed, but the user should check them: `pattern_seed_not_in_hole`, `pattern_seed_in_several_holes` or `pattern_several_per_hole`. Omitted when there is nothing to check.
             */
            warning_code?: string | null;
            /**
             * Warning Message
             * @description The same, in words
             */
            warning_message?: string | null;
        };
        /**
         * PatternCountsResult
         * @description Every pattern of an evaluation request, at every level, with its count.
         */
        PatternCountsResult: {
            /** Counts */
            counts: components["schemas"]["PatternCount"][];
        };
        /**
         * PatternFeature
         * @description ``{"type": "pattern", "version": 1, "params": {...}}`` envelope.
         */
        PatternFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["PatternParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "pattern";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * PatternFeaturesScope
         * @description ``scope: {"kind": "features", "features": [...]}`` — repeat these features.
         *
         *     The v2 reading (design §2/§3): each selected feature's RECORDED RIGID TOOL
         *     SOLID(S) are PLACED at the pattern's ``k = 1 .. count-1`` placements and that
         *     feature's OWN operation (``fuse``/``cut``) is re-applied to the active body, in
         *     TREE order — never array order (§6: array order is UI-incidental, so honoring
         *     it would make identical models tessellate to different bytes). The placements
         *     come from the SAME kernel helpers the ``body`` path calls, so what a selection
         *     repeats can never drift from what a pattern applies.
         *
         *     ``features`` names :class:`FeatureRef`s rather than bare UUIDs so each selection
         *     materializes into ``feature_dependencies`` for free (feature-tree §2.3): deleting
         *     a patterned feature is a 409-with-dependents, a reorder re-checks the
         *     strict-backward rule, and a forward/self reference is a write-time 422. A
         *     non-body-affecting or non-repeatable kind (``sketch``/``datum``, and every
         *     MODIFIER — fillet/chamfer/shell/draft and the sheet-metal family, which have a
         *     RESULT and no tool) is refused with the typed per-feature
         *     ``pattern_feature_unsupported`` at rebuild.
         *
         *     ``min_length=1`` because an empty selection is authoring nonsense, not a no-op
         *     pattern, and duplicate ids are a 422 rather than silently deduplicated — naming
         *     a feature twice leaves the intent (twice? once?) unstated, which is the mistake
         *     v1 made.
         */
        PatternFeaturesScope: {
            /**
             * Features
             * @description The features to repeat, each a `FeatureRef` to an earlier body-affecting feature of this tree. Applied in TREE order (the array order is ignored — design §6); at least one, at most MAX_PATTERN_SCOPE_FEATURES (work bound); duplicates are a 422.
             */
            features: components["schemas"]["FeatureRef"][];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "features";
        };
        /**
         * PatternInstance
         * @description One instance of a pattern by its indices, for ``skip``.
         *
         *     ``i`` counts steps along direction 1 (a circular pattern's ``k``), ``j``
         *     along direction 2. A symmetric direction's far side has negative indices.
         *     ``(0, 0)`` is the seed, which cannot be skipped.
         */
        PatternInstance: {
            /**
             * I
             * @description Steps along direction 1 (or around the ring).
             */
            i: number;
            /**
             * J
             * @description Steps along direction 2; absent reads 0.
             */
            j?: number;
        };
        /**
         * PatternParamsV1
         * @description Repeat the current single body into a linear row or circular ring.
         *
         *     Wraps the discriminated :data:`PatternGeometry` under ``pattern`` (the
         *     nested-discriminator idiom of :class:`RevolveParamsV1`'s ``axis``). In the
         *     ``body`` scope a pattern carries NO ``FeatureRef``: it operates on the implicit
         *     single body chain that exists at its point in the tree (design §7.6), so its
         *     dependency on the prior body-affecting feature is tree order, not a reference.
         *     See the module-level DESIGN DECISION note for the v1 "pattern the whole body +
         *     union" semantics and its stated limitations.
         *
         *     ``scope`` (v2, docs/design/pattern-scope.md) states WHAT is repeated — the whole
         *     ``body`` (the reading above, kept verbatim) or an explicit selection of
         *     ``features``, which DOES materialize ``feature_dependencies``. It defaults to
         *     ``body`` and a persisted params blob with no ``scope`` key reads as ``body``
         *     (:meth:`_legacy_body_scope`), so every pattern authored before v2 evaluates on
         *     unchanged code.
         */
        PatternParamsV1: {
            /**
             * Pattern
             * @description Linear or circular pattern geometry (discriminated on `kind`)
             */
            pattern: components["schemas"]["LinearPatternParamsV1"] | components["schemas"]["CircularPatternParamsV1"];
            /**
             * Scope
             * @description WHAT to repeat (discriminated on `kind`): `body` repeats the current body (the v1 reading — cut-aware, with the vacuous-cut fallback), `features` places the recorded tool solids of an explicit tree-ordered selection and re-applies each feature's own boolean. Absent reads `body`, so pre-v2 patterns are unchanged (design §2.1).
             */
            scope?: components["schemas"]["PatternBodyScope"] | components["schemas"]["PatternFeaturesScope"];
        };
        /**
         * PerpendicularConstraint
         * @description Two lines are orthogonal (their directions differ by 90°).
         *
         *     Relates two whole line entities by id; removes one rotational degree of
         *     freedom. Both entities must be lines.
         */
        PerpendicularConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "perpendicular";
        };
        /**
         * PickedEdgesSelector
         * @description SPECIFIC picked edges, named by stage-1 :class:`EdgeSignature` refs.
         *
         *     The topological-naming variant (design §2.4/§10) — the "the edge I clicked"
         *     selection the predicates structurally cannot express. Each ref is an
         *     :class:`EdgeSubshapeRef` the geometry service resolves against the current
         *     body — nearest-within-tolerance, exactly one or an honest error. At least
         *     one ref (an empty pick is a request-validation 422, never a silent no-op).
         *
         *     ``tangent_chain`` extends every resolved pick along its tangent neighbors
         *     (edges that continue it with no kink at a shared vertex) on EVERY rebuild,
         *     so the chain is a rule: if an edit adds a tangent arc to the loop, the
         *     fillet follows it. OCCT's blend propagates along a tangent chain whatever
         *     the edge list says (ChFi3d), so ``false`` cannot stop a round at a tangent
         *     vertex; what ``true`` adds is that the chain is IN the selection, which is
         *     what the dialog previews and what the fillet's face names are built from.
         *     Absent reads ``false``, so a persisted pick rebuilds exactly as before.
         */
        PickedEdgesSelector: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "edges";
            /**
             * Refs
             * @description The specific picked edges (>= 1, bounded by MAX_SELECTOR_REFS — work bound, audit G2), each a stage-1 EdgeSignature reference resolved against the current body
             */
            refs: components["schemas"]["EdgeSubshapeRef"][];
            /**
             * Tangent Chain
             * @description Extend each picked edge along its tangent neighbors on every rebuild (SolidWorks' Tangent propagation, Fusion's Tangent chain). Absent reads false: the picked edges alone, as before.
             */
            tangent_chain?: boolean;
        };
        /**
         * PipeFeature
         * @description ``{"type": "pipe", "version": 1, "params": {...}}`` (:mod:`loft_wire.pipe`).
         */
        PipeFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["PipeParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "pipe";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * PipeParamsV1
         * @description A circular or ring section swept along a picked chain of curves.
         *
         *     See the module docstring. ``operation`` and ``merge`` are the other
         *     sketch solids' fields: ``add`` with ``merge`` joins the tube to the active
         *     body (Fusion's *Join*), ``add`` without it starts a new body (*New Body*),
         *     and ``cut`` removes it from the bodies ``cut_bodies`` names (*Cut*;
         *     Objects To Cut, :mod:`loft_wire.cut_bodies`). Failures are typed
         *     rebuild errors on the pipe: ``reference_unresolved`` (a missing sketch or
         *     curve), ``subshape_unresolved`` / ``subshape_ambiguous`` (an edge),
         *     ``sweep_path_not_connected`` (branched or disjoint picks, or a curve
         *     picked twice), ``sweep_failed`` (a bend tighter than the section),
         *     ``sweep_self_intersecting`` (the path comes back through the tube).
         */
        PipeParamsV1: {
            /**
             * Cut Bodies
             * @description CUT only: the bodies the cut removes material from (Fusion 360's Objects To Cut, SolidWorks' Feature Scope). "all" cuts every body the tool meets, found on each rebuild (what a new cut stores); a list of bodies, each by its base feature, cuts exactly those, and one the tool misses is `cut_removed_nothing` pinned to it. Absent (every cut saved before Objects To Cut) cuts the ACTIVE body only, as it always did. Must be absent on an add.
             */
            cut_bodies?: "all" | components["schemas"]["FeatureRef"][] | null;
            /**
             * Merge
             * @description ADD only: True joins the tube to the active body (or starts the first body); False starts a NEW body. Ignored for a cut.
             * @default true
             */
            merge: boolean;
            /**
             * Operation
             * @enum {string}
             */
            operation: "add" | "cut";
            /**
             * Outer Diameter Mm
             * @description Outside diameter of the tube section (mm).
             */
            outer_diameter_mm: number;
            /**
             * Path
             * @description The picked curves, in pick order (>= 1): sketch curves of earlier sketches and/or edges of an earlier body. They must form one connected chain, open or closed, with no branch.
             */
            path: (components["schemas"]["PathSketchCurve"] | components["schemas"]["EdgeSubshapeRef"])[];
            /**
             * Wall Thickness Mm
             * @description Wall thickness (mm) of a HOLLOW pipe: the section is a ring from the outside diameter inwards. Null for a solid round bar. Must be less than the outer radius.
             */
            wall_thickness_mm?: number | null;
        };
        /**
         * Placement
         * @description A rigid pose — translation + orientation — of an instance (design §2.3).
         *
         *     ``position`` is the world-mm translation; ``orientation`` defaults to the
         *     identity quaternion so an authored instance with no rotation carries a
         *     minimal placement. On the wire everywhere (authored seed AND solved result,
         *     §4) so the solver never converts representation at the boundary.
         */
        Placement: {
            /**
             * @description Unit quaternion orientation; identity (0,0,0,1) by default
             * @default {
             *       "w": 1,
             *       "x": 0,
             *       "y": 0,
             *       "z": 0
             *     }
             */
            orientation: components["schemas"]["Quat"];
            /** @description Translation, world mm */
            position: components["schemas"]["Vec3"];
        };
        /**
         * PlanarFaceSignature
         * @description §2b stage-1 geometric fingerprint of a PLANAR face — typed, kernel-free.
         *
         *     Full-precision invariants (§7.2 forbids quantizing the stored identity): the
         *     outward unit ``normal``, the area ``centroid`` (world mm), and the
         *     ``area_mm2``. A planar face is uniquely fixed among a body's faces by
         *     (normal, centroid, area) in the common case; congruent twins of a symmetric
         *     part tie and resolve to an honest ``subshape_ambiguous`` (§5), never a guess.
         *     Matching is nearest-within-tolerance at the documented subshape tolerance
         *     (geometry.kernel.faces / docs/GEOMETRY-QA.md), never an ad-hoc epsilon.
         *
         *     OUTER-BOUNDARY INVARIANTS (§12b, GEOM-3 — the three ``outer_*`` fields).
         *     ``centroid`` and ``area_mm2`` are functions of what has been CUT INTO the
         *     face, not of the face's identity, so on a face carrying more than one feature
         *     they go stale the moment any earlier feature on it changes (§12a). Tier 4 of
         *     the resolver worked around that by INFERRING a bound on the missing quantity
         *     from the three numbers above, and the bound degrades linearly with how
         *     perforated the face is — on an ordinary vented plate it admitted a deleted
         *     boss top covering a quarter of the plate, i.e. silent wrong geometry. These
         *     three fields carry the missing quantity outright: the area, the area centroid
         *     and the perimeter of the region the face's OUTER WIRE encloses, all of them
         *     pure functions of that wire and therefore untouched by any interior edit
         *     (drilling, enlarging, moving or adding a hole).
         *
         *     They are OPTIONAL because every selector persisted before they existed must
         *     keep resolving: the resolver DUAL-READS (``geometry.kernel.faces``), taking
         *     the exact outer-wire comparison when they are present and the §12a inferred
         *     band when they are not. The pick side emits them for every planar face from
         *     2026-08-16 on, so the legacy population is closed. Emit all three or none —
         *     a signature carrying some but not all is refused rather than downgraded.
         */
        PlanarFaceSignature: {
            /**
             * Area Mm2
             * @description Face area (mm^2), full precision
             */
            area_mm2: number;
            /** @description Area centroid of the face, world mm (full precision) */
            centroid: components["schemas"]["Vec3"];
            /** @description Outward unit normal of the planar face (full precision) */
            normal: components["schemas"]["Vec3"];
            /**
             * Outer Area Mm2
             * @description Area (mm^2) of the region the face's OUTER wire encloses — the face with its holes plugged. Invariant under any interior boundary edit (topological-naming §12b). Absent on selectors authored before 2026-08-16, which fall back to the §12a inferred band.
             */
            outer_area_mm2?: number | null;
            /** @description Area centroid of the outer-wire region, world mm (full precision). Absent on selectors authored before 2026-08-16. */
            outer_centroid?: components["schemas"]["Vec3"] | null;
            /**
             * Outer Perimeter Mm
             * @description Length (mm) of the face's OUTER wire. Separates two outer regions that share an area and a centroid but not a shape. Absent on selectors authored before 2026-08-16.
             */
            outer_perimeter_mm?: number | null;
            /**
             * Subshape Type
             * @default face
             * @constant
             */
            subshape_type: "face";
            /**
             * Surface
             * @default plane
             * @constant
             */
            surface: "plane";
            /**
             * Topo Name
             * @description History-based name of the picked subshape (DESIGN-INTENT-REFS): which feature made it and from what, never where it is, so it survives a dimension edit that moves it. The resolver tries it after the exact signature and before the geometric tiers, and only when exactly one current subshape holds it. Absent on selectors authored before 2026-10-01 and on subshapes the kernel could not name; resolution is then unchanged.
             */
            topo_name?: string | null;
        };
        /**
         * Point2D
         * @description A point in sketch-plane coordinates (mm).
         */
        Point2D: {
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * PointDistanceConstraint
         * @description Dimension: the distance between two points (mm).
         *
         *     SKETCH-POINT-DISTANCE. Fusion 360's Sketch Dimension on two points gives the
         *     aligned distance, or the horizontal or vertical one depending on where the
         *     label is dropped; SolidWorks and Onshape do the same. ``direction`` records
         *     that choice.
         *
         *     The horizontal and vertical forms hold a SIGNED offset whose sign is read
         *     from the geometry as submitted, so ``b`` stays on the side of ``a`` it was
         *     drawn on and typing a number never mirrors the sketch. The aligned form is
         *     a distance and has no side.
         */
        PointDistanceConstraint: {
            a: components["schemas"]["DimensionPointRef"];
            b: components["schemas"]["DimensionPointRef"];
            /**
             * Direction
             * @description `aligned` (straight-line distance), `horizontal` (along sketch X) or `vertical` (along sketch Y).
             * @default aligned
             * @enum {string}
             */
            direction: "aligned" | "horizontal" | "vertical";
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "point_distance";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * PointLineDistanceConstraint
         * @description Dimension: the perpendicular distance from a point to a line (mm).
         *
         *     SKETCH-POINT-DISTANCE. Fusion 360's Sketch Dimension on a point and a line
         *     gives the perpendicular distance to the line's infinite support; so do
         *     SolidWorks and Onshape. It is how a lip is held 1 mm inside a rim. Two
         *     parallel lines are dimensioned the same way, from an end of one to the
         *     other.
         *
         *     The distance is SIGNED in the solver: the point stays on the side of the
         *     line it was drawn on, read from the geometry as submitted. planegcs's own
         *     point-to-line distance is unsigned, so without that a value edit could
         *     carry the point across the line and still report the typed number.
         */
        PointLineDistanceConstraint: {
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "point_line_distance";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            point: components["schemas"]["DimensionPointRef"];
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * PointTarget
         * @description A measurement endpoint given by explicit world coordinates (mm).
         *
         *     Exact on its own — a picked vertex/snap point already has exact world
         *     coordinates, so no body recomputation is needed for a point target.
         */
        PointTarget: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "point";
            /** @description World-space coordinates of the point (mm) */
            position: components["schemas"]["Vec3"];
        };
        /**
         * PointToPointMeasurement
         * @description Measure the distance between two model-edge endpoints (design §3.1/§3.3).
         */
        PointToPointMeasurement: {
            /** @description First endpoint */
            a: components["schemas"]["DimensionEndpointRef"];
            /** @description Second endpoint */
            b: components["schemas"]["DimensionEndpointRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            mode: "point_to_point";
            /**
             * Orientation
             * @description aligned, or along the view's x / y axis
             * @default aligned
             * @enum {string}
             */
            orientation: "aligned" | "horizontal" | "vertical";
        };
        /**
         * PreviewEdge
         * @description One edge the selector takes, drawable.
         */
        PreviewEdge: {
            /**
             * Chained
             * @description Not named by the selector, but rounded anyway: the blend carries the round along this edge's tangent chain
             */
            chained: boolean;
            /**
             * Corner
             * @description The corner this edge's faces make
             * @enum {string}
             */
            corner: "concave" | "convex" | "mixed" | "other";
            /**
             * Index
             * @description Transient body.edges() index (this tree)
             */
            index: number;
            /**
             * Is Pick
             * @description This edge IS the pick ``pick`` names, not one its tangent chain reached
             * @default false
             */
            is_pick: boolean;
            /**
             * Length Mm
             * @description The edge's length
             */
            length_mm: number;
            /**
             * Pick
             * @description For PICKED edges: the position in ``edges.refs`` of the pick that takes this edge (the pick itself, or the one whose tangent chain reaches it); null for a predicate or rule
             */
            pick?: number | null;
            /**
             * Polyline
             * @description World-mm polyline at the tree's linear_deflection
             */
            polyline: components["schemas"]["Vec3"][];
        };
        /**
         * ProjectedPoint
         * @description A 2D point of a projected view edge, in view-plane mm at the view's scale.
         *
         *     View-local millimeters (model-mm x the view scale, design §9 q4) — NOT yet
         *     placed at a sheet position (sheet layout is a later slice). A projected edge's
         *     endpoints, midpoint, center, and polyline sample points are all this type.
         */
        ProjectedPoint: {
            /**
             * X Mm
             * @description X in the view plane (mm, model-mm x scale)
             */
            x_mm: number;
            /**
             * Y Mm
             * @description Y in the view plane (mm, model-mm x scale)
             */
            y_mm: number;
        };
        /**
         * ProjectedViewEdge
         * @description One classified 2D edge of a projected view (design §1.3) — a neutral
         *     primitive, never a kernel handle (the boundary twin of
         *     ``geometry.drawings.project.ProjectedEdge``).
         *
         *     ``visible`` distinguishes solid-drawn (``True``) from hidden/dashed (``False``,
         *     occluded). ``start``/``end`` are the canonical (orientation-independent)
         *     endpoints and ``midpoint`` a point ON the edge. ``center``/``radius`` are
         *     populated for ``circle``/``arc`` (a real projected circle a Ø/radius dimension
         *     reads off, §1.1); ``points`` holds the sampled vertices of a ``polyline``
         *     (empty for the analytic kinds). Edges arrive in the canonical total order
         *     (§1.4) — a consumer serializing them verbatim gets byte-deterministic output.
         */
        ProjectedViewEdge: {
            /** @description Circle/arc center (null for line/polyline) */
            center?: components["schemas"]["ProjectedPoint"] | null;
            /**
             * Dimensionable
             * @description True iff `source_edge` is a single unambiguous model edge, so a dimension may attach to this projected edge (design §3.3). False for silhouette/outline edges and ambiguous coincident projections — HONEST un-dimensionability rather than a wrong signature (§1.5).
             * @default false
             */
            dimensionable: boolean;
            /**
             * Edge Role
             * @description Outline role (sheet-metal.md §6): 'body' = a real cut edge (every HLR view edge, the default — additive so existing consumers are unaffected); 'bend' = a flat-pattern fold line, rendered as its own dashed-blue stroke rather than the visible/hidden BODY-edge styling. Orthogonal to `visible` (a bend line is neither a solid nor an occluded body edge).
             * @default body
             * @enum {string}
             */
            edge_role: "body" | "bend";
            /** @description Canonical second endpoint */
            end: components["schemas"]["ProjectedPoint"];
            /**
             * Hole Rim
             * @description For a CIRCULAR dimensionable edge: True when it is a rim of a hole (the cylinder it bounds is hollow), False when it is the rim of a boss or shaft, which has no hole to call out. A client offers a hole callout only when this is not False. Null when there is no cylinder to read (a flat pattern, a non-circular edge).
             */
            hole_rim?: boolean | null;
            /** @description A point ON the edge (orientation-independent) */
            midpoint: components["schemas"]["ProjectedPoint"];
            /**
             * Points
             * @description Sampled polyline vertices (empty for line/circle/arc)
             */
            points?: components["schemas"]["ProjectedPoint"][];
            /**
             * Primitive
             * @description Neutral 2D primitive kind
             * @enum {string}
             */
            primitive: "line" | "circle" | "arc" | "polyline";
            /**
             * Radius
             * @description Circle/arc radius, mm x scale (null otherwise)
             */
            radius?: number | null;
            /**
             * Round Wall
             * @description True for a STRAIGHT section edge where the cut runs along a cylinder's axis: the wall of a sectioned bore or boss. A diameter dimension may name it (`DiameterDimensionParams.edge`) and reads the true diameter across the cut (DRAW-SECTION-DIM).
             * @default false
             */
            round_wall: boolean;
            /** @description The MODEL edge this projected edge provenance-maps to (design §3.3) — the shipped EdgeSignature a dimension names (the SAME fingerprint a `concentric` mate and a picked-edge fillet use). Null when the edge has no single clean model source: a silhouette/outline edge (§1.5), a genuinely free-form projection, or an ambiguous coincident projection. A pick on a dimensionable edge yields this ref directly (design §3.3 / §5 form 1). */
            source_edge?: components["schemas"]["EdgeSignature"] | null;
            /** @description Canonical first endpoint */
            start: components["schemas"]["ProjectedPoint"];
            /**
             * Start Is End A
             * @description For a STRAIGHT dimensionable edge (design §3.3): True iff this edge's canonical `start` projected point corresponds to `source_edge`'s canonical `end_a` (False → `end_b`). The model→projected endpoint correspondence the lexicographic canonicalization of `start`/`end` would otherwise drop — it lets a point-to-point linear dimension name the correct model endpoint (`DimensionEndpointRef.endpoint`) from a picked projected end WITHOUT re-deriving the view frame + projection. Null for a non-straight edge (circle/arc/polyline) or any edge with no single clean model source (silhouette/free-form/ambiguous, §1.5) — same optional-provenance style as `source_edge`.
             */
            start_is_end_a?: boolean | null;
            /**
             * Visible
             * @description True = solid (visible); False = dashed (hidden/occluded)
             */
            visible: boolean;
            /** @description See `whole_start`. */
            whole_end?: components["schemas"]["ProjectedPoint"] | null;
            /** @description Set with `whole_end` on a hidden line that is only part of its model edge (a visible line covers the rest): the ends of the WHOLE edge, which is what a dimension on it measures and spans. */
            whole_start?: components["schemas"]["ProjectedPoint"] | null;
        };
        /**
         * Quat
         * @description Unit quaternion — the solver's internal orientation representation (§2.3).
         *
         *     Gimbal-free, minimal, and renormalizes cleanly under iteration (design
         *     §2.3), so no lossy Euler/matrix conversion crosses the boundary. All four
         *     components are required — a partial quaternion is a request-validation 422,
         *     never a silently-defaulted rotation. Identity is ``(0, 0, 0, 1)``; the
         *     solver renormalizes to the unit sphere, so an authored value need not be
         *     exactly unit-length.
         */
        Quat: {
            /**
             * W
             * @description Scalar part (full precision); 1 for identity
             */
            w: number;
            /**
             * X
             * @description Vector part i-component (full precision)
             */
            x: number;
            /**
             * Y
             * @description Vector part j-component (full precision)
             */
            y: number;
            /**
             * Z
             * @description Vector part k-component (full precision)
             */
            z: number;
        };
        /**
         * RadiusConstraint
         * @description Dimension: the radius of a circle or arc (mm). Driving by default; see
         *     :class:`DimensionConstraint` for the expression/name/driving fields.
         */
        RadiusConstraint: {
            /**
             * Driving
             * @description Driving/driven flag. None (absent, the default) or True = DRIVING: the value is fed to the solver. False = DRIVEN: excluded from the constraint system; the value is measured back from the solved geometry for display (read-only, never fed as a constraint, so a driven dimension cannot over-constrain). Nullable+None-default (rather than a bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted before it reads as None = driving, and the generated TS client leaves it optional. Read it through `is_driving`, never the raw tri-state.
             */
            driving?: boolean | null;
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * Expression
             * @description Optional math expression over other dimension NAMES (`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When present it SUPERSEDES `value_mm` and the geometry service re-evaluates it each solve. A bare literal dimension leaves this None. Only *driving* dimensions may be referenced; a bad expression / unknown or driven reference / cycle / division-by-zero is a clean `sketch_invalid` error, never a crash. Capped at 256 chars: an expression is a short formula over dimension names (`(width+gap)/2`), never prose, and the cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) well under Python's recursion limit, so a hostile deeply-nested / very-long string 422s at request validation BEFORE the recursive-descent parser runs — it can never reach the kernel as an uncaught RecursionError. The parser also carries its own depth guard (defense in depth) should this cap ever be raised.
             */
            expression?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "radius";
            /**
             * Name
             * @description Optional stable name so another dimension's `expression` can reference this one. Unique within a sketch (enforced on SketchDefinition). None = unnamed: still solves, just not referenceable.
             */
            name?: string | null;
            /**
             * Value Mm
             * @description Resolved dimension value (mm). The literal value when `expression` is None; otherwise the last solved/resolved value (the expression supersedes it on the next solve, but a positive placeholder is still required so a pre-solve read has a value).
             */
            value_mm: number;
        };
        /**
         * RadiusDimensionParams
         * @description A radius dimension on a circular / arc model edge (design §3.1).
         */
        RadiusDimensionParams: {
            /** @description Circular / arc model edge */
            edge: components["schemas"]["EdgeSignature"];
            /** @description Authored 2D placement */
            placement?: components["schemas"]["DimensionPlacement"];
            /**
             * Precision
             * @description Decimal places to stamp (0-4), or 'auto' for the drafting default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', '6.6'); new dimensions get 'auto'. An explicit value stamps exactly that many places ('100.00'). Null is a dimension stored before precision existed: 3 places for a length, 1 for an angle, as it always printed.
             */
            precision?: number | "auto" | null;
            /**
             * Prefix
             * @description Text before the value ('2X')
             */
            prefix?: string | null;
            /**
             * Suffix
             * @description Text after the value ('TYP')
             */
            suffix?: string | null;
            /**
             * Tolerance
             * @description The tolerance the user set on this dimension; null = none, so the sheet's general tolerance (when it states one) applies.
             */
            tolerance?: (components["schemas"]["SymmetricTolerance"] | components["schemas"]["DeviationTolerance"] | components["schemas"]["LimitsTolerance"] | components["schemas"]["BasicTolerance"] | components["schemas"]["ReferenceTolerance"] | components["schemas"]["FitTolerance"]) | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "radius";
        };
        /**
         * RefNameOutcome
         * @description What the backfill found for ONE stored subshape reference.
         */
        RefNameOutcome: {
            /**
             * Adjacent Topo Names
             * @description Edge only, when the stored signature carries adjacent_faces: each adjacent face's name, aligned with them.
             */
            adjacent_topo_names?: (string | null)[] | null;
            /**
             * End A Topo Name
             * @description Edge only: the name of the one face the edge ends on at end_a, where the pick side would stamp one.
             */
            end_a_topo_name?: string | null;
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "face" | "edge";
            /**
             * Outcome
             * @enum {string}
             */
            outcome: "named" | "already_named" | "not_exact:durable" | "not_exact:adjacent" | "not_exact:named" | "unresolved" | "ambiguous" | "no_name" | "name_not_unique" | "not_evaluated";
            /**
             * Path
             * @description JSON pointer (RFC 6901) to the reference inside the feature's params, e.g. `/edges/refs/0` or `/entities/3/projection/edge`.
             */
            path: string;
            /**
             * Signature Sha256
             * @description signature_digest() of the stored signature the outcome was computed for. Documents writes a name only while the stored signature still has this digest.
             */
            signature_sha256: string;
            /**
             * Topo Name
             * @description The subshape's history name (only on `named`).
             */
            topo_name?: string | null;
        };
        /**
         * RefNamesReport
         * @description Geometry's answer for one tree: one outcome per stored subshape ref.
         */
        RefNamesReport: {
            /**
             * Kernel
             * @description The geometry build that computed the names (journaled).
             */
            kernel: string;
            /** Outcomes */
            outcomes: components["schemas"]["RefNameOutcome"][];
            /** Tree Version */
            tree_version: number;
        };
        /**
         * ReferenceTolerance
         * @description A reference dimension: the value in brackets, for information only.
         */
        ReferenceTolerance: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "reference";
        };
        /**
         * ResolveAppearancesRequest
         * @description A feature tree, and the appearances to place on the body it makes.
         */
        ResolveAppearancesRequest: {
            /** Appearances */
            appearances?: components["schemas"]["BodyAppearance"][];
            /** Face Appearances */
            face_appearances?: components["schemas"]["FaceAppearance"][];
            tree: components["schemas"]["EvaluateTreeRequest"];
            /**
             * With Bodies
             * @description Also return the body each face is on and what it is made of (the realistic display style asks for it)
             * @default false
             */
            with_bodies: boolean;
            /**
             * With Faces
             * @description Also return the reference to store for each face (the Appearance panel asks for it, to color a picked face)
             * @default false
             */
            with_faces: boolean;
        };
        /**
         * ResolvedAppearances
         * @description The color of every face of a part, for one mesh of it.
         */
        ResolvedAppearances: {
            /**
             * Bodies
             * @description The part's bodies (only when ``with_bodies`` was sent)
             */
            bodies?: components["schemas"]["ResolvedBody"][];
            /**
             * Entries
             * @description One per ``face_appearances`` entry sent, in order
             */
            entries: components["schemas"]["ResolvedFaceAppearance"][];
            /**
             * Face Bodies
             * @description Per face, the body it is on as an index into ``bodies`` (only when ``with_bodies`` was sent)
             */
            face_bodies?: (number | null)[];
            /**
             * Face Colors
             * @description Per face, its color as an index into ``palette`` (null: the default gray). Empty when nothing is colored
             */
            face_colors: (number | null)[];
            /**
             * Faces
             * @description Per face, the reference to store for it, or null when nothing tells it apart from another face, so it cannot hold a color of its own (only when ``with_faces`` was sent)
             */
            faces?: (components["schemas"]["AppearanceFace"] | null)[];
            /**
             * Mesh Glb Id
             * @description The mesh these face ordinals belong to; draw them on no other
             */
            mesh_glb_id: string | null;
            /**
             * Palette
             * @description The colors in use
             */
            palette: string[];
        };
        /**
         * ResolvedBody
         * @description One body of the mesh, as the realistic display style draws it.
         */
        ResolvedBody: {
            /**
             * Base Feature Id
             * Format: uuid
             * @description Id of the feature (or plugin member) that created the body
             */
            base_feature_id: string;
            /**
             * Material
             * @description What the body is made of; null when nothing says
             */
            material: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener" | "aluminium_2024" | "aluminium_5052" | "aluminium_7075" | "aluminium_a356" | "steel_1045" | "steel_a36" | "steel_4130" | "steel_4140" | "stainless_303" | "stainless_316" | "stainless_17_4" | "tool_steel_a2" | "tool_steel_d2" | "tool_steel_o1" | "tool_steel_h13" | "iron_gray" | "iron_ductile" | "bronze_c932" | "bronze_c954" | "bronze_c510" | "copper_c110" | "titanium_grade_2" | "titanium_6al_4v" | "zinc_zamak_3" | "magnesium_az31b" | "acetal" | "polycarbonate" | "acrylic" | "peek" | "ptfe" | "hdpe" | "uhmw_pe" | "petg" | "tpu" | "rubber_neoprene") | string | null;
        };
        /**
         * ResolvedFaceAppearance
         * @description What one stored face appearance colors now.
         */
        ResolvedFaceAppearance: {
            /**
             * Faces
             * @description The faces it stands for, by the mesh's face ordinal
             */
            faces?: number[];
            /**
             * State
             * @enum {string}
             */
            state: "shown" | "gone" | "merged" | "ambiguous";
        };
        /**
         * Revision
         * @description One row of the revision table, in the user's words.
         */
        Revision: {
            /**
             * By
             * @description Who approved it
             * @default
             */
            by: string;
            /**
             * Date
             * @description Free-text date
             * @default
             */
            date: string;
            /**
             * Description
             * @description What changed
             * @default
             */
            description: string;
            /**
             * Revision
             * @description Revision ('A', '02')
             */
            revision: string;
        };
        /**
         * RevolveFeature
         * @description ``{"type": "revolve", "version": 1, "params": {...}}`` envelope.
         */
        RevolveFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["RevolveParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "revolve";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * RevolveParamsV1
         * @description Revolution of an earlier sketch feature's profile about an axis.
         *
         *     The revolve sibling of :class:`ExtrudeParamsV1` (design §4.3, second core
         *     body-affecting feature): the SAME ``profile`` FeatureRef, one closed region
         *     or several, and the SAME ``add``/``cut`` boolean against the body chain,
         *     swapping the linear prism for a swept revolution. The ``axis`` is a
         *     :data:`RevolveAxis` — a line entity of that same sketch
         *     (:class:`SketchLineAxis`) or a world origin axis (:class:`OriginAxis`);
         *     neither is a picked sub-geometry reference, so revolve remains independent
         *     of topological naming — and ``angle_deg`` is the sweep (full 360° by
         *     default).
         *
         *     Two conditions are typed refusals rather than bad solids (design §4.3):
         *
         *     * the axis must lie IN the profile's sketch plane, or
         *       ``axis_not_in_sketch_plane``; and
         *     * the profile must clear the axis — a profile the axis CROSSES would
         *       revolve into self-intersecting material, so it is
         *       ``axis_intersects_profile``. A profile that merely TOUCHES the axis is
         *       valid: that is the ordinary solid of revolution about its own centerline.
         */
        RevolveParamsV1: {
            /**
             * Angle Deg
             * @description Sweep angle about the axis (degrees); 360 = full solid of revolution
             * @default 360
             */
            angle_deg: number;
            /**
             * Axis
             * @description Axis of revolution — a line entity of the profile's sketch or a world origin axis; it must lie in the profile's sketch plane
             */
            axis: components["schemas"]["SketchLineAxis"] | components["schemas"]["OriginAxis"];
            /**
             * Cut Bodies
             * @description CUT only: the bodies the cut removes material from (Fusion 360's Objects To Cut, SolidWorks' Feature Scope). "all" cuts every body the tool meets, found on each rebuild (what a new cut stores); a list of bodies, each by its base feature, cuts exactly those, and one the tool misses is `cut_removed_nothing` pinned to it. Absent (every cut saved before Objects To Cut) cuts the ACTIVE body only, as it always did. Must be absent on an add.
             */
            cut_bodies?: "all" | components["schemas"]["FeatureRef"][] | null;
            /**
             * Direction
             * @description Sweep sense about the axis for a partial revolution (irrelevant at a full 360°): 'reverse' sweeps the opposite way
             * @default normal
             * @enum {string}
             */
            direction: "normal" | "reverse";
            /**
             * Merge
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behavior / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
             * @default true
             */
            merge: boolean;
            /**
             * Operation
             * @enum {string}
             */
            operation: "add" | "cut";
            /** @description Must resolve to an EARLIER sketch feature (design §2.2) */
            profile: components["schemas"]["FeatureRef"];
        };
        /**
         * RibFeature
         * @description ``{"type": "rib", "version": 1, "params": {...}}`` envelope.
         */
        RibFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["RibParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "rib";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * RibParamsV1
         * @description A rib or web on the open lines of an earlier sketch (module docstring).
         */
        RibParamsV1: {
            /**
             * Direction
             * @description `parallel`: the line is the rib's top edge seen from the side and the rib grows in the sketch plane (Fusion's Rib). `normal`: the lines are seen from above and grow against the sketch normal, and may cross (Fusion's Web).
             * @default parallel
             * @enum {string}
             */
            direction: "parallel" | "normal";
            /**
             * Distance Mm
             * @description Depth from the line (mm) with extent `distance`; kept but unused with `to_next`, so switching back restores it.
             * @default 10
             */
            distance_mm: number;
            /**
             * Draft Angle Deg
             * @description Lean of each flank (degrees): the rib widens from its line toward the wall or floor it lands on. 0 is a plain rib.
             * @default 0
             */
            draft_angle_deg: number;
            /**
             * Extent
             * @description `to_next` fills down to the body; `distance` stops `distance_mm` from the line (or at the body, when that is nearer).
             * @default to_next
             * @enum {string}
             */
            extent: "to_next" | "distance";
            /**
             * Flip
             * @description Grow the rib the opposite way from the line.
             * @default false
             */
            flip: boolean;
            /** @description The EARLIER sketch whose open lines and arcs the rib grows from. */
            profile: components["schemas"]["FeatureRef"];
            /**
             * Side
             * @description Where the thickness lies about the line: half each side; or all on one side: the sketch normal's side for `parallel`; the left of a line taken left to right (its +y side) for `normal`. `other_side` is the opposite one.
             * @default symmetric
             * @enum {string}
             */
            side: "symmetric" | "one_side" | "other_side";
            /**
             * Thickness At
             * @description Where `thickness_mm` is measured when there is a draft: `top`, at the sketch line; `base`, at the deepest point of the rib. Kept but unused without a draft.
             * @default top
             * @enum {string}
             */
            thickness_at: "top" | "base";
            /**
             * Thickness Mm
             * @description Whole thickness of the rib (mm).
             */
            thickness_mm: number;
        };
        /**
         * RibPreviewRequest
         * @description Build the rib *params* describes on the last-good body of *tree*.
         */
        RibPreviewRequest: {
            /** @description The rib to preview */
            params: components["schemas"]["RibParamsV1"];
            /** @description The feature tree before the rib: its sketch and its walls */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * RibPreviewResult
         * @description The material the rib adds, drawable, or why it cannot be built.
         */
        RibPreviewResult: {
            /**
             * Edges
             * @description World-mm polyline of each edge of the added material
             */
            edges: components["schemas"]["Vec3"][][];
            /** @description The refusal the feature would carry; the rest is empty */
            error?: components["schemas"]["FeatureError"] | null;
            /**
             * Triangles
             * @description World-mm triangle soup of the added material: nine numbers (three x, y, z corners) per triangle, outward-facing
             */
            triangles: number[];
            /**
             * Volume Mm3
             * @description Volume the rib adds, mm^3
             */
            volume_mm3: number;
        };
        /**
         * SeatedFace
         * @description The plane of an ``on_face`` datum and the center of its face, now.
         */
        SeatedFace: {
            /** @description The face's area center as it is now, world mm. Equal to the origin (offset aside) until the face is resized or moved */
            center: components["schemas"]["Vec3"];
            /** @description The face's outward unit normal */
            normal: components["schemas"]["Vec3"];
            /** @description The plane's zero, world mm: the picked point carried onto the face as it is now, plus the datum's offset */
            origin: components["schemas"]["Vec3"];
        };
        /**
         * SectionCutLine
         * @description A cutting line drawn on a parent view (benchmark 2026-12 item 9).
         *
         *     ``a`` and ``b`` are the line's two ends in the parent's plane. The cutting
         *     plane contains the line and the parent's line of sight. v1 sections are
         *     horizontal or vertical in the parent (the default of every CAD section tool),
         *     so the plane is a principal plane at any offset; a slanted line is the typed
         *     ``section_plane_not_principal`` error.
         *
         *     ``through`` is the circular rim of a hole the line was snapped through. It is
         *     re-resolved on every rebuild, so the section follows the hole when a model
         *     edit moves it (the line keeps its direction and passes through the hole's
         *     current center). Null for a line placed freely.
         */
        SectionCutLine: {
            /** @description First end of the cutting line */
            a: components["schemas"]["SectionLinePoint"];
            /** @description Second end of the cutting line */
            b: components["schemas"]["SectionLinePoint"];
            /**
             * Parent
             * @description The view the line is drawn on
             * @enum {string}
             */
            parent: "front" | "top" | "right";
            /** @description A hole rim the line passes through the center of; the line follows that hole after a model edit. Null for a free line. */
            through?: components["schemas"]["EdgeSignature"] | null;
        };
        /**
         * SectionFaceLoop
         * @description One section cross-section face as canonical projected boundary loops (§5/§6).
         *
         *     A section view's cut face, projected into the view plane (view mm at the view's
         *     scale — the SAME frame as the view's ``edges``, so the hatch lands on the drawn
         *     outline). ``outer`` is the face's outer boundary; ``holes`` are its interior (bore)
         *     boundaries. Each loop is a closed polyline pinned to a deterministic start vertex
         *     and winding (outer CCW, holes CW in the view frame, drawings-section.md §6) so the
         *     payload is byte-stable regardless of OCCT's edge order. The compose layer generates
         *     the crosshatch from these loops (even-odd scanline clip: holes carve gaps); the
         *     projection layer stays purely geometry. Empty for every non-section view — additive,
         *     so existing views are unaffected (the ``bend_table`` pattern).
         */
        SectionFaceLoop: {
            /**
             * Body
             * @description Which body of the part (hatch varies per body)
             * @default 0
             */
            body: number;
            /**
             * Holes
             * @description Interior (bore) boundaries, each a closed projected polyline
             */
            holes?: components["schemas"]["ProjectedPoint"][][];
            /**
             * Outer
             * @description The face's outer boundary as a closed projected polyline
             */
            outer: components["schemas"]["ProjectedPoint"][];
        };
        /**
         * SectionLinePoint
         * @description A point in a parent view's plane, in MODEL millimeters (scale 1:1).
         *
         *     The parent view's own frame (x right, y up, the frame its projected edges use
         *     divided by the view scale), so a cutting line stays put when the sheet's
         *     scale changes.
         */
        SectionLinePoint: {
            /**
             * X Mm
             * @description X in the parent view (mm)
             */
            x_mm: number;
            /**
             * Y Mm
             * @description Y in the parent view (mm)
             */
            y_mm: number;
        };
        /**
         * SectionLineResult
         * @description The cutting line a section view echoes for its parent view to draw.
         *
         *     In the parent's PROJECTED frame (model mm x view scale, the frame of its
         *     :class:`~loft_wire.drawings.ProjectedViewEdge` coordinates), after the
         *     ``through`` hole was re-resolved. ``sight_x``/``sight_y`` is the unit
         *     direction the arrows point (the direction of sight) in that frame.
         */
        SectionLineResult: {
            /** Ax */
            ax: number;
            /** Ay */
            ay: number;
            /** Bx */
            bx: number;
            /** By */
            by: number;
            /** Label */
            label: string;
            /**
             * Parent
             * @enum {string}
             */
            parent: "front" | "top" | "right";
            /** Sight X */
            sight_x: number;
            /** Sight Y */
            sight_y: number;
        };
        /**
         * SectionSheetPoint
         * @description A point of a placed cutting line (sheet-SVG mm).
         */
        SectionSheetPoint: {
            /** X */
            x: number;
            /** Y */
            y: number;
        };
        /**
         * SectionStroke
         * @description One straight stroke of a placed cutting line (sheet-SVG mm).
         */
        SectionStroke: {
            /** X1 */
            x1: number;
            /** X2 */
            x2: number;
            /** Y1 */
            y1: number;
            /** Y2 */
            y2: number;
        };
        /**
         * SectionViewParams
         * @description The cutting plane + half selection of a section view (drawings-section.md §1).
         *
         *     Exactly one of ``plane`` and ``cut_line`` is set. ``plane`` is the shipped
         *     :data:`~loft_wire.features.GeomRef` (``DatumPlaneRef`` for one of the XY/XZ/YZ
         *     origin planes, or a ``FeatureRef`` to an axis-aligned offset / midplane datum
         *     FEATURE in the referenced part) — the EXACT union a sketch's plane reference
         *     uses. ``cut_line`` is a line drawn on a parent view (:class:`SectionCutLine`).
         *
         *     ``flip`` chooses which half is removed (§4). For a datum section, ``false``
         *     (default) removes the eye-side material, ``true`` the far side. For a cutting
         *     line it reverses the arrows: by default a horizontal line looks up the parent
         *     sheet and a vertical one looks left (the section placed below / right of its
         *     parent in third angle), and the material between the viewer and the line is
         *     removed.
         */
        SectionViewParams: {
            /** @description A cutting line drawn on a parent view; null for a datum section */
            cut_line?: components["schemas"]["SectionCutLine"] | null;
            /**
             * Flip
             * @description Which half is removed (§4): false (default) removes the eye-side material; true the far side. For a cutting line, it reverses the arrows.
             * @default false
             */
            flip: boolean;
            /**
             * Label
             * @description The section letter: 'A' captions SECTION A-A. Null (a section stored before labels) is given the next free letter in sheet order when the drawing is read (A, B, C ..., skipping I, O and Q).
             */
            label?: string | null;
            /**
             * Plane
             * @description The cutting plane, as a datum reference (reused GeomRef): a DatumPlaneRef (XY/XZ/YZ) or a FeatureRef to an axis-aligned offset/midplane datum. Null when the section is cut by `cut_line`.
             */
            plane?: (components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"]) | null;
        };
        /**
         * SelectorV1
         * @description Stage-1 selector payload: the geometric signature alone (§3, §4).
         *
         *     ``selector_version`` is the discriminator of the (currently single-member)
         *     ``Selector`` union — decoupled from feature ``param_version`` (§4). Stage 2
         *     adds a ``SelectorV2`` member (signature + provenance) additively, at which
         *     point ``Selector`` becomes ``Annotated[SelectorV1 | SelectorV2,
         *     Field(discriminator="selector_version")]`` with no change to persisted v1
         *     rows. pydantic forbids a discriminated single-member union, so ``Selector``
         *     is a plain alias until then (same idiom as :data:`FeatureData`).
         */
        SelectorV1: {
            /**
             * Selector Version
             * @default 1
             * @constant
             */
            selector_version: 1;
            signature: components["schemas"]["PlanarFaceSignature"];
        };
        /**
         * ShapeProperties
         * @description Mass properties + topology of the evaluated B-rep shape.
         *
         *     Two fields are honestly nullable (docs/design/materials.md): ``mass_g`` and
         *     ``center_of_mass`` are ``null`` whenever ANY contributing body has no
         *     material assigned. ``null`` means *unknown*, never zero — a body nobody has
         *     said the material of has no mass to report, and inventing one (0 g, or a
         *     default steel) is the overstated-surface defect this field exists to avoid.
         *     A consumer must render absence as absence and must not title a panel "mass"
         *     on the strength of a null.
         */
        ShapeProperties: {
            bounding_box: components["schemas"]["BoundingBox"];
            /** @description Genuinely mass-weighted center of mass (mm), or null when any contributing body has no material. For a single-material shape it equals `centroid`; for mixed materials it does not. */
            center_of_mass?: components["schemas"]["Vec3"] | null;
            /** @description Centroid of VOLUME (mm) — the geometric center. Equal to the center of mass only when the whole shape is one material; for a multi-material roll-up read `center_of_mass` instead. */
            centroid: components["schemas"]["Vec3"];
            /**
             * Mass G
             * @description Mass (g) = volume x density, or null when a contributing body has NO material assigned. Null is 'unknown', NOT zero.
             */
            mass_g?: number | null;
            /**
             * Surface Area
             * @description Total surface area (mm^2)
             */
            surface_area: number;
            topology: components["schemas"]["TopologyCounts"];
            /**
             * Volume
             * @description Volume (mm^3)
             */
            volume: number;
        };
        /**
         * SheetFitOption
         * @description A sheet setup on which nothing overlaps and nothing leaves the border.
         */
        SheetFitOption: {
            /**
             * Relayout
             * @description True when the views only fit after Lay out places them again; false when they keep the places they have
             */
            relayout: boolean;
            scale: components["schemas"]["ViewScale"];
            /**
             * Size
             * @enum {string}
             */
            size: "A4" | "A3" | "A2" | "A1" | "A0" | "ANSI_A" | "ANSI_B" | "ANSI_C" | "ANSI_D";
        };
        /**
         * SheetFitResult
         * @description The two ways to make a sheet's views fit; the user picks one.
         */
        SheetFitResult: {
            /** @description Largest standard scale on the sheet it has; null when none fits */
            by_scale: components["schemas"]["SheetFitOption"] | null;
            /** @description Smallest sheet at the scale it has; null when none is big enough */
            by_size: components["schemas"]["SheetFitOption"] | null;
            /**
             * Fits
             * @description True when the sheet as it is has no layout issue
             */
            fits: boolean;
        };
        /**
         * SheetLayout
         * @description A sheet's layout for composition — size, orientation, title block, views.
         *
         *     The sheet-side half of a :class:`ComposeDrawingRequest` (drawing-export.md
         *     §4.2): the physical sheet (``size``/``orientation``/``projection``), the
         *     title-block content, and the placed ``views``. ``title`` is the drawing name
         *     stamped in the title block (the on-screen sheet stamps the drawing NAME, not
         *     the free-text :class:`TitleBlock` fields, in v1). Kept general so a future
         *     multi-part / multi-scale sheet composes through the SAME model.
         */
        SheetLayout: {
            /**
             * Dimension Unit
             * @description The unit dimensions print in; null = millimeters
             */
            dimension_unit?: ("mm" | "in") | null;
            /**
             * General Tolerance
             * @description The tolerance of every dimension that carries none, printed in the title block; null = the sheet states none
             */
            general_tolerance?: (components["schemas"]["Iso2768Tolerance"] | components["schemas"]["DecimalPlaceTolerance"] | components["schemas"]["TextTolerance"]) | null;
            /**
             * Length Unit
             * @description The drawn document's unit. 'in' or 'ft' prints every length as architectural feet-inch to 1/16 in (8'-1 1/8"); null or metric keeps millimeters to 3 places.
             */
            length_unit?: ("mm" | "cm" | "m" | "in" | "ft") | null;
            /**
             * Orientation
             * @description Sheet orientation
             * @default landscape
             * @enum {string}
             */
            orientation: "landscape" | "portrait";
            /**
             * Projection
             * @description Projection convention (third-angle default, design §1.2)
             * @default third_angle
             * @enum {string}
             */
            projection: "third_angle" | "first_angle";
            /**
             * Revisions
             * @description Revision table rows, oldest first; empty = no table
             */
            revisions?: components["schemas"]["Revision"][];
            /** @description The sheet's scale, printed in the title block; a view at another scale prints its own beside its name. Null (a sheet stored before it had one): the first view's. */
            scale?: components["schemas"]["ViewScale"] | null;
            /**
             * Sheet Count
             * @description Sheets in the drawing
             * @default 1
             */
            sheet_count: number;
            /**
             * Sheet Number
             * @description This sheet's place in the drawing (SHEET n OF m)
             * @default 1
             */
            sheet_number: number;
            /**
             * Size
             * @description Sheet size (ISO / ANSI)
             * @default A4
             * @enum {string}
             */
            size: "A4" | "A3" | "A2" | "A1" | "A0" | "ANSI_A" | "ANSI_B" | "ANSI_C" | "ANSI_D";
            /**
             * Title
             * @description Drawing name stamped in the title block (design §4.2)
             */
            title: string;
            /** @description Free-text title block (design §9 q6; v1 unused) */
            title_block?: components["schemas"]["TitleBlock"] | null;
            /**
             * Views
             * @description The placed views (which projections to compose + their order), bounded by MAX_DRAWING_VIEWS (work bound, audit G2)
             */
            views: components["schemas"]["SheetViewPlacement"][];
        };
        /**
         * SheetMetalBaseFlangeFeature
         * @description ``{"type": "sheet_metal_base_flange", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-CREATING base feature (docs/design/sheet-metal.md §4.1): it thickens a
         *     profile to gauge, producing the sheet-metal part's first body, and anchors the
         *     part's sheet-metal defaults (``k_factor``/``bend_radius_mm``). ``params`` is
         *     :class:`SheetMetalBaseFlangeParamsV1`.
         */
        SheetMetalBaseFlangeFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SheetMetalBaseFlangeParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sheet_metal_base_flange";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SheetMetalBaseFlangeParamsV1
         * @description The first body of a sheet-metal part — a profile thickened to gauge (§4.1).
         *
         *     A base flange is a profile sketch extruded by a FIXED gauge ``thickness_mm``
         *     — mechanically an additive extrude, so it shares :class:`ExtrudeParamsV1`'s
         *     ``profile`` FeatureRef (an EARLIER sketch, design §2.2), ``direction``
         *     (which side of the sketch plane the gauge grows), and ``merge`` (the
         *     multi-body ADD flag — a base flange is a body-CREATING base feature, so it
         *     starts the first body, or a second with ``merge=False``). Kernel-side it
         *     calls the SAME ``build_profile_face`` + ``extrude_face`` path extrude uses —
         *     no new geometry code (§4.1).
         *
         *     Unlike a plain extrude it carries the part's SHEET-METAL DEFAULTS
         *     (``k_factor``, ``bend_radius_mm``) — the parameters a later edge-flange /
         *     unfold reads to compute a bend allowance (``BA = angle * (radius + K *
         *     thickness)``, §1). ``k_factor`` defaults to the v1 pinned
         *     :data:`SHEET_METAL_DEFAULT_K_FACTOR` (0.44); ``bend_radius_mm`` is REQUIRED
         *     (no universal default — it is tooling/material dependent) and names the
         *     part-default inner bend radius edge flanges inherit. Neither default affects
         *     the base flange's own geometry (a flat plate) — they ride ON the body for the
         *     downstream slices, exactly as the design's "base flange is the natural anchor
         *     for the sheet-metal parameters" decision intends.
         *
         *     There is NO ``operation`` field: a base flange always CREATES material (it is
         *     the sheet's first body), never a cut. v1 scopes to a single per-part gauge +
         *     K + default radius (§7); a gauge/material rule table is deferred (§10).
         */
        SheetMetalBaseFlangeParamsV1: {
            /**
             * Bend Radius Mm
             * @description Part-default INNER bend radius (mm) a later edge flange inherits (§4.2). Required — no universal default (tooling/material dependent). Does not affect the base flange's own flat-plate geometry.
             */
            bend_radius_mm: number;
            /**
             * Direction
             * @description Which side of the sketch plane the gauge grows: 'normal' along the plane normal, 'reverse' opposite (the extrude `direction` idiom). Additive-optional; absent reads 'normal'.
             * @default normal
             * @enum {string}
             */
            direction: "normal" | "reverse";
            /**
             * K Factor
             * @description Neutral-axis fraction K ∈ [0, 1] from the INNER bend face (§1); the part-default a later edge flange inherits for its bend allowance. Defaults to the v1 baseline 0.44 (air-bent mild steel — a documented default, not a universal constant).
             * @default 0.44
             */
            k_factor: number;
            /**
             * Merge
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behavior / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
             * @default true
             */
            merge: boolean;
            /** @description Must resolve to an EARLIER sketch feature whose entities form the single closed profile wire (design §2.2), thickened to the gauge */
            profile: components["schemas"]["FeatureRef"];
            /**
             * Thickness Mm
             * @description Gauge — the uniform sheet thickness (mm); the fixed distance the profile is thickened by. The part's one material thickness (§1).
             */
            thickness_mm: number;
        };
        /**
         * SheetMetalCornerReliefFeature
         * @description ``{"type": "sheet_metal_corner_relief", "version": 1, "params": {...}}``.
         *
         *     A body-affecting feature (sheet-metal.md §4.4) that cuts a rectangular notch at
         *     the shared corner of two adjacent edge flanges and — via the analytic relieved
         *     unfold — makes that corner develop into a single non-overlapping flat blank. It
         *     names the two bends by :class:`FeatureRef` (the edge-flange features that created
         *     them); the evaluator resolves each to its recorded
         *     :class:`CylindricalFaceSignature` (§5) to drive both relief halves. ``params`` is
         *     :class:`SheetMetalCornerReliefParamsV1`.
         */
        SheetMetalCornerReliefFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SheetMetalCornerReliefParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sheet_metal_corner_relief";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SheetMetalCornerReliefParamsV1
         * @description An explicit RECTANGULAR corner relief at two adjacent flanges' corner (§4.4).
         *
         *     Names the two bends whose shared corner it relieves — ``bend_a`` / ``bend_b``,
         *     each a :class:`FeatureRef` at the earlier ``sheet_metal_edge_flange`` feature
         *     that created that bend. The evaluator resolves each ref to that feature's
         *     recorded :class:`CylindricalFaceSignature` (§5) and drives BOTH halves of the
         *     relief from the two signatures: the 3D notch boolean
         *     (:func:`geometry.sheet_metal.apply_corner_relief`) and the relieved flat-pattern
         *     unfold (:func:`unfold_sheet_metal` with ``reliefs=...``) — consistent by
         *     construction (the fold-back guarantee, §4.4.4).
         *
         *     SIZING (§4.4.3): the notch is ``size = relief_ratio * thickness`` by default
         *     (``relief_ratio = 1.0`` — one gauge thickness, the tear-safe SolidWorks Relief
         *     Ratio default), with the part's gauge taken from the base flange. An absolute
         *     ``size_mm`` OVERRIDES the ratio when set (the authoring/UI convenience the golden
         *     pins to an exact number). The manufacturing floor ``size >= bend_radius`` (the
         *     notch should clear the bend arc) is a recommendation, not a hard bound — an
         *     undersized relief is a manufacturing warning, still a fold-back-consistent body.
         *
         *     v1 ships ``relief_type = "rectangular"`` only (the sole purely-rectilinear
         *     developable notch; obround / round / tear are §4.4.1 follow-ons). It MODIFIES the
         *     implicit single sheet body chain (design §7.6) — it carries no ``merge`` — so its
         *     only whole-feature dependencies are the two edge-flange refs + tree order.
         */
        SheetMetalCornerReliefParamsV1: {
            /** @description The FIRST bend of the relieved corner — a FeatureRef at the earlier sheet_metal_edge_flange feature that created it. Resolved to that feature's recorded CylindricalFaceSignature (§5). */
            bend_a: components["schemas"]["FeatureRef"];
            /** @description The SECOND bend of the relieved corner — a FeatureRef at the other sheet_metal_edge_flange feature. Its shared corner with bend_a is the corner the notch relieves; the two bends must be PERPENDICULAR (a real tray corner) or the relief is a typed error (§4.4). */
            bend_b: components["schemas"]["FeatureRef"];
            /**
             * Relief Ratio
             * @description Notch size as a multiple of gauge thickness (size = relief_ratio * thickness) — the SolidWorks Relief Ratio family. Default 1.0 (one thickness, tear-safe). IGNORED when size_mm is set.
             * @default 1
             */
            relief_ratio: number;
            /**
             * Relief Type
             * @description Relief geometry. v1 ships 'rectangular' only (the sole purely-rectilinear developable notch — §4.4.1). Obround / round / tear each need a curved / degenerate cut and are deferred (additive Literal members, no param_version bump). Absent reads 'rectangular'.
             * @default rectangular
             * @constant
             */
            relief_type: "rectangular";
            /**
             * Size Mm
             * @description Absolute notch size (mm). When set, OVERRIDES relief_ratio (the authoring/UI convenience that resolves the ratio to an exact value the golden pins). Omitted (None) uses relief_ratio * the part's gauge thickness.
             */
            size_mm?: number | null;
        };
        /**
         * SheetMetalEdgeFlangeFeature
         * @description ``{"type": "sheet_metal_edge_flange", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-MODIFYING feature (docs/design/sheet-metal.md §4.2): it folds a flange
         *     off a straight edge of the sheet body and fuses it across a cylindrical bend
         *     region, tagging that bend face with a :class:`CylindricalFaceSignature` (§5)
         *     for the unfold's provenance. ``params`` is :class:`SheetMetalEdgeFlangeParamsV1`.
         */
        SheetMetalEdgeFlangeFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SheetMetalEdgeFlangeParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sheet_metal_edge_flange";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SheetMetalEdgeFlangeParamsV1
         * @description A flange folded off a straight edge of the base flange (§4.2).
         *
         *     ``edge`` is an :class:`EdgeSubshapeRef` naming the base-flange edge to fold off
         *     — the SAME stage-1 :class:`EdgeSignature` machinery a fillet/chamfer pick uses
         *     (topological-naming §10), resolved against the current sheet body; its
         *     ``feature_id`` materializes the dependency on the base-flange feature exactly
         *     like a picked fillet edge. The flange extends outward from that edge in the
         *     plane of its adjacent flat (plate) face and folds by ``bend_angle_deg`` about a
         *     bend of ``bend_radius_mm`` (inner radius), producing ONE fused sheet body (the
         *     base + flange joined across the cylindrical bend region).
         *
         *     INHERITED DEFAULTS (§4.2): ``bend_radius_mm`` and ``k_factor`` default from the
         *     part's base flange (:class:`SheetMetalBaseFlangeParamsV1` — the gauge/K/radius
         *     anchored on the sheet body) when omitted (``None``), and may be OVERRIDDEN
         *     per-bend. ``flange_length_mm`` is the developed flat length of the flange leg
         *     (to the bend tangent line, §9 golden #1's convention); ``bend_angle_deg`` is
         *     the fold angle (90 deg for a right-angle flange).
         *
         *     Like a fillet/shell it MODIFIES the implicit single body chain (design §7.6) —
         *     it carries no ``merge`` (it always fuses into the sheet body the edge belongs
         *     to) — so its only whole-feature dependency is the named-edge ref + tree order.
         */
        SheetMetalEdgeFlangeParamsV1: {
            /**
             * Bend Angle Deg
             * @description Fold angle (degrees); 90 = a right-angle flange. In (0, 180].
             */
            bend_angle_deg: number;
            /**
             * Bend Radius Mm
             * @description INNER bend radius (mm). Omitted (None) inherits the part's base-flange default `bend_radius_mm` (§4.2); a value overrides it per-bend.
             */
            bend_radius_mm?: number | null;
            /** @description The base-flange STRAIGHT edge to fold off (a stage-1 EdgeSignature reference resolved against the current sheet body). The flange extends from this edge's adjacent flat face and folds about it. */
            edge: components["schemas"]["EdgeSubshapeRef"];
            /**
             * Flange Length Mm
             * @description Developed flat length of the flange leg (mm), measured to the bend tangent line (§9 golden #1 convention).
             */
            flange_length_mm: number;
            /**
             * K Factor
             * @description Neutral-axis fraction K in [0, 1] for this bend's allowance (§1). Omitted (None) inherits the part's base-flange default `k_factor` (0.44 v1 baseline); a value overrides it per-bend.
             */
            k_factor?: number | null;
            /**
             * Offset Mm
             * @description Span OFFSET (mm) from the picked edge's canonical start (its EdgeSignature `end_a`, design §4.5.1). Omitted (None) reads 0 — the span starts at `end_a`. With `width_mm` omitted the flange spans [offset, edge_length]. Nullable-optional (like `width_mm`) so existing clients that never send it stay valid — the additive-field rule.
             */
            offset_mm?: number | null;
            /**
             * Width Mm
             * @description Flange WIDTH (mm) along the picked edge (design §4.5.1). Omitted (None) spans the full edge (or the remainder past `offset_mm`). The span [offset, offset + width] is measured from the edge's CANONICAL start (the lexicographically smaller endpoint — the stored EdgeSignature's `end_a`). `offset + width` must fit the resolved edge length (a typed feature error otherwise). Each span end INTERIOR to the edge gets an automatic rectangular bend-end relief notch, size = 1 x gauge (§4.5.2).
             */
            width_mm?: number | null;
        };
        /**
         * SheetMetalHemFeature
         * @description ``{"type": "sheet_metal_hem", "version": 1, "params": {...}}`` envelope.
         *
         *     A body-MODIFYING feature (parity §2, closed hem): it folds the picked edge ~180
         *     deg back onto the sheet (reusing the edge flange's bend machinery at a fixed 180
         *     deg fold), fusing one clean solid, and tags the bend face with a
         *     :class:`CylindricalFaceSignature` (§5) for the unfold's provenance — exactly as
         *     an edge flange does. ``params`` is :class:`SheetMetalHemParamsV1`.
         */
        SheetMetalHemFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SheetMetalHemParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sheet_metal_hem";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SheetMetalHemParamsV1
         * @description A hem folded off a straight edge of the sheet — closed or open (parity §2).
         *
         *     A hem folds the picked edge ~180 deg back over the parent face. It is a
         *     specialization of the edge flange: the geometry side reuses ``build_edge_flange``
         *     with the fold angle FIXED at 180 deg, so the fused body is one clean solid and
         *     the flat pattern develops it as any bend (``BA = pi * (radius + K * thickness)``,
         *     §1) — its bend-table row reads angle 180 deg.
         *
         *     ``edge`` is an :class:`EdgeSubshapeRef` naming the base-flange edge to hem — the
         *     SAME stage-1 :class:`EdgeSignature` machinery a fillet/chamfer or edge-flange
         *     pick uses (topological-naming §10); its ``feature_id`` materializes the
         *     dependency on the base-flange feature. ``length_mm`` is the developed flat
         *     length of the folded-back return (to the bend tangent line, §9 golden #1's
         *     convention).
         *
         *     **THE RADIUS COMES FROM THE HEM TYPE AND THE GAUGE, NOT FROM THE PART'S GENERAL
         *     BEND RADIUS** (HEM-1; :func:`resolve_hem_bend_radius_mm` and the block comment
         *     above are the rule and its derivation). The fold's cross-section makes the air
         *     gap between the two layers exactly ``2 * bend_radius``, so the radius IS the
         *     hem's defining dimension: a ``closed`` hem is pressed flat (gap 0.1 * gauge —
         *     the residual of a flattening press; true zero is not buildable) and an ``open``
         *     hem leaves a deliberate opening (gap one gauge — inside diameter = gauge, the
         *     standard minimum). ``bend_radius_mm`` overrides that per-hem, but a value that
         *     describes the OTHER hem type is REFUSED with a typed error naming the fix,
         *     rather than silently building a hem the label misdescribes.
         *
         *     ``k_factor`` still defaults from the part's base flange when omitted (``None``):
         *     K is a MATERIAL property (where the neutral surface sits), so unlike the radius
         *     it is genuinely a part-level default the hem inherits.
         *
         *     A ZERO ``bend_radius_mm`` is a degenerate fold; the ``gt=0`` bound rejects it as
         *     a typed validation error rather than admitting a degenerate solid (honest
         *     degradation — parity §3).
         *
         *     Like a fillet/shell it MODIFIES the implicit single body chain (design §7.6) —
         *     it carries no ``merge`` (it always fuses into the sheet body the edge belongs
         *     to) — so its only whole-feature dependency is the named-edge ref + tree order.
         */
        SheetMetalHemParamsV1: {
            /**
             * Bend Radius Mm
             * @description INNER bend radius (mm) of the hem fold; the layers' air gap is exactly 2 x this. Omitted (None) is derived from `hem_type` and the part's gauge — 0.05 x gauge closed, 0.5 x gauge open. It is NOT inherited from the part's base-flange `bend_radius_mm` (that describes a free-standing die bend, and inheriting it put a 6 mm gap inside a 'closed' hem on 2 mm sheet — HEM-1). A value overrides the derived radius, but one that describes the OTHER hem type is REFUSED (`hem_type_radius_conflict`) rather than silently building a mislabeled hem: at most 0.125 x gauge for 'closed', at least 0.125 x gauge for 'open'. A zero radius (zero-gap degenerate fold) is rejected by the `gt=0` bound.
             */
            bend_radius_mm?: number | null;
            /** @description The base-flange STRAIGHT edge to hem (a stage-1 EdgeSignature reference resolved against the current sheet body). The return folds ~180 deg back over this edge's adjacent flat face. */
            edge: components["schemas"]["EdgeSubshapeRef"];
            /**
             * Hem Type
             * @description Hem shape, which DETERMINES the fold's inner radius from the part's gauge (the air gap between the two layers is exactly 2 x that radius). 'closed' presses the return flat against the parent (gap 0.1 x gauge — the residual of a flattening press; a true zero radius is not buildable); 'open' leaves a deliberate opening (gap 1 x gauge, i.e. inside diameter = gauge, the standard minimum). Teardrop and rolled hems wrap PAST 180 deg and are not representable by this fold, so they are deliberately not values here (additive Literal members if that changes, no param_version bump). Absent reads 'closed'.
             * @default closed
             * @enum {string}
             */
            hem_type: "closed" | "open";
            /**
             * K Factor
             * @description Neutral-axis fraction K in [0, 1] for the hem's bend allowance (§1). Omitted (None) inherits the part's base-flange default `k_factor` (0.44 v1 baseline) — K is a material property, so unlike the radius it IS a part-level default; a value overrides it per-hem.
             */
            k_factor?: number | null;
            /**
             * Length Mm
             * @description Developed flat length of the folded-back return (mm), measured to the bend tangent line (§9 golden #1 convention).
             */
            length_mm: number;
        };
        /**
         * SheetPoint
         * @description A 2D point in SHEET space (mm), origin at the title-block corner (§9 q4).
         *
         *     Sheet space is millimeters at 1:1; a view's scale maps model-mm → sheet-mm
         *     (design §9 open-q 4). Used for view placement, dimension text, and note
         *     positions. Full precision; a non-finite coordinate is a request-validation
         *     422 (``allow_inf_nan=False``), never a silently-defaulted position.
         */
        SheetPoint: {
            /**
             * X Mm
             * @description X on the sheet, mm from the origin corner
             */
            x_mm: number;
            /**
             * Y Mm
             * @description Y on the sheet, mm from the origin corner
             */
            y_mm: number;
        };
        /**
         * SheetViewPlacement
         * @description One view's placement on the sheet (drawing-export.md §4.2 SheetLayout).
         *
         *     GENERAL per-view intent (multi-part/assembly ready): each placed view names
         *     its ``projection`` direction, its authored sheet ``position``, and its
         *     ``scale``.
         *
         *     Placement is a two-mode contract (drawing-export.md §4.2, FINDINGS #6):
         *
         *     * ``auto_place`` (default ``True``): the composer DERIVES the anchor. The
         *       standard front/top/right/iso quartet is laid out by ``boundsAwareLayout`` (the
         *       on-screen renderer's behavior); an ADDITIVE ``section`` / ``flat_pattern``
         *       view is placed in a FREE slot that never overlaps the already-placed views
         *       (previously it was dropped dead-center and collided with the quartet). Here
         *       ``position`` is carried for generality/persistence but does not drive anchoring.
         *     * ``auto_place = False``: the composer HONORS ``position`` verbatim — the view is
         *       centered at that authored sheet point. This is the seam a drag-to-place UI
         *       drives (the frontend follow-up): documents stores the dragged position and the
         *       backend respects it, so a hand-placed view lands exactly where authored.
         *
         *     ``position`` (when honored) is the view CENTER in sheet millimeters, y-UP from the
         *     bottom-left origin — the SAME frame the auto anchors use, so an authored and an
         *     auto-placed view are directly comparable.
         */
        SheetViewPlacement: {
            /**
             * Aligned
             * @description True: the view stays in line with the view it projects from (top and right with front, a section with its cutting line) and moves only away from or towards it. False: the user broke the alignment. Null: placed before alignment existed, so it stays exactly where it was.
             */
            aligned?: boolean | null;
            /**
             * Auto Place
             * @description True (default): the composer derives the anchor (bounds-aware for the standard quartet, a non-overlapping free slot for section/flat_pattern). False: honor `position` verbatim (the drag-to-place seam, FINDINGS #6). Additive — an omitted value keeps the auto-layout behavior byte-identical.
             * @default true
             */
            auto_place: boolean;
            /**
             * Clear Title Block
             * @description Set by Lay out on the views it creates: the composer moves that auto arrangement off the title block. False on every view laid out before it, so a stored drawing composes as it always did.
             * @default false
             */
            clear_title_block: boolean;
            /** @description Authored sheet position (mm) */
            position: components["schemas"]["SheetPoint"];
            /**
             * Projection
             * @description Projection direction of the view
             * @enum {string}
             */
            projection: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * @description View scale (rational; 1:1 default)
             * @default {
             *       "denominator": 1,
             *       "numerator": 1
             *     }
             */
            scale: components["schemas"]["ViewScale"];
            /**
             * View Id
             * @description The stored view's id; several sections share one projection, and this tells them apart. Null: the projection alone names the view.
             */
            view_id?: string | null;
        };
        /**
         * ShellFeature
         * @description ``{"type": "shell", "version": 1, "params": {...}}`` envelope.
         */
        ShellFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["ShellParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "shell";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * ShellParamsV1
         * @description Hollow the current body to a uniform wall thickness, opening picked faces.
         *
         *     The housing / enclosure / cup primitive (a Part-modeling scorecard item):
         *     the solid is thinned inward to a uniform wall of ``thickness_mm`` and the
         *     faces named by ``faces`` are REMOVED, leaving those sides open. Like a
         *     fillet/chamfer/pattern it modifies the implicit single body chain (design
         *     §7.6), so it carries no whole-feature ``FeatureRef`` — its dependency on the
         *     prior body-affecting feature is tree order. The picked openings ARE named
         *     references, though: each :class:`SubshapeRef` in ``faces`` materializes into
         *     ``feature_dependencies`` exactly like an ``on_face`` datum's face ref, so
         *     deleting the referenced body feature is a write-time 409-with-dependents and
         *     a reorder re-checks strict-backward.
         *
         *     Thickness is a UNIFORM INWARD offset (the outer envelope is unchanged); an
         *     empty ``faces`` list hollows to a sealed cavity. A thickness that would
         *     collapse or self-intersect the cavity (≥ the smallest half-wall) is a
         *     per-feature ``shell_thickness_too_large`` rebuild error, never a silently
         *     wrong body (docs/GEOMETRY-QA.md 2026-07-13).
         */
        ShellParamsV1: {
            /** @description The faces to leave OPEN (a picked-face selector). Empty = a fully-enclosed hollow with no opening (design decision). */
            faces: components["schemas"]["FaceSelector"];
            /**
             * Shell Type
             * @description How the cavity turns a CONCAVE edge of the body. `sharp` (what a new shell is authored with, as SolidWorks, Onshape and Fusion do by default) extends the inward walls until they meet, so the cavity has a sharp corner and the wall there is thicker than `thickness_mm`; `rounded` rounds it at the wall thickness from the edge. Convex edges are sharp either way. Absent reads `rounded` (every shell stored before the field existed), and `rounded` is not serialized, so those rows stay byte-identical.
             * @enum {string}
             */
            shell_type?: "sharp" | "rounded";
            /**
             * Thickness Mm
             * @description Uniform inward wall thickness (mm). Must be small enough that the inward cavity does not self-intersect; too large is a `shell_thickness_too_large` rebuild error.
             */
            thickness_mm: number;
        };
        /**
         * Sketch3DAlong
         * @description A line parallel to a world axis (SolidWorks' Along X / Y / Z).
         */
        Sketch3DAlong: {
            /**
             * Axis
             * @enum {string}
             */
            axis: "x" | "y" | "z";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "along";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
        };
        /**
         * Sketch3DCoincident
         * @description Two points at one place.
         */
        Sketch3DCoincident: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "coincident";
        };
        /**
         * Sketch3DDistance
         * @description A driving point-to-point distance (straight, in model space).
         */
        Sketch3DDistance: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "distance";
            /** Value Mm */
            value_mm: number;
        };
        /**
         * Sketch3DFeature
         * @description ``{"type": "sketch_3d", ...}``: points and lines in model space
         *     (:mod:`loft_wire.sketch_3d`, SKETCH-3D).
         */
        Sketch3DFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["Sketch3DParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sketch_3d";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * Sketch3DFixed
         * @description A point held at its stored position.
         */
        Sketch3DFixed: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "fixed";
            /**
             * Point
             * @description Sketch-local entity id, e.g. 'e1'
             */
            point: string;
        };
        /**
         * Sketch3DLength
         * @description A driving length dimension on a line.
         */
        Sketch3DLength: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "length";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
            /** Value Mm */
            value_mm: number;
        };
        /**
         * Sketch3DLine
         * @description A straight line between two points of the same 3D sketch.
         */
        Sketch3DLine: {
            /**
             * Construction
             * @description Reference-only: solves and can be dimensioned and picked, but reads as a construction line in the sketch.
             * @default false
             */
            construction: boolean;
            /**
             * End
             * @description Id of the end point.
             */
            end: string;
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "line";
            /**
             * Start
             * @description Id of the start point.
             */
            start: string;
        };
        /**
         * Sketch3DOriginSnap
         * @description ``kind: "origin"``: the world origin (the part's origin point).
         */
        Sketch3DOriginSnap: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "origin";
        };
        /**
         * Sketch3DParamsV1
         * @description A 3D sketch: points and lines in model space, and their relations.
         */
        Sketch3DParamsV1: {
            /** Constraints */
            constraints?: (components["schemas"]["Sketch3DCoincident"] | components["schemas"]["Sketch3DFixed"] | components["schemas"]["Sketch3DAlong"] | components["schemas"]["Sketch3DLength"] | components["schemas"]["Sketch3DDistance"])[];
            /**
             * Entities
             * @description Points and lines; ids are unique within the sketch and a line names two distinct points of it.
             */
            entities: (components["schemas"]["Sketch3DPoint"] | components["schemas"]["Sketch3DLine"])[];
        };
        /**
         * Sketch3DPoint
         * @description A point in model space.
         */
        Sketch3DPoint: {
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "point";
            /** @description World position (mm): typed, or the last solved position. The solve starts here; the answer stays near it (minimum-norm Gauss-Newton steps), though not always at the nearest solution. */
            position: components["schemas"]["Vec3"];
            /**
             * Snap
             * @description Geometry the point is attached to (it follows it and is fixed for the solve), or absent for a free point.
             */
            snap?: (components["schemas"]["Sketch3DOriginSnap"] | components["schemas"]["Sketch3DSketchPointSnap"] | components["schemas"]["Sketch3DVertexSnap"]) | null;
        };
        /**
         * Sketch3DSketchPointSnap
         * @description ``kind: "sketch_point"``: a point of an EARLIER sketch, 2D or 3D.
         *
         *     ``point`` names which point of ``entity``: a curve's ``start``/``end``, a
         *     circle's or arc's ``center``, a 2D sketch point's or a 3D sketch point's
         *     ``position``. Read from the solved sketch on every rebuild, so editing
         *     that sketch moves this point.
         */
        Sketch3DSketchPointSnap: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "sketch_point";
            /**
             * Point
             * @enum {string}
             */
            point: "start" | "end" | "center" | "position";
            /** @description The EARLIER sketch that owns the point. */
            sketch: components["schemas"]["FeatureRef"];
        };
        /**
         * Sketch3DVertexSnap
         * @description ``kind: "vertex"``: a model vertex, named as one end of a picked edge.
         *
         *     ``end`` is ``a`` or ``b`` of the edge signature (its canonically ordered
         *     endpoints). The edge resolves through the same tiers as every picked edge.
         */
        Sketch3DVertexSnap: {
            edge: components["schemas"]["EdgeSubshapeRef"];
            /**
             * End
             * @enum {string}
             */
            end: "a" | "b";
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "vertex";
        };
        /**
         * SketchArc
         * @description A circular arc traversed **counterclockwise** from start to end.
         *
         *     The radius is implied by ``|start - center|``; the solver keeps start and
         *     end on the circle (they may move to satisfy constraints).
         */
        SketchArc: {
            center: components["schemas"]["Point2D"];
            /**
             * Construction
             * @description Reference-only geometry (centerlines, symmetry/mirror axes, diagonals): solves and can be constrained/referenced, but is excluded from the profile that gates extrude/revolve. Absent in pre-construction-field sketches, which read as False.
             * @default false
             */
            construction: boolean;
            end: components["schemas"]["Point2D"];
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "arc";
            /** @description The body edge this entity is projected from (Project / Convert Entities). Set, the entity is fixed and follows the edge on a rebuild; its coordinates are the last good projection. Every kind but a point. Absent on unlinked entities. */
            projection?: components["schemas"]["SketchProjection"] | null;
            start: components["schemas"]["Point2D"];
        };
        /**
         * SketchChainOffsetRequest
         * @description Preview (and commit) an associative offset of a chain.
         *
         *     ``seed`` is the clicked curve; with ``chain`` (the default) the whole chain
         *     joined to it is offset, otherwise ``seed`` alone. ``distance_mm`` is the
         *     positive offset distance; ``flip`` takes the other side (see
         *     :class:`OffsetConstraint` for the sides).
         */
        SketchChainOffsetRequest: {
            /**
             * Chain
             * @description Offset the whole chain joined to `seed`.
             * @default true
             */
            chain: boolean;
            /**
             * Distance Mm
             * @description Offset distance (mm).
             */
            distance_mm: number;
            /**
             * Entities
             * @description The whole sketch's entities (the offset ADDS to them), bounded by MAX_SKETCH_ENTITIES.
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /**
             * Flip
             * @description Offset to the other side.
             * @default false
             */
            flip: boolean;
            /**
             * Seed
             * @description The clicked curve; must be in `entities`.
             */
            seed: string;
        };
        /**
         * SketchChainOffsetResult
         * @description The new offset curves and the constraint that keeps them associative.
         *
         *     Append both to the sketch to commit. Ids are fresh and deterministic
         *     (``f"{source}.{n}"``, the single-entity offset's rule), construction
         *     inherited from each source.
         */
        SketchChainOffsetResult: {
            /** @description The offset constraint: the ordered chain, the new curves, the distance and the side. */
            constraint: components["schemas"]["OffsetConstraint"];
            /**
             * Entities
             * @description The offset curves, one per chain curve, in chain order.
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchChamferRequest
         * @description Input for a sketch **chamfer** (bevel a corner with a straight line).
         *
         *     Same corner contract as :class:`SketchFilletRequest` (``a``/``b`` two
         *     distinct line curves present in ``entities``). ``distance`` is the equal
         *     setback (mm) measured along each leg from the corner; strictly positive and
         *     finite. Both lines are trimmed to their setback points and a straight
         *     chamfer line is added between them. Errors are the same 422 codes as fillet
         *     (``sketch_corner_not_found``, ``sketch_corner_too_large`` when ``distance``
         *     exceeds a leg's available length, ``sketch_degenerate_result``,
         *     ``sketch_target_not_found``, ``sketch_unsupported_entity``).
         */
        SketchChamferRequest: {
            /**
             * A
             * @description Id of the first corner line; must be in `entities`.
             */
            a: string;
            /**
             * B
             * @description Id of the second corner line; must be in `entities`, distinct from `a`.
             */
            b: string;
            /**
             * Distance
             * @description Equal setback distance (mm) along each leg from the corner; strictly positive and finite.
             */
            distance: number;
            /**
             * Entities
             * @description The whole sketch's entities (chamfer rewrites the two corner curves and ADDS the bevel line), bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchCheckResult
         * @description ``classification`` is null when nothing is over-defined.
         */
        SketchCheckResult: {
            /**
             * Classification
             * @description 'redundant': it solves, but the named dimensions only agree by coincidence, so changing one on its own breaks the sketch. 'conflicting': no solution as it stands. null: not over-defined.
             */
            classification: ("redundant" | "conflicting") | null;
            /**
             * Constraints
             * @description Input-order indices into the sketch's constraints that are over-defined together; deleting any one of them, or making a named dimension driven, resolves the group. Empty when nothing could be singled out.
             */
            constraints: number[];
        };
        /**
         * SketchCircle
         * @description A full circle.
         */
        SketchCircle: {
            center: components["schemas"]["Point2D"];
            /**
             * Construction
             * @description Reference-only geometry (centerlines, symmetry/mirror axes, diagonals): solves and can be constrained/referenced, but is excluded from the profile that gates extrude/revolve. Absent in pre-construction-field sketches, which read as False.
             * @default false
             */
            construction: boolean;
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "circle";
            /** @description The body edge this entity is projected from (Project / Convert Entities). Set, the entity is fixed and follows the edge on a rebuild; its coordinates are the last good projection. Every kind but a point. Absent on unlinked entities. */
            projection?: components["schemas"]["SketchProjection"] | null;
            /**
             * Radius
             * @description Radius (mm)
             */
            radius: number;
        };
        /**
         * SketchConstraintDiagnosis
         * @description Typed classification of an over-constrained sketch (BACKLOG #6).
         *
         *     Exposes the solver's already-computed redundant/conflicting constraint sets
         *     (:class:`SolvedSketch`) as a STRUCTURED diagnosis a caller reads by field —
         *     never a message string the frontend has to parse. It distinguishes the two
         *     over-constraint kinds a working engineer must tell apart (VISION.md
         *     Sketching row): a REDUNDANT constraint is removable and the sketch still
         *     solves, whereas a CONFLICTING constraint makes the sketch unsolvable until
         *     one is relaxed. Built by :func:`classify_overconstraint`; carried on the
         *     :class:`loft_wire.features.FeatureError` (the ``sketch_conflicting``
         *     error path) and on the solved-sketch feature payload (the redundant-but-
         *     solvable path), so BOTH cases surface the same typed shape.
         */
        SketchConstraintDiagnosis: {
            /**
             * Classification
             * @description Over-constraint kind: 'redundant' (removable, still solves) or 'conflicting' (contradictory, unsolvable until relaxed).
             * @enum {string}
             */
            classification: "redundant" | "conflicting";
            /**
             * Conflicting Constraints
             * @description Indices (into the sketch's input constraint list) of the CONTRADICTORY constraints — empty for a purely redundant over-constraint.
             */
            conflicting_constraints?: number[];
            /**
             * Message
             * @description Human-readable diagnosis (kernel/solver detail sanitized).
             */
            message: string;
            /**
             * Redundant Constraints
             * @description Indices (into the sketch's input constraint list) of the REDUNDANT (consistent-but-superfluous, removable) constraints.
             */
            redundant_constraints?: number[];
            /**
             * Removable
             * @description True when the sketch still solves after removing the named constraints (the redundant case); False when a genuine conflict remains (the sketch is unsolvable). Mirrors `classification` for callers that prefer a boolean over the enum.
             */
            removable: boolean;
            /**
             * Suggested Fix
             * @description Actionable hint naming a constraint to remove/relax, e.g. 'Remove constraint 3'. None when no single-constraint fix is offered.
             */
            suggested_fix?: string | null;
        };
        /**
         * SketchCornerResult
         * @description Output of a fillet/chamfer: the whole rewritten entity list.
         *
         *     Like :class:`SketchEditResult` (and unlike the additive offset/mirror
         *     results), a corner op returns the FULL entity set: order is preserved, the
         *     two corner curves are replaced **in place** by their trimmed selves (ids and
         *     construction flags unchanged, only the corner-side endpoint moved to the
         *     tangent/setback point), and the bridging entity — a tangent arc (fillet) or
         *     straight line (chamfer) — is **appended at the end** with a fresh
         *     deterministic id ``f"{a}.{n}"`` (lowest ``n`` >= 2 not already in use, seeded
         *     from the whole input set) inheriting the first curve's construction flag. A
         *     fillet arc is emitted CCW-from-start (the minor corner arc), honoring the
         *     :class:`SketchArc` invariant. Deterministic: identical input yields identical
         *     output entities, coordinates included (RESEARCH §9).
         */
        SketchCornerResult: {
            /**
             * Entities
             * @description The sketch entities after the corner op: the two source curves trimmed in place (ids preserved) plus the appended bridge (fresh id `f"{a}.{n}"`).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchDefinition
         * @description Solver input: entities (with starting positions) plus constraints.
         *
         *     Entity positions double as the solver's starting guess — the solved
         *     result stays near where the user drew. Both lists are **ordered**;
         *     solvers must process them in list order (determinism, RESEARCH §9).
         *     ``SketchParamsV1`` (:mod:`loft_wire.features`) extends this model
         *     with the sketch plane, so persisted sketch params ARE valid solver input.
         */
        SketchDefinition: {
            /**
             * Constraints
             * @description The sketch's constraints, bounded by MAX_SKETCH_CONSTRAINTS (work bound, audit G2)
             */
            constraints: (components["schemas"]["CoincidentConstraint"] | components["schemas"]["HorizontalConstraint"] | components["schemas"]["VerticalConstraint"] | components["schemas"]["DistanceConstraint"] | components["schemas"]["PointDistanceConstraint"] | components["schemas"]["PointLineDistanceConstraint"] | components["schemas"]["RadiusConstraint"] | components["schemas"]["DiameterConstraint"] | components["schemas"]["AngleConstraint"] | components["schemas"]["FixedConstraint"] | components["schemas"]["ParallelConstraint"] | components["schemas"]["PerpendicularConstraint"] | components["schemas"]["TangentConstraint"] | components["schemas"]["EqualConstraint"] | components["schemas"]["SymmetricConstraint"] | components["schemas"]["SymmetricLinesConstraint"] | components["schemas"]["ConcentricConstraint"] | components["schemas"]["MidpointConstraint"] | components["schemas"]["CollinearConstraint"] | components["schemas"]["OffsetConstraint"])[];
            /**
             * Entities
             * @description The sketch's entities, bounded by MAX_SKETCH_ENTITIES (work bound, audit G2)
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchEditRequest
         * @description Input for a sketch trim or extend edit (stateless, one-shot).
         *
         *     ``entities`` is the whole sketch's entity list (same shapes the solver
         *     consumes — a construction entity is trimmed/extended like any other).
         *     ``target`` names the entity being edited; it MUST be present in
         *     ``entities`` (else a 422 ``sketch_target_not_found``). ``pick`` is the
         *     2D sketch-plane point the user clicked:
         *
         *     * **trim** — ``pick`` selects WHICH segment of ``target`` to delete: the
         *       target curve is cut at its nearest intersection(s) with the other
         *       entities on each side of the pick, and the segment containing the pick
         *       is removed (standard Onshape/Fusion "cut at intersection" gesture). With
         *       no intersection bounding a side, that side runs to the curve's end; with
         *       no intersection at all, the whole target is deleted. The pick must
         *       project onto the target's drawn extent (else 422
         *       ``sketch_pick_not_on_target``).
         *     * **extend** — ``pick`` selects WHICH END of ``target`` to lengthen (the
         *       nearer endpoint): the curve grows along its own supporting line/circle
         *       from that end to the nearest neighboring entity it meets in that
         *       direction (else 422 ``sketch_extend_no_target``).
         *
         *     Units are millimeters (:mod:`loft_wire.sketch` convention).
         */
        SketchEditRequest: {
            /**
             * Entities
             * @description The whole sketch's entities (the edit rewrites this set), bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /** @description Sketch-plane pick point (mm): the segment to delete (trim) or the end to lengthen (extend, nearest endpoint wins). */
            pick: components["schemas"]["Point2D"];
            /**
             * Target
             * @description Id of the entity to trim/extend; must be in `entities`.
             */
            target: string;
        };
        /**
         * SketchEditResult
         * @description Output of a trim/extend edit: the rewritten entity list.
         *
         *     Order is preserved: unedited entities keep their position and id; the
         *     target is replaced **in place** by its resulting piece(s). Trim may leave
         *     the target shortened (one piece, id unchanged), split it into two (the
         *     piece from the target's start keeps the id; the second piece gets a fresh
         *     deterministic id ``f"{target}.{n}"``, the lowest ``n`` >= 2 not already in
         *     use), convert a trimmed circle into a single arc (id unchanged), or delete
         *     it entirely (target absent from the result). Extend returns the target
         *     lengthened (id unchanged). Deterministic: identical input yields identical
         *     output entities, coordinates included (RESEARCH §9).
         */
        SketchEditResult: {
            /**
             * Entities
             * @description The sketch entities after the edit (see class docstring for how the target is rewritten and how split ids are assigned).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchFeature
         * @description ``{"type": "sketch", "version": 1, "params": {...}}`` envelope.
         */
        SketchFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SketchParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sketch";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SketchFilletRequest
         * @description Input for a sketch **fillet** (round a corner with a tangent arc).
         *
         *     ``entities`` is the whole sketch's entity list (so the new arc gets a fresh
         *     id that cannot collide, and to mirror the trim/offset contract). ``a`` and
         *     ``b`` name the two curves forming the corner; each MUST be present in
         *     ``entities`` (else ``sketch_target_not_found``), be **distinct**, and — in
         *     v1 — be **lines** (a non-line, or a line-arc/arc-arc pair, is
         *     ``sketch_unsupported_entity``). ``radius`` is the tangent-arc radius (mm),
         *     strictly positive and finite.
         *
         *     Both lines are trimmed to their tangent points (``radius`` from the corner
         *     along each leg, scaled by the corner half-angle) and a tangent arc is added.
         *     Errors are 422s, never 500s: ``sketch_corner_not_found`` (the supports are
         *     parallel/collinear, or ``a``/``b`` name the same entity — no isolated
         *     corner), ``sketch_corner_too_large`` (the tangent point falls past a leg's
         *     far end — radius too large for the available length),
         *     ``sketch_degenerate_result`` (a zero-length result), plus the target/kind
         *     codes above.
         */
        SketchFilletRequest: {
            /**
             * A
             * @description Id of the first corner line; must be in `entities`.
             */
            a: string;
            /**
             * B
             * @description Id of the second corner line; must be in `entities`, distinct from `a`.
             */
            b: string;
            /**
             * Entities
             * @description The whole sketch's entities (fillet rewrites the two corner curves and ADDS the arc), bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /**
             * Radius
             * @description Fillet (tangent-arc) radius (mm); strictly positive and finite.
             */
            radius: number;
        };
        /**
         * SketchLine
         * @description A line segment between two endpoints.
         */
        SketchLine: {
            /**
             * Construction
             * @description Reference-only geometry (centerlines, symmetry/mirror axes, diagonals): solves and can be constrained/referenced, but is excluded from the profile that gates extrude/revolve. Absent in pre-construction-field sketches, which read as False.
             * @default false
             */
            construction: boolean;
            end: components["schemas"]["Point2D"];
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "line";
            /** @description The body edge this entity is projected from (Project / Convert Entities). Set, the entity is fixed and follows the edge on a rebuild; its coordinates are the last good projection. Every kind but a point. Absent on unlinked entities. */
            projection?: components["schemas"]["SketchProjection"] | null;
            start: components["schemas"]["Point2D"];
        };
        /**
         * SketchLineAxis
         * @description ``kind: "sketch_line"`` — a LINE entity of the profile's own sketch.
         *
         *     The v1 axis reference, and still the most direct one: a line entity named by
         *     its sketch-local id (design §2.4 entity ids) within the SAME sketch the
         *     profile comes from. A **construction** line is the natural choice — a
         *     centerline is reference-only (excluded from the closed-wire profile) and is
         *     exactly what an axis of revolution is — but any line entity resolves; the
         *     axis is defined by the line's two solved endpoints, mapped to world space
         *     through the profile's datum plane.
         *
         *     This variant alone can also CLOSE a half-profile: a three-sided L or
         *     rectangle whose fourth side is the centerline builds the face the
         *     revolution needs (see :func:`geometry.kernel.revolve.build_revolve_profile_faces`).
         *     An :class:`OriginAxis` is not a sketch entity, so it cannot close anything —
         *     a profile revolved about an origin axis must already be a closed loop.
         */
        SketchLineAxis: {
            /**
             * Entity
             * @description Sketch-local id of a LINE entity in the profile's sketch (a construction centerline is ideal) used as the axis of revolution
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "sketch_line";
        };
        /**
         * SketchMirrorRequest
         * @description Input for a sketch mirror (stateless, one-shot).
         *
         *     ``entities`` is the whole sketch's entity list — passed so each new copy
         *     gets a fresh id that cannot collide with an existing one (and to resolve a
         *     :class:`MirrorAxisEntity` axis). ``targets`` names the entities to reflect;
         *     each MUST be present in ``entities`` (else ``sketch_target_not_found``) and
         *     at least one is required. ``axis`` is the mirror line (see :data:`MirrorAxis`).
         *
         *     Mirror **adds** geometry: the sources are untouched and the response carries
         *     only the NEW reflected copies (see :class:`SketchMirrorResult`). Every entity
         *     kind is reflectable (point, line, circle, arc). Units are millimeters
         *     (:mod:`loft_wire.sketch` convention).
         */
        SketchMirrorRequest: {
            /**
             * Axis
             * @description The mirror axis: a line entity id or two points (see MirrorAxis).
             */
            axis: components["schemas"]["MirrorAxisEntity"] | components["schemas"]["MirrorAxisPoints"];
            /**
             * Entities
             * @description The whole sketch's entities (mirror ADDS to this set; the sources stay unchanged), bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /**
             * Targets
             * @description Ids of the entities to reflect; each must be in `entities` (so the list shares its MAX_SKETCH_ENTITIES bound — audit G2).
             */
            targets: string[];
        };
        /**
         * SketchMirrorResult
         * @description Output of a mirror: the NEW reflected copies (sources unchanged).
         *
         *     Like :class:`SketchOffsetResult` (and unlike :class:`SketchEditResult`),
         *     mirror **adds** geometry, so this carries ONLY the newly created copies —
         *     one per ``target``, in ``targets`` order — each with a fresh deterministic
         *     id ``f"{source}.{n}"`` (lowest ``n`` >= 2 not already in use, seeded from the
         *     whole sketch AND the copies already minted) and the source's construction
         *     flag inherited. The caller appends these to its own entity list.
         *
         *     Reflection reverses orientation, so a mirrored **arc** has its start/end
         *     **swapped** (``start`` = reflected source ``end``, ``end`` = reflected source
         *     ``start``) to preserve the CCW-from-start invariant :class:`SketchArc`
         *     documents. Deterministic: identical input yields identical output entities,
         *     coordinates included (RESEARCH §9).
         */
        SketchMirrorResult: {
            /**
             * Entities
             * @description The newly created mirrored copies (sources are unchanged and NOT echoed here). One per target; fresh id `f"{source}.{n}"`, construction flag inherited, arcs start/end-swapped for CCW.
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchOffsetRequest
         * @description Input for a sketch offset (stateless, one-shot).
         *
         *     ``entities`` is the whole sketch's entity list — passed so the new offset
         *     entity gets a fresh id that cannot collide with an existing one (and to
         *     mirror the trim/extend contract). ``target`` names the entity to offset; it
         *     MUST be present in ``entities`` (else a 422 ``sketch_target_not_found``).
         *     ``distance`` is the **signed** offset distance in millimeters (see the
         *     module comment above for the left-hand-normal sign convention); it must be
         *     a nonzero, finite value (else 422 ``sketch_offset_zero_distance``).
         */
        SketchOffsetRequest: {
            /**
             * Distance
             * @description Signed offset distance (mm): +distance = left of the directed curve (a CCW arc/circle's left normal points inward, so +distance shrinks its radius). Must be nonzero and finite.
             */
            distance: number;
            /**
             * Entities
             * @description The whole sketch's entities (offset ADDS to this set; the source stays unchanged), bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /**
             * Target
             * @description Id of the entity to offset; must be in `entities`.
             */
            target: string;
        };
        /**
         * SketchOffsetResult
         * @description Output of an offset: the NEW offset entity/entities (source unchanged).
         *
         *     Offset **adds** geometry, so — unlike :class:`SketchEditResult` (which
         *     returns the whole rewritten set) — this carries ONLY the newly created
         *     offset entities. In v1 that is exactly one entity, with a fresh
         *     deterministic id ``f"{target}.{n}"`` and the source's construction flag
         *     inherited. The caller appends these to its own entity list. Deterministic:
         *     identical input yields identical output entities, coordinates included
         *     (RESEARCH §9).
         */
        SketchOffsetResult: {
            /**
             * Entities
             * @description The newly created offset entities (source entities are unchanged and NOT echoed here). One entity in v1 (single-entity offset); fresh id `f"{target}.{n}"`, construction flag inherited.
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
        };
        /**
         * SketchOffsetStatus
         * @description How one offset (an :class:`OffsetConstraint`) followed its chain.
         *
         *     ``sick`` mirrors a sick projection: the offset curves keep their stored
         *     coordinates, the sketch stays solved, and ``reason`` says why.
         */
        SketchOffsetStatus: {
            /**
             * Constraint Index
             * @description Index of the offset constraint in the sketch's constraints.
             */
            constraint_index: number;
            /**
             * Reason
             * @description Why the offset is sick; None when ok.
             */
            reason?: ("collapsed" | "no_corner" | "not_a_chain" | "unsupported" | "not_converged") | null;
            /**
             * State
             * @enum {string}
             */
            state: "ok" | "sick";
        };
        /**
         * SketchParamsV1
         * @description Sketch on a plane — an origin datum, or a ``datum`` feature (design §2.1).
         *
         *     ``plane`` is a :data:`GeomRef`: a :class:`DatumPlaneRef` names one of the
         *     three origin datums (XY/XZ/YZ), or a :class:`FeatureRef` points at an earlier
         *     ``datum`` feature (an offset/parallel plane — docs/design/datum-planes.md).
         *     The ``FeatureRef`` variant is now accepted when it resolves to a ``datum``
         *     feature (widened in :func:`feature_references` from no acceptable target to
         *     ``{datum}``); the stored shape is unchanged, so this is purely additive — no
         *     ``param_version`` bump.
         *
         *     Extends :class:`loft_wire.sketch.SketchDefinition` (typed
         *     ``entities``/``constraints`` — the §1.4 placeholder finalized by the
         *     "Sketch model + solver API" item), so a persisted sketch's params ARE
         *     valid solver input: same validation (unique sketch-local entity ids per
         *     design §2.4) on the documents write path and the geometry request path.
         */
        SketchParamsV1: {
            /**
             * Constraints
             * @description The sketch's constraints, bounded by MAX_SKETCH_CONSTRAINTS (work bound, audit G2)
             */
            constraints: (components["schemas"]["CoincidentConstraint"] | components["schemas"]["HorizontalConstraint"] | components["schemas"]["VerticalConstraint"] | components["schemas"]["DistanceConstraint"] | components["schemas"]["PointDistanceConstraint"] | components["schemas"]["PointLineDistanceConstraint"] | components["schemas"]["RadiusConstraint"] | components["schemas"]["DiameterConstraint"] | components["schemas"]["AngleConstraint"] | components["schemas"]["FixedConstraint"] | components["schemas"]["ParallelConstraint"] | components["schemas"]["PerpendicularConstraint"] | components["schemas"]["TangentConstraint"] | components["schemas"]["EqualConstraint"] | components["schemas"]["SymmetricConstraint"] | components["schemas"]["SymmetricLinesConstraint"] | components["schemas"]["ConcentricConstraint"] | components["schemas"]["MidpointConstraint"] | components["schemas"]["CollinearConstraint"] | components["schemas"]["OffsetConstraint"])[];
            /**
             * Entities
             * @description The sketch's entities, bounded by MAX_SKETCH_ENTITIES (work bound, audit G2)
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /** Plane */
            plane: components["schemas"]["DatumPlaneRef"] | components["schemas"]["FeatureRef"];
        };
        /**
         * SketchPoint
         * @description A free point (construction geometry, arc centers to snap to, …).
         */
        SketchPoint: {
            /**
             * Construction
             * @description Reference-only geometry (centerlines, symmetry/mirror axes, diagonals): solves and can be constrained/referenced, but is excluded from the profile that gates extrude/revolve. Absent in pre-construction-field sketches, which read as False.
             * @default false
             */
            construction: boolean;
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "point";
            position: components["schemas"]["Point2D"];
            /** @description The body edge this entity is projected from (Project / Convert Entities). Set, the entity is fixed and follows the edge on a rebuild; its coordinates are the last good projection. Every kind but a point. Absent on unlinked entities. */
            projection?: components["schemas"]["SketchProjection"] | null;
        };
        /**
         * SketchProjection
         * @description The body edge a projected entity is linked to (SKETCH-PROJECT-EDGES).
         *
         *     Fusion 360's Project and SolidWorks' Convert Entities: the entity is the
         *     edge seen from the sketch plane, and it follows the edge when the body
         *     changes. ``edge`` is the same stage-1 :class:`EdgeSubshapeRef` a picked
         *     fillet edge stores; its ``feature_id`` is a feature dependency of the
         *     sketch. The entity's own coordinates are the last good projection, so a
         *     sketch whose edge no longer resolves keeps them, as Fusion does. The
         *     solver holds a projected entity fixed (0 DOF).
         *
         *     Exactly one of ``edge`` and ``in_context`` is set. ``in_context`` links the
         *     entity to an edge of ANOTHER component of an assembly (ASM-A3-IN-CONTEXT,
         *     :class:`~loft_wire.in_context.InContextLink`); it names no feature of this
         *     part, so it adds no feature dependency.
         */
        SketchProjection: {
            /** @description The edge of this part's body (Project). Absent on an in-context projection. */
            edge?: components["schemas"]["EdgeSubshapeRef"] | null;
            /** @description The edge of another component of an assembly (Edit in Place). Absent on a same-part projection. */
            in_context?: components["schemas"]["InContextLink"] | null;
        };
        /**
         * SketchProjectionStatus
         * @description How one projected entity re-projected on this rebuild.
         *
         *     ``sick`` is Fusion 360's sick projection: the sketch keeps the entity's
         *     stored coordinates (the last good projection) and stays ``ok``; this says
         *     why it could not follow its edge.
         */
        SketchProjectionStatus: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * Reason
             * @description Why the entity is sick; None when ok.
             */
            reason?: ("unresolved" | "ambiguous" | "no_body" | "unsupported_curve" | "degenerate" | "kind_changed") | null;
            /**
             * State
             * @enum {string}
             */
            state: "ok" | "sick";
            /**
             * Tier
             * @description The tier that re-found the edge; None if sick.
             */
            tier?: ("exact" | "named" | "durable" | "adjacent") | null;
        };
        /**
         * SketchSpline
         * @description A smooth **fit-point** curve — a C2 B-spline interpolating ``points``.
         *
         *     The free-form/organic profile entity (the last hard Sketching capability
         *     gap): the curve passes **through** every fit point in order (an *interpolating*
         *     B-spline, OCCT ``GeomAPI_Interpolate`` via ``Edge.make_spline``), so a closed
         *     profile wire containing a spline edge can extrude/revolve. ``points`` are the
         *     ordered fit points (mm, sketch-plane); **at least two** are required (two fit
         *     points degenerate to a straight interpolant — still valid). Consecutive fit
         *     points must be distinct; a coincident pair is a degenerate spline the profile
         *     builder rejects (``profile_not_closed``, like the degenerate-arc precedent).
         *
         *     Additive optional-free field-set (docs/design/feature-tree.md §1.3): this is
         *     a NEW entity **kind**, not a changed field. Persisted sketches are unaffected
         *     — the discriminated ``SketchEntity`` union keys on ``kind``, and no existing
         *     sketch carries ``kind: "spline"``, so every stored sketch still parses to the
         *     exact same entity it did before (totality holds; ``param_version`` unchanged).
         *
         *     **Solver interaction — constrainable FIT POINTS (v1.1).** planegcs still has
         *     no spline *primitive*, so the CURVE itself carries no tangent/curvature
         *     constraints. What v1.1 adds is that each fit point is addressable as a solver
         *     point: a constraint may name it ``{"entity": <spline id>, "point": "fitN"}``
         *     (:data:`SplineFitPointName`), and the solver adds THAT fit point to the
         *     constraint system so it takes the point-level constraints any other point can
         *     (coincident, fixed, symmetric — and, via a coincident-linked line, distance /
         *     horizontal / vertical). After the solve the spline is rebuilt through the
         *     solved fit-point positions, so it reshapes to satisfy its constraints.
         *
         *     A fit point contributes DOF **only when constrained**: a fit point no
         *     constraint references is left out of the constraint system entirely, so an
         *     UNCONSTRAINED spline still solves as fixed geometry (zero added DOF, fit
         *     points preserved bitwise) exactly as before. A reference to an out-of-range
         *     fit index (``"fit9"`` on a 3-point spline) is a malformed definition
         *     (``SketchDefinitionError``), like any unknown-point reference.
         *
         *     **Spline tangency stays DEFERRED (honest limit):** a common tangent between a
         *     spline and its neighboring edge (curvature-continuity at a fit point) needs a
         *     native spline primitive in the solver and is not offered here — only fit-point
         *     *position* constraints are. It remains behind the ``SketchSolver`` protocol
         *     for a future solver (or a planegcs spline extension).
         */
        SketchSpline: {
            /**
             * Construction
             * @description Reference-only geometry (centerlines, symmetry/mirror axes, diagonals): solves and can be constrained/referenced, but is excluded from the profile that gates extrude/revolve. Absent in pre-construction-field sketches, which read as False.
             * @default false
             */
            construction: boolean;
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "spline";
            /**
             * Points
             * @description Ordered fit points (mm) the curve interpolates through; at least two, at most MAX_SPLINE_POINTS (work bound, audit G2). Consecutive points must be distinct (a coincident pair is a degenerate spline, rejected at profile build).
             */
            points: components["schemas"]["Point2D"][];
            /** @description The body edge this entity is projected from (Project / Convert Entities). Set, the entity is fixed and follows the edge on a rebuild; its coordinates are the last good projection. Every kind but a point. Absent on unlinked entities. */
            projection?: components["schemas"]["SketchProjection"] | null;
            /**
             * Tangents
             * @description The curve's directions (any length) at its first and last point. Set on a FITTED spline: a projected ellipse or B-spline edge, or the offset of one, whose points lie on that curve and are dense enough to hold it to 1e-7 mm. The kernel then clamps the ends to these directions. Its ends are named 'start' and 'end'. Absent on a drawn spline, which keeps its free ends.
             */
            tangents?: components["schemas"]["Point2D"][] | null;
        };
        /**
         * SolvedAngle
         * @description The computed value of one ANGULAR dimension, in degrees.
         *
         *     The angle counterpart of :class:`SolvedDimension`, kept as its own list on
         *     :class:`SolvedSketch` rather than widened into that one: ``value_mm`` is a
         *     required field of the linear readout that every existing consumer reads
         *     unconditionally, and there is no honest millimeter value for an angle. A
         *     separate list is purely ADDITIVE (a caller that never looks at ``angles``
         *     behaves exactly as before) and leaves both numbers named after their real
         *     unit. Keyed by the same ``constraint_index`` space, so a UI that wants one
         *     readout per constraint merges the two lists by index.
         */
        SolvedAngle: {
            /**
             * Constraint Index
             * @description Index into the sketch's input constraint list.
             */
            constraint_index: number;
            /**
             * Driving
             * @description True = driving (value fed to the solver); False = driven (value measured back from the solved geometry).
             */
            driving: boolean;
            /**
             * Expression
             * @description The dimension's source expression, echoed for the UI (None for a bare literal dimension).
             */
            expression?: string | null;
            /**
             * Name
             * @description The dimension's reference name, if it has one.
             */
            name?: string | null;
            /**
             * Value Deg
             * @description Computed value (DEGREES): the evaluated expression/literal for a driving angle, or the angle measured back from the solved geometry for a driven one — measured at the two lines' shared corner when they have one (see AngleConstraint).
             */
            value_deg: number;
        };
        /**
         * SolvedDimension
         * @description The computed value of one LINEAR dimension (distance/radius/diameter).
         *
         *     Reported per dimension so the sketcher can show the number next to each
         *     dimension WITHOUT re-parsing expressions itself. Angular dimensions are
         *     reported separately, on :attr:`SolvedSketch.angles`, so that no consumer can
         *     read a degree value out of a field named ``value_mm``.
         */
        SolvedDimension: {
            /**
             * Constraint Index
             * @description Index into the sketch's input constraint list.
             */
            constraint_index: number;
            /**
             * Driving
             * @description True = driving (value fed to the solver); False = driven (value measured back from the solved geometry).
             */
            driving: boolean;
            /**
             * Expression
             * @description The dimension's source expression, echoed for the UI (None for a bare literal dimension).
             */
            expression?: string | null;
            /**
             * Name
             * @description The dimension's reference name, if it has one.
             */
            name?: string | null;
            /**
             * Value Mm
             * @description Computed value (mm): the evaluated expression/literal for a driving dimension, or the measured geometry value for a driven one.
             */
            value_mm: number;
        };
        /**
         * SolvedPoint3D
         * @description One solved point of a 3D sketch.
         */
        SolvedPoint3D: {
            /**
             * Id
             * @description Sketch-local entity id, e.g. 'e1'
             */
            id: string;
            position: components["schemas"]["Vec3"];
        };
        /**
         * SolvedSketch3DData
         * @description Per-feature payload of an ``ok`` 3D sketch: the solved point positions
         *     (world mm, entity order) and how constrained it is. ``kind`` is the
         *     :data:`loft_wire.features.FeatureData` tag.
         */
        SolvedSketch3DData: {
            /**
             * Dof
             * @description Remaining degrees of freedom (0 = fully constrained).
             */
            dof: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "solved_sketch_3d";
            /** Points */
            points: components["schemas"]["SolvedPoint3D"][];
            /**
             * Redundant Constraints
             * @description Indices of constraints that are consistent but add nothing.
             */
            redundant_constraints?: number[];
        };
        /**
         * SolvedSketchData
         * @description Per-feature solved-sketch payload (§7.10): the solver's solved entity
         *     positions, status, and DOF diagnosis for an ``ok`` sketch feature — what
         *     the sketcher UI renders. ``kind`` is the :data:`FeatureData` union tag.
         */
        SolvedSketchData: {
            /**
             * Angles
             * @description Per-dimension computed values for the ANGULAR dimensions, in DEGREES. One entry per angle constraint, in input order — the same `constraint_index` space as `dimensions`, so a UI merges the two lists by index. Empty for a sketch with no angle dimensions; additive.
             */
            angles?: components["schemas"]["SolvedAngle"][];
            /**
             * Conflicting Constraints
             * @description Indices into the input constraint list that conflict.
             */
            conflicting_constraints?: number[];
            /** @description Typed over-constraint classification for a SOLVED-but-over-constrained sketch (``overconstrained`` status): the redundant, removable constraints named so the sketcher can flag them without parsing text (BACKLOG #6). None for a cleanly-constrained sketch. The unsolvable ("conflicting") case rides FeatureError.sketch_diagnosis. */
            diagnosis?: components["schemas"]["SketchConstraintDiagnosis"] | null;
            /**
             * Dimensions
             * @description Per-dimension computed values for the LINEAR dimensions (driving = evaluated expression/literal; driven = measured from the solved geometry). One entry per distance/radius/diameter constraint, in input order. Empty for a sketch with no linear dimensions; additive (pre-expression callers ignore it).
             */
            dimensions?: components["schemas"]["SolvedDimension"][];
            /**
             * Dof
             * @description Remaining degrees of freedom (0 = fully constrained); None when the diagnosis cannot determine it (e.g. conflicting systems).
             */
            dof?: number | null;
            /**
             * Entities
             * @description Same entities (ids, kinds, order) as the input. Positions are solved when the numeric solve succeeded (converged, underconstrained, and consistent overconstrained cases); for conflicting/diverged sketches the input positions are returned unchanged.
             */
            entities: (components["schemas"]["SketchPoint"] | components["schemas"]["SketchLine"] | components["schemas"]["SketchCircle"] | components["schemas"]["SketchArc"] | components["schemas"]["SketchSpline"])[];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "solved_sketch";
            /**
             * Offsets
             * @description One status per offset constraint, in constraint order: whether its curves followed the chain on this solve, and why not when sick. Absent for a sketch with no offsets.
             */
            offsets?: components["schemas"]["SketchOffsetStatus"][];
            /**
             * Profile Entities
             * @description Ids of the curves that bound the sketch's profile, in entity order: the exact selection every body feature (extrude, revolve, sweep, loft) builds its profile from, so a live preview stitches the same curves the commit will. Construction entities and points are never in it; a projected curve is in it only where it helps close a region (Fusion 360's rule, QA-PROJECTED-PROFILE).
             */
            profile_entities?: string[];
            /**
             * Projections
             * @description One status per projected entity, in entity order: whether it followed its body edge on this rebuild, and why not when sick. Empty for a sketch with no projected entities.
             */
            projections?: components["schemas"]["SketchProjectionStatus"][];
            /**
             * Redundant Constraints
             * @description Indices into the input constraint list that are redundant.
             */
            redundant_constraints?: number[];
            /**
             * Status
             * @enum {string}
             */
            status: "converged" | "underconstrained" | "overconstrained" | "conflicting" | "diverged";
        };
        /**
         * StepAssemblyImportRequest
         * @description Read an assembly STEP into its structured product list (geometry-side).
         *
         *     ``data`` is the STEP AP214 part-21 TEXT inline, bounded/non-empty by
         *     :data:`~loft_wire.features.MAX_INLINE_STEP_CHARS` (the SAME cap the
         *     single-body :class:`~loft_wire.features.ImportParamsV1` uses) — an
         *     oversize or empty payload is a request-validation 422 at the boundary, never
         *     a per-request geometry error. ``linear_deflection`` is the presentation
         *     tessellation parameter for each product's shared mesh (never persisted).
         *     Deterministic (RESEARCH §9): the geometry service pins the read unit to mm,
         *     so the same bytes yield an identical structured result and byte-identical
         *     per-product meshes across rebuilds and interpreter restarts.
         */
        StepAssemblyImportRequest: {
            /**
             * Data
             * @description Assembly STEP AP214 part-21 file text (inline). Bounded / non-empty at parse time (422); parsed into positioned, named products by the geometry service (product structure when present, else one single-body product with has_assembly_structure=false).
             */
            data: string;
            /**
             * Linear Deflection
             * @description Presentation tessellation parameter (mm) for each product's shared mesh; never persisted. Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
        };
        /**
         * StepAssemblyImportResult
         * @description Structured read of an assembly STEP — products + the shared body map.
         *
         *     ``has_assembly_structure`` is True when the file carried
         *     ``NEXT_ASSEMBLY_USAGE_OCCURRENCE`` product structure (multiple positioned,
         *     named products); False for a flat / single-body STEP, whose single product
         *     signals the caller to fall back to the single-body MB-4b import (backward
         *     compatible). ``products`` are in the deterministic order the geometry service
         *     walks the product tree (RESEARCH §9) and reference their editable B-rep by
         *     ``body_step_id``; ``bodies`` holds each distinct B-rep exactly ONCE, keyed by
         *     that address, so a part instanced N times ships its (possibly multi-MB) STEP
         *     fragment once instead of N times.
         */
        StepAssemblyImportResult: {
            /**
             * Bodies
             * @description Each distinct product body ONCE: content address (sha256:<hex>, == a product's body_step_id) -> its LOCAL-frame STEP AP214 part-21 fragment (placement stripped). A part instanced N times appears here once; resolve a product's body by its body_step_id.
             */
            bodies?: {
                [key: string]: string;
            };
            /**
             * Has Assembly Structure
             * @description True when the file carried NAUO product structure; False for a flat / single-body STEP (fall back to single-body import)
             */
            has_assembly_structure: boolean;
            /**
             * Products
             * @description Recovered products, in deterministic product-tree order
             */
            products: components["schemas"]["ImportedProduct"][];
        };
        /**
         * StepShape
         * @description The part before one step, and what the step changed.
         */
        StepShape: {
            /**
             * Added Mesh Id
             * @description The material the step added; null when none
             */
            added_mesh_id?: string | null;
            /**
             * Added Mm3
             * @description Volume of the added solid
             * @default 0
             */
            added_mm3: number;
            /**
             * Before Mesh Id
             * @description The part before the step. Null means exactly one thing: there is no body before it, as for the first step
             */
            before_mesh_id: string | null;
            /**
             * Faces Mesh Id
             * @description The faces the step made, given only while `solids` is not `ready`; null when it made none
             */
            faces_mesh_id?: string | null;
            /**
             * Removed Mesh Id
             * @description The material the step cut away; null when none
             */
            removed_mesh_id?: string | null;
            /**
             * Removed Mm3
             * @description Volume of the cut solid
             * @default 0
             */
            removed_mm3: number;
            /**
             * Solids
             * @description `ready`: the added and cut fields are final. `later`: ask again with `solids=true`. `failed`: they cannot be made; draw the faces
             * @default ready
             * @enum {string}
             */
            solids: "ready" | "later" | "failed";
            /**
             * Status
             * @description How the step itself built. Only for `ok` is there more than the shape before it. A custom feature is `error` when one of its features failed; what its other features changed is then not given
             * @enum {string}
             */
            status: "ok" | "error" | "skipped" | "suppressed";
            /**
             * Tree Version
             * @description The version of the part this is of
             */
            tree_version: number;
        };
        /**
         * StepShapeRequest
         * @description Entries ``start`` to ``end`` (exclusive) of *tree* are the step.
         */
        StepShapeRequest: {
            /**
             * End
             * @description How many there are up to and with it
             */
            end: number;
            /**
             * Solids
             * @description Wait for the added and cut solids. Without it, a part of more than 100 features may answer `solids: later`, with the faces the step made instead: draw those, then ask again with `solids=true`.
             * @default false
             */
            solids: boolean;
            /**
             * Start
             * @description How many entries come before the step
             */
            start: number;
            /** @description The part's whole tree, not only up to the step: what is cached for the open part is cached under it */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * SubAssemblyFault
         * @description A sub-assembly occurrence whose OWN mates or patterns did not hold.
         *
         *     A rigid sub-assembly is solved in its own frame, so the containing
         *     assembly's ``status``, ``diagnosis`` and ``mate_errors`` speak of its own
         *     mates only. Its parts are misplaced all the same when a mate inside it is
         *     dropped or cannot be met, so each such sub-assembly is listed, at any depth
         *     (ASM-SUB-MATE-ERRORS). A free or redundant one is not a fault.
         */
        SubAssemblyFault: {
            /**
             * Conflicting Mates
             * @description Its mutually-unsatisfiable mates
             */
            conflicting_mates?: string[];
            /**
             * Mate Errors
             * @description Its mates that did not resolve and were dropped
             */
            mate_errors?: components["schemas"]["MateEvaluationError"][];
            /**
             * Path
             * @description Instance ids from the top-level sub-assembly instance down to the faulty one
             */
            path: string[];
            /**
             * Pattern Errors
             * @description Its component patterns that placed nothing, and why
             */
            pattern_errors?: components["schemas"]["PatternCount"][];
            /**
             * Status
             * @description That sub-assembly's own solve
             * @enum {string}
             */
            status: "well_constrained" | "under_constrained" | "over_constrained" | "conflicting" | "not_converged";
        };
        /**
         * SubAssemblyPlacement
         * @description A top-level sub-assembly instance's SOLVED pose (the frame its parts
         *     move with).
         */
        SubAssemblyPlacement: {
            /**
             * Instance Id
             * Format: uuid
             * @description The sub-assembly instance
             */
            instance_id: string;
            /** @description SOLVED world pose (seed if unsolved) */
            placement: components["schemas"]["Placement"];
        };
        /**
         * SubshapeRef
         * @description Stage-1 reference to ONE planar face of a body-affecting feature's result.
         *
         *     (docs/design/topological-naming.md §4.) ``feature_id`` is the stage-1 anchor
         *     — "the prior body-affecting feature whose body I signature-match against"
         *     (§4), NOT necessarily the originating feature (stage 2 shifts it to the true
         *     originating feature). It materializes into ``feature_dependencies`` like a
         *     :class:`FeatureRef` (via the widened :func:`iter_feature_refs` /
         *     :func:`feature_references`), so deleting that feature is a write-time
         *     409-with-dependents. ``subshape_type`` is ``"face"`` only in v1 (edge/vertex
         *     reserved — §10).
         */
        SubshapeRef: {
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "subshape";
            selector: components["schemas"]["SelectorV1"];
            /**
             * Subshape Type
             * @constant
             */
            subshape_type: "face";
        };
        /**
         * SubshapeResolutionSummary
         * @description How one feature's picked subshape references resolved on THIS rebuild.
         *
         *     A WARNING channel, never a refusal (§7.3): a feature that rebuilt on a
         *     ``durable`` or ``adjacent`` match is ``ok`` and its body is built, but the
         *     stage-1 matchers behind those tiers are best-effort and can, rarely, re-find
         *     the WRONG subshape without erroring. ``worst_tier != "exact"`` is the signal
         *     a client shows (the counterpart of the ``subshape_unresolved`` /
         *     ``subshape_ambiguous`` errors, for the references that DID resolve).
         *     One count per picked reference, in the tier that resolved it.
         */
        SubshapeResolutionSummary: {
            /**
             * Adjacent
             * @description Edge references re-found as the edge shared by their two stored neighboring faces (§14).
             */
            adjacent: number;
            /**
             * Durable
             * @description References re-found on a rebuild invariant after the subshape moved or changed shape.
             */
            durable: number;
            /**
             * Exact
             * @description References whose stored signature matched verbatim.
             */
            exact: number;
            /**
             * Named
             * @description References re-found by their stored history-based name (DESIGN-INTENT-REFS) after the exact signature missed.
             * @default 0
             */
            named: number;
            /**
             * Worst Tier
             * @description The least certain tier any reference of this feature resolved at: 'exact' < 'named' < 'durable' < 'adjacent'.
             * @enum {string}
             */
            worst_tier: "exact" | "named" | "durable" | "adjacent";
        };
        /**
         * SweepFeature
         * @description ``{"type": "sweep", "version": 1, "params": {...}}`` envelope.
         */
        SweepFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["SweepParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sweep";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * SweepParamsV1
         * @description Sweep an earlier sketch's closed profile along an earlier sketch's path.
         *
         *     The first NON-PRISMATIC body-affecting feature (design §4.3): where extrude
         *     sweeps a profile along the plane normal and revolve about an axis, sweep
         *     follows an arbitrary PATH wire — the shaft / pipe / rib primitive named
         *     in the Part-modeling scorecard notes. It consumes the SAME ``profile``
         *     FeatureRef to an earlier sketch (a single closed wire, built by the shared
         *     ``build_profile_face``) and the SAME ``add``/``cut`` boolean against the body
         *     chain as extrude/revolve; the new ingredient is ``path``, a SECOND
         *     FeatureRef to an earlier sketch whose entities form one wire, open or closed.
         *
         *     Path representation (v1 DESIGN DECISION — docs/design/feature-tree.md
         *     §2.1/§2.2, docs/GEOMETRY-QA.md 2026-07-12): the path is a whole earlier
         *     SKETCH feature referenced by id (option A — the most general model, matching
         *     how production CAD names a sweep path, and reusing the tree's stable feature
         *     ids exactly as the ``profile`` slot does). This is NOT topological naming
         *     (#1): it references a whole feature's evaluated wire, never a picked
         *     sub-edge — the same mechanism extrude/revolve already use for their profile.
         *
         *     v1 limits (stated plainly — documented scope, not bugs):
         *
         *     * the path must resolve to a single connected wire; disjoint path loops are
         *       ``sweep_path_not_connected``, and a path with no curve entities is
         *       ``sweep_path_empty`` (construction geometry excluded, as from the profile);
         *     * a CLOSED path sweeps once around into one capless solid; every joint must
         *       be G1, else ``sweep_path_not_tangent`` names it (docs/RESEARCH.md §19);
         *     * an open sweep is **anchored at the profile** — build123d applies the path as a
         *       relative trajectory from the profile's own location, so the path's
         *       absolute position is not used. Author the path starting at the profile
         *       origin, with its first segment perpendicular to the profile plane, for a
         *       predictable result (as the golden's vertical path over an XY circle is);
         *     * NO scale-along-path, NO multi-section, NO guide rails, NO per-segment
         *       transition control — one profile swept along one path (all later,
         *       additive params — no ``param_version`` bump);
         *     * a self-intersecting path, or a corner tighter than the profile can turn
         *       without sweeping through itself, is a kernel ``sweep_failed`` rebuild
         *       error, never a silently bad body.
         *
         *     **Twist along the path** (``twist_angle_deg``, TWIST-TO-SWEEP; Fusion 360's
         *     and SolidWorks' "twist along path"): the profile turns uniformly about the
         *     PATH as it travels, so every point of it traces a true helix — a helical
         *     gear's tooth gap, a twisted column. v1 twists along a STRAIGHT path that is
         *     perpendicular to the profile's sketch plane and does not pass through it
         *     (it starts on the profile, or lies wholly to one side of it); that sweep is
         *     exact (docs/design/twisted-extrude.md). Any other path with a twist — an
         *     arc, a bend, a slanted line, a line through the profile — is the typed
         *     rebuild error ``twist_path_unsupported``, never an approximated body.
         *     Additive-optional and omitted from a dump while null, so every untwisted
         *     sweep serializes and rebuilds byte-for-byte as before (no ``param_version``
         *     bump).
         */
        SweepParamsV1: {
            /**
             * Cut Bodies
             * @description CUT only: the bodies the cut removes material from (Fusion 360's Objects To Cut, SolidWorks' Feature Scope). "all" cuts every body the tool meets, found on each rebuild (what a new cut stores); a list of bodies, each by its base feature, cuts exactly those, and one the tool misses is `cut_removed_nothing` pinned to it. Absent (every cut saved before Objects To Cut) cuts the ACTIVE body only, as it always did. Must be absent on an add.
             */
            cut_bodies?: "all" | components["schemas"]["FeatureRef"][] | null;
            /**
             * Merge
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behavior / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
             * @default true
             */
            merge: boolean;
            /**
             * Operation
             * @enum {string}
             */
            operation: "add" | "cut";
            /** @description Must resolve to an EARLIER sketch feature whose entities form one wire, open or closed and G1 — the sweep trajectory (§2.2) */
            path: components["schemas"]["FeatureRef"];
            /** @description Must resolve to an EARLIER sketch feature whose entities form the single CLOSED profile wire (design §2.2) */
            profile: components["schemas"]["FeatureRef"];
            /**
             * Twist Angle Deg
             * @description Twist along the path (degrees): the total turn of the profile about the path from one end of the sweep to the other, uniform along it, so every profile point traces a true helix. Positive is RIGHT-HANDED about the direction of travel (from the profile along the path, whichever way the path line was drawn); negative is left-handed. Limit +-3600 (ten turns). None (the default), 0, or any |twist| below 1e-9 deg is NO twist: normalized to absent, and the sweep is byte-identical to an untwisted one. Needs a straight path perpendicular to the profile's sketch plane that does not cross it, else the rebuild error `twist_path_unsupported`; a twist with too many turns for the profile to build in reasonable time is `twist_failed`.
             */
            twist_angle_deg?: number | null;
        };
        /**
         * SymmetricConstraint
         * @description Two points are mirror images about a line.
         *
         *     ``a`` and ``b`` name single points (like :class:`CoincidentConstraint`);
         *     ``line`` is the whole line entity they are symmetric about — cleanest with
         *     a construction centerline, but any line works. Removes two degrees of
         *     freedom (the pair collapses to one point's worth of freedom plus a
         *     reflection). ``line`` must be a line entity.
         */
        SymmetricConstraint: {
            a: components["schemas"]["EntityPointRef"];
            b: components["schemas"]["EntityPointRef"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "symmetric";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
        };
        /**
         * SymmetricLinesConstraint
         * @description Two LINES are mirror images of each other about a third line.
         *
         *     The selection an engineer makes first — two edges and a centerline — which
         *     :class:`SymmetricConstraint` refuses with "select two points and a line"
         *     (docs/AUDIT-PRODUCT.md T-5). SolidWorks and Onshape both accept it, and a
         *     symmetric profile is the commonest thing anyone draws about a centerline.
         *
         *     ``a`` and ``b`` are whole line entities by id; ``line`` is the axis, cleanest
         *     as a construction centerline but any line works. Removes four degrees of
         *     freedom: ``b`` is completely determined by ``a`` and the axis.
         *
         *     **Which end pairs with which is read off the geometry as DRAWN**, not from
         *     the order the ids happen to be in: ``a``'s endpoints are reflected in the
         *     axis and matched to ``b``'s by whichever of the two pairings is already the
         *     closer fit. A mirror reverses orientation, so an author tracing a profile
         *     around a loop draws the second edge running the OTHER way as often as not,
         *     and pairing by name would demand the line be flipped end-for-end — a jump
         *     across the solution manifold, not a refinement. The choice is a function of
         *     the submitted coordinates alone, so it is deterministic (RESEARCH §9), and
         *     it is made once and shared with the residual so both measure the same
         *     relation.
         *
         *     Kept as its own ``kind`` rather than widening :class:`SymmetricConstraint`'s
         *     ``a``/``b`` to a point-or-entity union: the union would put a
         *     ``string | object`` on the wire and leave three of its four combinations to
         *     be rejected at solve time, where two exhaustive kinds are checked by the
         *     type system on both sides. A UI's single "Symmetric" button chooses between
         *     them from the selection, which is one branch.
         */
        SymmetricLinesConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "symmetric_lines";
            /**
             * Line
             * @description Sketch-local entity id, e.g. 'e1'
             */
            line: string;
        };
        /**
         * SymmetricTolerance
         * @description ``40 ±0.1``: the same deviation either way.
         */
        SymmetricTolerance: {
            /**
             * Plus Minus
             * @description The ± value
             */
            plus_minus: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "symmetric";
            /**
             * Unit
             * @description The unit the numbers were typed in ('deg' on an angle)
             * @default mm
             * @enum {string}
             */
            unit: "mm" | "in" | "deg";
        };
        /**
         * TangentConstraint
         * @description Two curves touch with a common tangent at the contact point.
         *
         *     Relates a line and an arc/circle, or two arcs/circles, by whole-entity id.
         *     A line-and-line pair is not tangency-capable and is rejected at solve time.
         *     Order is immaterial (tangency is symmetric); the solver dispatches to the
         *     matching planegcs variant from the resolved entity kinds.
         *
         *     **Endpoint tangency** (``a_point`` and ``b_point`` both set): the named end
         *     of ``a`` and the named end of ``b`` are ONE point, and the two curves share
         *     a tangent direction there — the join a sketch fillet leaves at each trimmed
         *     leg, and FreeCAD's endpoint-to-endpoint tangency (planegcs
         *     ``angle_via_point``). It already includes the coincidence, so a separate
         *     ``coincident`` between the same two points is redundant. Both curves must
         *     have ends (a line or an arc), and not both lines. With neither set, it is
         *     the whole-curve tangency above, unchanged: the contact point is free.
         */
        TangentConstraint: {
            /**
             * A
             * @description Sketch-local entity id, e.g. 'e1'
             */
            a: string;
            /**
             * A Point
             * @description For an endpoint tangency: the end of `a` at the join. Set together with `b_point`, or not at all.
             */
            a_point?: ("start" | "end") | null;
            /**
             * B
             * @description Sketch-local entity id, e.g. 'e1'
             */
            b: string;
            /**
             * B Point
             * @description For an endpoint tangency: the end of `b` at the join.
             */
            b_point?: ("start" | "end") | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "tangent";
        };
        /**
         * TessellateRequest
         * @description Build a parametric shape and tessellate it to GLB.
         */
        TessellateRequest: {
            /**
             * Linear Deflection
             * @description Max distance (mm) between a curve and its tessellation; lower = finer mesh. Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).
             * @default 0.1
             */
            linear_deflection: number;
            /**
             * Params
             * @description Parameters of the selected shape kind
             */
            params: components["schemas"]["BoxParams"] | components["schemas"]["CylinderParams"];
            /**
             * Shape
             * @description Shape kind; must match the params model
             * @enum {string}
             */
            shape: "box" | "cylinder";
        };
        /**
         * TessellationMetadata
         * @description Everything about a tessellation except the mesh itself.
         *
         *     Returned as JSON by the ``.../tessellate/meta`` routes and carried,
         *     compact-serialized, in the ``X-Loft-Properties`` response header of the
         *     binary ``.../tessellate`` routes (geometry service and gateway proxy).
         */
        TessellationMetadata: {
            mesh: components["schemas"]["MeshStats"];
            properties: components["schemas"]["ShapeProperties"];
        };
        /**
         * TextTolerance
         * @description Any other general tolerance, in the user's own words.
         */
        TextTolerance: {
            /** Text */
            text: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "text";
        };
        /**
         * ThreadCalloutRow
         * @description One line of the thread schedule — a designation, its count, its tap drill.
         */
        ThreadCalloutRow: {
            /**
             * Designation
             * @description Drawing designation, ASCII ("M6x1") — the kernel's `format_designation`, never re-derived here
             */
            designation: string;
            /**
             * Quantity
             * @description How many holes in the part carry this designation
             */
            quantity: number;
            /**
             * Tap Drill Mm
             * @description ISO recommended tap drill (nominal - pitch, mm) — the diameter the kernel actually bored, and what the shop sets up
             */
            tap_drill_mm: number;
        };
        /**
         * TitleBlock
         * @description The title-block fields, every one optional and in the user's words.
         *
         *     ``title``, ``author``, ``date`` and ``notes`` came first; a sheet with only
         *     those prints the short title block it always printed. ``format`` "full", or any
         *     field below it, prints the full one. There a null ``material``, ``mass`` or
         *     ``revision`` is read from the part and the last revision row; text overrides it.
         */
        TitleBlock: {
            /** Approved By */
            approved_by?: string | null;
            /** Approved Date */
            approved_date?: string | null;
            /**
             * Author
             * @description Author / drafter
             */
            author?: string | null;
            /** Checked By */
            checked_by?: string | null;
            /** Checked Date */
            checked_date?: string | null;
            /** Company */
            company?: string | null;
            /**
             * Date
             * @description Free-text date
             */
            date?: string | null;
            /** Description */
            description?: string | null;
            /** Finish */
            finish?: string | null;
            /**
             * Format
             * @description 'full' prints the full title block
             */
            format?: "full" | null;
            /**
             * Mass
             * @description Null = the part's measured mass
             */
            mass?: string | null;
            /**
             * Material
             * @description Null = the part's own material
             */
            material?: string | null;
            /**
             * Notes
             * @description Free-text notes
             */
            notes?: string | null;
            /** Part Number */
            part_number?: string | null;
            /**
             * Revision
             * @description Null = the last revision row's
             */
            revision?: string | null;
            /**
             * Title
             * @description Drawing title
             */
            title?: string | null;
        };
        /**
         * TopologyCounts
         * @description B-rep entity counts — asserted exactly by the golden-model suite.
         */
        TopologyCounts: {
            /**
             * Edges
             * @description Edges a user can see: a cylinder's seam, where a closed face meets itself, is not one, as in SolidWorks and Fusion 360
             */
            edges: number;
            /** Faces */
            faces: number;
            /** Shells */
            shells: number;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
        };
        /**
         * Vec3
         * @description A 3D point/vector in model space (mm).
         */
        Vec3: {
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Z */
            z: number;
        };
        /**
         * VerticalConstraint
         * @description A line is parallel to the sketch Y axis.
         */
        VerticalConstraint: {
            /**
             * Entity
             * @description Sketch-local entity id, e.g. 'e1'
             */
            entity: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "vertical";
        };
        /**
         * ViewAutoDimension
         * @description A dimension the composer draws on its own (Chief's automatic dimensions).
         *
         *     ``start`` and ``end`` are view-plane points (mm at the view scale, the
         *     frame of the view's edges). The value is ``value_mm`` (model-true) along
         *     ``axis``; the dimension line sits ``side`` of the view's drawn extent, on
         *     string ``tier`` (0 nearest the geometry). The segments of one string share
         *     a side and a tier and chain end to end.
         */
        ViewAutoDimension: {
            /**
             * Axis
             * @description The view axis measured along
             * @enum {string}
             */
            axis: "x" | "y";
            /** @description Second witness point (view mm) */
            end: components["schemas"]["AutoDimensionPoint"];
            /**
             * Side
             * @description Which side of the view it is placed
             * @enum {string}
             */
            side: "below" | "above" | "left" | "right";
            /** @description First witness point (view mm) */
            start: components["schemas"]["AutoDimensionPoint"];
            /**
             * Tier
             * @description String row, 0 nearest the view
             */
            tier: number;
            /**
             * Value Mm
             * @description The model-true length (mm)
             */
            value_mm: number;
        };
        /**
         * ViewScale
         * @description A view's drawing scale as an exact rational ``numerator:denominator``.
         *
         *     Stored as two integers (design §2.2 ``scale_num``/``scale_den``) so the scale
         *     is EXACT — 1:2 is ``1/2``, never a lossy float. A model-mm length maps to
         *     ``length * numerator / denominator`` sheet-mm. Both are >= 1.
         */
        ViewScale: {
            /**
             * Denominator
             * @description Scale denominator (N for 1:N)
             */
            denominator: number;
            /**
             * Numerator
             * @description Scale numerator (1 for 1:N)
             */
            numerator: number;
        };
        /**
         * WarmCancelRequest
         * @description Retire a warm ticket. Idempotent, and never an error.
         */
        WarmCancelRequest: {
            /**
             * Ticket
             * @description The ticket submitted to `POST /warm`. Unknown or already finished → `accepted: false`, which is a normal outcome, not a fault.
             */
            ticket: string;
        };
        /**
         * WarmTreeRequest
         * @description Ask the geometry worker to speculatively cache a feature-tree prefix.
         *
         *     **This request cannot produce an artifact** (docs/PERF.md PERF-1b): the only
         *     thing it can do is make a LATER, ordinary evaluate cheaper by leaving an
         *     evaluator checkpoint in the per-worker rebuild cache, addressed by the same
         *     content hash that evaluate probes. There is deliberately no "prefetched
         *     result" to fetch — see :class:`WarmTreeResult`.
         *
         *     It is issued on a genuine declaration of intent, and only those two:
         *
         *     * an **open feature editor** — editing feature ``k`` declares ``0..k-1``
         *       settled for as long as the dialog is open, so ``tree`` is the current tree
         *       and ``prefix_length`` is ``k``;
         *     * a **travel stop** on the timeline — that is a shorter tree in its own
         *       right, so ``tree`` IS the shorter tree and ``prefix_length`` is omitted.
         */
        WarmTreeRequest: {
            /**
             * Lineages
             * @description Which rebuilds to warm. Both names address the SAME rebuild-cache entry (every evaluation records per-face provenance), so the worker warms it once, under one budget, whether one name or both is listed; an empty list warms nothing. An open editor sends both: the commit (`evaluate`) and the face pick that follows it (`provenance`) resume from that one entry.
             */
            lineages?: ("evaluate" | "provenance")[];
            /**
             * Prefix Length
             * @description How many leading features of `tree` to evaluate; null = all of them. Clamped to the tree's length. An open editor for feature k sends k here (an edit at k cannot change the hash of anything before it); a travel stop sends null and a shorter tree.
             */
            prefix_length?: number | null;
            /**
             * Ticket
             * @description Opaque identity of the INTENT, chosen by the caller and namespaced by the gateway per user. Submitting a ticket that is already running is a no-op (a re-render must not restart its own warm), a new ticket supersedes the running one, and `POST /warm/cancel` with this ticket retires it — which is what closing the editor or ending the drag does.
             */
            ticket: string;
            /** @description The tree whose prefix to warm — the very request a later evaluate will send, so the warm lands on the key that request probes. */
            tree: components["schemas"]["EvaluateTreeRequest"];
        };
        /**
         * WarmTreeResult
         * @description The reply to a warm — deliberately EMPTY of geometry.
         *
         *     There is no mesh id, no mass property, no feature status and no body here,
         *     and that is a structural guarantee rather than an omission: a speculative
         *     rebuild that could be published would eventually be published for a tree it
         *     does not exactly correspond to, which is the silent-wrong-geometry class this
         *     repo has closed five times. A warm can only ever be *used* by a request whose
         *     feature prefix hashes identically, through the ordinary cache key.
         *
         *     So the two fields say what happened to the SCHEDULING, and nothing else.
         */
        WarmTreeResult: {
            /**
             * Accepted
             * @description Whether this call changed the worker's speculation: true = queued (or, for /warm/cancel, a running ticket was retired); false = nothing to do — the same ticket was already in flight, the tree had no prefix worth warming, or the canceled ticket had already finished. Never an error either way: prefetch is best-effort by construction.
             */
            accepted: boolean;
            /**
             * Ticket
             * @description Echo of the submitted ticket.
             */
            ticket: string;
        };
        /**
         * YardOrder
         * @description The cut list as a yard order: its lines in the cut list's order.
         */
        YardOrder: {
            /**
             * Currency
             * @description ISO 4217 code
             */
            currency: string;
            /** Lines */
            lines?: components["schemas"]["YardOrderLine"][];
            /**
             * Name
             * @description The document the order is for
             */
            name: string;
            /**
             * Total
             * @description The priced lines' total ('$2,868.87'), or empty
             */
            total: string;
            /**
             * Total Cents
             * @description The total in cents, or null
             */
            total_cents: number | null;
            /**
             * Total Label
             * @description 'Total', or how many lines it leaves out
             */
            total_label: string;
        };
        /**
         * YardOrderLine
         * @description One cut-list line as a yard orders it: what, how many, how long, the price.
         */
        YardOrderLine: {
            /**
             * Item
             * @description The member ('Stud'), or the profile
             */
            item: string;
            /**
             * Length
             * @description Stock length or sheet ('12 ft', '4x8')
             */
            length: string;
            /**
             * Material
             * @description Material name, or empty
             */
            material: string;
            /**
             * Price
             * @description Extended price ('$1,234.56'), or empty
             */
            price: string;
            /**
             * Price Cents
             * @description Extended price in cents, or null
             */
            price_cents: number | null;
            /**
             * Qty
             * @description What is bought: stock pieces, sheets, units
             */
            qty: string;
            /**
             * Size
             * @description Profile or product ('2x6', '7/16 OSB')
             */
            size: string;
            /**
             * System
             * @description The cut-list system heading ('Walls')
             */
            system: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    appearance_api_v1_appearance_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResolveAppearancesRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ResolvedAppearances"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    evaluate_assembly_route_api_v1_assembly_evaluate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateAssemblyResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_assembly_route_api_v1_assembly_export_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportAssemblyRequest"];
            };
        };
        responses: {
            /** @description The exported assembly file, in the same four formats as a part, differing in how much assembly structure they keep: STEP AP214 part 21 (`model/step`, exact B-rep) with INSTANCED product structure — each instance a named occurrence of its part at its solved world placement; 3MF (`model/3mf`) with one NAMED OBJECT per instance; STL (`model/stl`) and binary glTF (`model/gltf-binary`, meters and Y-up) as one faceted compound with placements baked in. `Content-Disposition` carries the suggested download filename; `X-Loft-Omitted-Occurrences` names the occurrences left out because their part produced no body. Byte-deterministic: identical requests produce identical files. */
            200: {
                headers: {
                    /** @description attachment; filename="<shape>.<format>" */
                    "Content-Disposition"?: string;
                    /** @description Present only when the file shows a part without some of its features, because they failed or wait for one that did: `OmittedOccurrences` naming those parts, as ASCII-only compact JSON of at most 4096 bytes. */
                    "X-Loft-Incomplete"?: string;
                    /** @description Present only when the file leaves occurrences out because their part produced no body: `OmittedOccurrences` as ASCII-only compact JSON (non-ASCII as \uXXXX escapes), at most 4096 bytes. */
                    "X-Loft-Omitted-Occurrences"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "model/3mf": string;
                    "model/gltf-binary": string;
                    "model/step": string;
                    "model/stl": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    import_assembly_route_api_v1_assembly_import_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StepAssemblyImportRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StepAssemblyImportResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    assembly_interference_route_api_v1_assembly_interference_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InterferenceResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    assembly_pattern_counts_route_api_v1_assembly_pattern_counts_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PatternCountsResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    blend_preview_api_v1_blend_preview_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BlendPreviewRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BlendPreviewResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    bodies_extents_api_v1_bodies_extents_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateTreeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BodyExtentsResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    evaluate_assembly_drawing_route_api_v1_drawing_assembly_evaluate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyDrawingViewsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateAssemblyDrawingViewsResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    compose_drawing_route_api_v1_drawing_compose_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ComposeDrawingRequest"];
            };
        };
        responses: {
            /** @description The composed drawing artifact bytes (`image/svg+xml`, `application/pdf`, or `image/vnd.dxf` per `format`). `Content-Disposition` carries the suggested download filename. Byte-deterministic: identical requests produce identical bytes. `X-Loft-Artifact-Cache` reports `hit` (served from the content-addressed store) or `miss` (composed fresh). */
            200: {
                headers: {
                    /** @description Present only when the file shows a part without some of its features, because they failed or wait for one that did: `OmittedOccurrences` naming those parts, as ASCII-only compact JSON of at most 4096 bytes. */
                    "X-Loft-Incomplete"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/pdf": string;
                    "image/svg+xml": string;
                    "image/vnd.dxf": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fit_sheet_route_api_v1_drawing_compose_fit_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ComposeDrawingRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SheetFitResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    compose_sheet_route_api_v1_drawing_compose_sheet_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ComposeDrawingRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ComposedSheet"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    evaluate_drawing_route_api_v1_drawing_evaluate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateDrawingViewsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateDrawingViewsResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    flat_pattern_dxf_route_api_v1_drawing_flat_pattern_dxf_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FlatPatternDxfRequest"];
            };
        };
        responses: {
            /** @description The profile-only flat pattern as DXF (`image/vnd.dxf`): the cut outline and fold lines at 1:1 in millimeters, on the `VISIBLE` and `BEND` layers, with no sheet border, title block, bend table or dimensions. `Content-Disposition` carries the suggested download filename. Byte-deterministic: identical requests produce identical bytes. */
            200: {
                headers: {
                    /** @description Present only when the file shows a part without some of its features, because they failed or wait for one that did: `OmittedOccurrences` naming those parts, as ASCII-only compact JSON of at most 4096 bytes. */
                    "X-Loft-Incomplete"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "image/vnd.dxf": string;
                };
            };
            /** @description The part has no flat pattern to cut — a `flat_pattern_not_sheet_metal` / `flat_pattern_failed` / `flat_pattern_empty` envelope. NEVER an empty DXF: a shop cannot tell an empty file from a broken export. */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    edge_preview_api_v1_edge_preview_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EdgePreviewRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EdgePreviewResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    evaluate_api_v1_evaluate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateTreeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateTreeResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_api_v1_export_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportRequest"];
            };
        };
        responses: {
            /** @description The exported CAD file: STEP AP214 part 21 (`model/step`, exact B-rep, mm), binary STL (`model/stl`, faceted mesh, mm), 3MF (`model/3mf`, faceted mesh in an OPC package that DECLARES millimeters and carries one object per body) or binary glTF (`model/gltf-binary`, faceted mesh in **meters and Y-up** per the glTF spec — the same payload the viewport is served). `Content-Disposition` carries the suggested download filename. Byte-deterministic: identical requests produce identical files. */
            200: {
                headers: {
                    /** @description attachment; filename="<shape>.<format>" */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "model/3mf": string;
                    "model/gltf-binary": string;
                    "model/step": string;
                    "model/stl": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_tree_api_v1_export_tree_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportTreeRequest"];
            };
        };
        responses: {
            /** @description The exported CAD file: STEP AP214 part 21 (`model/step`, exact B-rep, mm), binary STL (`model/stl`, faceted mesh, mm), 3MF (`model/3mf`, faceted mesh in an OPC package that DECLARES millimeters and carries one object per body) or binary glTF (`model/gltf-binary`, faceted mesh in **meters and Y-up** per the glTF spec — the same payload the viewport is served). `Content-Disposition` carries the suggested download filename. Byte-deterministic: identical requests produce identical files. */
            200: {
                headers: {
                    /** @description attachment; filename="<shape>.<format>" */
                    "Content-Disposition"?: string;
                    /** @description Present only when the file shows a part without some of its features, because they failed or wait for one that did: `OmittedOccurrences` naming those parts, as ASCII-only compact JSON of at most 4096 bytes. */
                    "X-Loft-Incomplete"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "model/3mf": string;
                    "model/gltf-binary": string;
                    "model/step": string;
                    "model/stl": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    measure_api_v1_measure_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MeasureRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeasureResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fetch_mesh_api_v1_meshes__mesh_glb_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                mesh_glb_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Binary glTF (GLB) mesh addressed by an `EvaluateTreeResult.mesh_glb_id` content hash (`sha256:<hex>`). 404 = evicted or unknown: re-evaluate the tree (results are pure functions of the request; feature-tree design §4.4/§7.8). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "model/gltf-binary": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    overlay_api_v1_overlay_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OverlayRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OverlayResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    ref_names_api_v1_ref_names_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateTreeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RefNamesReport"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    rib_preview_api_v1_rib_preview_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RibPreviewRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RibPreviewResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_chamfer_api_v1_sketch_chamfer_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchChamferRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchCornerResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_check_api_v1_sketch_check_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchDefinition"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchCheckResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_extend_api_v1_sketch_extend_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchEditRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchEditResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_fillet_api_v1_sketch_fillet_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchFilletRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchCornerResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_mirror_api_v1_sketch_mirror_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchMirrorRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchMirrorResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_offset_api_v1_sketch_offset_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchOffsetRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchOffsetResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_offset_chain_api_v1_sketch_offset_chain_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchChainOffsetRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchChainOffsetResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    sketch_trim_api_v1_sketch_trim_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SketchEditRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SketchEditResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    step_shape_api_v1_step_shape_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StepShapeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StepShape"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    tessellate_api_v1_tessellate_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TessellateRequest"];
            };
        };
        responses: {
            /** @description Binary glTF (GLB) mesh of the requested shape. The `X-Loft-Properties` header carries `TessellationMetadata` as compact JSON (see `POST /api/v1/tessellate/meta` for the same payload as a typed JSON body). */
            200: {
                headers: {
                    /** @description TessellationMetadata as compact JSON */
                    "X-Loft-Properties"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "model/gltf-binary": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    tessellate_meta_api_v1_tessellate_meta_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TessellateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TessellationMetadata"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    assembly_thumbnail_api_v1_thumbnail_assembly_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest"];
            };
        };
        responses: {
            /** @description A 256x256 PNG thumbnail on a transparent background. A document that fails to build is a 422 `thumbnail_failed` envelope and one with nothing to draw a 422 `thumbnail_empty`: never a picture of an older build. Deterministic, and cached by the content address of the request (`X-Loft-Artifact-Cache`). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    drawing_thumbnail_api_v1_thumbnail_drawing_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ComposeDrawingRequest"];
            };
        };
        responses: {
            /** @description A 256x256 PNG thumbnail on a transparent background. A document that fails to build is a 422 `thumbnail_failed` envelope and one with nothing to draw a 422 `thumbnail_empty`: never a picture of an older build. Deterministic, and cached by the content address of the request (`X-Loft-Artifact-Cache`). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    part_thumbnail_api_v1_thumbnail_part_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateTreeRequest"];
            };
        };
        responses: {
            /** @description A 256x256 PNG thumbnail on a transparent background. A document that fails to build is a 422 `thumbnail_failed` envelope and one with nothing to draw a 422 `thumbnail_empty`: never a picture of an older build. Deterministic, and cached by the content address of the request (`X-Loft-Artifact-Cache`). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    warm_api_v1_warm_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WarmTreeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WarmTreeResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    warm_cancel_api_v1_warm_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WarmCancelRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WarmTreeResult"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
}
