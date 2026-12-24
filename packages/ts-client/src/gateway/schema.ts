// GENERATED — do not edit; run `just gen`.
// Types for the gateway service (source contract: packages/contracts/gateway.openapi.json).
export interface paths {
    "/api/v1/assemblies": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Assemblies
         * @description The caller's assemblies, oldest first.
         */
        get: operations["list_assemblies_api_v1_assemblies_get"];
        put?: never;
        /**
         * Create Assembly
         * @description Create an assembly owned by the caller (201; 409 envelope on duplicate name).
         */
        post: operations["create_assembly_api_v1_assemblies_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Assembly Step
         * @description Upload an untrusted assembly STEP → a real Loft assembly (or single part).
         *
         *     THE first truly-untrusted entry into the XCAF reader, so it is defended in
         *     depth: auth-gated (``CurrentUser``), rate-limited (``COMPUTE_RATE_LIMIT``),
         *     and size-capped WHILE the raw body streams (oversize → 422 ``import_too_large``
         *     before the body is fully read or anything goes upstream — the strongest DoS
         *     guard, §6). The bytes then take an identity-free hop to the geometry service's
         *     ``/assembly/import`` (the killable-subprocess parse bound lives there, slice
         *     2a — no principal travels upstream, RESEARCH §3), whose structured read drives
         *     the documents service to create the assembly (deduped parts + named instances
         *     at placements) or fall back to a single-body part.
         *
         *     A second DoS guard beyond bytes: the geometry read's product count is capped
         *     at :data:`MAX_IMPORT_ASSEMBLY_PRODUCTS` BEFORE documents is touched, so a
         *     small STEP that encodes a pathological occurrence count cannot fan out into
         *     unbounded documents-side part/instance creation (no partial assembly is ever
         *     created). Geometry / documents error envelopes (``import_parse_failed`` /
         *     ``import_no_solid`` / ``import_parse_timeout`` / ``assembly_name_taken`` …)
         *     are re-surfaced verbatim.
         */
        post: operations["import_assembly_step_api_v1_assemblies_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly
         * @description One owned assembly with its full instance + mate graph (uniform 404).
         */
        get: operations["get_assembly_api_v1_assemblies__assembly_id__get"];
        put?: never;
        post?: never;
        /**
         * Delete Assembly
         * @description Delete an owned assembly (204; 409 when instanced as a sub-assembly).
         *
         *     The refusal NAMES the referencing documents in ``details.dependents``
         *     (:data:`~gateway.parts.DEPENDENCY_CONFLICT_RESPONSE`).
         */
        delete: operations["delete_assembly_api_v1_assemblies__assembly_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Assembly
         * @description Rename an assembly (bumps ``doc_version``; 422 stale / 409 name clash).
         */
        patch: operations["update_assembly_api_v1_assemblies__assembly_id__patch"];
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/bom": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly Bom
         * @description The assembly's bill of materials: top level, indented and parts only.
         *
         *     Documents aggregates the read model (one line per referenced document,
         *     quantity = shared-reference count, current name + kind, deleted-ref lines
         *     flagged ``missing``); the gateway proxies faithfully under the same
         *     auth/ownership posture as :func:`get_assembly`.
         */
        get: operations["get_assembly_bom_api_v1_assemblies__assembly_id__bom_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/cut-list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly Cut List
         * @description The assembly's cut list: every part at every level (component
         *     patterns counted), each part's members times its quantity, grouped
         *     across the assembly as one list (Chief Architect's materials list),
         *     priced from your price book; the total is the sum of the priced lines.
         */
        get: operations["get_assembly_cut_list_api_v1_assemblies__assembly_id__cut_list_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/cut-list/csv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly Cut List Csv
         * @description The assembly's cut list as a CSV download, in its display unit.
         */
        get: operations["get_assembly_cut_list_csv_api_v1_assemblies__assembly_id__cut_list_csv_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Duplicate Assembly
         * @description Copy an assembly's instances and mates — NOT the parts they name (201).
         *
         *     Both assemblies reference the same parts afterwards, because an instance IS
         *     a reference: edit one of those parts and the change shows up in both. See
         *     :mod:`documents.duplicate` for the full statement of what a copy carries.
         *     The copy's name is the server's to assign and the created assembly is
         *     returned.
         */
        post: operations["duplicate_assembly_api_v1_assemblies__assembly_id__duplicate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/evaluation-request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly Evaluation Request
         * @description The assembly's evaluation-ready graph, exactly as geometry solves it.
         *
         *     Documents resolves each part instance to its feature prefix and each
         *     sub-assembly instance to that assembly's own request, nested to any depth
         *     (ASM-A3). The web embeds this for a sub-assembly it inserts, so the parent's
         *     evaluate, export and interference requests carry the whole tree without the
         *     browser walking it. Owner-scoped with the uniform 404; a tree too large or
         *     too deep to evaluate is documents' typed 422.
         */
        get: operations["get_assembly_evaluation_request_api_v1_assemblies__assembly_id__evaluation_request_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/extents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Assembly Extents
         * @description How big this assembly is once its mates are SOLVED (assemblies §4).
         *
         *     The two-hop aggregation ``POST /parts/{id}/evaluate`` already gives a part
         *     caller, narrowed to the one quantity a caller who holds only an id can
         *     otherwise not obtain: documents resolves the instance + mate graph
         *     (``/assemblies/{id}/evaluation-request`` — principal-scoped, so ownership
         *     and the uniform 404 come for free), geometry solves it, and the solved
         *     compound's AABB comes back with the status it was solved under. Rolling
         *     this by hand meant reproducing the whole graph-plus-part-trees read the
         *     assembly editor does, which is why a drawing sheet drafting an assembly
         *     could not fit its scale and overflowed its title block.
         *
         *     **SOLVED, not seeded.** The bbox is the union over each instance's part
         *     bbox at its MATE-SOLVED world pose; the authored seed placements are what
         *     produce the wrong (usually far too large) answer, so this route deliberately
         *     pays for the solve rather than folding the graph's seeds client-side.
         *
         *     A GET because it is a read: nothing is persisted, the same assembly yields
         *     the same extents (RESEARCH §9 determinism), and the caller sends no body.
         *     Rate-limited on the compute bucket all the same — a solve IS geometry CPU,
         *     whatever the verb.
         *
         *     Cost note: geometry has no mesh-free solve route, so this pays for the
         *     per-unique-part tessellation as well. That is not free, but it is not waste
         *     either — the default ``linear_deflection`` is used deliberately, so the
         *     meshes warmed here are the SAME content-addressed meshes the viewport's own
         *     ``/geometry/assembly/evaluate`` asks for. A ``tessellate: false`` request
         *     flag is the follow-up if a profile ever shows this on a hot path.
         */
        get: operations["get_assembly_extents_api_v1_assemblies__assembly_id__extents_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/fasteners": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Insert Fasteners
         * @description Put one fastener in each picked hole, seated and jointed (201).
         */
        post: operations["insert_fasteners_api_v1_assemblies__assembly_id__fasteners_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/instances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Instance
         * @description Add an instance referencing a part / sub-assembly (201).
         *
         *     Documents enforces cross-document integrity (existence + acyclicity) and
         *     the optimistic-concurrency guard; its 422 envelopes (``ref_document_not_found``,
         *     ``assembly_cycle``, ``stale_assembly_version``) are re-surfaced verbatim.
         */
        post: operations["create_instance_api_v1_assemblies__assembly_id__instances_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/instances/{instance_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Instance
         * @description Remove an instance (cascades mates naming it); returns the updated graph.
         */
        delete: operations["delete_instance_api_v1_assemblies__assembly_id__instances__instance_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Instance
         * @description Re-place / rename / (un)ground / reorder an instance (bumps ``doc_version``).
         */
        patch: operations["update_instance_api_v1_assemblies__assembly_id__instances__instance_id__patch"];
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/instances/{instance_id}/copy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Copy Instance
         * @description Copy one instance within its assembly and return the copy (201).
         *
         *     Fusion's Copy and Paste: same referenced document, next free ``<n>`` name,
         *     the source's pose offset by ``offset`` (+20 mm X by default), not
         *     grounded, no mates or joints copied. Bumps ``doc_version`` and records one
         *     undo step; documents' 404 / 422 envelopes are re-surfaced verbatim.
         */
        post: operations["copy_instance_api_v1_assemblies__assembly_id__instances__instance_id__copy_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/mates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Mate
         * @description Add a mate (201). Documents checks every named instance belongs to the
         *     assembly (``mate_instance_unknown`` / ``mate_self_reference`` 422 otherwise).
         */
        post: operations["create_mate_api_v1_assemblies__assembly_id__mates_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/mates/{mate_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Mate
         * @description Remove a mate; returns the updated graph (bumps ``doc_version``).
         */
        delete: operations["delete_mate_api_v1_assemblies__assembly_id__mates__mate_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Mate
         * @description Edit a joint's value / limits / offsets / B orientation (bumps
         *     ``doc_version``, one undo step). Documents refuses a value outside the
         *     limits with 422 ``joint_value_out_of_limits``, resurfaced verbatim.
         *
         *     Forwarded with ``exclude_unset``: an explicit ``limits: null`` removes the
         *     limits while an absent ``limits`` keeps them, and a full dump would turn
         *     every absent field into an explicit null.
         */
        patch: operations["update_mate_api_v1_assemblies__assembly_id__mates__mate_id__patch"];
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/mirrors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Mirror
         * @description Add a component mirror (201).
         */
        post: operations["create_mirror_api_v1_assemblies__assembly_id__mirrors_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/mirrors/{mirror_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Mirror
         * @description Delete a mirror and its twins; returns the updated graph.
         */
        delete: operations["delete_mirror_api_v1_assemblies__assembly_id__mirrors__mirror_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Mirror
         * @description Replace a mirror's definition (same id, same place).
         */
        patch: operations["update_mirror_api_v1_assemblies__assembly_id__mirrors__mirror_id__patch"];
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Assembly
         * @description File an assembly into a folder, or un-file it — see :func:`move_part`.
         */
        post: operations["move_assembly_api_v1_assemblies__assembly_id__move_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/patterns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Pattern
         * @description Add a component pattern (201). A hole-driven pattern is counted by
         *     geometry first; documents' refusals re-surface verbatim.
         */
        post: operations["create_pattern_api_v1_assemblies__assembly_id__patterns_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/patterns/{pattern_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Pattern
         * @description Delete a pattern and its copies; returns the updated graph.
         */
        delete: operations["delete_pattern_api_v1_assemblies__assembly_id__patterns__pattern_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Pattern
         * @description Replace a pattern's definition (same id, same place).
         */
        patch: operations["update_pattern_api_v1_assemblies__assembly_id__patterns__pattern_id__patch"];
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/redo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redo Assembly
         * @description Redo one assembly-graph history step (clean no-op at the ring's top).
         */
        post: operations["redo_assembly_api_v1_assemblies__assembly_id__redo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Assembly Thumbnail
         * @description The thumbnail of one of the caller's assemblies, at its solved placements.
         */
        get: operations["assembly_thumbnail_api_v1_assemblies__assembly_id__thumbnail_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assemblies/{assembly_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo Assembly
         * @description Undo one assembly-graph history step (docs/design/undo-redo.md UR3).
         *
         *     The restored graph comes back with its new ``doc_version`` (and
         *     ``can_undo``/``can_redo``); at the ring's floor this is documents' clean
         *     no-op (current graph, version unchanged). Stale ``expected_version`` →
         *     422, resurfaced verbatim.
         */
        post: operations["undo_assembly_api_v1_assemblies__assembly_id__undo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Login
         * @description Exchange email + password for an access token (uniform 401 on failure).
         *
         *     Also sets the refresh cookie that ``/auth/refresh`` renews the session
         *     with; a client that ignores cookies (loft-script) simply signs in again
         *     when its access token expires.
         */
        post: operations["login_api_v1_auth_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Logout
         * @description End the session: revoke it server-side and clear the refresh cookie.
         *
         *     The session is found from the bearer token (signature verified, expiry
         *     not required: an expired token still names its own session), from the
         *     refresh cookie, or both. Revocation ends the refresh chain AND every
         *     access token minted from it (see :func:`get_current_user`). When the
         *     bearer and the cookie belong to DIFFERENT users, only the bearer's session
         *     ends and the cookie is left alone — it is someone else's sign-in. Always
         *     204 — idempotent, and it says nothing about whether the credentials were
         *     any good.
         */
        post: operations["logout_api_v1_auth_logout_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Me
         * @description The authenticated account (protected: bearer token required).
         */
        get: operations["me_api_v1_auth_me_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Refresh
         * @description Rotate the refresh cookie and mint a fresh access token.
         *
         *     The presented refresh token is spent (single use) and a successor is set
         *     in its place. Every failure is the same generic 401 ``invalid_token`` and
         *     clears the cookie: a missing or unknown token, an expired one, a session
         *     that was revoked or has reached its absolute bound — and REUSE, a token
         *     that was already spent, which additionally revokes the whole session
         *     because two parties holding one token means it was copied.
         */
        post: operations["refresh_api_v1_auth_refresh_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Register
         * @description Create an account and sign it in (201, envelope 409 on duplicate).
         */
        post: operations["register_api_v1_auth_register_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Drawings
         * @description The caller's drawings, oldest first.
         */
        get: operations["list_drawings_api_v1_drawings_get"];
        put?: never;
        /**
         * Create Drawing
         * @description Create a drawing owned by the caller (201; 409 envelope on duplicate name).
         */
        post: operations["create_drawing_api_v1_drawings_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Drawing
         * @description One owned drawing with its full sheet/view/dimension/annotation tree.
         */
        get: operations["get_drawing_api_v1_drawings__drawing_id__get"];
        put?: never;
        post?: never;
        /**
         * Delete Drawing
         * @description Delete an owned drawing (204; uniform 404 for unknown/foreign ids).
         *
         *     A drawing is a pure LEAF (nothing references it), so its entire
         *     sheet/view/dimension/annotation layout CASCADEs — no dependents pre-check.
         */
        delete: operations["delete_drawing_api_v1_drawings__drawing_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Drawing
         * @description Rename a drawing (bumps ``doc_version``; 422 stale / 409 name clash).
         */
        patch: operations["update_drawing_api_v1_drawings__drawing_id__patch"];
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/annotations/{annotation_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Annotation
         * @description Delete an annotation; returns the updated tree (bumps ``doc_version``).
         */
        delete: operations["delete_annotation_api_v1_drawings__drawing_id__annotations__annotation_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/bom": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Drawing Bom
         * @description The sheet's bill of materials — items numbered from the assembly it drafts.
         *
         *     A single documents hop (no geometry): the BOM is a pure documents-side READ
         *     MODEL over the source assembly's instance graph, so nothing is evaluated and
         *     nothing is persisted on the drawing. Item numbers are DERIVED on every read
         *     from the assembly's stable instance order (design §7 BOM) — a stored number
         *     could silently disagree with the assembly it names, so none is stored.
         *     documents' typed refusals re-surface verbatim: ``sheet_not_found`` (404),
         *     ``sheet_has_no_views`` / ``drawing_bom_source_not_assembly`` /
         *     ``drawing_bom_source_missing`` (422).
         */
        get: operations["get_drawing_bom_api_v1_drawings__drawing_id__bom_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/dimensions/{dimension_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Dimension
         * @description Delete a dimension; returns the updated tree (bumps ``doc_version``).
         */
        delete: operations["delete_dimension_api_v1_drawings__drawing_id__dimensions__dimension_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Dimension
         * @description Replace a dimension's definition (its tolerance, places, text, placement).
         *
         *     The whole of it, so sending back the replaced one undoes the edit; its type
         *     cannot change (``dimension_type_change`` 422 from documents).
         */
        patch: operations["update_dimension_api_v1_drawings__drawing_id__dimensions__dimension_id__patch"];
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Duplicate Drawing
         * @description Copy a drawing's sheets, views, dimensions and annotations (201).
         *
         *     The copied views keep pointing at the same part/assembly — a view is a
         *     reference, like an assembly instance — so this duplicates the LAYOUT, never
         *     the modelled document (:mod:`documents.duplicate`). The copy's name is the
         *     server's to assign and the created drawing is returned.
         */
        post: operations["duplicate_drawing_api_v1_drawings__drawing_id__duplicate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Drawing
         * @description Compose the drawing into a downloadable SVG/PDF/DXF artifact (design §4.2).
         *
         *     Auth-gated and rate-limited (an OCCT-CPU compose route, same posture as the
         *     parts export and the drawing-evaluate proxy — engineering audit F7). The
         *     two-hop aggregation: documents serves the drawing tree AND the referenced
         *     part's evaluation-ready feature prefix (principal attached, uniform 404 for an
         *     unknown/foreign drawing re-surfaced verbatim), the gateway assembles the
         *     :class:`ComposeDrawingRequest` from that persisted state, and the stateless
         *     geometry service (identity-free upstream) evaluates + places + serializes it.
         *     The artifact bytes stream back with geometry's ``Content-Type``; its
         *     per-format envelopes (e.g. ``not_implemented`` for ``dxf``) re-surface
         *     verbatim. The download filename is set HERE (``Content-Disposition``), not
         *     relayed: only the gateway knows which sheet was composed, so a multi-sheet
         *     drawing downloads as ``<drawing>-<sheet>.<ext>`` instead of every sheet
         *     sharing the drawing's name; a single-sheet drawing keeps ``<drawing>.<ext>``.
         */
        post: operations["export_drawing_api_v1_drawings__drawing_id__export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/materials/csv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Drawing Materials Csv
         * @description The materials list of a drawing's sheet as a CSV download: the drawn part's
         *     cut list as a yard order, priced from your price book, line for line the
         *     sheet and the cut-list panel.
         */
        get: operations["get_drawing_materials_csv_api_v1_drawings__drawing_id__materials_csv_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Drawing
         * @description File a drawing into a folder, or un-file it — see :func:`move_part`.
         */
        post: operations["move_drawing_api_v1_drawings__drawing_id__move_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/redo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redo Drawing
         * @description Redo one drawing step; a clean no-op at the newest.
         */
        post: operations["redo_drawing_api_v1_drawings__drawing_id__redo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compose Drawing Sheet
         * @description Compose the drawing into the placed ``ComposedSheet`` MODEL (design §4.2, DE-1b).
         *
         *     The JSON-model twin of ``/{drawing_id}/export``: the SAME auth-gated,
         *     rate-limited two-hop aggregation (drawing tree + referenced part's
         *     evaluation-ready feature prefix from documents, principal attached; the compose
         *     hop is identity-free), but it calls geometry's ``/drawing/compose/sheet`` and
         *     returns the typed :class:`ComposedSheet` (placed views/edges/dimensions/title
         *     block in sheet-mm) instead of serialized bytes. This is the single placement
         *     source the DE-1c frontend cutover renders from — deleting the browser's
         *     duplicate placement engine. Deterministic (RESEARCH §9); the gateway just relays.
         */
        post: operations["compose_drawing_sheet_api_v1_drawings__drawing_id__sheet_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheet/fit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Fit Drawing Sheet
         * @description The sheet size, and the standard scale, at which the sheet's views fit.
         *
         *     Changes nothing: the user takes one of the two with a sheet update, or neither.
         */
        post: operations["fit_drawing_sheet_api_v1_drawings__drawing_id__sheet_fit_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Sheet
         * @description Add a sheet to a drawing (append at the tip; 422 on a stale version).
         */
        post: operations["create_sheet_api_v1_drawings__drawing_id__sheets_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Sheet
         * @description Delete a sheet (cascades its views/dimensions/annotations); returns the tree.
         */
        delete: operations["delete_sheet_api_v1_drawings__drawing_id__sheets__sheet_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Sheet
         * @description Update a sheet's header (bumps ``doc_version``; 422 on empty/stale).
         */
        patch: operations["update_sheet_api_v1_drawings__drawing_id__sheets__sheet_id__patch"];
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}/annotations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Annotation
         * @description Add an annotation (v1: a note) to a sheet (append at the tip).
         */
        post: operations["create_annotation_api_v1_drawings__drawing_id__sheets__sheet_id__annotations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}/views": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create View
         * @description Add a view referencing a part / assembly (append at the tip).
         *
         *     Documents enforces cross-document integrity (the referenced document must
         *     exist and belong to the caller); its ``ref_document_not_found`` 422 and the
         *     ``stale_drawing_version`` 422 are re-surfaced verbatim.
         */
        post: operations["create_view_api_v1_drawings__drawing_id__sheets__sheet_id__views_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Drawing Thumbnail
         * @description The thumbnail of the first sheet of one of the caller's drawings.
         */
        get: operations["drawing_thumbnail_api_v1_drawings__drawing_id__thumbnail_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo Drawing
         * @description Undo one drawing step; a clean no-op at the first.
         */
        post: operations["undo_drawing_api_v1_drawings__drawing_id__undo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/views/{view_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete View
         * @description Delete a view (cascades the dimensions it carries); returns the tree.
         */
        delete: operations["delete_view_api_v1_drawings__drawing_id__views__view_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update View
         * @description Re-frame / re-scale / re-place a view (bumps ``doc_version``).
         */
        patch: operations["update_view_api_v1_drawings__drawing_id__views__view_id__patch"];
        trace?: never;
    };
    "/api/v1/drawings/{drawing_id}/views/{view_id}/dimensions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Dimension
         * @description Add a dimension to a view (append at the tip, ordered per sheet).
         *
         *     Documents runs the kernel-free write-time checks (a diameter/radius must
         *     name a circular edge, an angular dimension two straight edges); its
         *     ``dimension_requires_circular_edge`` / ``dimension_requires_straight_edges``
         *     422 envelopes are re-surfaced verbatim.
         */
        post: operations["create_dimension_api_v1_drawings__drawing_id__views__view_id__dimensions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fasteners": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Fasteners
         * @description The types, sizes and lengths, and the holes made for each size.
         */
        get: operations["get_fasteners_api_v1_fasteners_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/fasteners/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Preview Fastener
         * @description One fastener as an evaluation carries it; nothing is stored.
         */
        post: operations["preview_fastener_api_v1_fasteners_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/folders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Folders
         * @description The caller's whole folder tree for one drawer, name-ordered.
         */
        get: operations["list_folders_api_v1_folders_get"];
        put?: never;
        /**
         * Create Folder
         * @description Create a folder in one drawer (201; 409 on a duplicate sibling name).
         */
        post: operations["create_folder_api_v1_folders_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/folders/{folder_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete Folder
         * @description Delete an EMPTY folder (204); 409 naming its contents when it is not.
         *
         *     Never a cascade: a folder delete cannot take documents with it, so the
         *     refusal names what to move out first (see :data:`FOLDER_NOT_EMPTY_RESPONSE`).
         */
        delete: operations["delete_folder_api_v1_folders__folder_id__delete"];
        options?: never;
        head?: never;
        /**
         * Rename Folder
         * @description Rename a folder (404 unknown/foreign; 409 duplicate sibling name).
         */
        patch: operations["rename_folder_api_v1_folders__folder_id__patch"];
        trace?: never;
    };
    "/api/v1/folders/{folder_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Folder
         * @description Re-parent a folder; ``parent_id: null`` moves it to the root.
         *
         *     422 ``folder_cycle`` when the destination is the folder itself or one of its
         *     own descendants — a move that would put the subtree somewhere no register
         *     view can reach.
         */
        post: operations["move_folder_api_v1_folders__folder_id__move_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/assembly/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Evaluate
         * @description Proxy an assembly evaluation to the geometry service (assemblies §4).
         *
         *     Auth-protected (an assembly graph belongs to a signed-in user); the
         *     geometry hop stays identity-free, so the principal never travels upstream
         *     (same posture as measure/overlay, RESEARCH §3). The shared
         *     :class:`EvaluateAssemblyRequest` DTO validates at the gateway before
         *     anything goes upstream. Geometry evaluates each unique part once (shared
         *     content-addressed mesh), solves the mate graph, and returns per-instance
         *     ``{shared mesh id, solved placement}`` plus an analytic combined roll-up. A
         *     bad part / mate / solve is a 200 with a typed per-entry error or a
         *     non-``well_constrained`` status (design §4); the envelope stays reserved
         *     for transport/validation failures of this call itself. With
         *     ``write_back``, in-context links whose resolved values changed are written
         *     back to documents, if the request is the stored assembly
         *     (:mod:`gateway.in_context`).
         */
        post: operations["assembly_evaluate_api_v1_geometry_assembly_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/assembly/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Export
         * @description Proxy an assembly export to the geometry service; pass the file through.
         *
         *     Auth-protected (an assembly graph belongs to a signed-in user); the geometry
         *     hop stays identity-free, so the principal never travels upstream (same
         *     posture as ``/export`` + ``/assembly/evaluate``, RESEARCH §3). The shared
         *     :class:`ExportAssemblyRequest` DTO validates at the gateway before anything
         *     goes upstream. Geometry solves the assembly and composes it into ONE
         *     multi-instance STEP (AP214 product structure) or STL; a body-less assembly is
         *     a 422 ``assembly_export_no_body`` envelope, re-surfaced verbatim; a file that
         *     leaves out bodiless occurrences carries geometry's
         *     ``X-Loft-Omitted-Occurrences`` through. A request
         *     without a ``name`` takes the stored assembly's (:func:`_named_export`).
         */
        post: operations["assembly_export_api_v1_geometry_assembly_export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/assembly/interference": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Assembly Interference
         * @description Proxy an assembly interference check to the geometry service (assemblies §4).
         *
         *     Auth-protected (an assembly graph belongs to a signed-in user); the geometry
         *     hop stays identity-free, so the principal never travels upstream (same posture
         *     as ``/assembly/evaluate`` + measure/overlay, RESEARCH §3). The shared
         *     :class:`EvaluateAssemblyRequest` DTO validates at the gateway before anything
         *     goes upstream. Geometry solves the assembly and runs a pairwise
         *     ``BRepAlgoAPI_Common`` over the solved world-placed instance bodies, returning
         *     the clash list ``[{instance_a, instance_b, overlap_volume_mm3}]`` (each pair
         *     once, a merely-touching pair is NO clash) plus the solve status/diagnosis. A
         *     non-overlapping assembly is ``clashes: []``; a bad part/mate/solve is a 200
         *     with a typed status and a (possibly empty) clash list (design §4), never a
         *     4xx/5xx from the check itself. The envelope stays reserved for
         *     transport/validation failures of this call.
         */
        post: operations["assembly_interference_api_v1_geometry_assembly_interference_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/blend-preview": {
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
         * @description Proxy a stateless preview of a draft fillet/chamfer's result to geometry.
         *
         *     Auth-protected and identity-free upstream, as the edge-preview proxy is. The
         *     mesh it names is fetched through ``GET /meshes/{mesh_glb_id}``; upstream
         *     envelopes (``tree_overlay_failed``, ``blend_preview_failed``) are re-surfaced
         *     verbatim.
         */
        post: operations["blend_preview_api_v1_geometry_blend_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/drawing/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Drawing Evaluate
         * @description Proxy a drawing-view evaluation to the geometry service (drawings §1.2/§4).
         *
         *     Auth-protected (a drawing belongs to a signed-in user); the geometry hop
         *     stays identity-free, so the principal never travels upstream (same posture
         *     as measure/overlay + assembly-evaluate, RESEARCH §3). The shared
         *     :class:`EvaluateDrawingViewsRequest` DTO validates at the gateway before
         *     anything goes upstream. Geometry evaluates the referenced part body once
         *     (reusing ``evaluate_tree``) then runs exact HLR per requested view, returning
         *     per-view canonically-ordered neutral 2D edges OR a typed per-view projection
         *     error. A feature/HLR failure is a 200 with a typed per-view (or whole-part)
         *     error (design §1.5/§4); the envelope stays reserved for transport/validation
         *     failures of this call itself.
         */
        post: operations["drawing_evaluate_api_v1_geometry_drawing_evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/edge-preview": {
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
         * @description Proxy a stateless fillet/chamfer edge-selection preview to geometry.
         *
         *     Auth-protected and identity-free upstream, as the overlay proxy is. The
         *     shared :class:`EdgePreviewRequest` DTO validates here; upstream envelopes
         *     (``tree_overlay_failed``, ``edge_preview_failed``) are re-surfaced verbatim.
         */
        post: operations["edge_preview_api_v1_geometry_edge_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/export": {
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
         * @description Build + export on the geometry service; pass the file bytes through.
         */
        post: operations["export_api_v1_geometry_export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/measure": {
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
         * @description Proxy a stateless distance measurement to the geometry service.
         *
         *     Auth-protected (a measurement reads a signed-in user's part geometry);
         *     the geometry hop itself stays identity-free, so the principal never goes
         *     upstream (same posture as the mesh-fetch proxy, RESEARCH §3). The shared
         *     :class:`MeasureRequest` DTO validates at the gateway — a malformed target
         *     or an edge target with no ``tree`` is a 422 here and never reaches
         *     geometry. Upstream envelopes (``tree_measure_failed``,
         *     ``edge_index_out_of_range``, …) are re-surfaced verbatim.
         */
        post: operations["measure_api_v1_geometry_measure_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/meshes/{mesh_glb_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fetch Mesh
         * @description Fetch an evaluated body's GLB artifact through the gateway.
         *
         *     Auth-protected (the artifact comes from a signed-in user's part
         *     evaluation); the geometry hop itself stays identity-free, so the
         *     principal never goes upstream. Upstream 404 ``mesh_not_found`` is the
         *     client's re-evaluate signal and is re-surfaced verbatim (§7.8).
         */
        get: operations["fetch_mesh_api_v1_geometry_meshes__mesh_glb_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/overlay": {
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
         * @description Proxy a stateless selection-overlay query to the geometry service.
         *
         *     Auth-protected (the overlay describes a signed-in user's part geometry);
         *     the geometry hop itself stays identity-free, so the principal never goes
         *     upstream (same posture as the measure + mesh-fetch proxies, RESEARCH §3).
         *     The shared :class:`OverlayRequest` DTO validates at the gateway. Upstream
         *     envelopes (``tree_overlay_failed``, ``overlay_failed``) are re-surfaced
         *     verbatim. The response carries the body's exact pickable vertices + edges,
         *     the edge list index-aligned with ``/measure``'s ``EdgeTarget.index``.
         */
        post: operations["overlay_api_v1_geometry_overlay_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/prefetch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Prefetch
         * @description Speculatively warm the rebuild cache for one part (docs/PERF.md PERF-1b).
         *
         *     The client knows the INTENT — this editor is open, this travel stop is being
         *     dragged — and documents knows the evaluation-ready feature list. This route
         *     is where the two meet: it makes the same principal-scoped
         *     ``/evaluation-request`` hop ``POST /parts/{id}/evaluate`` makes, so the warm
         *     lands on exactly the content-addressed key the later real evaluate probes,
         *     then hands geometry a :class:`WarmTreeRequest` and returns immediately.
         *
         *     The two intents ask for different things, and the difference is not cosmetic:
         *
         *     * ``feature_edit`` warms the features BEFORE the one being edited (the edit
         *       cannot change their hashes), leaving the tree itself intact — so the commit
         *       costs one feature's work instead of the whole tree, and the FIRST FACE PICK
         *       after it resumes from the same point (the ``provenance`` lineage, which is
         *       the 29 s the user actually sees on a 200-feature part);
         *     * ``travel_stop`` warms the SHORTER TREE the stop defines, because that is a
         *       tree in its own right and hashes as one. Only backwards travel needs it:
         *       rolling forward is an append, which the cache already serves.
         *
         *     Nothing here can produce geometry — the reply is a
         *     :class:`WarmTreeResult`, which carries a ticket and a boolean and cannot
         *     carry a body. A target that is not in the current evaluation prefix is
         *     ``accepted: false``, not an error.
         */
        post: operations["prefetch_api_v1_geometry_prefetch_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/prefetch/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Prefetch Cancel
         * @description Retire a warm ticket — the editor closed, or the drag ended.
         *
         *     Required, not optional (docs/PERF.md PERF-1b): prefetch hides latency, it
         *     does not reduce work, so speculation whose reason has gone away must stop.
         *     The geometry worker acts on it within one feature's work. ``accepted:
         *     false`` means it had already finished — a normal outcome.
         */
        post: operations["prefetch_cancel_api_v1_geometry_prefetch_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/rib-preview": {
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
         * @description Proxy a stateless Rib / Web preview to geometry.
         *
         *     Auth-protected and identity-free upstream, as the overlay proxy is. The
         *     shared :class:`RibPreviewRequest` DTO validates here; upstream envelopes
         *     (``tree_overlay_failed``, ``rib_preview_failed``) are re-surfaced verbatim.
         */
        post: operations["rib_preview_api_v1_geometry_rib_preview_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/chamfer": {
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
         * @description Proxy a stateless sketch corner chamfer to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``).
         *     The shared ``SketchChamferRequest`` DTO validates at the gateway (a duplicate
         *     entity id, or a non-positive/non-finite distance, is a 422 here and never
         *     reaches geometry); upstream envelopes (``sketch_target_not_found``,
         *     ``sketch_unsupported_entity``, ``sketch_corner_not_found``,
         *     ``sketch_corner_too_large``, ``sketch_degenerate_result``) are re-surfaced
         *     verbatim.
         */
        post: operations["sketch_chamfer_api_v1_geometry_sketch_chamfer_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/check": {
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
         * @description Proxy the over-definition check to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``);
         *     upstream envelopes are re-surfaced verbatim.
         */
        post: operations["sketch_check_api_v1_geometry_sketch_check_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/extend": {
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
         * @description Proxy a stateless sketch extend to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``).
         *     Upstream envelopes (``sketch_extend_no_target``, ``sketch_unsupported_entity``,
         *     ``sketch_target_not_found``, ``sketch_degenerate_result``) are re-surfaced
         *     verbatim.
         */
        post: operations["sketch_extend_api_v1_geometry_sketch_extend_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/fillet": {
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
         * @description Proxy a stateless sketch corner fillet to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``).
         *     The shared ``SketchFilletRequest`` DTO validates at the gateway (a duplicate
         *     entity id, or a non-positive/non-finite radius, is a 422 here and never
         *     reaches geometry); upstream envelopes (``sketch_target_not_found``,
         *     ``sketch_unsupported_entity``, ``sketch_corner_not_found``,
         *     ``sketch_corner_too_large``, ``sketch_degenerate_result``) are re-surfaced
         *     verbatim.
         */
        post: operations["sketch_fillet_api_v1_geometry_sketch_fillet_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/mirror": {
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
         * @description Proxy a stateless sketch mirror to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``).
         *     The shared ``SketchMirrorRequest`` DTO validates at the gateway (a duplicate
         *     entity id, or an empty ``targets`` list, is a 422 here and never reaches
         *     geometry); upstream envelopes (``sketch_target_not_found``,
         *     ``sketch_mirror_axis_not_line``, ``sketch_mirror_degenerate_axis``,
         *     ``sketch_unsupported_entity``) are re-surfaced verbatim.
         */
        post: operations["sketch_mirror_api_v1_geometry_sketch_mirror_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/offset": {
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
         * @description Proxy a stateless sketch offset to the geometry service.
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``).
         *     The shared ``SketchOffsetRequest`` DTO validates at the gateway (a duplicate
         *     entity id is a 422 here and never reaches geometry); upstream envelopes
         *     (``sketch_target_not_found``, ``sketch_unsupported_entity``,
         *     ``sketch_offset_zero_distance``, ``sketch_degenerate_result``) are
         *     re-surfaced verbatim.
         */
        post: operations["sketch_offset_api_v1_geometry_sketch_offset_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/offset-chain": {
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
         * @description Proxy the Offset tool's associative chain offset (SKETCH-OFFSET-CHAIN).
         *
         *     Auth-protected and identity-free upstream (same posture as ``sketch/trim``);
         *     upstream envelopes are re-surfaced verbatim.
         */
        post: operations["sketch_offset_chain_api_v1_geometry_sketch_offset_chain_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/sketch/trim": {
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
         * @description Proxy a stateless sketch trim to the geometry service.
         *
         *     Auth-protected (the edit rewrites a signed-in user's sketch); the geometry
         *     hop stays identity-free, so the principal never travels upstream (same
         *     posture as measure/overlay, RESEARCH §3). The shared ``SketchEditRequest``
         *     DTO validates at the gateway (a duplicate entity id is a 422 here and never
         *     reaches geometry); upstream envelopes (``sketch_target_not_found``,
         *     ``sketch_pick_not_on_target``, ``sketch_unsupported_entity``, …) are
         *     re-surfaced verbatim.
         */
        post: operations["sketch_trim_api_v1_geometry_sketch_trim_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/tessellate": {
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
         * @description Build + tessellate on the geometry service; pass the GLB through.
         */
        post: operations["tessellate_api_v1_geometry_tessellate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/geometry/tessellate/meta": {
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
        post: operations["tessellate_meta_api_v1_geometry_tessellate_meta_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/materials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Materials
         * @description The built-in materials with their densities, in display order.
         *
         *     The same table the kernel multiplies by (docs/design/materials.md §1), so a
         *     picker and a mass readout can never disagree about what "6061-T6" weighs.
         */
        get: operations["list_materials_api_v1_materials_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Parts
         * @description The caller's parts, oldest first.
         */
        get: operations["list_parts_api_v1_parts_get"];
        put?: never;
        /**
         * Create Part
         * @description Create a part owned by the caller (201; 409 envelope on duplicate name).
         */
        post: operations["create_part_api_v1_parts_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Part Loft
         * @description Import a `.loft` file as a new part (201, with any warnings).
         *
         *     The file is the raw request body, capped at the upload limit while it
         *     streams and read in memory only. Refusals are 422s with a `loft_*` code: a
         *     damaged or hostile zip, a file from a newer Loft (`loft_format_too_new`,
         *     or `loft_feature_too_new` naming the feature), or a tree the feature
         *     routes would refuse. The part keeps the file's ids unless they already
         *     exist here; importing the same file twice gives a copy named
         *     "<name> copy". The file's named versions are imported with their numbers.
         *     The part is rebuilt from its tree; a hand-edited tree or version, a
         *     volume that differs from the file's, or features that fail to rebuild are
         *     reported in `warnings`, not refused.
         */
        post: operations["import_part_loft_api_v1_parts_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Part
         * @description One of the caller's parts (404 envelope for unknown/foreign ids).
         */
        get: operations["get_part_api_v1_parts__part_id__get"];
        put?: never;
        post?: never;
        /**
         * Delete Part
         * @description Delete one of the caller's parts (204; 404 for unknown/foreign ids).
         *
         *     409 while an assembly still instances it or a drawing still projects it,
         *     with the referencing documents NAMED in ``details.dependents`` — see
         *     :data:`DEPENDENCY_CONFLICT_RESPONSE`.
         */
        delete: operations["delete_part_api_v1_parts__part_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Part
         * @description Rename, re-unit and/or re-material one of the caller's parts.
         *
         *     Bumps ``tree_version``. The document-unit selector (docs/design/units.md
         *     §U1) changes ``length_unit`` through this route and the material picker
         *     (docs/design/materials.md §2) changes ``materials`` — the latter is the one
         *     header edit that invalidates the recorded evaluate, because mass is derived
         *     from it. 404 envelope for unknown/foreign ids, 422 on a stale
         *     ``expected_tree_version`` or an update naming no field, 409 on a duplicate
         *     name.
         */
        patch: operations["update_part_api_v1_parts__part_id__patch"];
        trace?: never;
    };
    "/api/v1/parts/{part_id}/cut-list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Part Cut List
         * @description The part's cut list: its bodies grouped by member, profile, material
         *     and measured length, with quantity, total length and stock length
         *     (SolidWorks' weldment cut list). Every length is measured from its body;
         *     a body that is no plugin member is matched to a library profile by its
         *     exact section, else listed as unclassified with its measured size. Each
         *     line is priced from your price book on the stock pieces bought; a line
         *     the book does not price is null, and `unpriced_lines` counts them.
         */
        get: operations["get_part_cut_list_api_v1_parts__part_id__cut_list_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/cut-list/csv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Part Cut List Csv
         * @description The part's cut list as a CSV download, in the part's display unit.
         */
        get: operations["get_part_cut_list_csv_api_v1_parts__part_id__cut_list_csv_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/duplicate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Duplicate Part
         * @description Copy a part and its WHOLE feature tree at its current version (201).
         *
         *     Exactly what a duplicate does and does not copy is documented once, upstream
         *     (:mod:`documents.duplicate`); the short version is: every feature, its
         *     params, its dependency edges and the travel stop, plus the display unit and
         *     materials — but not the undo history and not the last-evaluate record (the
         *     copy has never been built, and its register row says so).
         *
         *     No request body: the copy's name is the server's to assign (``"<name>
         *     copy"``, then ``" copy 2"``…) and the created part is returned, so the
         *     register renders the name that was actually taken rather than one it
         *     predicted. 409 if that name is somehow taken anyway; rename and retry.
         */
        post: operations["duplicate_part_api_v1_parts__part_id__duplicate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/evaluate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Evaluate Part
         * @description Evaluate the part's current feature tree (feature-tree design §4).
         *
         *     The full loop behind one authenticated call: documents serves the
         *     evaluation-ready list (rollback bar applied, params upcast — §4.2), the
         *     gateway forwards it verbatim to the stateless geometry service, and the
         *     typed result comes back with per-feature statuses and solved-sketch
         *     ``data`` payloads (§7.10). Feature failures are a 200 with per-feature
         *     errors (§4.3); the error envelope here means the aggregation itself
         *     failed (404 unknown part, 502 unreachable upstream, ...).
         *
         *     A 200 also records the verdict on the part row for the registers' rebuild-
         *     health column (§4.4a) — in a background task, after the response, so the
         *     bookkeeping can neither slow this call down nor fail it
         *     (:func:`record_last_evaluation`).
         *
         *     With ``before`` it is the Edit-feature preview: the body the feature is
         *     built on, evaluated WITHOUT writing anything. The stored rollback bar and
         *     ``tree_version`` stay where they are and no verdict is recorded, so a
         *     reload or crash mid-edit leaves the part exactly as it was. The body comes
         *     back the same way (``mesh_glb_id``, fetched from the mesh route).
         */
        post: operations["evaluate_part_api_v1_parts__part_id__evaluate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/evaluation-request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Part Evaluation Request
         * @description The part's evaluation-ready feature list, exactly as ``evaluate`` sends
         *     it to geometry: rollback bar applied, params upcast, every formula
         *     resolved, and a feature whose formula no longer resolves carrying its
         *     ``input_error`` (PART-PARAMETERS, RESEARCH §20).
         *
         *     The web builds its measure and pick (overlay) requests from this rather
         *     than from ``GET /features``, so those tools see the body the viewport
         *     shows: a sick feature builds nothing there either, instead of a phantom
         *     body from its last good numbers (MEASURE-FROM-EVAL-REQUEST). ``before``
         *     is the Edit-feature cut, as on ``evaluate``. A read: nothing is evaluated
         *     or recorded.
         */
        get: operations["get_part_evaluation_request_api_v1_parts__part_id__evaluation_request_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Part
         * @description Export the part's current evaluated body as a downloadable CAD file.
         *
         *     The export twin of :func:`evaluate_part` and the same two-hop aggregation:
         *     documents serves the evaluation-ready feature list (rollback bar applied,
         *     params upcast — §4.2), the gateway wraps it with the requested format into
         *     an ``ExportTreeRequest`` and relays it to the stateless geometry service's
         *     tree-export route, and the file bytes stream back byte-exact. Auth-scoped
         *     like every parts route (the principal reaches documents, never geometry).
         *     A tree with no body is the geometry service's 422 ``tree_export_failed``
         *     envelope, re-surfaced verbatim.
         */
        post: operations["export_part_api_v1_parts__part_id__export_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/export.loft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Part Loft
         * @description Export one of the caller's parts as a `.loft` file.
         *
         *     The file holds the parametric tree (what an import rebuilds from), the
         *     part's named versions, and the exported STEP body and its mass properties
         *     as an untrusted cache. A part with no body exports without the cache. Not a
         *     backup: undo history and other documents are not in it. If the cached body
         *     would take the file over a `.loft` size limit it is left out (an import
         *     rebuilds from the tree anyway); only trees over a limit are refused, with
         *     their `loft_*` code.
         */
        get: operations["export_part_loft_api_v1_parts__part_id__export_loft_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Feature Tree
         * @description The part's ordered feature tree (404 for unknown/foreign parts).
         */
        get: operations["get_feature_tree_api_v1_parts__part_id__features_get"];
        put?: never;
        /**
         * Create Feature
         * @description Create a feature (201; 422 envelope on stale version / bad refs).
         */
        post: operations["create_feature_api_v1_parts__part_id__features_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import Step
         * @description Import an uploaded STEP file as the part's base body.
         *
         *     The STEP file is the raw request body. It is size-capped as it streams
         *     (oversize → 422 ``import_too_large`` before the body is fully read — §6),
         *     then decoded and mapped to an ``import`` feature whose inline
         *     ``params.data`` is the STEP text (§2b). Persistence reuses the ordinary
         *     documents feature-append path (``POST /features``), so an import onto a
         *     part that already has a body is documents' legible 422
         *     ``import_with_prior_body`` envelope, re-surfaced verbatim (§1). An empty
         *     upload or a file lacking the ISO-10303-21 header is a clean 422 here,
         *     before anything goes upstream.
         */
        post: operations["import_step_api_v1_parts__part_id__features_import_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Reorder Features
         * @description Apply a full permutation of the tree (backward-only refs re-checked).
         */
        put: operations["reorder_features_api_v1_parts__part_id__features_order_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/plugin-updates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Update Plugin Features
         * @description Update custom features to their newest releases (OPENING-UPDATE,
         *     PLUGIN-UPDATE-ALL), with what Update all left out of date and why.
         *
         *     The named features, or with ``feature_ids`` null every feature whose
         *     response carries ``plugin_update`` ("Update all"), re-pinned with their
         *     inputs carried by the plugin's explicit map. One edit: one
         *     ``tree_version`` bump and one undo step. A feature with no update is
         *     422 ``plugin_update_unavailable``; stale ``expected_tree_version`` 422;
         *     both resurfaced verbatim.
         */
        post: operations["update_plugin_features_api_v1_parts__part_id__features_plugin_updates_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/{feature_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Feature
         * @description One feature of the caller's part.
         */
        get: operations["get_feature_api_v1_parts__part_id__features__feature_id__get"];
        put?: never;
        post?: never;
        /**
         * Delete Feature
         * @description Delete a feature; 409 NAMING the dependents when it is still referenced.
         *
         *     See :data:`FEATURE_DEPENDENTS_RESPONSE` — the refusal's ``details`` is a
         *     typed list of what breaks, not a count.
         */
        delete: operations["delete_feature_api_v1_parts__part_id__features__feature_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Feature
         * @description Rename and/or replace a feature's params.
         */
        patch: operations["update_feature_api_v1_parts__part_id__features__feature_id__patch"];
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/{feature_id}/dependents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Feature Dependents
         * @description What breaks if this feature is deleted (200; empty list when nothing).
         *
         *     Asked by the feature tree BEFORE it offers the delete, so the confirmation
         *     names the features and drawings that would break rather than letting the
         *     user discover them from a refusal. Answered by the same documents-side query
         *     that builds the delete's 409, so the warning and the refusal cannot disagree.
         */
        get: operations["feature_dependents_api_v1_parts__part_id__features__feature_id__dependents_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/features/{feature_id}/suppress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Suppress Feature
         * @description Toggle a feature's suppress flag (feature-tree.md §4.3a).
         *
         *     Flips ONLY ``suppressed`` (a suppressed feature is skipped at rebuild),
         *     bumping ``tree_version`` under the same optimistic-concurrency guard as
         *     every other feature write — a stale version is documents' 422 envelope,
         *     re-surfaced verbatim.
         */
        patch: operations["suppress_feature_api_v1_parts__part_id__features__feature_id__suppress_patch"];
        trace?: never;
    };
    "/api/v1/parts/{part_id}/flat-pattern.dxf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Export Part Flat Pattern
         * @description Export the part's flat pattern as a profile-only DXF cut path.
         *
         *     The artifact sheet-metal vendors ask for by name, in one action from the PART —
         *     no drawing sheet required. The same two-hop aggregation as :func:`export_part`:
         *     documents serves the evaluation-ready feature list (rollback bar applied, params
         *     upcast) and the part's name, the gateway wraps them into a
         *     ``FlatPatternDxfRequest``, and the stateless geometry service develops the blank
         *     and serializes only its cut geometry. Auth-scoped and rate-limited like every
         *     OCCT-CPU route. A part that is not sheet metal (or whose bends cannot be
         *     resolved) re-surfaces geometry's typed 422 verbatim.
         */
        post: operations["export_part_flat_pattern_api_v1_parts__part_id__flat_pattern_dxf_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move Part
         * @description File a part into a folder, or un-file it with ``folder_id: null``.
         *
         *     Returns the part as STORED, so the register renders where the server put it.
         *     Filing is not a document edit: it moves neither ``tree_version`` nor
         *     ``updated_at``, so LAST WORKED keeps meaning "someone worked on it".
         */
        post: operations["move_part_api_v1_parts__part_id__move_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/parameters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Part Parameters
         * @description The part's parameter table, in order, with each resolved value.
         */
        get: operations["get_part_parameters_api_v1_parts__part_id__parameters_get"];
        /**
         * Put Part Parameters
         * @description Replace the whole parameter table, as one undoable edit.
         *
         *     A stale `expected_tree_version` is a 422 `stale_tree_version`. A table
         *     that does not evaluate is a 422 carrying the expression error's code
         *     (`expression_syntax`, `expression_unknown_name`, `expression_cycle` with
         *     its `chain`, `expression_name_invalid`, `expression_units`,
         *     `expression_domain`, `expression_too_complex`). Deleting a parameter a
         *     feature still reads is a 409 `parameter_in_use` naming the features; a
         *     rename rewrites every feature's references; the same table again changes
         *     nothing.
         */
        put: operations["put_part_parameters_api_v1_parts__part_id__parameters_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/redo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Redo Part
         * @description Redo one feature-tree history step (clean no-op at the ring's top).
         */
        post: operations["redo_part_api_v1_parts__part_id__redo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/rollback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Move Rollback Bar
         * @description Move the rollback bar (null = bar at the tip).
         */
        put: operations["move_rollback_bar_api_v1_parts__part_id__rollback_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Part Thumbnail
         * @description The thumbnail of one of the caller's parts (404 for unknown/foreign ids).
         */
        get: operations["part_thumbnail_api_v1_parts__part_id__thumbnail_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Undo Part
         * @description Undo one feature-tree history step (docs/design/undo-redo.md).
         *
         *     The restored tree comes back with its new ``tree_version``; at the
         *     ring's floor this is documents' clean no-op (current tree, version
         *     unchanged). Stale ``expected_tree_version`` → 422, resurfaced verbatim.
         */
        post: operations["undo_part_api_v1_parts__part_id__undo_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Part Versions
         * @description The part's named versions, newest first.
         */
        get: operations["list_part_versions_api_v1_parts__part_id__versions_get"];
        put?: never;
        /**
         * Save Part Version
         * @description Save the part's current tree as a named version (201).
         *
         *     Versions are never pruned: past the per-part cap a save is refused with
         *     409 `part_version_limit`. A stale `expected_tree_version` is a 422.
         */
        post: operations["save_part_version_api_v1_parts__part_id__versions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{part_id}/versions/{seq}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Restore Part Version
         * @description Make a saved version the part's tree, as one undoable edit.
         *
         *     The response is the restored tree with its new `tree_version`; undo walks
         *     back to the tree before the restore. Later versions are kept. A stale
         *     `expected_tree_version` is a 422; a restore that would break a drawing's
         *     section view is a 409 `part_restore_conflict`.
         */
        post: operations["restore_part_version_api_v1_parts__part_id__versions__seq__restore_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/plugins": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Plugins
         * @description Every released version of every installed plugin, by id, newest first.
         *
         *     The newest version of each is flagged ``latest`` (what a new feature is
         *     inserted with); older ones are listed so a feature pinned to one still gets
         *     its form.
         */
        get: operations["list_plugins_api_v1_plugins_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/price-book": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Price Book
         * @description Your price book: what you pay per stock piece, sheet, linear foot or
         *     board foot for each material and profile, in integer cents. Empty (USD,
         *     version 0) until you save one. The `ETag` is its `version`.
         */
        get: operations["get_price_book_api_v1_price_book_get"];
        /**
         * Put Price Book
         * @description Replace your whole price book, if it is still the version you read.
         *     Send that version as `If-Match` (the GET's `ETag`); a book saved since is
         *     refused with 412 `price_book_stale` and kept as it is. At most 500
         *     entries; each a material, a profile, a unit (`each` with its
         *     `stock_length_ft`, or its `sheet` for a sheet product; `linear_foot` or
         *     `board_foot`) and `price_cents`, an integer from 0 to 10,000,000; one
         *     price per material, profile, unit and stock length or sheet (else a 422).
         */
        put: operations["put_price_book_api_v1_price_book_put"];
        post?: never;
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
         * AnchorBolts
         * @description Set on a plate that bears on concrete: the cut list counts its bolts
         *     from the plate's measured length (:func:`anchor_bolt_count`). Set on a
         *     POUR instead (CRAWL-SPACE: a stem wall under a floor framed by another
         *     feature), it lists the bolts cast in for each plate piece *plates_mm*.
         */
        AnchorBolts: {
            /**
             * Item
             * @default anchor_bolt_1_2
             * @constant
             */
            item: "anchor_bolt_1_2";
            /**
             * Plates Mm
             * @description On a pour: the length (mm) of each plate piece it bolts (the floor's sills on a stem wall), each counted by R403.1.6. Absent on a plate, whose bolts are counted from its measured length.
             */
            plates_mm?: number[] | null;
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
         * AngleInput
         * @description An angle in degrees. Accepts a §20 expression.
         */
        AngleInput: {
            /**
             * Default
             * @description Value a new feature gets.
             */
            default: number;
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * Exclusive Minimum
             * @description True: the value must be strictly above `minimum`.
             * @default false
             */
            exclusive_minimum: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "angle";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /** Maximum */
            maximum?: number | null;
            /** Minimum */
            minimum?: number | null;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
            /**
             * Unit
             * @default deg
             * @constant
             */
            unit: "deg";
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
         * AnnotationCreate
         * @description Add an annotation to a sheet (append at the tip; design §2.2).
         */
        AnnotationCreate: {
            /** @description The annotation (v1: a note) */
            annotation: components["schemas"]["NoteAnnotationParams"];
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
        };
        /**
         * AnnotationMutationResponse
         * @description Result of a single-annotation mutation: the annotation + the new version.
         */
        AnnotationMutationResponse: {
            annotation: components["schemas"]["AnnotationResponse"];
            /** Doc Version */
            doc_version: number;
        };
        /**
         * AnnotationResponse
         * @description An annotation as stored (design §2.2).
         */
        AnnotationResponse: {
            annotation: components["schemas"]["NoteAnnotationParams"];
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Order Index
             * @description Stable per-sheet order (dense 0..n-1)
             */
            order_index: number;
            /**
             * Sheet Id
             * Format: uuid
             */
            sheet_id: string;
        };
        /**
         * AssemblyBomResponse
         * @description An assembly's bill of materials, in SolidWorks' three views.
         *
         *     A pure documents-side READ MODEL — no writes, no migration — resolving each
         *     document's current name from the ``parts`` / ``assemblies`` tables:
         *
         *     - ``lines`` (TOP LEVEL): one :class:`BomLine` per document the assembly
         *       instances directly, a sub-assembly as a single line;
         *       ``total_instances`` sums them.
         *     - ``indented``: the top-level lines with each sub-assembly's contents
         *       listed under it, to any depth.
         *     - ``parts_only``: every PART at every level, each counted once per placed
         *       occurrence; ``total_parts`` sums them (what a shop builds).
         *
         *     Each list is deterministically ordered (resolved name, then
         *     ``ref_document_id``; missing documents last), so reads are stable. An empty
         *     assembly is ``{lines: [], indented: [], parts_only: [], total_instances: 0,
         *     total_parts: 0}``.
         */
        AssemblyBomResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Indented
             * @description Top-level lines with every sub-assembly opened beneath itself, depth first
             */
            indented: components["schemas"]["IndentedBomLine"][];
            /**
             * Lines
             * @description Top level: one line per directly-referenced document, deterministically ordered
             */
            lines: components["schemas"]["BomLine"][];
            /**
             * Parts Only
             * @description Every part at every level, one line per part document, quantity = placed occurrences
             */
            parts_only: components["schemas"]["BomLine"][];
            /**
             * Total Instances
             * @description Sum of all top-level line quantities (direct instances)
             */
            total_instances: number;
            /**
             * Total Parts
             * @description Sum of the parts-only quantities (every placed part)
             */
            total_parts: number;
            /**
             * Unresolved Patterns
             * @description Hole-driven patterns whose count could not be resolved (their driving part did not evaluate): only their seeds are counted. Omitted while empty.
             */
            unresolved_patterns?: string[];
        };
        /**
         * AssemblyCreate
         * @description Create an assembly owned by the calling user (design §1.2).
         */
        AssemblyCreate: {
            /**
             * Folder Id
             * @description File it into this folder on creation, or null (the default) to leave it unfiled at the root of its drawer. Present so filing inside a folder is ONE call: a create-then-move pair could fail between the two and leave the document somewhere the user did not put it. Must be the caller's own folder OF THIS DOCUMENT'S KIND.
             */
            folder_id?: string | null;
            /**
             * Length Unit
             * @description Document display unit (docs/design/units.md §1); DISPLAY metadata only — storage stays canonical mm. Defaults to 'mm'.
             * @default mm
             * @enum {string}
             */
            length_unit: "mm" | "cm" | "m" | "in" | "ft";
            /**
             * Name
             * @description Assembly name; unique per FOLDER (#WS2), whitespace-trimmed, 1-200 characters
             */
            name: string;
        };
        /**
         * AssemblyExtentsResponse
         * @description How big is this assembly, SOLVED — the one number a sheet needs (§4).
         *
         *     The projection of :class:`EvaluateAssemblyResult` down to the question a
         *     caller who only has an ``assembly_id`` can otherwise not ask: a drawing
         *     fitting its scale, a sheet sizing its cells, a viewport framing a camera.
         *     Served by ``GET /api/v1/assemblies/{assembly_id}/extents`` on the gateway,
         *     which resolves the graph through documents and solves it through geometry —
         *     the assembly twin of the ``bounding_box`` a part caller reads off
         *     ``POST /parts/{id}/evaluate``.
         *
         *     **The extents are of the SOLVED compound, and that is the whole point.**
         *     ``bounding_box`` is the roll-up over the instances' MATE-SOLVED world poses,
         *     never their authored seeds; on an assembly whose instances were seeded apart
         *     and then mated the two differ by however far the solver moved things, which
         *     is exactly the error that makes an unfitted assembly sheet overflow its
         *     frame. ``None`` means no instance produced a body (nothing to fit), never
         *     zero.
         *
         *     ``status`` travels with the numbers because an under-constrained or
         *     conflicting solve still returns a best-fit placement (§2.4) — the extents
         *     are then honest about a pose the solver chose rather than one the mates
         *     determined, and a caller may want to say so rather than silently scale to
         *     it. Deliberately NOT carried: per-instance meshes, placements and mass
         *     properties, all of which the caller with a real assembly graph in hand
         *     already gets from ``POST /api/v1/geometry/assembly/evaluate``.
         */
        AssemblyExtentsResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /** @description World-mm AABB of the SOLVED compound (union of each instance's part bbox at its solved pose); null when no instance produced a body */
            bounding_box: components["schemas"]["BoundingBox"] | null;
            /**
             * Conflicting Mates
             * @description Ids of mutually-unsatisfiable mates (the solve's `diagnosis.conflicting_mates`). Omitted while empty. A drawing of this assembly reads it, with `mate_errors`, to say its parts are not where the mates put them.
             */
            conflicting_mates?: string[];
            /**
             * Mate Errors
             * @description Mates the solve could not resolve and dropped, as on EvaluateAssemblyResult. Omitted while empty, so a solve that honoured every mate dumps exactly as before either field existed.
             */
            mate_errors?: components["schemas"]["MateEvaluationError"][];
            /** @description The parts that produced no body, as on EvaluateAssemblyResult. A drawing of this assembly reads it to say which parts its views leave out. Omitted when every part built. */
            omitted?: components["schemas"]["OmittedOccurrences"] | null;
            /**
             * Pattern Errors
             * @description This assembly's component patterns that placed nothing, so their copies are in no view. Omitted while empty.
             */
            pattern_errors?: components["schemas"]["PatternCount"][];
            /**
             * Status
             * @description The solve these extents came out of. Anything other than `well_constrained` means the poses are a best fit, not a determined result (§2.4)
             * @enum {string}
             */
            status: "well_constrained" | "under_constrained" | "over_constrained" | "conflicting" | "not_converged";
            /**
             * Sub Assembly Faults
             * @description Sub-assemblies whose own mates or patterns failed, as on EvaluateAssemblyResult. Omitted while empty.
             */
            sub_assembly_faults?: components["schemas"]["SubAssemblyFault"][];
            /**
             * Version
             * @description The assembly's `doc_version` the extents were solved from (cache/correlation key — a later edit bumps it)
             */
            version: number;
        };
        /**
         * AssemblyGraphResponse
         * @description An assembly plus its full instance + mate graph and concurrency token.
         *
         *     The read model a client renders (design §1.2): the assembly header, its
         *     instances in ``order_index`` order, its mates in ``order_index`` order, and
         *     the ``doc_version`` the client echoes as its next ``expected_version``.
         */
        AssemblyGraphResponse: {
            assembly: components["schemas"]["AssemblyResponse"];
            /**
             * Can Redo
             * @description True when a later history snapshot exists to restore (the history cursor is below the ring's top)
             */
            can_redo: boolean;
            /**
             * Can Undo
             * @description True when an earlier history snapshot exists to restore (docs/design/undo-redo.md UR3) — lets the toolbar disable undo without a second call (the part tree's can_undo, applied here)
             */
            can_undo: boolean;
            /**
             * Doc Version
             * @description Echoed OCC token (== assembly.doc_version)
             */
            doc_version: number;
            /** Instances */
            instances: components["schemas"]["InstanceResponse"][];
            /** Mates */
            mates: components["schemas"]["MateResponse"][];
            /**
             * Mirrors
             * @description The assembly's component mirrors, in order (ASM-MIRROR-COMPONENT). Omitted while empty.
             */
            mirrors?: components["schemas"]["MirrorResponse"][];
            /**
             * Patterns
             * @description The assembly's component patterns, in order (ASM-A3). Omitted while empty, so an assembly without patterns reads as before.
             */
            patterns?: components["schemas"]["PatternResponse"][];
        };
        /**
         * AssemblyImportResult
         * @description A STEP that carried product structure became a Loft assembly (SLICE-2b).
         *
         *     ``assembly`` is the freshly-created assembly graph (its N named instances at
         *     their imported placements, ready to render — the same read model every other
         *     assembly route serves). ``part_ids`` are the DEDUPED part documents created:
         *     one per unique ``body_step_id``, so a part occurring twice is ONE id here but
         *     two instances in ``assembly.instances``.
         */
        AssemblyImportResult: {
            /** @description The created assembly with its instances at imported placements */
            assembly: components["schemas"]["AssemblyGraphResponse"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "assembly";
            /**
             * Part Ids
             * @description Deduped part documents created (one per unique body_step_id)
             */
            part_ids: string[];
        };
        /**
         * AssemblyListResponse
         * @description The caller's assemblies, oldest first (wrapper leaves room for paging).
         */
        AssemblyListResponse: {
            /** Assemblies */
            assemblies: components["schemas"]["AssemblyResponse"][];
        };
        /**
         * AssemblyResponse
         * @description An assembly as stored — identity, ownership, and its concurrency token.
         *
         *     Mirrors :class:`~loft_wire.parts.PartResponse` plus the ``doc_version``
         *     OCC counter. The full instance/mate graph rides :class:`AssemblyGraphResponse`.
         */
        AssemblyResponse: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Doc Version
             * @description Monotonic optimistic-concurrency counter (design §1.2)
             */
            doc_version: number;
            /**
             * Folder Id
             * @description The folder this document is filed in, or null when it is UNFILED (at the root of its drawer). Null is a real state, not a missing value — see loft_wire.folders. Changed only by the document's `/move` route, which is not a document edit: it moves neither the concurrency counter nor `updated_at`.
             */
            folder_id?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Length Unit
             * @description Document display unit (docs/design/units.md §1); DISPLAY metadata only — storage stays canonical mm.
             * @enum {string}
             */
            length_unit: "mm" | "cm" | "m" | "in" | "ft";
            /** Name */
            name: string;
            /**
             * Owner Id
             * Format: uuid
             * @description Owning user id (gateway-verified)
             */
            owner_id: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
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
         * AssemblyUndoRedoRequest
         * @description Restore the adjacent assembly history snapshot (undo-redo.md UR3).
         *
         *     The assembly sibling of the part's
         *     :class:`~loft_wire.features.UndoRedoRequest`: undo/redo ARE document
         *     edits — each bumps ``doc_version`` under the same optimistic-concurrency
         *     guard as every other assembly write (stale → 422,
         *     ``stale_assembly_version``), and the response is the restored graph
         *     (instance/mate ids preserved VERBATIM — the load-bearing snapshot
         *     decision). At a boundary — undo at the ring's floor, redo at its top —
         *     the op is a CLEAN no-op, not an error: 200 with the current graph,
         *     version unchanged. ``can_undo``/``can_redo`` on
         *     :class:`AssemblyGraphResponse` let the UI disable the controls, so a
         *     click racing that state is harmless.
         */
        AssemblyUndoRedoRequest: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
        };
        /**
         * AssemblyUpdate
         * @description Rename and/or re-unit an assembly. Bumps ``doc_version`` (any mutation
         *     bumps — §1.2).
         *
         *     Both mutable fields are optional; at least one must be provided (mirroring
         *     :class:`InstanceUpdate`). Changing the display unit is a document edit
         *     (docs/design/units.md §U1) — metadata only, no stored ``*_mm`` value moves.
         */
        AssemblyUpdate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard: the doc_version the client last saw; a stale value is rejected 422 (design §1.2)
             */
            expected_version: number;
            /**
             * Length Unit
             * @description New document display unit (metadata only)
             */
            length_unit?: ("mm" | "cm" | "m" | "in" | "ft") | null;
            /**
             * Name
             * @description New assembly name
             */
            name?: string | null;
        };
        /**
         * AuthTokenResponse
         * @description A signed-in identity: the user plus a bearer access token.
         */
        AuthTokenResponse: {
            /**
             * Access Token
             * @description JWT for `Authorization: Bearer <token>`
             */
            access_token: string;
            /**
             * Expires In
             * @description Access-token lifetime in seconds
             */
            expires_in: number;
            /**
             * Token Type
             * @default bearer
             * @constant
             */
            token_type: "bearer";
            user: components["schemas"]["UserResponse"];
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
             * @description The body's sRGB colour, '#rrggbb'. Stored for a named finish too, so a consumer (the STEP writer) needs no copy of the palette.
             */
            color: string;
            /**
             * Finish
             * @description The named finish (how the body is shaded), or 'custom'
             * @enum {string}
             */
            finish: "plastic" | "aluminium" | "steel" | "rubber" | "custom";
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
            material?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener") | null;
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
             * @description Material for THIS body only
             * @enum {string}
             */
            material: "steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener";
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
         * BomLine
         * @description One line of an assembly's bill of materials.
         *
         *     A BOM line GROUPS instances by the document they reference: ``quantity`` is
         *     the count of instances sharing this ``ref_document_id`` (within the line's
         *     parent for an indented line, across every level for a parts-only line),
         *     ``name`` is the referenced document's CURRENT name, and
         *     ``ref_document_kind`` is ``part`` or ``assembly``. In the top-level list a
         *     sub-assembly is one ``kind: "assembly"`` line; the indented and parts-only
         *     lists open it up (SolidWorks' three BOM types).
         *
         *     A referenced document that was DELETED while still instanced surfaces
         *     honestly, not silently: the line stays (its instances still exist and still
         *     count), with ``name`` null and ``missing`` true, so a client can flag the
         *     dangling reference rather than the read 500-ing or the quantity vanishing.
         */
        BomLine: {
            /**
             * Missing
             * @description True when the referenced document no longer exists (deleted while still instanced) — the line and its quantity are still reported so the dangling reference is visible, never silently dropped
             * @default false
             */
            missing: boolean;
            /**
             * Name
             * @description The referenced document's CURRENT name, or null when it has been deleted while still instanced (see `missing`)
             */
            name: string | null;
            /**
             * Opposite Hand
             * @description True on the line of a part's OPPOSITE-HAND versions (placed by component mirrors): a separate item from the part itself, named after it. Omitted when false.
             */
            opposite_hand?: boolean;
            /**
             * Quantity
             * @description Count of instances referencing this document: direct instances on a top-level line, instances inside the parent on an indented line, every placed occurrence on a parts-only line
             */
            quantity: number;
            /**
             * Ref Document Id
             * Format: uuid
             * @description The referenced part / sub-assembly document (the group key)
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @description 'part' or 'assembly' (a rigid sub-assembly)
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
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
         * CaseworkItem
         * @description One item a cabinet buys that is not a panel: banding or hardware.
         */
        CaseworkItem: {
            /**
             * Key
             * @enum {string}
             */
            key: "edge_banding" | "hinge" | "slide_12" | "slide_14" | "slide_16" | "slide_18" | "slide_20" | "slide_22" | "slide_24";
            /**
             * Kind
             * @enum {string}
             */
            kind: "banding" | "hinge" | "slide";
            /**
             * Materials
             * @description The materials it is listed and priced in.
             */
            materials: ("plywood" | "pvc" | "steel_1018")[];
            /**
             * Name
             * @description As listed, e.g. 'Drawer slides 22 in, pair'.
             */
            name: string;
            /**
             * Unit
             * @description How it is priced: banding per linear foot, hardware Each.
             * @enum {string}
             */
            unit: "each" | "linear_foot";
        };
        /**
         * CentreToCentreMeasurement
         * @description The distance between two hole centres, in the view.
         *
         *     ``orientation`` is the drafting choice the user makes by where they place the
         *     dimension: ``horizontal`` / ``vertical`` measure along the view's x / y axis (the
         *     hole-pattern pitch), ``aligned`` the straight distance between the centres.
         */
        CentreToCentreMeasurement: {
            /** @description First circular model edge (its centre) */
            a: components["schemas"]["EdgeSignature"];
            /** @description Second circular model edge (its centre) */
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
         * ChoiceInput
         * @description One of a fixed list of options (a direction, add or cut).
         */
        ChoiceInput: {
            /** Default */
            default: string;
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "choice";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /** Options */
            options: components["schemas"]["ChoiceOption"][];
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * ChoiceOption
         * @description One option of a choice input.
         */
        ChoiceOption: {
            /** Label */
            label: string;
            /** Value */
            value: string;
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
         *     ``b_sharp`` meet. It keeps a centre rectangle's diagonals on its corners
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
         * @description One drawn segment of a centre mark (final sheet-SVG space, mm).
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
         * @description A placed centre mark on a circle seen end-on (ISO 128-20 / ASME Y14.2).
         *
         *     A thin chain-style cross: a short dash crossing at the centre, a gap, then a long
         *     dash carried 3 mm past the circle on each of the four arms — or one continuous
         *     thin line per axis on a circle too small for the gap to read (ISO 128-24 permits
         *     it). The segments are explicit geometry, not a dash pattern, so SVG, PDF and DXF
         *     draw the same marks.
         *
         *     One mark per distinct centre: the rims of a through hole and a counterbore's two
         *     circles share one, sized to the largest. ``edge_index`` points into the view's
         *     ``edges`` (and the canonically-aligned evaluate edges) at the circle the mark
         *     stands for — a visible, dimensionable one where there is one — which is how the
         *     sheet turns a pick on the mark into the circle's signature.
         */
        ComposedCentreMark: {
            /**
             * Cx
             * @description Centre x (sheet-SVG mm)
             */
            cx: number;
            /**
             * Cy
             * @description Centre y (sheet-SVG mm, y-down)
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
             * @description Radius of the largest circle on this centre (mm)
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
         *     views and reports what it found here, in millimetres, and the serializers stamp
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
             * @description Where the section letter is stamped (text centre)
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
             * @description Measured layout diagnostics (audit N2): overlapping or sub-clearance view pairs, then any single view whose ink leaves the drafting border (off_sheet), each with millimetre numbers and a plain-language message. EMPTY for a clean sheet — additive, so a clean sheet composes byte-identically. Non-empty ⇒ the serializers stamp a banner on the print.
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
         * @description One piece of a dimension's text, centred on (dx, dy) from the text's centre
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
         *     ``edges``/``dimensions`` are empty. ``anchor`` is the view-centre in SVG space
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
            /** @description View-centre in SVG space */
            anchor: components["schemas"]["ComposedPoint"];
            /**
             * Centre Marks
             * @description Automatic centre marks, one per circle centre seen end-on (QA-DRAWING-CENTRE-MARKS); empty for a view with no circles.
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
         * ConcretePour
         * @description Set on a concrete body (a pour): the cut list lists its MEASURED volume
         *     in cubic yards and orders it with this allowance.
         */
        ConcretePour: {
            /**
             * Item
             * @description How it is bought: 'ready_mix' by the 1/4 yd³, or 'concrete_bag_80' in whole 80 lb bags of 0.60 ft³ (DECK-FOOTINGS).
             * @default ready_mix
             * @enum {string}
             */
            item: "ready_mix" | "concrete_bag_80";
            /**
             * One Delivery
             * @description Poured with the line's other pours from one delivery (DECK-FOOTINGS: a deck's piers, filled from one truck), so a ready-mix line rounds their sum up to 1/4 yd³ once, not each pour. Absent: each pour is its own delivery (FOUNDATION-TAKEOFF).
             * @default false
             */
            one_delivery: boolean;
            /**
             * Post Base
             * @description A pier footing under a post (DECK-FOOTINGS): the post base it lists, Each. Absent on every other pour.
             */
            post_base?: ("post_base_4x4" | "post_base_4x6" | "post_base_6x6") | null;
            /**
             * Waste Percent
             * @description Ordered over the net volume (percent), then rounded up to 1/4 yd³, or to whole bags.
             * @default 5
             */
            waste_percent: number;
        };
        /**
         * CountInput
         * @description A whole number of things (studs, rungs). Accepts a §20 expression that
         *     evaluates to a whole plain number.
         */
        CountInput: {
            /** Default */
            default: number;
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "count";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /** Maximum */
            maximum: number;
            /**
             * Minimum
             * @default 0
             */
            minimum: number;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * CustomFeature
         * @description ``{"type": "custom", "version": 1, "params": {...}}``: a plugin's feature.
         *
         *     Authored and stored like any feature, but NOT in :data:`Feature`: it never
         *     reaches geometry, which receives its expansion instead. Formulas drive
         *     numeric inputs only (``/inputs/<name>``).
         */
        CustomFeature: {
            /**
             * Expressions
             * @description Formulas driving numbers in `params`: a JSON pointer into `params` (e.g. `/distance_mm`) to an expression over the part's parameters (e.g. `D/2 + 1`). The pointer must name an int or float field. Documents stores the resolved number at each pointer on every write, and clears this before evaluation, so geometry receives numbers only. Null (omitted) when every field is a plain number.
             */
            expressions?: {
                [key: string]: string;
            } | null;
            params: components["schemas"]["CustomParamsV1"];
            /**
             * Suppressed
             * @description Feature suppress flag: when True a tree rebuild SKIPS this feature and downstream features rebuild off the last non-suppressed body (BACKLOG feature suppress). Additive-optional — absent reads False, no param_version bump.
             */
            suppressed?: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "custom";
            /**
             * Version
             * @constant
             */
            version: 1;
        };
        /**
         * CustomParamsV1
         * @description A custom feature: the plugin it is pinned to, its inputs, and the last
         *     expansion. Documents expands it on every write and evaluation; geometry
         *     only receives base features (RESEARCH §23). A server without the plugin
         *     (or the pinned version) rebuilds the stored expansion, read-only.
         */
        CustomParamsV1: {
            /**
             * Expansion
             * @description The last expansion, written by documents; a request may omit it.
             */
            expansion?: components["schemas"]["ExpandedMember"][] | null;
            /**
             * Inputs
             * @description Input name -> value, validated against the pinned manifest.
             */
            inputs: {
                [key: string]: number | string | components["schemas"]["FeatureRef"] | components["schemas"]["FeatureRef"][] | string[] | {
                    [key: string]: number | string;
                }[];
            };
            /** Plugin Id */
            plugin_id: string;
            /**
             * Plugin Version
             * @description The pinned plugin version; updating it is an explicit edit.
             */
            plugin_version: string;
        };
        /**
         * CutListLine
         * @description One line: pieces with the same system, member, profile, material and
         *     length; or window or door units of one size and material.
         */
        CutListLine: {
            /**
             * Area Mm2
             * @description A sheet line's net area (mm^2): its panels' faces, openings cut out. Null for lumber.
             */
            area_mm2?: number | null;
            /**
             * Bags
             * @description A bagged concrete line's order (DECK-FOOTINGS): the net volume plus waste_percent over 0.60 ft³ an 80 lb bag, rounded up to whole bags; also its stock_quantity, priced Each. Absent otherwise.
             */
            bags?: number | null;
            /**
             * Casework
             * @description A casework item line (CASEWORK): 'edge_banding' (its total length in length_mm, bought in whole feet, stock_quantity), 'hinge' or a 'slide_<n>' pair (Each, quantity pieces). Its price-book key; absent on every other line.
             */
            casework?: ("edge_banding" | "hinge" | "slide_12" | "slide_14" | "slide_16" | "slide_18" | "slide_20" | "slide_22" | "slide_24") | null;
            /**
             * Classification
             * @enum {string}
             */
            classification: "member" | "matched" | "unclassified";
            /**
             * Cuts Mm
             * @description A nested line's pieces (mm), longest first; absent on every other line.
             */
            cuts_mm?: number[] | null;
            /**
             * Extended Price Cents
             * @description unit_price_cents x stock_quantity, on every line, so a row multiplies out; null when unpriced.
             */
            extended_price_cents: number | null;
            /**
             * Item
             * @description A foundation line (SLAB): 'concrete' (its pours, by volume), 'rebar' (runs of one length, bought in 20 ft sticks: stock_quantity), or 'anchor_bolt', 'foundation_vent', 'access_door' or 'post_base' (Each, quantity pieces; a vent or door's size in its member, 'Vent 16 x 8'). Null otherwise.
             */
            item?: ("concrete" | "rebar" | "anchor_bolt" | "foundation_vent" | "access_door" | "post_base") | null;
            /**
             * Length Mm
             * @description Measured length of each piece; for a sheet line, the sheet's length.
             */
            length_mm: number;
            /**
             * Material
             * @description Library material, or null.
             */
            material: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener") | null;
            /**
             * Member
             * @description Member role title (e.g. 'Joist'); null when the body is not a plugin member.
             */
            member: string | null;
            /**
             * Nested
             * @description True for trim nested on stock (ROOFING: casing, corner boards, fascia, rake boards): the line's pieces (cuts_mm) are cut from stock_quantity sticks of stock_length_ft, a 1/8 in kerf at each cut, longest first; length_mm is its longest piece, total_length_mm their sum and waste_mm the sticks' offcut. Omitted when false.
             */
            nested?: boolean;
            /**
             * Offcut Area Mm2
             * @description A sheet line's offcut (mm^2): its sheets' area less its net area (the offcuts and the openings cut out). Null for lumber, or for panels no sheet covers.
             */
            offcut_area_mm2?: number | null;
            /**
             * One Piece
             * @description True when each piece is one stock length, never spliced: a member that spans between bearings (a joist, rafter, header or beam) or a column (NO-SPLICE-SPANS). Omitted when false.
             */
            one_piece?: boolean;
            /**
             * Order Yd3
             * @description A ready-mix line's order (yd³): each pour's net volume plus waste_percent, rounded up to 1/4 yd³ (a delivery each), summed; its unit price is per yd³ and its extended price that times this. Null otherwise (a bagged line orders `bags`).
             */
            order_yd3?: number | null;
            /**
             * Price Unit
             * @description Which entry priced the line: 'each' for its stock length, else 'linear_foot', else 'board_foot'; null when unpriced.
             */
            price_unit: ("each" | "linear_foot" | "board_foot" | "cubic_yard" | "square") | null;
            /**
             * Profile
             * @description Section or sheet product as sold (e.g. '2x10', '7/16 OSB'); null when unclassified.
             */
            profile: string | null;
            /** Quantity */
            quantity: number;
            /**
             * Roofing
             * @description A roofing line (ROOFING): its item's price-book key. Shingles and underlayment list the deck's measured net area in area_mm2 and order stock_quantity bundles or rolls with waste_percent over; drip edge lists its runs' total_length_mm in 10 ft sticks (stock_length_ft), each run lapped 2 in; starter and ridge cap their total_length_mm in whole feet (stock_quantity). Absent on every other line.
             */
            roofing?: ("shingle_architectural" | "underlayment_synthetic" | "drip_edge" | "shingle_starter" | "ridge_cap") | null;
            /**
             * Section Mm
             * @description Measured section (mm): [thickness, width], smaller first; for a sheet line, [thickness, the sheet's width].
             */
            section_mm: number[];
            /**
             * Sheet
             * @description A sheet line's sheet ('4x8', '4x9', '4x10', '4x12'): the shortest that covers each of its panels; null for lumber, or for panels no sheet covers.
             */
            sheet?: ("4x8" | "4x9" | "4x10" | "4x12") | null;
            /**
             * Siding
             * @description A siding line (SIDING-TRIM): its product's price-book key. Its bodies' measured net area is area_mm2, and stock_quantity orders it with waste_percent over in whole boards of stock_length_ft (length_mm a board's) or, with no stock length, squares of 100 ft². Absent on every other line.
             */
            siding?: ("fibre_cement_lap_8_25" | "vinyl_d4" | "cedar_bevel_1_2x8") | null;
            /**
             * Stock Length Ft
             * @description Shortest standard stock that covers the piece (ft); null for a piece that is not lumber, or is spliced (stock_pieces_ft), or is longer than any stock it may be bought in (stock_note).
             */
            stock_length_ft: number | null;
            /**
             * Stock Note
             * @description Why a lumber line has no stock, when it is longer than any it may be bought in ('One piece, longer than 24 ft stock: a joist is not spliced'); absent otherwise.
             */
            stock_note?: string | null;
            /**
             * Stock Pieces Ft
             * @description The stock pieces ONE piece of the line is cut from (ft), longest first: [16] for one stock length, [12, 12] for a member spliced from two 12 ft pieces (longer than the longest stock); null with no stock.
             */
            stock_pieces_ft?: number[] | null;
            /**
             * Stock Quantity
             * @description Stock units bought for the line (the CSV's Stock qty): one per piece (until pieces are nested), a spliced piece's stock_pieces_ft counting as ONE set; for a sheet line, the sheets its panels are cut from (each panel a sheet unless an earlier offcut covers it whole); null with no stock length or sheet.
             */
            stock_quantity: number | null;
            /**
             * System
             * @description The group the line is listed under (Floor, Walls, Roof, Sheathing, ...): its members' plugin's system; a structural sheet good is 'sheathing', gypsum board 'walls' and a cabinet panel 'casework'; a body that is no plugin member is 'other'.
             * @enum {string}
             */
            system: "foundation" | "floor" | "walls" | "roof" | "sheathing" | "siding" | "deck" | "stairs" | "frame" | "casework" | "other";
            /**
             * Total Length Mm
             * @description quantity x length; for a sheet line, the sheets' lengths (stock_quantity x length).
             */
            total_length_mm: number;
            /**
             * Unit
             * @description A window or door unit line (OPENING-UNITS): 'window' or 'door', its profile the call size ('3040'), one stock unit per piece, priced Each; null for lumber and sheets.
             */
            unit?: ("window" | "door") | null;
            /**
             * Unit Key
             * @description A unit line's price-book key ('window_3040'); null for a custom size, or a line that is not a unit.
             */
            unit_key?: string | null;
            /**
             * Unit Price Cents
             * @description Price of ONE stock unit (see stock_quantity) in the book's currency's cents: one stock piece, one splice set (its pieces summed, each rounded once) or one sheet. Null (blank, never 0) when the book has no price for the line or the line has no stock.
             */
            unit_price_cents: number | null;
            /**
             * Volume Mm3
             * @description A concrete line's net volume (mm^3), measured; null otherwise.
             */
            volume_mm3?: number | null;
            /**
             * Waste Mm
             * @description Offcut of each piece from its stock (mm), a splice's pieces summed; null with no stock.
             */
            waste_mm: number | null;
            /**
             * Waste Percent
             * @description A concrete line's waste allowance (percent); null otherwise.
             */
            waste_percent?: number | null;
        };
        /**
         * CutListMissing
         * @description A part the assembly still places but that was deleted: its pieces
         *     cannot be measured, so the list says so instead of dropping them.
         */
        CutListMissing: {
            /**
             * Quantity
             * @description Placements of the deleted part.
             */
            quantity: number;
            /**
             * Ref Document Id
             * Format: uuid
             */
            ref_document_id: string;
        };
        /**
         * CutListResponse
         * @description A part's or an assembly's cut list (``GET .../cut-list``).
         */
        CutListResponse: {
            /**
             * Currency
             * @description The price book's ISO 4217 code.
             * @constant
             */
            currency: "USD";
            /**
             * Document Id
             * Format: uuid
             */
            document_id: string;
            /**
             * Document Kind
             * @enum {string}
             */
            document_kind: "part" | "assembly";
            /**
             * Length Unit
             * @description The document's display unit (the CSV is written in it).
             * @enum {string}
             */
            length_unit: "mm" | "cm" | "m" | "in" | "ft";
            /** Lines */
            lines?: components["schemas"]["CutListLine"][];
            /**
             * Missing
             * @description Deleted parts an assembly still places: not measured, listed so the cut list is not silently short.
             */
            missing?: components["schemas"]["CutListMissing"][];
            /** Name */
            name: string;
            /**
             * Total Price Cents
             * @description Sum of the priced lines' extended prices (cents); null when no line is priced.
             */
            total_price_cents: number | null;
            /**
             * Total Quantity
             * @description The Pieces total: every line's quantity but edge banding's, so each body once and each item bought Each (hardware, units, bolts, vents) by its count. A banding line's quantity re-counts the panels it bands, and it is bought by the foot (CASEWORK-B10).
             */
            total_quantity: number;
            /**
             * Unclassified
             * @description How many pieces matched no profile.
             */
            unclassified: number;
            /**
             * Unpriced Lines
             * @description Lines with no price (no entry, or no stock length): the total leaves them out.
             */
            unpriced_lines: number;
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
         * @description Right circular cylinder (mm): base disc centred at the origin in the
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
         *     provenance), so this schema is a pure additive sibling: it destabilises no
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
         *     stable across rebuilds, independent of OCCT's face parametrisation.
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
         *     ``sketch`` is a whole-feature :class:`FeatureRef` (it materialises into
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
         * DependencyConflictEnvelope
         * @description A dependency 409 as it appears on the wire (the standard envelope).
         *
         *     Declared as the documented 409 model of the delete routes so it reaches
         *     ``packages/contracts`` and therefore the generated TS client — the register
         *     then reads ``details.dependents`` as a TYPE rather than narrowing an
         *     ``unknown``.
         */
        DependencyConflictEnvelope: {
            error: components["schemas"]["DependencyConflictError"];
        };
        /**
         * DependencyConflictError
         * @description The ``error`` member of a dependency 409, with typed ``details``.
         *
         *     Mirrors the py-kit envelope (:mod:`py_kit.errors`) rather than redefining
         *     it: same ``code``/``message``/``details``/``request_id`` members, with
         *     ``details`` narrowed from "anything" to :class:`DocumentDependents` for this
         *     one documented status.
         */
        DependencyConflictError: {
            /**
             * Code
             * @description 'part_has_dependents' / 'assembly_has_dependents' — the machine code a client branches on
             */
            code: string;
            details: components["schemas"]["DocumentDependents"];
            /**
             * Message
             * @description Human summary; the register shows the list, not this
             */
            message: string;
            /**
             * Request Id
             * @description Correlation id of the refused request
             */
            request_id?: string | null;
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
         * DimensionCreate
         * @description Add a dimension to a view (append at the tip; design §3).
         *
         *     ``dimension`` is the discriminated :data:`Dimension` union; its geometry
         *     references (via :class:`~loft_wire.features.EdgeSignature`) resolve
         *     against the view's referenced body geometry-side. ``order_index`` is stable
         *     per sheet, appended at the tip.
         */
        DimensionCreate: {
            /**
             * Dimension
             * @description The dimension (discriminated on `type`)
             */
            dimension: components["schemas"]["LinearDimensionParams"] | components["schemas"]["DiameterDimensionParams"] | components["schemas"]["RadiusDimensionParams"] | components["schemas"]["AngularDimensionParams"] | components["schemas"]["HoleCalloutDimensionParams"];
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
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
         * DimensionMutationResponse
         * @description Result of a single-dimension mutation: the dimension + the new version.
         */
        DimensionMutationResponse: {
            dimension: components["schemas"]["DimensionResponse"];
            /** Doc Version */
            doc_version: number;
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
            /** @description Where `text_pos` would be if the sheet were large enough; set while a smaller sheet holds it at the border, so a larger one puts it back. */
            text_home?: components["schemas"]["SheetPoint"] | null;
            /** @description Where the text sits from what it measures: millimetres of paper (x right, y down) from the circle's centre, from an angle's corner, or from where a linear value sits by itself. It follows the view when the view moves or changes scale, and wins over `text_pos`, which is a fixed point of the sheet. */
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
         * DimensionResponse
         * @description A dimension as stored, with its params envelope reassembled (design §3).
         */
        DimensionResponse: {
            /** Dimension */
            dimension: components["schemas"]["LinearDimensionParams"] | components["schemas"]["DiameterDimensionParams"] | components["schemas"]["RadiusDimensionParams"] | components["schemas"]["AngularDimensionParams"] | components["schemas"]["HoleCalloutDimensionParams"];
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Order Index
             * @description Stable per-sheet order (dense 0..n-1)
             */
            order_index: number;
            /**
             * Sheet Id
             * Format: uuid
             */
            sheet_id: string;
            /**
             * View Id
             * Format: uuid
             */
            view_id: string;
        };
        /**
         * DimensionTextEdit
         * @description Attach a dimension's hand-placed text to what it measures.
         */
        DimensionTextEdit: {
            /**
             * Dimension Id
             * Format: uuid
             */
            dimension_id: string;
            /** @description `DimensionPlacement.text_offset`; replaces its `text_pos` */
            text_offset: components["schemas"]["SheetPoint"];
        };
        /**
         * DimensionUpdate
         * @description Replace a dimension's definition: the whole of it, so that sending back the
         *     one it replaced undoes the edit. Its type and view stay as they are.
         */
        DimensionUpdate: {
            /**
             * Dimension
             * @description The dimension (discriminated on `type`)
             */
            dimension: components["schemas"]["LinearDimensionParams"] | components["schemas"]["DiameterDimensionParams"] | components["schemas"]["RadiusDimensionParams"] | components["schemas"]["AngularDimensionParams"] | components["schemas"]["HoleCalloutDimensionParams"];
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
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
         * DocumentDependent
         * @description One document that references the document a caller tried to delete.
         *
         *     ``name`` is carried beside the id on purpose: the caller is a person who
         *     filed these documents by name, and a 409 that answered "referenced by
         *     a4f1…-b2" would be technically complete and practically useless.
         */
        DocumentDependent: {
            /**
             * Id
             * Format: uuid
             * @description The REFERENCING document's id
             */
            id: string;
            /**
             * Kind
             * @description How it references: 'assembly' (an instance) or 'drawing' (a view)
             * @enum {string}
             */
            kind: "assembly" | "drawing";
            /**
             * Name
             * @description Its name, as filed — for the refusal message
             */
            name: string;
        };
        /**
         * DocumentDependents
         * @description The ``details`` payload of a dependency 409 — the full referent list.
         *
         *     A LIST, never a count: the point of refusing is that the caller can go and
         *     re-point or remove those references, which needs their names. Ordered
         *     assemblies-then-drawings, each alphabetical, so the message is stable
         *     between two identical refusals.
         */
        DocumentDependents: {
            /**
             * Dependents
             * @description Every document still referencing the delete target; never empty (no dependents means no conflict was raised)
             */
            dependents: components["schemas"]["DocumentDependent"][];
        };
        /**
         * DocumentMove
         * @description File a document into a folder. ``folder_id: null`` un-files it.
         *
         *     Applies to a part, an assembly or a drawing (one DTO — the verb is identical
         *     and only the route differs). Filing is NOT a document edit: it does not bump
         *     the document's concurrency counter and does not move ``updated_at``, so the
         *     register's LAST WORKED column keeps meaning "someone worked on it" rather
         *     than "someone tidied up". Same reasoning as the last-evaluate record write.
         */
        DocumentMove: {
            /**
             * Folder Id
             * @description The destination folder — must be the caller's own and OF THIS DOCUMENT'S KIND — or null to leave the document unfiled at the root of its drawer. Required; null is an explicit destination.
             */
            folder_id: string | null;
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
         * DrawingBomLine
         * @description One NUMBERED line of a drawing's bill of materials (design §7 BOM).
         *
         *     The shipped assembly :class:`~loft_wire.assemblies.IndentedBomLine` (group
         *     key + resolved name + `missing` + quantity, and the outline ``item`` /
         *     ``level`` / ``total_quantity``, reused VERBATIM — no parallel taxonomy)
         *     plus the one thing a *drawing* adds: the ``item_number`` a balloon stamps.
         *     ``item`` is the full number shown ('4' or '4.3' in the indented structure);
         *     ``item_number`` is its last part, the number within the parent line. On a
         *     top-level or parts-only line ``level`` is 0 and ``item`` is
         *     ``str(item_number)``.
         *
         *     ``item_number`` is **derived**, not authored: lines are numbered 1..n in the
         *     order each referenced document FIRST appears in the assembly's stable instance
         *     ``order_index``. It is therefore a pure function of the assembly graph — two
         *     reads of an unchanged assembly number identically, and a part RENAME (which
         *     re-sorts the name-ordered assembly BOM) leaves every number untouched.
         */
        DrawingBomLine: {
            /**
             * Item
             * @description Outline item number: '2' at the top level, '2.1' for the first line inside item 2
             */
            item: string;
            /**
             * Item Number
             * @description 1-based item number within the parent line, DERIVED from the assembly's stable instance order (first appearance of this referenced document) — never stored on the drawing, so it can never drift from the assembly
             */
            item_number: number;
            /**
             * Level
             * @description Nesting depth; 0 = a top-level line
             */
            level: number;
            /**
             * Missing
             * @description True when the referenced document no longer exists (deleted while still instanced) — the line and its quantity are still reported so the dangling reference is visible, never silently dropped
             * @default false
             */
            missing: boolean;
            /**
             * Name
             * @description The referenced document's CURRENT name, or null when it has been deleted while still instanced (see `missing`)
             */
            name: string | null;
            /**
             * Opposite Hand
             * @description True on the line of a part's OPPOSITE-HAND versions (placed by component mirrors): a separate item from the part itself, named after it. Omitted when false.
             */
            opposite_hand?: boolean;
            /**
             * Quantity
             * @description Count of instances referencing this document: direct instances on a top-level line, instances inside the parent on an indented line, every placed occurrence on a parts-only line
             */
            quantity: number;
            /**
             * Ref Document Id
             * Format: uuid
             * @description The referenced part / sub-assembly document (the group key)
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @description 'part' or 'assembly' (a rigid sub-assembly)
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
            /**
             * Total Quantity
             * @description How many of this line the whole assembly holds: quantity multiplied by every parent line's quantity
             */
            total_quantity: number;
        };
        /**
         * DrawingBomResponse
         * @description A drawing sheet's bill of materials — the item list a balloon numbers (§7).
         *
         *     A pure READ MODEL (no table, no migration): the sheet's single source document
         *     (the enforced one-sheet-one-source invariant, §2.2) must be an ASSEMBLY, and its
         *     DIRECT instances are rolled up into numbered :class:`DrawingBomLine` s. TOP
         *     LEVEL — the assembly BOM's ``lines`` (SolidWorks' default drawing parts list):
         *     a rigid sub-assembly instance is one ``kind: "assembly"`` line.
         *
         *     A sheet drafting a PART has no bill of materials: that is a typed
         *     ``drawing_bom_source_not_assembly`` 422, not a 200 with an empty list — an empty
         *     BOM would read as "this assembly has no parts", which is a different and false
         *     statement (the honest-degradation posture the whole drawings pillar takes).
         *
         *     ``assembly_version`` is the source assembly's ``doc_version`` AT READ TIME. v1
         *     tracks the assembly TIP (§2.3), so this is the staleness handle: a client that
         *     balloons a sheet and later reads a different ``assembly_version`` knows the item
         *     list may have renumbered, without the numbers themselves ever having been stored
         *     and gone quietly wrong.
         */
        DrawingBomResponse: {
            /**
             * Assembly Id
             * Format: uuid
             * @description The assembly this sheet drafts
             */
            assembly_id: string;
            /**
             * Assembly Version
             * @description The source assembly's `doc_version` at read time — the staleness handle for a tip-tracking (unpinned) view, §2.3
             */
            assembly_version: number;
            /**
             * Drawing Id
             * Format: uuid
             */
            drawing_id: string;
            /**
             * Lines
             * @description The numbered lines in the sheet's structure: one per directly-referenced document (top_level), those with every sub-assembly's lines beneath it, depth first (indented), or one per part at every level (parts_only). Derived `item` order; an assembly with no instances yields an empty list
             */
            lines?: components["schemas"]["DrawingBomLine"][];
            /**
             * Sheet Id
             * Format: uuid
             * @description The sheet whose source was rolled up
             */
            sheet_id: string;
            /**
             * Structure
             * @description The structure the `lines` are in: the sheet's stored `parts_list_structure`
             * @enum {string}
             */
            structure: "top_level" | "indented" | "parts_only";
            /**
             * Total Instances
             * @description Sum of the top-level quantities (direct-instance count)
             */
            total_instances: number;
            /**
             * Total Parts
             * @description Every placed part at every level (the parts-only total)
             */
            total_parts: number;
            /**
             * Unresolved Patterns
             * @description Hole-driven component patterns whose count could not be resolved: only their seeds are counted. Omitted while empty.
             */
            unresolved_patterns?: string[];
        };
        /**
         * DrawingCreate
         * @description Create a drawing owned by the calling user (design §2.1).
         */
        DrawingCreate: {
            /**
             * Folder Id
             * @description File it into this folder on creation, or null (the default) to leave it unfiled at the root of its drawer. Present so filing inside a folder is ONE call: a create-then-move pair could fail between the two and leave the document somewhere the user did not put it. Must be the caller's own folder OF THIS DOCUMENT'S KIND.
             */
            folder_id?: string | null;
            /**
             * Name
             * @description Drawing name; unique per FOLDER (#WS2), whitespace-trimmed, 1-200 characters
             */
            name: string;
        };
        /**
         * DrawingDimensionInput
         * @description A dimension to MEASURE against a view in a drawing-evaluate request (§3/§5).
         *
         *     The evaluate-request analogue of a persisted :class:`DimensionResponse`: it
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
         * DrawingListResponse
         * @description The caller's drawings, oldest first (wrapper leaves room for paging).
         */
        DrawingListResponse: {
            /** Drawings */
            drawings: components["schemas"]["DrawingResponse"][];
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
         * DrawingResponse
         * @description A drawing header as stored — identity, ownership, and its OCC token.
         */
        DrawingResponse: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Doc Version
             * @description Monotonic optimistic-concurrency counter (design §2.1)
             */
            doc_version: number;
            /**
             * Folder Id
             * @description The folder this document is filed in, or null when it is UNFILED (at the root of its drawer). Null is a real state, not a missing value — see loft_wire.folders. Changed only by the document's `/move` route, which is not a document edit: it moves neither the concurrency counter nor `updated_at`.
             */
            folder_id?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Owner Id
             * Format: uuid
             * @description Owning user id (gateway-verified)
             */
            owner_id: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * DrawingTreeResponse
         * @description A drawing plus its full sheet → view/dimension/annotation tree + OCC token.
         *
         *     The read model a client renders (design §2.2): the drawing header, its sheets
         *     in ``order_index`` order (each with its views/dimensions/annotations in
         *     ``order_index`` order), and the ``doc_version`` the client echoes as its next
         *     ``expected_version``.
         */
        DrawingTreeResponse: {
            /**
             * Can Redo
             * @description True when a later history snapshot exists to restore
             * @default false
             */
            can_redo: boolean;
            /**
             * Can Undo
             * @description True when an earlier history snapshot exists to restore
             * @default false
             */
            can_undo: boolean;
            /**
             * Doc Version
             * @description Echoed OCC token (== drawing.doc_version)
             */
            doc_version: number;
            drawing: components["schemas"]["DrawingResponse"];
            /**
             * Sheets
             * @description The drawing's sheets in order_index order, bounded by MAX_DRAWING_SHEETS (work bound, audit H5 — every drawing read serializes the whole tree). documents refuses to persist past the ceiling (`sheet_limit_exceeded` 422), so the bound can never make a stored drawing unreadable.
             */
            sheets: components["schemas"]["SheetContent"][];
        };
        /**
         * DrawingUndoRedoRequest
         * @description Restore the adjacent drawing history snapshot.
         *
         *     Undo/redo ARE document edits: each bumps ``doc_version`` under the same
         *     guard as every other drawing write (stale → 422 ``stale_drawing_version``),
         *     and the response is the restored tree with every id preserved verbatim. At
         *     a boundary the op is a clean no-op: 200 with the current tree.
         */
        DrawingUndoRedoRequest: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
        };
        /**
         * DrawingUpdate
         * @description Rename a drawing. Bumps ``doc_version`` (any mutation bumps — §2.1).
         */
        DrawingUpdate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard: the doc_version the client last saw; a stale value is rejected 422 (design §2.1)
             */
            expected_version: number;
            /**
             * Name
             * @description New drawing name
             */
            name: string;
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
         *     through its centre, pointing out of the face it bounds).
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
         * EdgeBanding
         * @description The banding one panel carries: its banded edges' total length and the
         *     banding's material.
         */
        EdgeBanding: {
            /** Length Mm */
            length_mm: number;
            /**
             * Material
             * @enum {string}
             */
            material: "plywood" | "pvc";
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
         *     picked face is (history name first, then the signature tiers); when the
         *     face itself is gone, its stored plane is used.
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
         *     So the identity an edge lacks in itself, it borrows from its neighbours: this
         *     field stores the two adjacent planar faces' full
         *     :class:`PlanarFaceSignature`\ s, canonically ordered, and the resolver's tier
         *     3 re-resolves THEM through the face matcher and takes the edge they share.
         *
         *     OPTIONAL, for the same dual-read reason as the ``outer_*`` face fields: every
         *     edge selector persisted before this field existed must keep resolving, and it
         *     does — tiers 1 and 2 are untouched, and tier 3 simply does not fire for a
         *     signature that carries no adjacency. Emitted by the pick side (the selection
         *     overlay) from 2026-09-18 on, and ONLY when the edge has exactly two DISTINCT
         *     PLANAR neighbours: a cylinder's seam (one face twice), a non-manifold edge, or
         *     any edge bounded by a curved face carries no adjacency and is honestly left
         *     without it rather than given a partial one.
         */
        EdgeSignature: {
            /**
             * Adjacent Faces
             * @description The two PLANAR faces this edge bounds, canonically ordered by (normal, centroid) — the identity the edge's own absolute coordinates lose when a dimension edit RESIZES the part (topological-naming §14). The resolver's tier 3 re-resolves both through the four-tier face matcher and takes the edge they share, requiring exactly one. Absent on selectors authored before 2026-09-18, and on any edge without exactly two distinct planar neighbours; tier 3 then does not fire and the older tiers are unchanged.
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
         * @description The perpendicular distance from a straight edge to a hole centre, in the view.
         *
         *     The hole-position dimension: the plate's left edge to the hole's centre. Measured
         *     in the VIEW PLANE (the module docstring says why), perpendicular to the edge as
         *     the view draws it, so a vertical edge gives a horizontal dimension and a
         *     horizontal edge a vertical one — the Fusion behaviour for a line-to-point
         *     dimension. An edge seen end-on in the view has no direction there, and is refused
         *     as ``dimension_not_placeable`` rather than measured.
         */
        EdgeToCentreMeasurement: {
            /** @description The circular model edge (a hole rim) whose CENTRE is measured to */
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
        "EvaluateAssemblyRequest-Input": {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Instances
             * @description The assembly's instances (result order preserved), bounded by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)
             */
            instances: components["schemas"]["EvaluatedInstance-Input"][];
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
        "EvaluateAssemblyRequest-Output": {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Instances
             * @description The assembly's instances (result order preserved), bounded by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)
             */
            instances: components["schemas"]["EvaluatedInstance-Output"][];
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
             * In Context
             * @description Each in-context link whose context is this assembly (ASM-A3-IN-CONTEXT): resolved, or why not. The meshes above already use the resolved values. Omitted while empty.
             */
            in_context?: components["schemas"]["InContextStatus"][];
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
             * @description Dimensions to measure against the evaluated body, each tagged with its view (design §3/§5), bounded by MAX_DRAWING_DIMENSIONS (work bound, audit G2). Empty (the default) → no measurement and the response is projected edges only, byte-for-byte the slice-#3 behaviour (fully backward-compatible).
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
         *     body (a strict-prefix feature failure or a body-less tree): there is nothing to
         *     project, so ``views`` is empty and the failing feature's error rides here (the
         *     single-part analogue of the assembly per-instance ``no_body``). A feature/HLR
         *     failure is a 200 with a typed error, never a 500 — the py-kit error envelope
         *     stays reserved for transport/validation failures of this call itself.
         */
        EvaluateDrawingViewsResult: {
            /**
             * Dimensions
             * @description One measured result per requested dimension, in request order (design §3/§5). Empty when no dimensions were requested or when `part_error` is set (no body to measure against).
             */
            dimensions?: components["schemas"]["MeasuredDimensionResult"][];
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
         *     Documents applies the rollback bar BEFORE sending: geometry receives
         *     exactly the prefix to evaluate and never needs to know rollback exists.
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
             * @description The part tree_version documents composed this request from. Echoed back verbatim on the result, where it is the PROVENANCE stamp of the returned body (EvaluateTreeResult.tree_version) as well as a cache/correlation key.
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
             * @description Which feature the artifact reflects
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
        "EvaluatedInstance-Input": {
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
            sub_assembly?: components["schemas"]["EvaluateAssemblyRequest-Input"] | null;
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
        "EvaluatedInstance-Output": {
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
            sub_assembly?: components["schemas"]["EvaluateAssemblyRequest-Output"] | null;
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
         * ExpandedMember
         * @description One base feature a custom feature expanded to, as stored with it.
         */
        ExpandedMember: {
            /** Feature */
            feature: components["schemas"]["DatumFeature"] | components["schemas"]["SketchFeature"] | components["schemas"]["Sketch3DFeature"] | components["schemas"]["ExtrudeFeature"] | components["schemas"]["RevolveFeature"] | components["schemas"]["SweepFeature"] | components["schemas"]["PipeFeature"] | components["schemas"]["RibFeature"] | components["schemas"]["LoftFeature"] | components["schemas"]["FilletFeature"] | components["schemas"]["ChamferFeature"] | components["schemas"]["ShellFeature"] | components["schemas"]["DraftFeature"] | components["schemas"]["HoleFeature"] | components["schemas"]["PatternFeature"] | components["schemas"]["MirrorFeature"] | components["schemas"]["ImportFeature"] | components["schemas"]["SheetMetalBaseFlangeFeature"] | components["schemas"]["SheetMetalEdgeFlangeFeature"] | components["schemas"]["SheetMetalHemFeature"] | components["schemas"]["SheetMetalCornerReliefFeature"] | components["schemas"]["BooleanFeature"];
            /**
             * Id
             * Format: uuid
             * @description loft_wire.plugins.member_id(<feature-id>, role, index, name): the stable id geometry builds, results and picks name this member by.
             */
            id: string;
            /**
             * Index
             * @description n within role.
             */
            index: number;
            metadata?: components["schemas"]["MemberMetadata"] | null;
            /**
             * Name
             * @description The member's stable name within its role (`slot/8`, `end`), when the plugin names it by its place in a layout rather than by its ordinal (loft.wall and loft.deck 1.1.0); absent on members named by index.
             */
            name?: string | null;
            /**
             * Role
             * @description The manifest role this member takes.
             */
            role: string;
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
         *     assembly's per-occurrence ids are canonicalised, and 3MF's per-object UUIDs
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
             * @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, metres and Y-up per the glTF spec - the same payload the viewport is served)
             * @enum {string}
             */
            format: "step" | "stl" | "3mf" | "glb";
            /**
             * Instances
             * @description The assembly's instances (result order preserved), bounded by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)
             */
            instances: components["schemas"]["EvaluatedInstance-Input"][];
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
             * @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, metres and Y-up per the glTF spec - the same payload the viewport is served)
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
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behaviour / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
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
             * @description DEPRECATED, read-only legacy: kept so stored extrudes load and rebuild unchanged; creating or changing it is refused with `extrude_twist_deprecated` (use a Sweep's `twist_angle_deg`). Twist over the whole extrusion distance (degrees). The profile rotates uniformly about the twist axis as it travels, a true helical sweep. Positive is RIGHT-HANDED about the extrusion direction (a right-hand helix whichever way `direction` points); negative is left-handed. None (the default), 0, or any |twist| below 1e-9 deg is NO twist: it is normalised to absent, and the extrude is a plain prism, byte-identical to one with no twist. A twist too tight for the profile, or with too many turns for it to build in reasonable time, is a `twist_failed` rebuild error.
             */
            twist_angle_deg?: number | null;
            /** @description DEPRECATED with `twist_angle_deg` (read-only legacy). Where the twist axis pierces the sketch plane, in the profile sketch's own (x, y) mm; the axis runs parallel to the extrusion direction. None is the sketch origin; dropped when there is no twist. */
            twist_center?: components["schemas"]["Point2D"] | null;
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
         * FastenerCatalog
         * @description The library (``GET /api/v1/fasteners``): served so no client holds a
         *     second copy of the table.
         */
        FastenerCatalog: {
            /** Holes */
            holes: components["schemas"]["FastenerHoleSizes"][];
            /** Types */
            types: components["schemas"]["FastenerTypeInfo"][];
        };
        /**
         * FastenerHole
         * @description One hole to put a fastener in.
         */
        FastenerHole: {
            /** @description The hole's rim (`circle_centre`): the fastener seats on the face around it, its head on the side that face looks to. `flip` puts the head on the other side. */
            origin: components["schemas"]["JointOrigin"];
            /** @description Where the preview solved the fastener, so it does not jump; the joint decides in any case. */
            placement?: components["schemas"]["Placement"] | null;
        };
        /**
         * FastenerHoleSizes
         * @description The holes made for one thread size: what the dialog reads a picked
         *     hole's diameter against.
         */
        FastenerHoleSizes: {
            /**
             * Clearance Coarse Mm
             * @description ISO 273, coarse
             */
            clearance_coarse_mm: number;
            /**
             * Clearance Fine Mm
             * @description ISO 273, fine
             */
            clearance_fine_mm: number;
            /**
             * Clearance Medium Mm
             * @description ISO 273, medium
             */
            clearance_medium_mm: number;
            /** Nominal Diameter Mm */
            nominal_diameter_mm: number;
            /** Pitch Mm */
            pitch_mm: number;
            /**
             * Size
             * @enum {string}
             */
            size: "m3" | "m4" | "m5" | "m6" | "m8" | "m10" | "m12";
            /**
             * Tapped Max Mm
             * @description Largest 6H bore (ISO 965-2)
             */
            tapped_max_mm: number;
            /**
             * Tapped Min Mm
             * @description Smallest 6H bore (ISO 965-2)
             */
            tapped_min_mm: number;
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
         * FastenerInsert
         * @description ``POST /api/v1/assemblies/{id}/fasteners``.
         */
        FastenerInsert: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard on the assembly's doc_version
             */
            expected_version: number;
            fastener: components["schemas"]["FastenerSpec"];
            /** Holes */
            holes: components["schemas"]["FastenerHole"][];
        };
        /** FastenerInsertResponse */
        FastenerInsertResponse: {
            graph: components["schemas"]["AssemblyGraphResponse"];
            /**
             * Instance Ids
             * @description The new instances, per hole
             */
            instance_ids: string[];
            /**
             * Part Created
             * @description False when a part of this size already existed and was reused
             */
            part_created: boolean;
            /**
             * Part Id
             * Format: uuid
             * @description The library part every hole instances
             */
            part_id: string;
        };
        /**
         * FastenerPreview
         * @description A fastener that is not stored yet, ready to append to an evaluation.
         */
        FastenerPreview: {
            /** Designation */
            designation: string;
            /** @description The fastener as an evaluation carries it. The caller copies it once per hole under ids of its own. */
            instance: components["schemas"]["EvaluatedInstance-Output"];
            /** @description The fastener's side of its joint. `instance_id` is `instance`'s; the caller replaces it with each copy's. */
            seat: components["schemas"]["JointOrigin"];
        };
        /**
         * FastenerSizeInfo
         * @description One size of one fastener type, as the insert dialog offers it.
         */
        FastenerSizeInfo: {
            /**
             * Height Mm
             * @description Height above the seat: the head, the nut or the washer.
             */
            height_mm: number;
            /**
             * Label
             * @description 'M6'
             */
            label: string;
            /**
             * Lengths Mm
             * @description The standard's lengths; empty for a nut or washer.
             */
            lengths_mm: number[];
            /**
             * Size
             * @enum {string}
             */
            size: "m3" | "m4" | "m5" | "m6" | "m8" | "m10" | "m12";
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
            kind: "socket_head_cap_screw" | "hex_bolt" | "hex_nut" | "plain_washer";
            /**
             * Length Mm
             * @description Nominal length under the head (mm), one the standard lists for the size. Required for a screw or bolt; null for a nut or washer.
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
        /** FastenerTypeInfo */
        FastenerTypeInfo: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "socket_head_cap_screw" | "hex_bolt" | "hex_nut" | "plain_washer";
            /** Sizes */
            sizes: components["schemas"]["FastenerSizeInfo"][];
            /** Standard */
            standard: string;
            /** Title */
            title: string;
        };
        /**
         * FeatureCreate
         * @description Create a feature. Appends at the tip; while rolled back, inserts
         *     immediately after the bar and moves the bar to the new feature (§3).
         */
        FeatureCreate: {
            /**
             * Expected Tree Version
             * @description Optimistic-concurrency guard: the tree_version the client last saw; a stale value is rejected 422 (design §1.2)
             */
            expected_tree_version: number;
            /** Feature */
            feature: components["schemas"]["DatumFeature"] | components["schemas"]["SketchFeature"] | components["schemas"]["Sketch3DFeature"] | components["schemas"]["ExtrudeFeature"] | components["schemas"]["RevolveFeature"] | components["schemas"]["SweepFeature"] | components["schemas"]["PipeFeature"] | components["schemas"]["RibFeature"] | components["schemas"]["LoftFeature"] | components["schemas"]["FilletFeature"] | components["schemas"]["ChamferFeature"] | components["schemas"]["ShellFeature"] | components["schemas"]["DraftFeature"] | components["schemas"]["HoleFeature"] | components["schemas"]["PatternFeature"] | components["schemas"]["MirrorFeature"] | components["schemas"]["ImportFeature"] | components["schemas"]["SheetMetalBaseFlangeFeature"] | components["schemas"]["SheetMetalEdgeFlangeFeature"] | components["schemas"]["SheetMetalHemFeature"] | components["schemas"]["SheetMetalCornerReliefFeature"] | components["schemas"]["BooleanFeature"] | components["schemas"]["CustomFeature"];
            /**
             * Name
             * @description User-facing name ("Sketch1")
             */
            name: string;
        };
        /**
         * FeatureDependencyConflictError
         * @description The ``error`` member of a feature-delete 409, with typed ``details``.
         */
        FeatureDependencyConflictError: {
            /**
             * Code
             * @description 'feature_has_dependents' — the code a client branches on
             */
            code: string;
            details: components["schemas"]["FeatureDependents"];
            /**
             * Message
             * @description Human summary; the tree shows the list
             */
            message: string;
            /**
             * Request Id
             * @description Correlation id of the refused request
             */
            request_id?: string | null;
        };
        /**
         * FeatureDependent
         * @description One thing that breaks if a feature is deleted.
         *
         *     ``name`` rides beside the id for the same reason it does on
         *     :class:`~loft_wire.workspace.DocumentDependent`: the reader is a person
         *     who named these things, and "referenced by 2 other document(s)" — which is
         *     what this refusal used to say — ends the conversation instead of starting
         *     the next action.
         */
        FeatureDependent: {
            /**
             * Id
             * Format: uuid
             * @description The REFERENCING feature's or drawing's id
             */
            id: string;
            /**
             * Kind
             * @description 'feature' (a later feature of this part) or 'drawing' (a section view cutting on this feature)
             * @enum {string}
             */
            kind: "feature" | "drawing";
            /**
             * Name
             * @description Its name, as the user sees it in the tree/register
             */
            name: string;
        };
        /**
         * FeatureDependents
         * @description What depends on one feature — the answer to "what breaks if I delete it?"
         *
         *     Serves TWO surfaces from one shape, which is the point (CLAUDE.md DRY):
         *
         *     - the ``details`` payload of the delete's ``feature_has_dependents`` 409, and
         *     - the body of ``GET …/features/{id}/dependents``, which the tree asks BEFORE
         *       offering the delete, so the confirmation can name what breaks instead of
         *       letting the user find out from a refusal.
         *
         *     Both are produced by one server-side query, so the warning a user reads and
         *     the refusal the server would issue cannot disagree. Empty means the feature
         *     is free to delete — an honest, common answer, unlike the 409 payload
         *     (:class:`FeatureDependentsEnvelope`) which by construction is never empty.
         *     Features first (tree order — the order the user reads them in), then
         *     drawings alphabetically.
         */
        FeatureDependents: {
            /**
             * Dependents
             * @description Everything referencing this feature; EMPTY when nothing does
             */
            dependents: components["schemas"]["FeatureDependent"][];
        };
        /**
         * FeatureDependentsEnvelope
         * @description A feature-delete 409 as it appears on the wire (standard envelope).
         *
         *     Declared as the documented 409 model of the feature delete so it reaches
         *     ``packages/contracts`` and therefore the generated TS client — the tree
         *     lists the features by name from a TYPE rather than from a hopeful parse of
         *     an untyped ``details`` blob (UI-REVIEW 2026-07-30 F3).
         */
        FeatureDependentsEnvelope: {
            error: components["schemas"]["FeatureDependencyConflictError"];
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
         * FeatureListInput
         * @description Several earlier features of one of ``feature_types``, in pick order:
         *     a roof's bearing walls, as Revit's Roof by Footprint picks walls. Stored
         *     as a list of ``FeatureRef`` (no repeats); an empty pick is stored as no
         *     value, allowed only when ``min_items`` is 0. Never a host.
         */
        FeatureListInput: {
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * Feature Types
             * @description Feature types each picked feature may be (`datum`, `sketch`, `custom`, ...).
             */
            feature_types: string[];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "features";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Max Items
             * @description Most features to pick.
             * @default 32
             */
            max_items: number;
            /**
             * Min Items
             * @description Fewest features to pick; 0 makes the input optional.
             * @default 0
             */
            min_items: number;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Plugin Ids
             * @description When a picked feature is a custom feature: the plugins it may be (a roof's walls are `loft.wall`). Unset: any.
             */
            plugin_ids?: string[] | null;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * FeatureMutationResponse
         * @description One feature mutated, and the new tree version (the next expected one).
         */
        FeatureMutationResponse: {
            feature: components["schemas"]["FeatureResponse"];
            /** Tree Version */
            tree_version: number;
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
         * FeatureReferenceInput
         * @description An earlier feature of one of ``feature_types`` (a host wall, a datum).
         *     Stored as a ``FeatureRef``. Hosting is by inputs, never by geometry.
         */
        FeatureReferenceInput: {
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * Feature Types
             * @description Feature types the picked feature may be (`datum`, `sketch`, `custom`, ...).
             */
            feature_types: string[];
            /**
             * Host
             * @description True: the picked feature HOSTS this one, as a Revit window is hosted in its wall. The host's expansion receives this feature's inputs (it frames the opening), and a write to this feature re-expands its host. Requires `feature_types` `['custom']`, `plugin_ids` and a required pick; one per manifest.
             * @default false
             */
            host: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "feature";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Optional
             * @description True: may be left empty.
             * @default false
             */
            optional: boolean;
            /**
             * Plugin Ids
             * @description When the picked feature is a custom feature: the plugins it may be (a window's host is a `loft.wall`). Unset: any.
             */
            plugin_ids?: string[] | null;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * FeatureReorderRequest
         * @description Reorder the whole tree: the complete permutation of feature ids in the
         *     desired evaluation order. Backward-only references (design §2.2 rule 2)
         *     are re-checked under the new order.
         */
        FeatureReorderRequest: {
            /** Expected Tree Version */
            expected_tree_version: number;
            /**
             * Order
             * @description ALL feature ids of the part, in the desired order
             */
            order: string[];
        };
        /**
         * FeatureResponse
         * @description A feature as stored: envelope reassembled (§1.3), params upcast (§1.4).
         */
        FeatureResponse: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Feature */
            feature: components["schemas"]["DatumFeature"] | components["schemas"]["SketchFeature"] | components["schemas"]["Sketch3DFeature"] | components["schemas"]["ExtrudeFeature"] | components["schemas"]["RevolveFeature"] | components["schemas"]["SweepFeature"] | components["schemas"]["PipeFeature"] | components["schemas"]["RibFeature"] | components["schemas"]["LoftFeature"] | components["schemas"]["FilletFeature"] | components["schemas"]["ChamferFeature"] | components["schemas"]["ShellFeature"] | components["schemas"]["DraftFeature"] | components["schemas"]["HoleFeature"] | components["schemas"]["PatternFeature"] | components["schemas"]["MirrorFeature"] | components["schemas"]["ImportFeature"] | components["schemas"]["SheetMetalBaseFlangeFeature"] | components["schemas"]["SheetMetalEdgeFlangeFeature"] | components["schemas"]["SheetMetalHemFeature"] | components["schemas"]["SheetMetalCornerReliefFeature"] | components["schemas"]["BooleanFeature"] | components["schemas"]["CustomFeature"];
            /**
             * Formula Warnings
             * @description Stored formulas whose bare numbers read as mm in this non-mm part (`expression_bare_mm`), each with its fix. Omitted when there are none.
             */
            formula_warnings?: components["schemas"]["FormulaWarning"][] | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Order Index
             * @description Dense 0..n-1 evaluation order; only relative position is meaningful to clients (design §1.2)
             */
            order_index: number;
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /** @description The newer release this custom feature may be updated to (`POST .../features/plugin-updates`), with what it changes. Omitted when its release is the latest, or no newer release maps its inputs. */
            plugin_update?: components["schemas"]["PluginUpdate"] | null;
            /**
             * Plugin Warnings
             * @description Wrong geometry the feature's pinned plugin release builds (`roof_through_sheathing`), each with the release that fixes it, or a warning on its inputs (`crawl_height_low`, `ceiling_joists_omitted`, `stair_throat_thin`, `stair_stringer_span`, `stair_guard_required`, `stair_deck_guard`, `wall_finish_no_sheathing`, `roof_roofing_no_overhang`). Omitted when there are none.
             */
            plugin_warnings?: components["schemas"]["PluginWarning"][] | null;
            /**
             * Rolled Back
             * @description True when the feature sits after the rollback bar (§3)
             */
            rolled_back: boolean;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * FeatureResult
         * @description Per-feature evaluation status. Strict-prefix rule (§4.3): the first build
         *     failure is ``error``, every later feature ``skipped``; a feature sent with an
         *     ``input_error`` is ``error`` and the later ones still build. ``suppressed``
         *     (§4.3a) is a deliberate skip, distinct from a downstream ``skipped``, so the
         *     tree UI can show it dimmed rather than red.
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
            /**
             * Status
             * @enum {string}
             */
            status: "ok" | "error" | "skipped" | "suppressed";
            /** @description For an ok feature that names picked edges/faces: which tier re-found them on this rebuild. Null when the feature has no picked subshape reference (or did not evaluate ok). A worst_tier other than 'exact' means the feature rebuilt on a best-effort re-match - worth a dismissable warning, never a refusal. */
            subshape_resolution?: components["schemas"]["SubshapeResolutionSummary"] | null;
            /** @description A non-fatal finding on an ok feature: today a fillet or chamfer RULE that found no edge on this rebuild and left the body unchanged (rule_no_edges). Absent when there is nothing to say. */
            warning?: components["schemas"]["FeatureWarning"] | null;
        };
        /**
         * FeatureSuppressRequest
         * @description Toggle ONLY a feature's suppress flag (feature-tree.md §4.3a).
         *
         *     A DEDICATED, minimal mutation — distinct from :class:`FeatureUpdate` — so
         *     suppressing/un-suppressing never touches ``params`` (no re-validation of
         *     the payload, no dependency-edge rewrite): it flips the envelope-level
         *     ``suppressed`` flag and bumps ``tree_version`` under the same
         *     optimistic-concurrency guard as every other write (stale value → 422). A
         *     suppressed feature is SKIPPED at rebuild (the body is built from the
         *     non-suppressed prefix), so this changes what an evaluation of the part
         *     means and is a normal history-recording tree edit (undoable).
         */
        FeatureSuppressRequest: {
            /**
             * Expected Tree Version
             * @description Optimistic-concurrency guard: the tree_version the client last saw; a stale value is rejected 422 (design §1.2)
             */
            expected_tree_version: number;
            /**
             * Suppressed
             * @description New suppress state: True skips the feature at rebuild, False re-includes it (feature-tree.md §4.3a).
             */
            suppressed: boolean;
        };
        /**
         * FeatureTreeResponse
         * @description The ordered feature tree of a part plus its concurrency token.
         */
        FeatureTreeResponse: {
            /**
             * Can Redo
             * @description A later history snapshot exists
             */
            can_redo: boolean;
            /**
             * Can Undo
             * @description An earlier history snapshot exists (docs/design/undo-redo.md)
             */
            can_undo: boolean;
            /** @description Set when the part is a library fastener (FASTENER-LIBRARY): its designation and thread. Omitted otherwise. */
            fastener?: components["schemas"]["FastenerInfo"] | null;
            /** Features */
            features: components["schemas"]["FeatureResponse"][];
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Rollback Feature Id
             * @description Last INCLUDED feature; null = bar at the tip (§3)
             */
            rollback_feature_id: string | null;
            /** Tree Version */
            tree_version: number;
        };
        /**
         * FeatureUpdate
         * @description Rename and/or replace a feature's param envelope (both bump
         *     ``tree_version`` — any mutation bumps, design §1.2). The feature ``type``
         *     is immutable — replace the feature to change its kind.
         */
        FeatureUpdate: {
            /** Expected Tree Version */
            expected_tree_version: number;
            /** Feature */
            feature?: (components["schemas"]["DatumFeature"] | components["schemas"]["SketchFeature"] | components["schemas"]["Sketch3DFeature"] | components["schemas"]["ExtrudeFeature"] | components["schemas"]["RevolveFeature"] | components["schemas"]["SweepFeature"] | components["schemas"]["PipeFeature"] | components["schemas"]["RibFeature"] | components["schemas"]["LoftFeature"] | components["schemas"]["FilletFeature"] | components["schemas"]["ChamferFeature"] | components["schemas"]["ShellFeature"] | components["schemas"]["DraftFeature"] | components["schemas"]["HoleFeature"] | components["schemas"]["PatternFeature"] | components["schemas"]["MirrorFeature"] | components["schemas"]["ImportFeature"] | components["schemas"]["SheetMetalBaseFlangeFeature"] | components["schemas"]["SheetMetalEdgeFlangeFeature"] | components["schemas"]["SheetMetalHemFeature"] | components["schemas"]["SheetMetalCornerReliefFeature"] | components["schemas"]["BooleanFeature"] | components["schemas"]["CustomFeature"]) | null;
            /** Name */
            name?: string | null;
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
         * FolderContents
         * @description The ``details`` payload of a non-empty-folder 409 — everything inside.
         *
         *     A LIST, never a count: the caller's next action is to move those things out,
         *     which needs their names. Sub-folders first, then documents, each
         *     alphabetical, so two identical refusals read identically.
         */
        FolderContents: {
            /**
             * Contents
             * @description Direct children of the folder; never empty (an empty folder deletes cleanly)
             */
            contents: components["schemas"]["FolderMember"][];
        };
        /**
         * FolderCreate
         * @description Create a folder in one drawer, at the root or inside another folder.
         */
        FolderCreate: {
            /**
             * Kind
             * @description Which drawer this folder belongs to. It may only ever hold documents of this kind (see module docstring).
             * @enum {string}
             */
            kind: "part" | "assembly" | "drawing";
            /**
             * Name
             * @description Folder name; unique among its siblings (per parent, per kind, per owner), whitespace-trimmed, 1-120 chars
             */
            name: string;
            /**
             * Parent Id
             * @description Containing folder, or null for a top-level folder. Must be the caller's own folder OF THE SAME KIND.
             */
            parent_id?: string | null;
        };
        /**
         * FolderListResponse
         * @description Every folder of ONE kind for the caller — the whole tree, one query.
         *
         *     The whole tree rather than one level: the register needs ancestors for the
         *     breadcrumb and the full set for the move picker, and a per-level fetch would
         *     make "which folder is this document in?" an N+1. A wrapper leaves room for
         *     pagination the day a tree is big enough to need it — which, for a structure
         *     a human types by hand, it will not be.
         */
        FolderListResponse: {
            /** Folders */
            folders: components["schemas"]["FolderResponse"][];
        };
        /**
         * FolderMember
         * @description One thing inside a folder whose delete was refused.
         *
         *     Deliberately NOT reusing :class:`~loft_wire.workspace.DocumentDependent`:
         *     that model means "something REFERENCES you" and its ``kind`` documents why a
         *     part can never appear in it. Membership is the opposite relation, and a part
         *     is its commonest member. Two relations, two models; one shared refusal
         *     GRAMMAR (409, ``details`` naming what blocks it), which is the part that
         *     matters to a user.
         */
        FolderMember: {
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Kind
             * @description 'folder' for a sub-folder, else the document kind
             * @enum {string}
             */
            kind: "folder" | "part" | "assembly" | "drawing";
            /**
             * Name
             * @description Its name, as filed — for the refusal message
             */
            name: string;
        };
        /**
         * FolderMove
         * @description Re-parent a folder. ``parent_id: null`` moves it to the root.
         *
         *     Refused (422) when the target is the folder itself or one of its own
         *     descendants — that would detach the subtree from the register entirely, so
         *     it is a cycle in effect as well as in the graph.
         */
        FolderMove: {
            /**
             * Parent Id
             * @description The new containing folder, or null to move to the root of its drawer. Required — null is an explicit destination, not an omission.
             */
            parent_id: string | null;
        };
        /**
         * FolderNotEmptyEnvelope
         * @description A non-empty-folder 409 as it appears on the wire (standard envelope).
         *
         *     Declared as the documented 409 model of the folder delete route so it reaches
         *     ``packages/contracts`` and therefore the generated TS client — the register
         *     reads ``details.contents`` as a TYPE rather than narrowing an ``unknown``.
         */
        FolderNotEmptyEnvelope: {
            error: components["schemas"]["FolderNotEmptyError"];
        };
        /**
         * FolderNotEmptyError
         * @description The ``error`` member of a non-empty-folder 409, with typed ``details``.
         */
        FolderNotEmptyError: {
            /**
             * Code
             * @description 'folder_not_empty' — the code a client branches on
             */
            code: string;
            details: components["schemas"]["FolderContents"];
            /**
             * Message
             * @description Human summary; the register shows the list
             */
            message: string;
            /**
             * Request Id
             * @description Correlation id of the refused request
             */
            request_id?: string | null;
        };
        /**
         * FolderRename
         * @description Rename a folder. Renaming cannot move it — that is :class:`FolderMove`.
         *
         *     Separate verbs on purpose: a PATCH carrying an optional ``parent_id`` cannot
         *     tell "leave it where it is" (field omitted) from "move it to the root"
         *     (field null), and a move that silently did nothing because a client sent the
         *     wrong one of those is precisely the "reported success while the document is
         *     still in the old place" defect this slice is being held to.
         */
        FolderRename: {
            /**
             * Name
             * @description New folder name
             */
            name: string;
        };
        /**
         * FolderResponse
         * @description A folder as stored, plus the two counts a register row may state.
         *
         *     Both counts are DIRECT (this folder's own children), computed server-side in
         *     the list query. A register renders them; it never derives one from the rows
         *     it happens to be holding, because at the root it is holding only the unfiled
         *     documents and would count them as the folder's.
         */
        FolderResponse: {
            /**
             * Child Folder Count
             * @description Folders directly inside this one (not recursive)
             */
            child_folder_count: number;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Document Count
             * @description Documents filed DIRECTLY in this folder — not counting sub-folders' contents. A register may print this; it may not add it up.
             */
            document_count: number;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Kind
             * @description The drawer this folder belongs to
             * @enum {string}
             */
            kind: "part" | "assembly" | "drawing";
            /** Name */
            name: string;
            /**
             * Owner Id
             * Format: uuid
             * @description Owning user id (gateway-verified)
             */
            owner_id: string;
            /**
             * Parent Id
             * @description Containing folder, or null for a top-level folder
             */
            parent_id: string | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * FormulaWarning
         * @description One stored formula whose bare numbers read as mm in a non-mm part.
         */
        FormulaWarning: {
            /**
             * Code
             * @description 'expression_bare_mm': a bare number added to a length reads as mm, not in the part's unit
             * @constant
             */
            code: "expression_bare_mm";
            /**
             * Expression
             * @description The formula as stored
             */
            expression: string;
            /**
             * Fixed Expression
             * @description The formula with the part's unit written in (`wall + 1 in/2`): what the 'Read as' action saves
             */
            fixed_expression: string;
            /**
             * Fixed Value
             * @description What `fixed_expression` would give, in the same unit; null when it does not resolve
             */
            fixed_value: number | null;
            /**
             * Literals
             * @description Each bare term as written, e.g. `1/2` in `wall + 1/2`
             */
            literals: string[];
            /**
             * Message
             * @description Names the bare terms and both readings
             */
            message: string;
            /**
             * Parameter Id
             * @description The parameter row the formula is in; null for a feature
             */
            parameter_id: string | null;
            /**
             * Pointer
             * @description The feature field the formula drives (`/distance_mm`), or `/constraints/<i>/expression` for a sketch dimension; null for a parameter row
             */
            pointer: string | null;
            /**
             * Value
             * @description What the stored formula gives now, in the field's unit (mm, degrees or a plain number); null when it does not resolve
             */
            value: number | null;
        };
        /**
         * FoundationItem
         * @description One listed foundation item: what it is priced and weighed as.
         */
        FoundationItem: {
            /**
             * Key
             * @description Price-book key, e.g. 'rebar_4'.
             * @enum {string}
             */
            key: "ready_mix" | "rebar_4" | "anchor_bolt_1_2" | "foundation_vent" | "crawl_access_door" | "concrete_bag_80" | "post_base_4x4" | "post_base_4x6" | "post_base_6x6";
            /**
             * Kind
             * @enum {string}
             */
            kind: "concrete" | "rebar" | "anchor_bolt" | "foundation_vent" | "access_door" | "post_base";
            /**
             * Material
             * @description Library material the item is priced as.
             * @enum {string}
             */
            material: "concrete" | "steel_a615" | "steel_f1554" | "steel_1018";
            /**
             * Name
             * @description As listed, e.g. '#4 rebar'.
             */
            name: string;
            /**
             * Price Unit
             * @description How a price-book entry prices it: ready-mix per cubic yard ordered; a rebar stick, an anchor bolt, a foundation vent, an access door, a bag of concrete or a post base Each.
             * @enum {string}
             */
            price_unit: "cubic_yard" | "each";
            /**
             * Stock Length Ft
             * @description The stock an Each price is for (ft): 20 for a rebar stick; null for a bolt or concrete.
             */
            stock_length_ft?: number | null;
        };
        /**
         * FoundationOpening
         * @description Set on a stem wall's pour (FOUNDATION-TAKEOFF): *quantity* units of
         *     one item and size set in the openings cut from it, a foundation vent or
         *     the crawl-space access door, listed Each by the cut list.
         */
        FoundationOpening: {
            /**
             * Height Mm
             * @description Tall (mm).
             */
            height_mm: number;
            /**
             * Item
             * @enum {string}
             */
            item: "foundation_vent" | "crawl_access_door";
            /** Quantity */
            quantity: number;
            /**
             * Width Mm
             * @description Along the wall (mm).
             */
            width_mm: number;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /**
         * HardwareCount
         * @description Hardware one member carries: a door's hinges, a drawer's slide pair.
         */
        HardwareCount: {
            /**
             * Key
             * @enum {string}
             */
            key: "hinge" | "slide_12" | "slide_14" | "slide_16" | "slide_18" | "slide_20" | "slide_22" | "slide_24";
            /** Quantity */
            quantity: number;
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
         *     radius whose centre lies on the seed hole's plane, with a parallel axis:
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
         *     ``on_face`` datum / shell openings resolve, so it materialises into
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
             * @description Hole type: a plain bore (`simple`, the default when omitted — slice-1 behaviour) or a bore plus a coaxial counterbore / countersink recess at the face (:data:`HoleType`)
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
         * IndentedBomLine
         * @description One row of the INDENTED bill of materials (SolidWorks' indented BOM).
         *
         *     Rows come depth first: a sub-assembly row is followed by the rows of its own
         *     contents, one level deeper. ``quantity`` counts within the parent
         *     (a wheel has 1 rim); ``total_quantity`` counts across the whole assembly
         *     (a bike with 2 wheels has 2 rims), which is the number to order.
         */
        IndentedBomLine: {
            /**
             * Item
             * @description Outline item number: '2' at the top level, '2.1' for the first line inside item 2
             */
            item: string;
            /**
             * Level
             * @description Nesting depth; 0 = a top-level line
             */
            level: number;
            /**
             * Missing
             * @description True when the referenced document no longer exists (deleted while still instanced) — the line and its quantity are still reported so the dangling reference is visible, never silently dropped
             * @default false
             */
            missing: boolean;
            /**
             * Name
             * @description The referenced document's CURRENT name, or null when it has been deleted while still instanced (see `missing`)
             */
            name: string | null;
            /**
             * Opposite Hand
             * @description True on the line of a part's OPPOSITE-HAND versions (placed by component mirrors): a separate item from the part itself, named after it. Omitted when false.
             */
            opposite_hand?: boolean;
            /**
             * Quantity
             * @description Count of instances referencing this document: direct instances on a top-level line, instances inside the parent on an indented line, every placed occurrence on a parts-only line
             */
            quantity: number;
            /**
             * Ref Document Id
             * Format: uuid
             * @description The referenced part / sub-assembly document (the group key)
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @description 'part' or 'assembly' (a rigid sub-assembly)
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
            /**
             * Total Quantity
             * @description How many of this line the whole assembly holds: quantity multiplied by every parent line's quantity
             */
            total_quantity: number;
        };
        /**
         * InstanceCopy
         * @description Copy one instance within its assembly (Fusion's Copy and Paste).
         *
         *     The copy references the same document as the source, keeps its
         *     orientation, and sits at the source's position plus ``offset`` (assembly
         *     axes, mm). It is never grounded, and mates and joints are not copied.
         */
        InstanceCopy: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Offset
             * @description [x, y, z] mm added to the source's position, in the assembly's axes. Absent reads [20, 0, 0].
             */
            offset?: [
                number,
                number,
                number
            ];
        };
        /**
         * InstanceCreate
         * @description Add an instance referencing a part/sub-assembly by id (design §1.2).
         *
         *     ``ref_document_id`` is a cross-document reference, not an FK (design §1.2):
         *     documents enforces its integrity at write time (existence, acyclicity), not
         *     the DB. ``placement`` defaults to identity; ``grounded`` fixes the instance
         *     at its placement (0 DOF) — the solver's anchor (v1 wants at least one
         *     grounded instance per assembly, §1.2). ``order_index`` is a stable
         *     display/BOM order, appended at the tip when omitted.
         */
        InstanceCreate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Grounded
             * @description Fix this instance at its placement (0 DOF) — the solver anchor; v1 wants >= 1 grounded instance per assembly (§1.2)
             * @default false
             */
            grounded: boolean;
            /**
             * Name
             * @description Instance name ("Bracket <1>")
             */
            name: string;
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
            /**
             * Ref Document Id
             * Format: uuid
             * @description The part / sub-assembly document this instance references
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @description 'part' or 'assembly' (a rigid sub-assembly nests, §1.4)
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
        };
        /**
         * InstanceMutationResponse
         * @description Result of a single-instance mutation: the instance + the new version.
         */
        InstanceMutationResponse: {
            /** Doc Version */
            doc_version: number;
            instance: components["schemas"]["InstanceResponse"];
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
         * InstanceResponse
         * @description An instance as stored (design §1.2).
         */
        InstanceResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Grounded */
            grounded: boolean;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Order Index
             * @description Stable display/BOM order (NOT an evaluation order — an assembly is a graph, design §1.1)
             */
            order_index: number;
            placement: components["schemas"]["Placement"];
            /**
             * Ref Document Id
             * Format: uuid
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
            /**
             * Ref Pinned Version
             * @description Pinned referenced-document version, or null = track tip. NULL in v1 (design §1.3 — the schema is pin-ready).
             */
            ref_pinned_version: number | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * InstanceUpdate
         * @description Re-place / rename / (un)ground an instance (design §1.2).
         *
         *     Every field is optional; at least one must be provided. Any mutation bumps
         *     ``doc_version``. Re-pointing the referenced document is NOT an update — that
         *     is a delete + recreate (it changes the graph edge the acyclicity walk sees).
         */
        InstanceUpdate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /** Grounded */
            grounded?: boolean | null;
            /** Name */
            name?: string | null;
            /**
             * Order Index
             * @description New stable display/BOM position (reorder). Renumbered dense by the service.
             */
            order_index?: number | null;
            placement?: components["schemas"]["Placement"] | null;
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
         * LengthInput
         * @description A length in mm (a distance, a spacing). Accepts a §20 expression.
         */
        LengthInput: {
            /**
             * Default
             * @description Value a new feature gets.
             */
            default: number;
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * Exclusive Minimum
             * @description True: the value must be strictly above `minimum`.
             * @default false
             */
            exclusive_minimum: boolean;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "length";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /** Maximum */
            maximum?: number | null;
            /** Minimum */
            minimum?: number | null;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
            /**
             * Unit
             * @default mm
             * @constant
             */
            unit: "mm";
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
             * @description Distance between neighbouring copies (mm)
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
             * @description What is measured (an edge's length, two endpoints, the perpendicular distance between two parallel edges, or a hole centre's)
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
             * @description How `spacing_mm` is read: `spacing` (the default) is the step between neighbouring instances; `extent` is the distance from the seed to the last instance on one side, so the step is `spacing_mm / (count - 1)`.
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
             * @description How `spacing_mm` is read: `spacing` (the default) is the step between neighbouring instances; `extent` is the distance from the seed to the last instance on one side, so the step is `spacing_mm / (count - 1)`.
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
             * @description Centre-to-centre step between consecutive instances along `direction` (mm); must be > 0 (a `pattern_bad_spacing` rebuild error otherwise). Validated at rebuild, not at parse (see module note).
             */
            spacing_mm: number;
            /**
             * Symmetric
             * @description Place `count - 1` copies on EACH side of the seed (2 * count - 1 instances along this direction), Fusion's Symmetric direction type; `spacing_mm` is then per side. Absent reads false.
             */
            symmetric?: boolean;
        };
        /**
         * ListInput
         * @description An ordered list of ROWS, each the same few number and choice fields
         *     (``fields``): a cabinet run's boxes, as Mozaik lists a run's cabinets.
         *     Stored as a list of ``{field: value}`` objects in row order, a field left
         *     out of a row taking its default; an empty list is stored as no value,
         *     allowed only when ``min_items`` is 0. A formula drives one field of one
         *     row by pointer (``/inputs/<name>/<row>/<field>``). The form shows the
         *     rows as an add and remove list, a new row taking the last row's values.
         */
        ListInput: {
            /**
             * Default
             * @description A new feature's rows (a field a row leaves out takes its default).
             */
            default?: {
                [key: string]: number | string;
            }[];
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * Fields
             * @description The fields of every row, in form order.
             */
            fields: (components["schemas"]["LengthInput"] | components["schemas"]["AngleInput"] | components["schemas"]["CountInput"] | components["schemas"]["ChoiceInput"])[];
            /**
             * Item Label
             * @description What one row is called, e.g. 'Box'.
             */
            item_label: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "list";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Max Items
             * @description Most rows.
             * @default 32
             */
            max_items: number;
            /**
             * Min Items
             * @description Fewest rows; 0 makes the input optional.
             * @default 0
             */
            min_items: number;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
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
         * LoftImportResponse
         * @description ``POST /api/v1/parts/import``: the created part and what was noticed.
         */
        LoftImportResponse: {
            part: components["schemas"]["PartResponse"];
            /** Warnings */
            warnings?: components["schemas"]["LoftWarning"][];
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
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behaviour / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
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
         * LoftWarning
         * @description Something an import noticed and did NOT refuse over.
         */
        LoftWarning: {
            /**
             * Code
             * @enum {string}
             */
            code: "loft_tree_edited" | "loft_cache_corrupt" | "loft_volume_mismatch" | "loft_rebuild_errors" | "loft_verify_unavailable" | "loft_version_edited";
            /** Message */
            message: string;
        };
        /**
         * LoginRequest
         * @description Exchange email + password for an access token.
         */
        LoginRequest: {
            /**
             * Email
             * Format: email
             * @description Account email
             */
            email: string;
            /**
             * Password
             * Format: password
             * @description Account password (at most 256 characters — same cap as register, enforced in the route)
             */
            password: string;
        };
        /**
         * LumberProfile
         * @description One lumber section: nominal name and actual dressed size.
         *
         *     ``thickness`` is the smaller dimension and ``width`` the larger (equal for
         *     a square post), as the trade names them: "2x10" is 2 nominal thick by 10
         *     nominal wide, 1.5 x 9.25 in actual.
         */
        LumberProfile: {
            /**
             * Category
             * @description PS 20 class: board, decking, dimension (2-4 in thick) or timber (5 in and thicker).
             * @enum {string}
             */
            category: "board" | "decking" | "dimension" | "timber";
            /**
             * Key
             * @enum {string}
             */
            key: "us_1x2" | "us_1x4" | "us_1x6" | "us_1x8" | "us_1x10" | "us_1x12" | "us_5_4x4" | "us_5_4x6" | "us_2x2" | "us_2x3" | "us_2x4" | "us_2x6" | "us_2x8" | "us_2x10" | "us_2x12" | "us_4x4" | "us_4x6" | "us_6x6" | "us_6x8" | "us_8x8" | "us_8x10" | "us_8x12" | "us_10x10" | "us_10x12" | "us_12x12";
            /**
             * Name
             * @description Nominal size as sold, e.g. '2x10' or '5/4x6'.
             */
            name: string;
            /**
             * Source
             * @description Standard the actual size comes from.
             */
            source: string;
            /**
             * Thickness In
             * @description Actual thickness (in).
             */
            thickness_in: number;
            /**
             * Thickness Mm
             * @description Actual thickness (mm).
             */
            thickness_mm: number;
            /**
             * Width In
             * @description Actual width (in).
             */
            width_in: number;
            /**
             * Width Mm
             * @description Actual width (mm).
             */
            width_mm: number;
        };
        /**
         * MateAxisRef
         * @description An axis of an instance's part body: a circular edge's or a cylinder's.
         *
         *     ``signature`` is either a circular edge (``curve == "circle"``, a hole or
         *     shaft rim), whose centre and plane give the axis, or a cylindrical face (a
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
         * MateCreate
         * @description Add a mate to an assembly (design §1.2/§2.1).
         *
         *     ``mate`` is the discriminated :data:`Mate` union; the instances it names
         *     (via :func:`mate_instance_ids`) must belong to this assembly (documents
         *     checks membership at write time). ``order_index`` is a stable order for
         *     determinism (§2.2), appended at the tip when omitted.
         */
        MateCreate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Mate
             * @description The mate (discriminated on `type`)
             */
            mate: components["schemas"]["CoincidentMate"] | components["schemas"]["ConcentricMate"] | components["schemas"]["DistanceMate"] | components["schemas"]["AngleMate"] | components["schemas"]["LockMate"] | components["schemas"]["JointMate"];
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
         * MateMutationResponse
         * @description Result of a single-mate mutation: the mate + the new version.
         */
        MateMutationResponse: {
            /** Doc Version */
            doc_version: number;
            mate: components["schemas"]["MateResponse"];
        };
        /**
         * MateResponse
         * @description A mate as stored, with its params envelope reassembled (design §1.2).
         */
        MateResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Mate */
            mate: components["schemas"]["CoincidentMate"] | components["schemas"]["ConcentricMate"] | components["schemas"]["DistanceMate"] | components["schemas"]["AngleMate"] | components["schemas"]["LockMate"] | components["schemas"]["JointMate"];
            /**
             * Order Index
             * @description Stable order (determinism, §2.2); relative position only
             */
            order_index: number;
        };
        /**
         * MateUpdate
         * @description Edit a joint in place: its value, limits, B-side orientation or offsets.
         *
         *     Every field but ``expected_version`` is optional and at least one must be
         *     given. ``limits`` distinguishes absent (unchanged) from an explicit null
         *     (remove the limits). ``flip`` / ``quarter_turns`` set origin B's, the
         *     Onshape "flip primary axis" / "reorient" on an existing joint. Bumps
         *     ``doc_version`` and records one undo step. Legacy mates are not editable
         *     here (delete and recreate).
         */
        MateUpdate: {
            /**
             * Angle Deg
             * @description New fixed angle
             */
            angle_deg?: number | null;
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Flip
             * @description New flip of origin B
             */
            flip?: boolean | null;
            /** @description New limits; an explicit null removes them, absent keeps them */
            limits?: components["schemas"]["JointLimits"] | null;
            /**
             * Offset Mm
             * @description New fixed offset
             */
            offset_mm?: number | null;
            /**
             * Quarter Turns
             * @description New quarter turns of origin B
             */
            quarter_turns?: number | null;
            /** @description New joint value */
            value?: components["schemas"]["JointValue"] | null;
        };
        /**
         * Material
         * @description One library material: its key, display name, and density.
         *
         *     Density is the ONLY physical property v1 models, because mass is the only
         *     thing we claim to report. Thermal/elastic properties would be an unbacked
         *     promise until something computes with them (design §1).
         */
        Material: {
            /**
             * Density Kg M3
             * @description Density (kg/m^3). Handbook NOMINAL value — a production part uses its supplier's certificate, not this table.
             */
            density_kg_m3: number;
            /**
             * Key
             * @enum {string}
             */
            key: "steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener";
            /**
             * Name
             * @description Display name, e.g. 'Aluminium 6061'
             */
            name: string;
            /**
             * Source
             * @description Where the density comes from (standard, table, and the moisture content for wood), so a user can check it.
             */
            source: string;
        };
        /**
         * MaterialAssignment
         * @description What a document is made of: one default + per-body overrides (design §2).
         *
         *     A multi-body part legitimately mixes materials (a steel pin in an aluminium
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
             * Default Material
             * @description Material for every body without an override; null means the document has no material, so its mass is UNKNOWN (not zero).
             */
            default_material?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener") | null;
        };
        /**
         * MaterialInput
         * @description A library material for the generated members (their mass and cut list).
         */
        MaterialInput: {
            /** Default */
            default?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener") | null;
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "material";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * MaterialLibraryResponse
         * @description The built-in material library, served so no client hardcodes a density.
         *
         *     The picker needs names + densities, and a second copy of the table in TS
         *     would be a DRY violation that silently drifts (CLAUDE.md). One table, in
         *     py-kit, served over the API.
         *
         *     ``profiles`` is the section library members are cut from (US lumber,
         *     ``loft_wire.lumber``), served beside the materials as SolidWorks serves
         *     weldment profiles beside its material database.
         */
        MaterialLibraryResponse: {
            /**
             * Casework Items
             * @description Edge banding and cabinet hardware (CASEWORK): what a casework price is keyed by ('hinge', 'slide_22'), its unit and the materials it is sold in.
             */
            casework_items?: components["schemas"]["CaseworkItem"][];
            /**
             * Foundation Items
             * @description Foundation items (SLAB): ready-mix concrete per cubic yard, #4 rebar per 20 ft stick and 1/2 in anchor bolts Each, keyed as a price-book profile ('rebar_4').
             */
            foundation_items?: components["schemas"]["FoundationItem"][];
            /** Materials */
            materials: components["schemas"]["Material"][];
            /**
             * Opening Units
             * @description Window and door units by call size (OPENING-UNITS): what a unit price is keyed by ('window_3040') and its frame material.
             */
            opening_units?: components["schemas"]["OpeningUnitSize"][];
            /**
             * Profiles
             * @description Lumber sections: nominal name and actual dressed size.
             */
            profiles: components["schemas"]["LumberProfile"][];
            /**
             * Roofing Items
             * @description Roofing items (ROOFING): shingles by the bundle, underlayment by the roll, drip edge by the 10 ft stick, starter and ridge cap by the foot, keyed as a price-book profile ('drip_edge').
             */
            roofing_items?: components["schemas"]["RoofingItem"][];
            /**
             * Sheet Goods
             * @description Sheet products (SHEATHING): a material at a thickness, e.g. '7/16 OSB'.
             */
            sheet_goods: components["schemas"]["SheetGood"][];
            /**
             * Sheet Sizes
             * @description The sheets they are sold in, shortest first: 4x8, 4x9, 4x10, 4x12 (each product in its own: gypsum board in 4x8 and 4x12).
             */
            sheet_sizes: components["schemas"]["SheetSize"][];
            /**
             * Siding Products
             * @description Siding products (SIDING-TRIM): what a siding price is keyed by ('vinyl_d4'), its material, how it is sold (a 12 ft board Each, or vinyl per square) and what one covers.
             */
            siding_products?: components["schemas"]["SidingProduct"][];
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
             * @description Which pair of target flavours was measured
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
            /** @description Where the dimension's reference(s) landed on the CURRENT body (topological-naming §11) — the re-anchored signatures + whether the match was `exact` or `durable`. Null when the dimension could not be resolved at all (`error` set) or for a caller-synthesised value. Additive: a consumer that ignores it reads the same value it always did. */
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
         * MemberMetadata
         * @description What the cut list and mass need about one generated member (RESEARCH §23).
         *
         *     All optional: a helper member (a path sketch) carries none.
         */
        MemberMetadata: {
            /** @description Set on a plate that bears on concrete (SLAB): the cut list counts its anchor bolts from its measured length (IRC R403.1.6). Absent otherwise. */
            anchor_bolts?: components["schemas"]["AnchorBolts"] | null;
            /** @description The edge banding on this panel's exposed edges (CASEWORK), listed by the foot under Casework. Absent: none. */
            banding?: components["schemas"]["EdgeBanding"] | null;
            /** @description Set on a concrete body, one per pour (SLAB): the cut list lists its measured volume in cubic yards and orders it with the pour's waste allowance, rounded up to 1/4 yd³. Absent otherwise. */
            concrete?: components["schemas"]["ConcretePour"] | null;
            /**
             * Foundation Openings
             * @description Set on a stem wall's pour (FOUNDATION-TAKEOFF): the foundation vents and the access door set in the openings cut from it, by size, each listed Each. Absent otherwise.
             */
            foundation_openings?: components["schemas"]["FoundationOpening"][] | null;
            /**
             * Grain
             * @description A sheet-good panel with grain (CASEWORK: a plywood cabinet panel): the world direction its face grain runs, a unit vector [x, y, z]. The cut list lays the panel with that side along the sheet's length and never turns it. Absent: the panel may turn.
             */
            grain?: number[] | null;
            /**
             * Hardware
             * @description Hardware this member carries (CASEWORK: a door's hinges, a drawer box's pair of slides), listed Each under Casework. Absent: none.
             */
            hardware?: components["schemas"]["HardwareCount"][] | null;
            /**
             * Material
             * @description Library material of the member.
             */
            material?: ("steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener") | null;
            /**
             * Nominal Size
             * @description Nominal size as sold, e.g. '2x8x12'.
             */
            nominal_size?: string | null;
            /**
             * Profile
             * @description Section the member is cut from, e.g. '2x8'.
             */
            profile?: string | null;
            /**
             * Rebar
             * @description The bars a pour carries, listed, not drawn (SLAB): each by its centreline length, bought in 20 ft sticks lapped 24 in. Absent on every other member.
             */
            rebar?: components["schemas"]["RebarRun"][] | null;
            /** @description Set on a roof deck panel (ROOFING): the cut list buys the shingles and underlayment over its measured net area with the roof's waste allowance, and lists the drip edge, starter and ridge cap of the edges it carries. Absent otherwise. */
            roofing?: components["schemas"]["RoofingTakeoff"] | null;
            /**
             * Sheet
             * @description The sheet a sheet-good panel is cut from, as its plugin was told to hang it (GYPSUM-SHEETS: gypsum hung from 4x12s): the cut list nests every such panel on that sheet when it covers the panel. Absent: the shortest sheet its product is sold in that covers it.
             */
            sheet?: ("4x8" | "4x9" | "4x10" | "4x12") | null;
            /** @description Set on a siding body (SIDING-TRIM): the cut list lists its measured net area and orders its product with the wall's waste allowance, in whole boards or squares. Absent otherwise. */
            siding?: components["schemas"]["SidingTakeoff"] | null;
            /** @description Set on the bodies of a bought window or door unit (OPENING-UNITS): the cut list lists the unit once, Each, on its counted body. Absent on every other member. */
            unit?: components["schemas"]["OpeningUnitPart"] | null;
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
         *     The constraint that places a hole on the centre of an edge, and one of the
         *     four an incumbent sketcher has that this one did not
         *     (docs/AUDIT-PRODUCT.md T-5). ``point`` names a single point — a point
         *     entity's ``position``, a line's endpoint, a circle's or arc's ``center``, a
         *     spline fit point — exactly as :class:`CoincidentConstraint`'s ``a``/``b`` do;
         *     ``line`` is the whole line entity it is centred on.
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
         * @description ``scope: {"kind": "body"}`` — reflect the CURRENT BODY (the v1 reading).
         *
         *     The v1 semantic, NAMED rather than implied (design §3.1): the mirror reflects
         *     the body that exists at its point in the tree, cut-aware — when the active body
         *     carries a recorded cut whose reflected tool still reaches it the mirror reflects
         *     that REMOVAL, otherwise it reflects and unions the whole body. Kept verbatim
         *     (§6.1): the shipped goldens' byte identity is STRUCTURAL, not measured, because
         *     this scope dispatches to code the v2 work did not touch.
         */
        MirrorBodyScope: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "body";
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
         * MirrorCreate
         * @description Add a component mirror to an assembly.
         */
        MirrorCreate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /** @description The mirror */
            mirror: components["schemas"]["ComponentMirror"];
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
         *     order (§8.1: array order is UI-incidental, so honouring it would make identical
         *     models tessellate to different bytes). Parameters are never re-derived: a
         *     reflected circular pattern is correct precisely because its PLACEMENTS are
         *     reflected, where re-deriving the axis would wind the ring backwards (§4.5).
         *
         *     ``features`` names :class:`FeatureRef`s rather than bare UUIDs so each selection
         *     materialises into ``feature_dependencies`` for free (feature-tree §2.3): deleting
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
         * MirrorMutationResponse
         * @description Result of a mirror write: the mirror + the new version.
         */
        MirrorMutationResponse: {
            /** Doc Version */
            doc_version: number;
            mirror: components["schemas"]["MirrorResponse"];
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
         * MirrorResponse
         * @description A mirror as stored.
         */
        MirrorResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            mirror: components["schemas"]["ComponentMirror"];
            /**
             * Order Index
             * @description Stable order in the assembly's tree
             */
            order_index: number;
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
         * MirrorUpdate
         * @description Replace a mirror's definition (its id and position stay).
         */
        MirrorUpdate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /** @description The new definition */
            mirror: components["schemas"]["ComponentMirror"];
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
         * OpeningUnitPart
         * @description A member that is part of a bought unit (``MemberMetadata.unit``): the
         *     cut list lists the unit once, as an Each line, on its ``counted`` body
         *     (the frame), and skips its other bodies (glazing, a door's slab).
         */
        OpeningUnitPart: {
            /**
             * Counted
             * @description True on the one body the unit is listed and priced on.
             */
            counted: boolean;
            /**
             * Key
             * @description Price-book key ('window_3040'); null for a custom size, which no catalogue prices.
             */
            key?: string | null;
            /**
             * Kind
             * @enum {string}
             */
            kind: "window" | "door";
        };
        /**
         * OpeningUnitSize
         * @description One catalogue size: its code, the unit (or slab) it names, and the
         *     rough opening it is framed in.
         */
        OpeningUnitSize: {
            /**
             * Code
             * @description Call size, e.g. '3040'.
             */
            code: string;
            /**
             * Height In
             * @description The unit's height (in); a door's, its slab's.
             */
            height_in: number;
            /**
             * Key
             * @description Price-book key, e.g. 'window_3040'.
             */
            key: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "window" | "door";
            /**
             * Label
             * @description Its size as written, e.g. 3'0" x 4'0".
             */
            label: string;
            /**
             * Material
             * @description The frame's library material: what the unit is priced and weighed as.
             * @enum {string}
             */
            material: "pvc" | "spf_lumber";
            /**
             * Name
             * @description As listed, e.g. 'Window 3040'.
             */
            name: string;
            /**
             * Ro Height In
             * @description Rough opening height (in).
             */
            ro_height_in: number;
            /**
             * Ro Width In
             * @description Rough opening width (in).
             */
            ro_width_in: number;
            /**
             * Width In
             * @description The unit's width (in); a door's, its slab's.
             */
            width_in: number;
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
         * PartCreate
         * @description Create a part owned by the calling user.
         */
        PartCreate: {
            /**
             * Folder Id
             * @description File it into this folder on creation, or null (the default) to leave it unfiled at the root of its drawer. Present so filing inside a folder is ONE call: a create-then-move pair could fail between the two and leave the document somewhere the user did not put it. Must be the caller's own folder OF THIS DOCUMENT'S KIND.
             */
            folder_id?: string | null;
            /**
             * Length Unit
             * @description Document display unit (docs/design/units.md §1); DISPLAY metadata only — storage stays canonical mm. Defaults to 'mm'.
             * @default mm
             * @enum {string}
             */
            length_unit: "mm" | "cm" | "m" | "in" | "ft";
            /**
             * Name
             * @description Part name; unique per FOLDER (#WS2), whitespace-trimmed, 1-200 characters
             */
            name: string;
        };
        /**
         * PartListResponse
         * @description The caller's parts, oldest first (wrapper leaves room for pagination).
         */
        PartListResponse: {
            /** Parts */
            parts: components["schemas"]["PartResponse"][];
        };
        /**
         * PartParameter
         * @description One stored row with its resolved value. Unknown keys are ignored, as
         *     everywhere in a ``.loft`` tree, so an older reader takes a newer file.
         */
        PartParameter: {
            /**
             * Comment
             * @description Free note
             * @default
             */
            comment: string;
            /**
             * Expression
             * @description A number or formula, e.g. '40', '0.5 in', 'width/2 + 3'
             */
            expression: string;
            /**
             * Id
             * Format: uuid
             * @description Stable identity of the row; a rename keeps it. A new row carries a fresh UUID minted by the client.
             */
            id: string;
            /**
             * Name
             * @description What formulas call it: a letter or _, then up to 63 letters, digits or _; not a function, unit or constant word
             */
            name: string;
            /**
             * Unit
             * @description What the value measures: length (mm), angle (degrees) or unitless
             * @enum {string}
             */
            unit: "length" | "angle" | "unitless";
            /**
             * Value
             * @description The evaluated expression: mm for a length, degrees for an angle, a plain number for unitless. Computed by the server.
             */
            value: number;
        };
        /**
         * PartParameterInput
         * @description One row as a client writes it: everything but the resolved value.
         */
        PartParameterInput: {
            /**
             * Comment
             * @description Free note
             * @default
             */
            comment: string;
            /**
             * Expression
             * @description A number or formula, e.g. '40', '0.5 in', 'width/2 + 3'
             */
            expression: string;
            /**
             * Id
             * Format: uuid
             * @description Stable identity of the row; a rename keeps it. A new row carries a fresh UUID minted by the client.
             */
            id: string;
            /**
             * Name
             * @description What formulas call it: a letter or _, then up to 63 letters, digits or _; not a function, unit or constant word
             */
            name: string;
            /**
             * Unit
             * @description What the value measures: length (mm), angle (degrees) or unitless
             * @enum {string}
             */
            unit: "length" | "angle" | "unitless";
        };
        /**
         * PartParametersResponse
         * @description A part's parameter table, in its stored order, with the tree version.
         */
        PartParametersResponse: {
            /**
             * Formula Warnings
             * @description Stored formulas whose bare numbers read as mm in this non-mm part (`expression_bare_mm`), each with its fix. Omitted when there are none.
             */
            formula_warnings?: components["schemas"]["FormulaWarning"][] | null;
            /** Parameters */
            parameters: components["schemas"]["PartParameter"][];
            /** Tree Version */
            tree_version: number;
        };
        /**
         * PartParametersUpdate
         * @description ``PUT /api/v1/parts/{id}/parameters``: replace the whole table.
         */
        PartParametersUpdate: {
            /** Expected Tree Version */
            expected_tree_version: number;
            /** Parameters */
            parameters: components["schemas"]["PartParameterInput"][];
        };
        /**
         * PartResponse
         * @description A part as stored — identity, ownership, unit, timestamps, rebuild health.
         *
         *     The feature tree itself is not inlined here (it is its own
         *     ``GET /parts/{id}/features`` response, docs/design/feature-tree.md); what
         *     IS here is the fixed-size last-evaluate record (§4.4a) so a register can
         *     tell the truth about a whole drawer of parts in one query — five scalars per
         *     row, never per-feature or per-sheet growth.
         */
        PartResponse: {
            /**
             * Appearances
             * @description The bodies' appearances (APPEARANCE), one per body, keyed by the id of the feature or plugin member that created it. Empty when every body is drawn in the default grey. An entry naming a body the tree no longer makes is inert.
             */
            appearances?: components["schemas"]["BodyAppearance"][];
            /**
             * Body Names
             * @description The user's body renames (BODY-NAMES), one per body, keyed by the id of the feature or plugin member that created it. Empty when no body was renamed. A rename naming a body the tree no longer makes is inert.
             */
            body_names?: components["schemas"]["BodyName"][];
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Eval Scope
             * @description How much of the tree the live verdict covers: 'whole' (the entire tree ran) or 'rolled_back' (the travel stop held features out, so `eval_state` describes a PREFIX — an 'ok' here is NOT a claim that the part builds). Null when there is no live verdict to qualify ('never'/'stale') or when the record predates scope tracking; null must not be read as 'whole'. Orthogonal to `eval_state` because the two combine: a rolled-back tree can also fail (see PartEvalScope).
             */
            eval_scope?: ("whole" | "rolled_back") | null;
            /**
             * Eval State
             * @description Rebuild health a consumer may act on NOW: 'never' (not evaluated), 'ok'/'failed' (evaluated, and that verdict still applies to the current tree), or 'stale' (evaluated, but the tree changed since — status unknown). Derived server-side from the last_eval_* fields against the part's current tree_version (feature-tree.md §4.4a), so a stale claim is never dressed up as a current one. It says NOTHING about how much of the tree was evaluated — read `eval_scope` before presenting 'ok' as a verdict on the part.
             * @enum {string}
             */
            eval_state: "never" | "ok" | "failed" | "stale";
            /**
             * Folder Id
             * @description The folder this document is filed in, or null when it is UNFILED (at the root of its drawer). Null is a real state, not a missing value — see loft_wire.folders. Changed only by the document's `/move` route, which is not a document edit: it moves neither the concurrency counter nor `updated_at`.
             */
            folder_id?: string | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Last Eval At
             * @description When that evaluate was recorded (documents' clock); null if never evaluated. For display ('failed 20 min ago'), NOT for deciding staleness.
             */
            last_eval_at: string | null;
            /**
             * Last Eval Status
             * @description Raw recorded outcome of the last evaluate, or null if the part was never evaluated. Read `eval_state` for the verdict — this field alone cannot say whether it still applies.
             */
            last_eval_status: ("ok" | "failed") | null;
            /**
             * Last Eval Tree Version
             * @description The tree_version the recorded status describes; null if never evaluated. Differs from the part's current tree_version exactly when `eval_state` is 'stale'.
             */
            last_eval_tree_version: number | null;
            /**
             * Length Unit
             * @description Document display unit (docs/design/units.md §1); DISPLAY metadata only — storage stays canonical mm.
             * @enum {string}
             */
            length_unit: "mm" | "cm" | "m" | "in" | "ft";
            /** @description What the part is made of (docs/design/materials.md §2). Always present; an assignment with `default_material: null` and no overrides is the honest empty state — no material, therefore no mass. A stored NULL reads back as that empty assignment so a consumer has ONE shape to render, never null-vs-empty. */
            materials: components["schemas"]["MaterialAssignment"];
            /** Name */
            name: string;
            /**
             * Owner Id
             * Format: uuid
             * @description Owning user id (gateway-verified)
             */
            owner_id: string;
            /**
             * Tree Version
             * @description The part's CURRENT monotonic optimistic-concurrency counter (feature-tree.md §1.2) — bumped in the same transaction as any tree write. Two uses: the `expected_tree_version` a write echoes, and the DENOMINATOR of the staleness comparison (`is_stale_for_tree`) — a consumer holding a result stamped with the version it was built from (EvaluateTreeResult.tree_version) knows whether what it displays is still current. Mirrors AssemblyResponse.doc_version on the assembly header row.
             */
            tree_version: number;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * PartUpdate
         * @description Rename, re-unit and/or re-material a part. Bumps ``tree_version`` (any
         *     document edit bumps — the feature-tree.md §1.2 pattern applied to the part
         *     header).
         *
         *     Every mutable field is optional; at least one must be provided. Changing
         *     the display unit is a document edit (docs/design/units.md §U1) — it does
         *     NOT convert any stored ``*_mm`` value, only relabels how they render.
         *     Changing the material does more: mass is derived from it, so the recorded
         *     evaluate stops applying (see ``materials`` below).
         */
        PartUpdate: {
            /**
             * Appearances
             * @description Replace the part's WHOLE set of body appearances (APPEARANCE): one finish and colour per body, keyed by the id of the feature or plugin member that created it. Omitted/null leaves them untouched; an empty list clears them back to the default grey. Display metadata only: the recorded evaluate stays current.
             */
            appearances?: components["schemas"]["BodyAppearance"][] | null;
            /**
             * Body Names
             * @description Replace the part's WHOLE set of body renames (BODY-NAMES): one name per body, keyed by the id of the feature or plugin member that created it. A rename wins over a member body's own name ('Front wall · Stud 3'). Omitted/null leaves them untouched; an empty list clears them. Display metadata only: the recorded evaluate stays current.
             */
            body_names?: components["schemas"]["BodyName"][] | null;
            /**
             * Expected Tree Version
             * @description Optimistic-concurrency guard: the tree_version the client last saw; a stale value is rejected 422 (feature-tree.md §1.2)
             */
            expected_tree_version: number;
            /**
             * Length Unit
             * @description New document display unit (metadata only)
             */
            length_unit?: ("mm" | "cm" | "m" | "in" | "ft") | null;
            /** @description Replace the part's WHOLE material assignment (default + per-body overrides, docs/design/materials.md §2). Omitted/null leaves it untouched; send an EMPTY assignment ({}) to clear it back to 'no material', which makes mass unknown again. Wholesale replacement, not a merge, so the request states the full intended state and two concurrent edits cannot interleave into an assignment neither sent. Unlike a rename or a unit change this DOES invalidate the recorded evaluate: mass is derived from it. */
            materials?: components["schemas"]["MaterialAssignment"] | null;
            /**
             * Name
             * @description New part name
             */
            name?: string | null;
        };
        /**
         * PartVersion
         * @description One saved version, without its tree.
         */
        PartVersion: {
            /**
             * Author
             * @description Display name, or null when not given
             */
            author: string | null;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /** Feature Count */
            feature_count: number;
            /** Message */
            message: string;
            /** Name */
            name: string;
            /**
             * Seq
             * @description Per-part number, 1, 2, 3...; never reused
             */
            seq: number;
            /**
             * Tree Sha256
             * @description sha256 of the version's canonical tree.json bytes
             */
            tree_sha256: string;
        };
        /**
         * PartVersionCreate
         * @description ``POST /api/v1/parts/{id}/versions``: name the part's current tree.
         *
         *     ``expected_tree_version``, when given, makes the save refuse
         *     (``stale_tree_version``) if the tree moved since the caller last saw it,
         *     so the version holds exactly what the user was looking at.
         */
        PartVersionCreate: {
            /**
             * Author
             * @description Display name to record as the author. A name only: no email or account id is ever stored with a version.
             */
            author?: string | null;
            /** Expected Tree Version */
            expected_tree_version?: number | null;
            /**
             * Message
             * @description Optional longer note: what changed and why
             * @default
             */
            message: string;
            /**
             * Name
             * @description What the version is called, e.g. 'Rev B'
             */
            name: string;
        };
        /**
         * PartVersionListResponse
         * @description A part's versions, newest first.
         */
        PartVersionListResponse: {
            /** Versions */
            versions: components["schemas"]["PartVersion"][];
        };
        /**
         * PartVersionRestore
         * @description ``POST /api/v1/parts/{id}/versions/{seq}/restore``: one undoable edit.
         */
        PartVersionRestore: {
            /** Expected Tree Version */
            expected_tree_version: number;
        };
        /**
         * PathSketchCurve
         * @description ``kind: "sketch_curve"``: one curve entity of an EARLIER sketch.
         *
         *     ``sketch`` may also name a 3D sketch (:mod:`loft_wire.sketch_3d`), whose
         *     lines are already in model space; ``entity`` is then a line id.
         *
         *     ``sketch`` materialises into ``feature_dependencies`` like an extrude's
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
         * @description ``scope: {"kind": "body"}`` — repeat the CURRENT BODY (the v1 reading).
         *
         *     The v1 semantic, NAMED rather than implied (design §2): both inference rules
         *     above run verbatim, on the same code path, producing the same bytes — so the
         *     shipped pattern goldens' byte identity is STRUCTURAL, not measured. This scope
         *     still flips as §1 measures; that is what "additive" costs, and the flip is now a
         *     documented property of a legacy reading the UI never authors rather than the
         *     only available spelling.
         */
        PatternBodyScope: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "body";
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
         * PatternCreate
         * @description Add a component pattern to an assembly.
         */
        PatternCreate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Pattern
             * @description The pattern (on `type`)
             */
            pattern: components["schemas"]["LinearComponentPattern"] | components["schemas"]["CircularComponentPattern"] | components["schemas"]["HoleComponentPattern"];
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
         *     TREE order — never array order (§6: array order is UI-incidental, so honouring
         *     it would make identical models tessellate to different bytes). The placements
         *     come from the SAME kernel helpers the ``body`` path calls, so what a selection
         *     repeats can never drift from what a pattern applies.
         *
         *     ``features`` names :class:`FeatureRef`s rather than bare UUIDs so each selection
         *     materialises into ``feature_dependencies`` for free (feature-tree §2.3): deleting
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
         * PatternMutationResponse
         * @description Result of a pattern write: the pattern + the new version.
         */
        PatternMutationResponse: {
            /** Doc Version */
            doc_version: number;
            pattern: components["schemas"]["PatternResponse"];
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
         *     ``features``, which DOES materialise ``feature_dependencies``. It defaults to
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
         * PatternResponse
         * @description A pattern as stored.
         */
        PatternResponse: {
            /**
             * Assembly Id
             * Format: uuid
             */
            assembly_id: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Order Index
             * @description Stable order in the assembly's tree
             */
            order_index: number;
            /** Pattern */
            pattern: components["schemas"]["LinearComponentPattern"] | components["schemas"]["CircularComponentPattern"] | components["schemas"]["HoleComponentPattern"];
        };
        /**
         * PatternUpdate
         * @description Replace a pattern's definition (its id and position stay).
         */
        PatternUpdate: {
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §1.2)
             */
            expected_version: number;
            /**
             * Pattern
             * @description The new definition
             */
            pattern: components["schemas"]["LinearComponentPattern"] | components["schemas"]["CircularComponentPattern"] | components["schemas"]["HoleComponentPattern"];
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
         *     ``tangent_chain`` extends every resolved pick along its tangent neighbours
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
             * @description Extend each picked edge along its tangent neighbours on every rebuild (SolidWorks' Tangent propagation, Fusion's Tangent chain). Absent reads false: the picked edges alone, as before.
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
         * PluginCatalog
         * @description Every released version of every installed plugin (``GET /api/v1/plugins``),
         *     ordered by id, newest version first.
         */
        PluginCatalog: {
            /** Plugins */
            plugins: components["schemas"]["PluginManifest"][];
        };
        /**
         * PluginManifest
         * @description One released version of a plugin: what the toolbar and form are built
         *     from (``GET /api/v1/plugins``). Immutable once released: a change to what
         *     the plugin builds from existing inputs is a new version.
         */
        PluginManifest: {
            /**
             * Description
             * @description One-line help for the tool.
             */
            description: string;
            /**
             * Group
             * @description Where the tool is offered: `build` in a part's Build toolbar, `fastener` in an assembly's Insert fastener only (FASTENER-LIBRARY).
             * @default build
             * @enum {string}
             */
            group: "build" | "fastener";
            /**
             * Id
             * @description Stable plugin id, e.g. 'loft.twisted_prism'.
             */
            id: string;
            /** Inputs */
            inputs: (components["schemas"]["LengthInput"] | components["schemas"]["AngleInput"] | components["schemas"]["CountInput"] | components["schemas"]["ChoiceInput"] | components["schemas"]["ProfileInput"] | components["schemas"]["FeatureReferenceInput"] | components["schemas"]["FeatureListInput"] | components["schemas"]["SegmentsInput"] | components["schemas"]["MaterialInput"] | components["schemas"]["ListInput"])[];
            /**
             * Latest
             * @description True on the newest released version of this plugin: the one a new feature is inserted with. Older versions are listed so a feature pinned to one still gets its form.
             * @default false
             */
            latest: boolean;
            /**
             * Members
             * @description Roles the expansion's members take, in tree order.
             */
            members: components["schemas"]["PluginMemberRole"][];
            /**
             * Title
             * @description Toolbar and tree title, e.g. 'Twisted prism'.
             */
            title: string;
            /**
             * Version
             * @description Released version, MAJOR.MINOR.PATCH.
             */
            version: string;
        };
        /**
         * PluginMemberRole
         * @description A role the plugin's members take (``joist``, ``path``): the middle
         *     segment of each member's id, and the group a member unfolds under in the
         *     tree.
         */
        PluginMemberRole: {
            /** Description */
            description?: string | null;
            /** Role */
            role: string;
            /** Title */
            title: string;
        };
        /**
         * PluginUpdate
         * @description The newest release a stored custom feature may be updated to
         *     (OPENING-UPDATE, PLUGIN-UPDATE-ALL), as Onshape marks a custom feature
         *     whose Feature Studio has a newer version and Fusion badges out-of-date
         *     content. Offered only where the plugin declares an explicit map of the
         *     stored inputs into the newer release; new inputs take their defaults, so
         *     the update may add members, and the offer names them. The update is an
         *     ordinary edit, one undo step.
         */
        PluginUpdate: {
            /**
             * Adds
             * @description What the update adds to this feature (and to the feature hosting it), one count and noun each: "11 ceiling joists", "3 post bases". Empty when it adds nothing.
             */
            adds?: string[];
            /**
             * Quiet
             * @description True when the update changes no member of this feature or its host: the tree shows no badge, but Update all still takes it.
             * @default false
             */
            quiet: boolean;
            /**
             * Relays
             * @description What the update moves of what this feature (or its host) already built, one count and noun each: "19 joists", "20 subfloor panels". Empty when it keeps every stored member in place.
             */
            relays?: string[];
            /**
             * Separate
             * @description True when the update re-lays stored members (``relays``): it is offered on this feature alone, and Update all leaves it, listed in ``skipped_updates``, for its own decision.
             * @default false
             */
            separate: boolean;
            /**
             * Summary
             * @description What the update changes, in the action's words, starting with what it adds ("Adds 3 pier footings and 3 post bases.")
             */
            summary: string;
            /**
             * To Version
             * @description The release the update re-pins the feature to
             */
            to_version: string;
        };
        /**
         * PluginUpdateRequest
         * @description Update custom features to their newer releases (OPENING-UPDATE).
         *
         *     Onshape's "Update" on a custom feature and its "Update all" on the Part
         *     Studio: each named feature (or, with ``feature_ids`` null, every feature
         *     whose response carries ``plugin_update``, but a ``separate`` one) is
         *     re-pinned to that release, its inputs carried by the plugin's explicit
         *     map, and re-expanded with its hosts and the features that pick it. All
         *     of it is ONE edit: one ``tree_version`` bump and one undo step. Named
         *     features are all-or-nothing: one with no update, or a refused one,
         *     writes nothing (422). Update all instead skips a refused feature and
         *     lists it, with each ``separate`` one, in ``skipped_updates``.
         */
        PluginUpdateRequest: {
            /** Expected Tree Version */
            expected_tree_version: number;
            /**
             * Feature Ids
             * @description The features to update, in any order (they are updated in tree order); null updates every feature that has an update.
             */
            feature_ids?: string[] | null;
        };
        /**
         * PluginUpdateResponse
         * @description The tree after an update, and what Update all left out of date.
         */
        PluginUpdateResponse: {
            /**
             * Can Redo
             * @description A later history snapshot exists
             */
            can_redo: boolean;
            /**
             * Can Undo
             * @description An earlier history snapshot exists (docs/design/undo-redo.md)
             */
            can_undo: boolean;
            /** @description Set when the part is a library fastener (FASTENER-LIBRARY): its designation and thread. Omitted otherwise. */
            fastener?: components["schemas"]["FastenerInfo"] | null;
            /** Features */
            features: components["schemas"]["FeatureResponse"][];
            /**
             * Part Id
             * Format: uuid
             */
            part_id: string;
            /**
             * Rollback Feature Id
             * @description Last INCLUDED feature; null = bar at the tip (§3)
             */
            rollback_feature_id: string | null;
            /**
             * Skipped Updates
             * @description Set by Update all (`POST .../features/plugin-updates` with no ids): the features it left out of date, and why. Omitted otherwise.
             */
            skipped_updates?: components["schemas"]["SkippedPluginUpdate"][] | null;
            /** Tree Version */
            tree_version: number;
        };
        /**
         * PluginWarning
         * @description One stored custom feature's geometry warning, with its fix if any.
         */
        PluginWarning: {
            /**
             * Code
             * @description 'roof_through_sheathing': the roof's tails pass through wall sheathing, so the two share volume; 'crawl_height_low': a foundation's crawl height is under the 18 in of IRC R317.1; 'ceiling_joists_omitted': a gable's chosen ceiling joist would pass its ridge board, so the roof is built without them; 'stair_throat_thin': a stair's cut stringers keep under AWC DCA6's 5 in throat; 'stair_stringer_span': a stair's cut stringers span more than DCA6's 6'-0" horizontally between supports; 'stair_guard_required': a stair's top tread is over 30 in up and its open sides have no guard (IRC R312.1.1); 'stair_deck_guard': the deck's guard runs across the stair's head; 'wall_finish_no_sheathing': a wall has an Exterior finish but no sheathing, so it is built without siding; 'roof_roofing_no_overhang': a gable has Roofing picked but no eave overhang, so it is built without roofing
             * @enum {string}
             */
            code: "roof_through_sheathing" | "crawl_height_low" | "ceiling_joists_omitted" | "stair_throat_thin" | "stair_stringer_span" | "stair_guard_required" | "stair_deck_guard" | "wall_finish_no_sheathing" | "roof_roofing_no_overhang";
            /**
             * Message
             * @description Names the problem and what fixes it
             */
            message: string;
            /**
             * Overlap In3
             * @description The volume the roof shares with the sheathing (in^3); 0 for a warning that is not an overlap
             */
            overlap_in3: number;
            /**
             * Pairs
             * @description How many (roof member, sheathing panel) pairs share it; 0 for a warning that is not an overlap
             */
            pairs: number;
            /**
             * Update To
             * @description The release whose expansion notches it (the 'Update to' action re-pins the feature to it with the same inputs); null when no release can (a typed roof picks no walls)
             */
            update_to: string | null;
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
         * PrefetchRequest
         * @description Warm the rebuild cache for a part, addressed the way the CLIENT sees it.
         *
         *     The browser knows the intent and the feature id; it does not know (and must
         *     not assemble) the evaluation-ready feature list — documents owns that,
         *     rollback bar and param upcasts included. So this carries the intent, and the
         *     gateway turns it into the geometry service's :class:`WarmTreeRequest` using
         *     the SAME ``/evaluation-request`` hop a real evaluate uses, which is what
         *     makes the warm land on the key the real evaluate will probe.
         *
         *     Best-effort by construction: a target that is not in the current evaluation
         *     prefix (rolled back past, or already deleted) is a 200 with
         *     ``accepted: false``, never an error — a prefetch that cannot be honoured just
         *     means the next rebuild is as slow as it always was.
         */
        PrefetchRequest: {
            /**
             * Feature Id
             * Format: uuid
             * @description The feature the intent points at: the one whose editor is open, or the one the travel stop is being dropped after.
             */
            feature_id: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "feature_edit" | "travel_stop";
            /**
             * Part Id
             * Format: uuid
             * @description The part being edited or scrubbed.
             */
            part_id: string;
            /**
             * Ticket
             * @description Client-chosen identity of this intent (e.g. one per open editor). Namespaced per user by the gateway, so one client can never cancel another's speculation.
             */
            ticket: string;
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
         * PriceBookEntry
         * @description One price: a material and profile, per stock piece, foot or board foot.
         */
        PriceBookEntry: {
            /**
             * Material
             * @description Library material, e.g. 'spf_lumber'.
             * @enum {string}
             */
            material: "steel_1018" | "stainless_304" | "aluminium_6061" | "brass_c360" | "abs" | "pla" | "nylon_6" | "spf_lumber" | "dfl_lumber" | "southern_pine_pt" | "white_oak" | "lvl" | "glulam_dfl" | "osb" | "plywood" | "steel_a992" | "concrete" | "pvc" | "glass" | "steel_a615" | "steel_f1554" | "gypsum" | "melamine" | "xps_foam" | "fibre_cement" | "western_red_cedar" | "asphalt_shingle" | "polypropylene" | "aluminium_3105" | "steel_fastener";
            /**
             * Price Cents
             * @description Price in the book's currency's minor unit (cents), as an integer: 398 is $3.98.
             */
            price_cents: number;
            /**
             * Profile
             * @description Lumber profile, e.g. 'us_2x4', sheet product, e.g. 'osb_7_16', window or door unit, e.g. 'window_3040', foundation item, e.g. 'ready_mix', casework item, e.g. 'hinge', siding product, e.g. 'vinyl_d4', or roofing item, e.g. 'drip_edge'.
             */
            profile: ("us_1x2" | "us_1x4" | "us_1x6" | "us_1x8" | "us_1x10" | "us_1x12" | "us_5_4x4" | "us_5_4x6" | "us_2x2" | "us_2x3" | "us_2x4" | "us_2x6" | "us_2x8" | "us_2x10" | "us_2x12" | "us_4x4" | "us_4x6" | "us_6x6" | "us_6x8" | "us_8x8" | "us_8x10" | "us_8x12" | "us_10x10" | "us_10x12" | "us_12x12") | ("osb_7_16" | "plywood_15_32" | "plywood_23_32" | "gypsum_1_2" | "gypsum_5_8" | "plywood_3_4" | "melamine_3_4" | "plywood_1_2" | "plywood_1_4" | "gypsum_ceiling_1_2") | string | ("ready_mix" | "rebar_4" | "anchor_bolt_1_2" | "foundation_vent" | "crawl_access_door" | "concrete_bag_80" | "post_base_4x4" | "post_base_4x6" | "post_base_6x6") | ("edge_banding" | "hinge" | "slide_12" | "slide_14" | "slide_16" | "slide_18" | "slide_20" | "slide_22" | "slide_24") | ("fibre_cement_lap_8_25" | "vinyl_d4" | "cedar_bevel_1_2x8") | ("shingle_architectural" | "underlayment_synthetic" | "drip_edge" | "shingle_starter" | "ridge_cap");
            /**
             * Sheet
             * @description The sheet a sheet product's 'each' price is for ('4x8', '4x9', '4x10', '4x12'); null for lumber.
             */
            sheet?: ("4x8" | "4x9" | "4x10" | "4x12") | null;
            /**
             * Stock Length Ft
             * @description The stock length a lumber 'each' price is for (ft); null for a sheet or a per-foot or per-board-foot price.
             */
            stock_length_ft?: number | null;
            /**
             * Unit
             * @description 'each' (one stock piece of `stock_length_ft`, one sheet of `sheet`, one unit or one anchor bolt), 'linear_foot' or 'board_foot' (any stock length; lumber only, and a siding board per foot), 'cubic_yard' (ready-mix concrete only, per yd³ ordered), or 'square' (vinyl siding only, per 100 ft² of wall).
             * @enum {string}
             */
            unit: "each" | "linear_foot" | "board_foot" | "cubic_yard" | "square";
        };
        /**
         * PriceBookResponse
         * @description The caller's price book. A user who never saved one has an empty USD
         *     book (``updated_at`` null, ``version`` 0).
         */
        PriceBookResponse: {
            /**
             * Currency
             * @constant
             */
            currency: "USD";
            /** Entries */
            entries?: components["schemas"]["PriceBookEntry"][];
            /**
             * Updated At
             * @description When the book was last saved; null if never.
             */
            updated_at?: string | null;
            /**
             * Version
             * @description 0 until the first save, then one more per save. Send it back as `If-Match` on the `PUT` (also served as the `ETag`).
             * @default 0
             */
            version: number;
        };
        /**
         * PriceBookUpdate
         * @description ``PUT /api/v1/price-book``: the whole book, replacing the stored one.
         */
        PriceBookUpdate: {
            /**
             * Currency
             * @description ISO 4217 code.
             * @default USD
             * @constant
             */
            currency: "USD";
            /**
             * Entries
             * @description Every entry, in the user's order; one per material, profile, unit and stock length or sheet.
             */
            entries?: components["schemas"]["PriceBookEntry"][];
        };
        /**
         * PriceBookVersionDetails
         * @description A 412's ``details``: the version the book is at now.
         */
        PriceBookVersionDetails: {
            /**
             * Version
             * @description The stored book's version now.
             */
            version: number;
        };
        /**
         * PriceBookVersionEnvelope
         * @description A refused save as it appears on the wire (the standard envelope).
         */
        PriceBookVersionEnvelope: {
            error: components["schemas"]["PriceBookVersionError"];
        };
        /**
         * PriceBookVersionError
         * @description The ``error`` member of a price-book 412 or 428 (the py-kit envelope,
         *     with typed ``details``).
         */
        PriceBookVersionError: {
            /**
             * Code
             * @description 'price_book_stale' (412) or 'price_book_version_required' (428): the machine code a client branches on.
             */
            code: string;
            /** @description The book's version now (412); null on a 428. */
            details?: components["schemas"]["PriceBookVersionDetails"] | null;
            /** Message */
            message: string;
            /** Request Id */
            request_id?: string | null;
        };
        /**
         * ProfileInput
         * @description An earlier SKETCH whose closed wire is the profile (picked in the
         *     viewport or the tree). Stored as a ``FeatureRef``.
         */
        ProfileInput: {
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "profile";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
        };
        /**
         * ProjectedPoint
         * @description A 2D point of a projected view edge, in view-plane mm at the view's scale.
         *
         *     View-local millimetres (model-mm x the view scale, design §9 q4) — NOT yet
         *     placed at a sheet position (sheet layout is a later slice). A projected edge's
         *     endpoints, midpoint, centre, and polyline sample points are all this type.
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
         *     (§1.4) — a consumer serialising them verbatim gets byte-deterministic output.
         */
        ProjectedViewEdge: {
            /** @description Circle/arc centre (null for line/polyline) */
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
             * @description For a STRAIGHT dimensionable edge (design §3.3): True iff this edge's canonical `start` projected point corresponds to `source_edge`'s canonical `end_a` (False → `end_b`). The model→projected endpoint correspondence the lexicographic canonicalisation of `start`/`end` would otherwise drop — it lets a point-to-point linear dimension name the correct model endpoint (`DimensionEndpointRef.endpoint`) from a picked projected end WITHOUT re-deriving the view frame + projection. Null for a non-straight edge (circle/arc/polyline) or any edge with no single clean model source (silhouette/free-form/ambiguous, §1.5) — same optional-provenance style as `source_edge`.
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
         *     Gimbal-free, minimal, and renormalises cleanly under iteration (design
         *     §2.3), so no lossy Euler/matrix conversion crosses the boundary. All four
         *     components are required — a partial quaternion is a request-validation 422,
         *     never a silently-defaulted rotation. Identity is ``(0, 0, 0, 1)``; the
         *     solver renormalises to the unit sphere, so an authored value need not be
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
         * RebarRun
         * @description One bar a pour carries, listed not drawn: its centreline length.
         */
        RebarRun: {
            /**
             * Closed
             * @description A closed loop (lapped where it closes) or an open run.
             */
            closed: boolean;
            /**
             * Item
             * @default rebar_4
             * @constant
             */
            item: "rebar_4";
            /**
             * Length Mm
             * @description Centreline length (mm).
             */
            length_mm: number;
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
         * RegisterRequest
         * @description Create an account. Policy: 8-256 chars, enforced in the route.
         */
        RegisterRequest: {
            /**
             * Email
             * Format: email
             * @description Account email; unique, case-insensitive
             */
            email: string;
            /**
             * Password
             * Format: password
             * @description Plaintext password, 8-256 characters (never stored; argon2id-hashed)
             */
            password: string;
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
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behaviour / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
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
         * RollbackBarMove
         * @description Move the rollback bar (§3): the id of the last included feature, or
         *     null for the tip. Bumps ``tree_version`` (it changes what an evaluation
         *     of the part means).
         */
        RollbackBarMove: {
            /** Expected Tree Version */
            expected_tree_version: number;
            /** Rollback Feature Id */
            rollback_feature_id: string | null;
        };
        /**
         * RoofEdgeRun
         * @description One edge of a roof plane, listed on a deck panel (ROOFING): an eave
         *     (drip edge and starter), a rake (drip edge) or the ridge (ridge cap), by
         *     its length along the edge.
         */
        RoofEdgeRun: {
            /**
             * Edge
             * @enum {string}
             */
            edge: "eave" | "rake" | "ridge";
            /**
             * Length Mm
             * @description Along the edge (mm).
             */
            length_mm: number;
        };
        /**
         * RoofingItem
         * @description One listed roofing item: what it covers and how it is priced.
         */
        RoofingItem: {
            /**
             * Coverage In2
             * @description Roof one unit covers (in²): a bundle 1/3 square, a roll 10 squares; null for an item bought by length.
             */
            coverage_in2?: number | null;
            /**
             * Key
             * @description Price-book key, e.g. 'drip_edge'.
             * @enum {string}
             */
            key: "shingle_architectural" | "underlayment_synthetic" | "drip_edge" | "shingle_starter" | "ridge_cap";
            /**
             * Material
             * @description Library material the item is priced as.
             * @enum {string}
             */
            material: "asphalt_shingle" | "polypropylene" | "aluminium_3105";
            /**
             * Name
             * @description As listed, e.g. 'Drip edge'.
             */
            name: string;
            /**
             * Price Unit
             * @description How a price-book entry prices it: a bundle, a roll or a stick Each; starter and ridge cap per linear foot.
             * @enum {string}
             */
            price_unit: "each" | "linear_foot";
            /**
             * Sale
             * @description 'area': whole units over a net area plus waste (a bundle of shingles, a roll of underlayment); 'stick': drip edge per stick, each run lapped on its own; 'foot': whole feet of the line's length.
             * @enum {string}
             */
            sale: "area" | "stick" | "foot";
            /**
             * Stock Length Ft
             * @description The stick an Each price is for (ft): 10 for drip edge; null otherwise.
             */
            stock_length_ft?: number | null;
        };
        /**
         * RoofingTakeoff
         * @description Set on each roof deck panel (ROOFING): the cut list buys the shingles
         *     and underlayment over its MEASURED net area with this allowance, and
         *     lists the edges it carries (one panel of each plane carries them).
         */
        RoofingTakeoff: {
            /**
             * Edges
             * @description The plane's edges, on its first deck panel only: its eave, its rakes and (on one plane) the ridge.
             */
            edges?: components["schemas"]["RoofEdgeRun"][];
            /**
             * Shingles
             * @description The shingle product.
             * @default shingle_architectural
             * @constant
             */
            shingles: "shingle_architectural";
            /**
             * Underlayment
             * @description The underlayment.
             * @default underlayment_synthetic
             * @constant
             */
            underlayment: "underlayment_synthetic";
            /**
             * Waste Percent
             * @description Ordered over the net area (percent), then rounded up to whole bundles and rolls.
             * @default 10
             */
            waste_percent: number;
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
         *     current centre). Null for a line placed freely.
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
            /** @description A hole rim the line passes through the centre of; the line follows that hole after a model edit. Null for a free line. */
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
         * @description A point in a parent view's plane, in MODEL millimetres (scale 1:1).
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
         * SegmentsInput
         * @description Lines of an OUTLINE, by their sketch ids, in pick order (BUILDING-OUTLINE):
         *     the wall of an outline a window sits in, the walls of an outline that
         *     define a roof's slope (Revit's "Defines Slope"). Stored as a list of line
         *     ids (``["e1", "e3"]``); an empty pick is stored as no value, allowed only
         *     when ``min_items`` is 0.
         *
         *     The outline is the sketch that ``outline_input`` (another input of this
         *     manifest, a feature or feature-list pick) leads to: the picked sketch
         *     itself, or the ``outline`` input of the picked custom feature (a
         *     ``loft.wall`` in outline mode); for a feature list, its first pick. The
         *     form offers that sketch's non-construction lines, each named by the way
         *     the wall on it faces in the world, as the roof names its planes: the
         *     outward normal of the line (the side away from the loop's inside) is
         *     ``front`` when it points most nearly to -Y, ``back`` +Y, ``left`` -X and
         *     ``right`` +X (a tie goes to front/back); two lines facing one way are
         *     numbered along the loop clockwise from the sketch's first line
         *     (``front``, ``front 2``). The plugin checks every id against the
         *     outline.
         */
        SegmentsInput: {
            /**
             * Description
             * @description Help text under the field.
             */
            description?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "segments";
            /**
             * Label
             * @description Form label, e.g. 'Twist angle'.
             */
            label: string;
            /**
             * Max Items
             * @description Most lines to pick.
             * @default 32
             */
            max_items: number;
            /**
             * Min Items
             * @description Fewest lines to pick; 0 makes the input optional.
             * @default 0
             */
            min_items: number;
            /**
             * Name
             * @description Key in the custom feature's `params.inputs`, and the pointer an expression drives (`/inputs/<name>`). A length's name ends `_mm` and an angle's `_deg`, as a base feature's fields do.
             */
            name: string;
            /**
             * Outline Input
             * @description The input of this manifest whose pick carries the outline.
             */
            outline_input: string;
            /**
             * Superseded By
             * @description Another input of this manifest that makes this one unused: a feature pick, once set (a wall's start, direction and length when an outline is picked, BUILDING-OUTLINE), or a choice, on any option but `superseded_unless` (a window's typed size unless Size is Custom, OPENING-UNITS). The form hides this input while it is unused; its stored value is kept. Absent: always used.
             */
            superseded_by?: string | null;
            /**
             * Superseded Unless
             * @description When `superseded_by` names a choice: the option of it that uses this input ('custom'); every other option hides it. Absent for a feature pick.
             */
            superseded_unless?: string | null;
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
            /** @description Genuinely mass-weighted centre of mass (mm), or null when any contributing body has no material. For a single-material shape it equals `centroid`; for mixed materials it does not. */
            center_of_mass?: components["schemas"]["Vec3"] | null;
            /** @description Centroid of VOLUME (mm) — the geometric centre. Equal to the centre of mass only when the whole shape is one material; for a multi-material roll-up read `center_of_mass` instead. */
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
         * SheetContent
         * @description One sheet plus its views, dimensions, and annotations (design §2.2).
         */
        SheetContent: {
            /** Annotations */
            annotations: components["schemas"]["AnnotationResponse"][];
            /** Dimensions */
            dimensions: components["schemas"]["DimensionResponse"][];
            sheet: components["schemas"]["SheetResponse"];
            /** Views */
            views: components["schemas"]["ViewResponse"][];
        };
        /**
         * SheetCreate
         * @description Add a sheet to a drawing (append at the tip; design §2.2).
         */
        SheetCreate: {
            /**
             * Dimension Unit
             * @description The unit dimensions print in; null = millimetres
             */
            dimension_unit?: ("mm" | "in") | null;
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
            /**
             * General Tolerance
             * @description The tolerance of every dimension that carries none, printed in the title block; null = the sheet states none
             */
            general_tolerance?: (components["schemas"]["Iso2768Tolerance"] | components["schemas"]["DecimalPlaceTolerance"] | components["schemas"]["TextTolerance"]) | null;
            /**
             * Name
             * @description Sheet name ("Sheet 1")
             */
            name: string;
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
             * Size
             * @description Sheet size (ISO / ANSI)
             * @default A4
             * @enum {string}
             */
            size: "A4" | "A3" | "A2" | "A1" | "A0" | "ANSI_A" | "ANSI_B" | "ANSI_C" | "ANSI_D";
            /** @description Free-text title block (design §9 q6) */
            title_block?: components["schemas"]["TitleBlock"] | null;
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
         * SheetGood
         * @description One sheet product: a material at a thickness.
         */
        SheetGood: {
            /**
             * Key
             * @enum {string}
             */
            key: "osb_7_16" | "plywood_15_32" | "plywood_23_32" | "gypsum_1_2" | "gypsum_5_8" | "plywood_3_4" | "melamine_3_4" | "plywood_1_2" | "plywood_1_4" | "gypsum_ceiling_1_2";
            /**
             * Material
             * @description Library material of the panels.
             * @enum {string}
             */
            material: "osb" | "plywood" | "gypsum" | "melamine";
            /**
             * Name
             * @description As sold, e.g. '7/16 OSB'.
             */
            name: string;
            /**
             * Thickness In
             * @description Thickness (in).
             */
            thickness_in: number;
            /**
             * Thickness Mm
             * @description Thickness (mm).
             */
            thickness_mm: number;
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
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behaviour / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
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
         *     ``feature_id`` materialises the dependency on the base-flange feature exactly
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
         *     pick uses (topological-naming §10); its ``feature_id`` materialises the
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
             * @description INNER bend radius (mm) of the hem fold; the layers' air gap is exactly 2 x this. Omitted (None) is derived from `hem_type` and the part's gauge — 0.05 x gauge closed, 0.5 x gauge open. It is NOT inherited from the part's base-flange `bend_radius_mm` (that describes a free-standing die bend, and inheriting it put a 6 mm gap inside a 'closed' hem on 2 mm sheet — HEM-1). A value overrides the derived radius, but one that describes the OTHER hem type is REFUSED (`hem_type_radius_conflict`) rather than silently building a mislabelled hem: at most 0.125 x gauge for 'closed', at least 0.125 x gauge for 'open'. A zero radius (zero-gap degenerate fold) is rejected by the `gt=0` bound.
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
         * SheetMutationResponse
         * @description Result of a single-sheet mutation: the sheet + the new version.
         */
        SheetMutationResponse: {
            /** Doc Version */
            doc_version: number;
            sheet: components["schemas"]["SheetResponse"];
        };
        /**
         * SheetPoint
         * @description A 2D point in SHEET space (mm), origin at the title-block corner (§9 q4).
         *
         *     Sheet space is millimetres at 1:1; a view's scale maps model-mm → sheet-mm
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
         * SheetResponse
         * @description A sheet as stored (design §2.2).
         */
        SheetResponse: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Dimension Unit
             * @description The unit dimensions print in; null = millimetres
             */
            dimension_unit?: ("mm" | "in") | null;
            /**
             * Drawing Id
             * Format: uuid
             */
            drawing_id: string;
            /**
             * General Tolerance
             * @description The tolerance of every dimension that carries none, printed in the title block; null = the sheet states none
             */
            general_tolerance?: (components["schemas"]["Iso2768Tolerance"] | components["schemas"]["DecimalPlaceTolerance"] | components["schemas"]["TextTolerance"]) | null;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /** Name */
            name: string;
            /**
             * Order Index
             * @description Stable sheet order (dense 0..n-1)
             */
            order_index: number;
            /**
             * Orientation
             * @enum {string}
             */
            orientation: "landscape" | "portrait";
            /**
             * Parts List Structure
             * @description Which BOM structure the sheet's parts list shows (top_level by default; DRAWING-PARTS-LIST-LEVEL)
             * @enum {string}
             */
            parts_list_structure: "top_level" | "indented" | "parts_only";
            /**
             * Projection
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
             * Size
             * @enum {string}
             */
            size: "A4" | "A3" | "A2" | "A1" | "A0" | "ANSI_A" | "ANSI_B" | "ANSI_C" | "ANSI_D";
            title_block: components["schemas"]["TitleBlock"] | null;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
        };
        /**
         * SheetSize
         * @description One sheet size: 4 ft wide, 8, 9, 10 or 12 ft long.
         */
        SheetSize: {
            /**
             * Key
             * @enum {string}
             */
            key: "4x8" | "4x9" | "4x10" | "4x12";
            /**
             * Length In
             * @description The long side (in).
             */
            length_in: number;
            /**
             * Width In
             * @description The short side (in): 48.
             */
            width_in: number;
        };
        /**
         * SheetUpdate
         * @description Update a sheet's header (design §2.2). At least one field must be provided.
         */
        SheetUpdate: {
            /**
             * Dimension Texts
             * @description Hand-placed dimension texts to attach to their geometry, so they follow it
             */
            dimension_texts?: components["schemas"]["DimensionTextEdit"][] | null;
            /**
             * Dimension Unit
             * @description The unit dimensions print in; omitted leaves it
             */
            dimension_unit?: ("mm" | "in") | null;
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
            /**
             * General Tolerance
             * @description Replacement general tolerance; an explicit null removes it, omitted leaves it
             */
            general_tolerance?: (components["schemas"]["Iso2768Tolerance"] | components["schemas"]["DecimalPlaceTolerance"] | components["schemas"]["TextTolerance"]) | null;
            /** Name */
            name?: string | null;
            /** Orientation */
            orientation?: ("landscape" | "portrait") | null;
            /**
             * Parts List Structure
             * @description The parts list's structure: top_level, indented or parts_only (None leaves it unchanged)
             */
            parts_list_structure?: ("top_level" | "indented" | "parts_only") | null;
            /** Projection */
            projection?: ("third_angle" | "first_angle") | null;
            /**
             * Revisions
             * @description Replacement revision rows, all of them (empty removes the table; omitted leaves it)
             */
            revisions?: components["schemas"]["Revision"][] | null;
            /** @description The sheet's scale. Every view drawn at the old one follows; a view with its own scale keeps it. */
            scale?: components["schemas"]["ViewScale"] | null;
            /** Size */
            size?: ("A4" | "A3" | "A2" | "A1" | "A0" | "ANSI_A" | "ANSI_B" | "ANSI_C" | "ANSI_D") | null;
            /** @description Replacement title block (None leaves it unchanged; clear via an empty TitleBlock) */
            title_block?: components["schemas"]["TitleBlock"] | null;
            /**
             * Views
             * @description Views to move, re-scale, align or free in the same edit, applied after the sheet's own size and scale
             */
            views?: components["schemas"]["ViewEdit"][] | null;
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
         * SidingProduct
         * @description One siding product: how it is drawn, what it covers and how it is sold.
         */
        SidingProduct: {
            /**
             * Coverage In2
             * @description Wall area one board (exposure x length) or one square covers (in²).
             */
            coverage_in2: number;
            /**
             * Exposure In
             * @description What a course shows (in).
             */
            exposure_in: number;
            /**
             * Key
             * @description Price-book key, e.g. 'vinyl_d4'.
             * @enum {string}
             */
            key: "fibre_cement_lap_8_25" | "vinyl_d4" | "cedar_bevel_1_2x8";
            /**
             * Label
             * @description As the Exterior finish offers it.
             */
            label: string;
            /**
             * Material
             * @description Library material the product is drawn, weighed and priced as.
             * @enum {string}
             */
            material: "fibre_cement" | "pvc" | "western_red_cedar";
            /**
             * Name
             * @description As listed, e.g. 'Fibre-cement lap 8-1/4'.
             */
            name: string;
            /**
             * Price Unit
             * @description How a price-book entry prices it: a board Each at its stock length (or per linear foot), vinyl per square.
             * @enum {string}
             */
            price_unit: "each" | "square";
            /**
             * Sale
             * @description Sold by the board or by the square.
             * @enum {string}
             */
            sale: "board" | "square";
            /**
             * Stock Length Ft
             * @description A board's stock length (ft), what an 'each' price is for; null for a product sold by the square.
             */
            stock_length_ft?: number | null;
            /**
             * Thickness In
             * @description The drawn layer's thickness (in): one board's.
             */
            thickness_in: number;
            /**
             * Trim Material
             * @description The library material of its 5/4x4 corner boards and casing.
             * @enum {string}
             */
            trim_material: "fibre_cement" | "pvc" | "western_red_cedar";
            /**
             * Width In
             * @description A board's (or course's) face (in).
             */
            width_in: number;
        };
        /**
         * SidingTakeoff
         * @description Set on a siding body (SIDING-TRIM): the cut list lists its MEASURED net
         *     area and orders its product with this allowance, in whole boards or
         *     squares.
         */
        SidingTakeoff: {
            /**
             * Product
             * @description The siding product.
             * @enum {string}
             */
            product: "fibre_cement_lap_8_25" | "vinyl_d4" | "cedar_bevel_1_2x8";
            /**
             * Waste Percent
             * @description Ordered over the net area (percent), then rounded up to whole boards or squares.
             * @default 10
             */
            waste_percent: number;
        };
        /**
         * SingleBodyImportResult
         * @description A flat STEP became a single-body part — the MB-4b fallback (SLICE-2b).
         *
         *     Backward-compatible with the pre-assembly import: one part document seeded
         *     with the ``import`` base feature, no assembly. ``tree_version`` is the part's
         *     post-import concurrency token (1 — the single import feature).
         */
        SingleBodyImportResult: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "part";
            /** @description The created single-body part */
            part: components["schemas"]["PartResponse"];
            /**
             * Tree Version
             * @description The part's concurrency token after the import feature (== 1)
             */
            tree_version: number;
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
         *     fillet arc is emitted CCW-from-start (the minor corner arc), honouring the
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
         *     Units are millimetres (:mod:`loft_wire.sketch` convention).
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
         *     kind is reflectable (point, line, circle, arc). Units are millimetres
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
         *     ``distance`` is the **signed** offset distance in millimetres (see the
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
         *     spline and its neighbouring edge (curvature-continuity at a fit point) needs a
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
         * SkippedPluginUpdate
         * @description A feature Update all left at its release (PLUGIN-UPDATE-ALL): one that
         *     re-lays what it built (offered alone), or whose update was refused (the
         *     rest still update, in one step, as VISION's omit-and-warn rule).
         */
        SkippedPluginUpdate: {
            /**
             * Code
             * @description The refusal's error code, when refused
             */
            code?: string | null;
            /**
             * Feature Id
             * Format: uuid
             */
            feature_id: string;
            /**
             * Message
             * @description Why, in the words the tree shows
             */
            message: string;
            /** Name */
            name: string;
            /**
             * Reason
             * @enum {string}
             */
            reason: "separate" | "refused";
        };
        /**
         * SolvedAngle
         * @description The computed value of one ANGULAR dimension, in degrees.
         *
         *     The angle counterpart of :class:`SolvedDimension`, kept as its own list on
         *     :class:`SolvedSketch` rather than widened into that one: ``value_mm`` is a
         *     required field of the linear readout that every existing consumer reads
         *     unconditionally, and there is no honest millimetre value for an angle. A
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
             * @description Edge references re-found as the edge shared by their two stored neighbouring faces (§14).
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
             * @description Merge result (ADD only): True fuses the new solid into the active body (default, historical single-body behaviour / starts the first body); False starts a NEW body (multi-body, design multi-body.md §MB-0). Ignored for a CUT. Additive — absent reads True, no param_version bump.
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
             * @description Twist along the path (degrees): the total turn of the profile about the path from one end of the sweep to the other, uniform along it, so every profile point traces a true helix. Positive is RIGHT-HANDED about the direction of travel (from the profile along the path, whichever way the path line was drawn); negative is left-handed. Limit +-3600 (ten turns). None (the default), 0, or any |twist| below 1e-9 deg is NO twist: normalised to absent, and the sweep is byte-identical to an untwisted one. Needs a straight path perpendicular to the profile's sketch plane that does not cross it, else the rebuild error `twist_path_unsupported`; a twist with too many turns for the profile to build in reasonable time is `twist_failed`.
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
         *     The selection an engineer makes first — two edges and a centreline — which
         *     :class:`SymmetricConstraint` refuses with "select two points and a line"
         *     (docs/AUDIT-PRODUCT.md T-5). SolidWorks and Onshape both accept it, and a
         *     symmetric profile is the commonest thing anyone draws about a centreline.
         *
         *     ``a`` and ``b`` are whole line entities by id; ``line`` is the axis, cleanest
         *     as a construction centreline but any line works. Removes four degrees of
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
        /**
         * UndoRedoRequest
         * @description Restore the adjacent history snapshot (docs/design/undo-redo.md).
         *
         *     Undo/redo ARE document edits: each bumps ``tree_version`` under the same
         *     optimistic-concurrency guard as every other write (stale → 422), and the
         *     response is the restored tree (ids preserved VERBATIM — the load-bearing
         *     snapshot decision). At a boundary — undo at the ring's floor, redo at its
         *     top — the op is a CLEAN no-op, not an error: 200 with the current tree,
         *     version unchanged. ``can_undo``/``can_redo`` on the tree response let the
         *     UI disable the controls, so a click racing that state is harmless.
         */
        UndoRedoRequest: {
            /** Expected Tree Version */
            expected_tree_version: number;
        };
        /**
         * UserResponse
         * @description Public view of an account — no credential material, ever.
         */
        UserResponse: {
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Email
             * Format: email
             */
            email: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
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
         * ViewCreate
         * @description Add a view referencing a part / assembly at a projection (design §2.2).
         *
         *     ``ref_document_id`` is a cross-document reference, NOT an FK (design §2.2,
         *     identical to an assembly instance): documents enforces existence at write time
         *     and deleting the referenced document is a 409-with-dependents. v1 tracks the
         *     referenced document's TIP (``ref_pinned_version`` present but NULL — design
         *     §2.3, the schema is pin-ready). ``projection`` is the standard orthographic /
         *     iso direction (all documents stores — mapping it to a 3D frame + HLR is
         *     geometry's job). ``order_index`` is appended at the tip when omitted.
         */
        ViewCreate: {
            /**
             * Aligned
             * @description True: the view stays in line with the view it projects from (top and right with front, a section with its cutting line) and moves only away from or towards it. False: the user broke the alignment. Null: placed before alignment existed, so it stays exactly where it was.
             */
            aligned?: boolean | null;
            /**
             * Auto Place
             * @description Placement mode (drawing-export.md §4.2, mirrors :class:`SheetViewPlacement`): True (default) = the composer DERIVES the anchor (bounds-aware auto-layout), so `position` rides along for persistence but does not drive anchoring; False = the composer HONORS `position` verbatim (the drag-to-place seam). Additive — an omitted value keeps the auto-layout behaviour byte-identical.
             * @default true
             */
            auto_place: boolean;
            /**
             * Clear Title Block
             * @description Set by Lay out on the views it creates: the composer moves that auto arrangement off the title block. False on every view laid out before it, so a stored drawing composes as it always did.
             * @default false
             */
            clear_title_block: boolean;
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
            /** @description View placement on the sheet (mm) */
            position: components["schemas"]["SheetPoint"];
            /**
             * Projection
             * @description Projection direction (front / top / right / iso / flat_pattern / section)
             * @enum {string}
             */
            projection: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * Ref Document Id
             * Format: uuid
             * @description The part / assembly document this view projects
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @description 'part' (v1) or 'assembly' (assembly views are the fast-follow, design §7)
             * @default part
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
            /**
             * @description Drawing scale (rational; 1:1 default)
             * @default {
             *       "denominator": 1,
             *       "numerator": 1
             *     }
             */
            scale: components["schemas"]["ViewScale"];
            /** @description The cutting plane + flip for a `section` view (drawings-section.md §1); required iff `projection == 'section'`, NULL for every other view. Documents validates the ref shape and persists it as JSONB (the geometry service resolves + cuts). */
            section_params?: components["schemas"]["SectionViewParams"] | null;
        };
        /**
         * ViewEdit
         * @description One view's part of a sheet edit; an omitted field is left as it is.
         */
        ViewEdit: {
            /**
             * Aligned
             * @description False breaks the view's alignment, true restores it
             */
            aligned?: boolean | null;
            /** Auto Place */
            auto_place?: boolean | null;
            position?: components["schemas"]["SheetPoint"] | null;
            /** @description The view's own scale */
            scale?: components["schemas"]["ViewScale"] | null;
            /**
             * View Id
             * Format: uuid
             */
            view_id: string;
        };
        /**
         * ViewMutationResponse
         * @description Result of a single-view mutation: the view + the new version.
         */
        ViewMutationResponse: {
            /** Doc Version */
            doc_version: number;
            view: components["schemas"]["ViewResponse"];
        };
        /**
         * ViewResponse
         * @description A view as stored (design §2.2).
         */
        ViewResponse: {
            /**
             * Aligned
             * @description True: the view stays in line with the view it projects from (top and right with front, a section with its cutting line) and moves only away from or towards it. False: the user broke the alignment. Null: placed before alignment existed, so it stays exactly where it was.
             */
            aligned?: boolean | null;
            /**
             * Auto Place
             * @description Placement mode (mirrors :class:`SheetViewPlacement`): True (default) = the composer auto-places (bounds-aware); False = a persisted drag-to-place position the composer honors verbatim. Survives reload — the compose/export path threads it into `SheetViewPlacement.auto_place`.
             * @default true
             */
            auto_place: boolean;
            /**
             * Clear Title Block
             * @description Set by Lay out on the views it creates: the composer moves that auto arrangement off the title block. False on every view laid out before it, so a stored drawing composes as it always did.
             * @default false
             */
            clear_title_block: boolean;
            /**
             * Created At
             * Format: date-time
             */
            created_at: string;
            /**
             * Id
             * Format: uuid
             */
            id: string;
            /**
             * Order Index
             * @description Stable view order on the sheet (dense 0..n-1)
             */
            order_index: number;
            position: components["schemas"]["SheetPoint"];
            /**
             * Projection
             * @enum {string}
             */
            projection: "front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials";
            /**
             * Ref Document Id
             * Format: uuid
             */
            ref_document_id: string;
            /**
             * Ref Document Kind
             * @enum {string}
             */
            ref_document_kind: "part" | "assembly";
            /**
             * Ref Pinned Version
             * @description Pinned referenced-document version, or null = track tip. NULL in v1 (design §2.3 — the schema is pin-ready).
             */
            ref_pinned_version: number | null;
            scale: components["schemas"]["ViewScale"];
            /** @description The section view's cutting plane + flip (drawings-section.md §1); NULL for every non-section view */
            section_params?: components["schemas"]["SectionViewParams"] | null;
            /**
             * Sheet Id
             * Format: uuid
             */
            sheet_id: string;
            /**
             * Updated At
             * Format: date-time
             */
            updated_at: string;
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
         * ViewUpdate
         * @description Re-frame / re-scale / re-place a view (design §2.2).
         *
         *     Every field is optional; at least one must be provided. Re-pointing the
         *     referenced document is NOT an update (it changes which body the view's
         *     dimensions resolve against) — that is a delete + recreate.
         */
        ViewUpdate: {
            /**
             * Aligned
             * @description False breaks the view's alignment, true restores it
             */
            aligned?: boolean | null;
            /**
             * Auto Place
             * @description Placement mode (mirrors :class:`SheetViewPlacement`): set False to PERSIST a dragged position so the composer honors `position` verbatim (the drag-to-place seam — typically sent alongside `position`); set True to return the view to bounds-aware auto-layout. Null (default) leaves the mode unchanged. At least one of the update fields must be provided.
             */
            auto_place?: boolean | null;
            /**
             * Expected Version
             * @description Optimistic-concurrency guard (design §2.1)
             */
            expected_version: number;
            position?: components["schemas"]["SheetPoint"] | null;
            /** Projection */
            projection?: ("front" | "top" | "right" | "iso" | "flat_pattern" | "section" | "plan" | "elevation_front" | "elevation_back" | "elevation_left" | "elevation_right" | "materials") | null;
            scale?: components["schemas"]["ViewScale"] | null;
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
             * @description Whether this call changed the worker's speculation: true = queued (or, for /warm/cancel, a running ticket was retired); false = nothing to do — the same ticket was already in flight, the tree had no prefix worth warming, or the cancelled ticket had already finished. Never an error either way: prefetch is best-effort by construction.
             */
            accepted: boolean;
            /**
             * Ticket
             * @description Echo of the submitted ticket.
             */
            ticket: string;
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
    list_assemblies_api_v1_assemblies_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyListResponse"];
                };
            };
        };
    };
    create_assembly_api_v1_assemblies_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssemblyCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyResponse"];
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
    import_assembly_step_api_v1_assemblies_import_post: {
        parameters: {
            query?: {
                /** @description Name for the created assembly (or single-body part when the file carries no product structure) */
                name?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The STEP part-21 file bytes (raw request body). */
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyImportResult"] | components["schemas"]["SingleBodyImportResult"];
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
    get_assembly_api_v1_assemblies__assembly_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    delete_assembly_api_v1_assemblies__assembly_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Still referenced by other documents; `details.dependents` names them. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DependencyConflictEnvelope"];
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
    update_assembly_api_v1_assemblies__assembly_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssemblyUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyResponse"];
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
    get_assembly_bom_api_v1_assemblies__assembly_id__bom_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyBomResponse"];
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
    get_assembly_cut_list_api_v1_assemblies__assembly_id__cut_list_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CutListResponse"];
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
    get_assembly_cut_list_csv_api_v1_assemblies__assembly_id__cut_list_csv_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cut list as CSV (RFC 4180, CRLF, UTF-8), lengths in the document's display unit; `Content-Disposition` names the file. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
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
    duplicate_assembly_api_v1_assemblies__assembly_id__duplicate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyResponse"];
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
    get_assembly_evaluation_request_api_v1_assemblies__assembly_id__evaluation_request_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateAssemblyRequest-Output"];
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
    get_assembly_extents_api_v1_assemblies__assembly_id__extents_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyExtentsResponse"];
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
    insert_fasteners_api_v1_assemblies__assembly_id__fasteners_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FastenerInsert"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FastenerInsertResponse"];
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
    create_instance_api_v1_assemblies__assembly_id__instances_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InstanceCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InstanceMutationResponse"];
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
    delete_instance_api_v1_assemblies__assembly_id__instances__instance_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                assembly_id: string;
                instance_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    update_instance_api_v1_assemblies__assembly_id__instances__instance_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
                instance_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InstanceUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InstanceMutationResponse"];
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
    copy_instance_api_v1_assemblies__assembly_id__instances__instance_id__copy_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
                instance_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InstanceCopy"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InstanceMutationResponse"];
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
    create_mate_api_v1_assemblies__assembly_id__mates_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MateCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MateMutationResponse"];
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
    delete_mate_api_v1_assemblies__assembly_id__mates__mate_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                assembly_id: string;
                mate_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    update_mate_api_v1_assemblies__assembly_id__mates__mate_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
                mate_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MateUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MateMutationResponse"];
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
    create_mirror_api_v1_assemblies__assembly_id__mirrors_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MirrorCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MirrorMutationResponse"];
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
    delete_mirror_api_v1_assemblies__assembly_id__mirrors__mirror_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                assembly_id: string;
                mirror_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    update_mirror_api_v1_assemblies__assembly_id__mirrors__mirror_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
                mirror_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MirrorUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MirrorMutationResponse"];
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
    move_assembly_api_v1_assemblies__assembly_id__move_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DocumentMove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyResponse"];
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
    create_pattern_api_v1_assemblies__assembly_id__patterns_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PatternCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PatternMutationResponse"];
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
    delete_pattern_api_v1_assemblies__assembly_id__patterns__pattern_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                assembly_id: string;
                pattern_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    update_pattern_api_v1_assemblies__assembly_id__patterns__pattern_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
                pattern_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PatternUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PatternMutationResponse"];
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
    redo_assembly_api_v1_assemblies__assembly_id__redo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssemblyUndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    assembly_thumbnail_api_v1_assemblies__assembly_id__thumbnail_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A 256x256 PNG of the document's current state: an isometric render of a part or assembly, or the first sheet of a drawing. `ETag` + `Cache-Control: private, no-cache`; a conditional request whose `If-None-Match` matches is a 304. A document that does not build is a 422 `thumbnail_failed`, one with nothing to draw a 422 `thumbnail_empty`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description The thumbnail the caller holds (its `ETag`) is current. */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    undo_assembly_api_v1_assemblies__assembly_id__undo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                assembly_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssemblyUndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AssemblyGraphResponse"];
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
    login_api_v1_auth_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthTokenResponse"];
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
    logout_api_v1_auth_logout_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: {
                /** @description Refresh token, set by register/login/refresh as an HttpOnly, Secure, SameSite=Strict cookie. Browsers send it automatically; it is never readable by script and never appears in a body. */
                loft_refresh?: string | null;
            };
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    me_api_v1_auth_me_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserResponse"];
                };
            };
        };
    };
    refresh_api_v1_auth_refresh_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: {
                /** @description Refresh token, set by register/login/refresh as an HttpOnly, Secure, SameSite=Strict cookie. Browsers send it automatically; it is never readable by script and never appears in a body. */
                loft_refresh?: string | null;
            };
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthTokenResponse"];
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
    register_api_v1_auth_register_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuthTokenResponse"];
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
    list_drawings_api_v1_drawings_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingListResponse"];
                };
            };
        };
    };
    create_drawing_api_v1_drawings_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DrawingCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingResponse"];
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
    get_drawing_api_v1_drawings__drawing_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    delete_drawing_api_v1_drawings__drawing_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    update_drawing_api_v1_drawings__drawing_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DrawingUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingResponse"];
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
    delete_annotation_api_v1_drawings__drawing_id__annotations__annotation_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                drawing_id: string;
                annotation_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    get_drawing_bom_api_v1_drawings__drawing_id__bom_get: {
        parameters: {
            query?: {
                /** @description Which sheet to bill (a sheet id from the drawing tree); omit to bill the FIRST sheet, the same default the compose/export routes take. An unknown/foreign id is a `sheet_not_found` 404. */
                sheet?: string | null;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingBomResponse"];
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
    delete_dimension_api_v1_drawings__drawing_id__dimensions__dimension_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                drawing_id: string;
                dimension_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    update_dimension_api_v1_drawings__drawing_id__dimensions__dimension_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
                dimension_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DimensionUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DimensionMutationResponse"];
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
    duplicate_drawing_api_v1_drawings__drawing_id__duplicate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingResponse"];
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
    export_drawing_api_v1_drawings__drawing_id__export_post: {
        parameters: {
            query?: {
                /** @description Artifact format to compose: svg | pdf | dxf */
                format?: "svg" | "pdf" | "dxf";
                /** @description Which sheet to compose (a sheet id from the drawing tree); omit to compose the FIRST sheet (back-compat). An unknown/foreign id is a `sheet_not_found` 404. */
                sheet?: string | null;
                /** @description Export although a dimension or view on the sheet cannot be drawn, leaving it off. By default such an export is refused with a `drawing_incomplete` 422 whose `details.left_off` lists what would be missing: error text is never printed, and nothing goes missing unsaid. */
                allow_incomplete?: boolean;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The server-composed drawing artifact, proxied byte-exact from the geometry service: SVG (`image/svg+xml`), PDF (`application/pdf`), or DXF (`image/vnd.dxf`). `Content-Disposition` carries the suggested download filename. Composition is deterministic — identical drawing state produces an identical artifact (drawing-export.md §determinism). */
            200: {
                headers: {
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
    get_drawing_materials_csv_api_v1_drawings__drawing_id__materials_csv_get: {
        parameters: {
            query?: {
                /** @description The materials sheet (a sheet id from the drawing tree); omit for the drawing's first sheet with a materials list. */
                sheet?: string | null;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The sheet's materials list as CSV (RFC 4180, CRLF, UTF-8): System, Item, Qty, Size, Length, Material and Price, then the Total row; `Content-Disposition` names the file. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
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
    move_drawing_api_v1_drawings__drawing_id__move_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DocumentMove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingResponse"];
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
    redo_drawing_api_v1_drawings__drawing_id__redo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DrawingUndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    compose_drawing_sheet_api_v1_drawings__drawing_id__sheet_post: {
        parameters: {
            query?: {
                /** @description Which sheet to compose (a sheet id from the drawing tree); omit to compose the FIRST sheet (back-compat). An unknown/foreign id is a `sheet_not_found` 404. */
                sheet?: string | null;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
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
    fit_drawing_sheet_api_v1_drawings__drawing_id__sheet_fit_post: {
        parameters: {
            query?: {
                /** @description Which sheet to fit; omit for the first (as `/sheet`) */
                sheet?: string | null;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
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
    create_sheet_api_v1_drawings__drawing_id__sheets_post: {
        parameters: {
            query?: {
                /** @description Fold this write into the previous undo step: the second and later writes of one gesture (laying out several views). */
                same_step?: boolean;
            };
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SheetCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SheetMutationResponse"];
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
    delete_sheet_api_v1_drawings__drawing_id__sheets__sheet_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                drawing_id: string;
                sheet_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    update_sheet_api_v1_drawings__drawing_id__sheets__sheet_id__patch: {
        parameters: {
            query?: {
                /** @description Fold this write into the previous undo step: the second and later writes of one gesture (laying out several views). */
                same_step?: boolean;
            };
            header?: never;
            path: {
                drawing_id: string;
                sheet_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SheetUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SheetMutationResponse"];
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
    create_annotation_api_v1_drawings__drawing_id__sheets__sheet_id__annotations_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
                sheet_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AnnotationCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AnnotationMutationResponse"];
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
    create_view_api_v1_drawings__drawing_id__sheets__sheet_id__views_post: {
        parameters: {
            query?: {
                /** @description Fold this write into the previous undo step: the second and later writes of one gesture (laying out several views). */
                same_step?: boolean;
            };
            header?: never;
            path: {
                drawing_id: string;
                sheet_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ViewCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ViewMutationResponse"];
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
    drawing_thumbnail_api_v1_drawings__drawing_id__thumbnail_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A 256x256 PNG of the document's current state: an isometric render of a part or assembly, or the first sheet of a drawing. `ETag` + `Cache-Control: private, no-cache`; a conditional request whose `If-None-Match` matches is a 304. A document that does not build is a 422 `thumbnail_failed`, one with nothing to draw a 422 `thumbnail_empty`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description The thumbnail the caller holds (its `ETag`) is current. */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    undo_drawing_api_v1_drawings__drawing_id__undo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DrawingUndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    delete_view_api_v1_drawings__drawing_id__views__view_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_version: number;
            };
            header?: never;
            path: {
                drawing_id: string;
                view_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DrawingTreeResponse"];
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
    update_view_api_v1_drawings__drawing_id__views__view_id__patch: {
        parameters: {
            query?: {
                /** @description Fold this write into the previous undo step: the second and later writes of one gesture (laying out several views). */
                same_step?: boolean;
            };
            header?: never;
            path: {
                drawing_id: string;
                view_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ViewUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ViewMutationResponse"];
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
    create_dimension_api_v1_drawings__drawing_id__views__view_id__dimensions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                drawing_id: string;
                view_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DimensionCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DimensionMutationResponse"];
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
    get_fasteners_api_v1_fasteners_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FastenerCatalog"];
                };
            };
        };
    };
    preview_fastener_api_v1_fasteners_preview_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FastenerSpec"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FastenerPreview"];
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
    list_folders_api_v1_folders_get: {
        parameters: {
            query: {
                /** @description Which drawer's tree to return */
                kind: "part" | "assembly" | "drawing";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderListResponse"];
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
    create_folder_api_v1_folders_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FolderCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderResponse"];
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
    delete_folder_api_v1_folders__folder_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                folder_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Folder still holds items; `details.contents` names them. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderNotEmptyEnvelope"];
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
    rename_folder_api_v1_folders__folder_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                folder_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FolderRename"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderResponse"];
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
    move_folder_api_v1_folders__folder_id__move_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                folder_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FolderMove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderResponse"];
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
    assembly_evaluate_api_v1_geometry_assembly_evaluate_post: {
        parameters: {
            query?: {
                /** @description Store the in-context values this evaluation resolved (ASM-A3-IN-CONTEXT). Only for the assembly as stored: a request that differs from it (a draft joint or move preview) writes nothing. Off by default. */
                write_back?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest-Input"];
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
    assembly_export_api_v1_geometry_assembly_export_post: {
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
            /** @description The exported assembly CAD file, proxied byte-exact from the geometry service: STEP AP214 part 21 (`model/step`, exact B-rep with product structure — the root PRODUCT named after the assembly, each sub-assembly a nested PRODUCT, each part one PRODUCT placed by a named occurrence per instance or pattern copy, relative to its parent) or binary STL (`model/stl`, faceted mesh). `Content-Disposition` carries the suggested download filename; `X-Loft-Omitted-Occurrences` names the occurrences the file leaves out because their part produced no body. Byte-deterministic: identical requests produce identical files. */
            200: {
                headers: {
                    /** @description attachment; filename="<shape>.<format>" */
                    "Content-Disposition"?: string;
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
    assembly_interference_api_v1_geometry_assembly_interference_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EvaluateAssemblyRequest-Input"];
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
    blend_preview_api_v1_geometry_blend_preview_post: {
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
    drawing_evaluate_api_v1_geometry_drawing_evaluate_post: {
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
    edge_preview_api_v1_geometry_edge_preview_post: {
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
    export_api_v1_geometry_export_post: {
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
            /** @description The exported CAD file, proxied byte-exact from the geometry service: STEP AP214 part 21 (`model/step`, exact B-rep) or binary STL (`model/stl`, faceted mesh). `Content-Disposition` carries the suggested download filename. Byte-deterministic: identical requests produce identical files. */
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
    measure_api_v1_geometry_measure_post: {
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
    fetch_mesh_api_v1_geometry_meshes__mesh_glb_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Content address of the GLB artifact (`sha256:<hex>`), from `EvaluateTreeResult.mesh_glb_id`. */
                mesh_glb_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Binary glTF (GLB) mesh addressed by an `EvaluateTreeResult.mesh_glb_id` content hash (`sha256:<hex>`), proxied byte-exact from the geometry service. A 404 `mesh_not_found` envelope means evicted or unknown: re-evaluate the tree to regenerate the artifact (feature-tree design §4.4/§7.8). */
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
    overlay_api_v1_geometry_overlay_post: {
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
    prefetch_api_v1_geometry_prefetch_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrefetchRequest"];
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
    prefetch_cancel_api_v1_geometry_prefetch_cancel_post: {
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
    rib_preview_api_v1_geometry_rib_preview_post: {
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
    sketch_chamfer_api_v1_geometry_sketch_chamfer_post: {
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
    sketch_check_api_v1_geometry_sketch_check_post: {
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
    sketch_extend_api_v1_geometry_sketch_extend_post: {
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
    sketch_fillet_api_v1_geometry_sketch_fillet_post: {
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
    sketch_mirror_api_v1_geometry_sketch_mirror_post: {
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
    sketch_offset_api_v1_geometry_sketch_offset_post: {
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
    sketch_offset_chain_api_v1_geometry_sketch_offset_chain_post: {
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
    sketch_trim_api_v1_geometry_sketch_trim_post: {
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
    tessellate_api_v1_geometry_tessellate_post: {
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
            /** @description Binary glTF (GLB) mesh of the requested shape, proxied from the geometry service. The `X-Loft-Properties` header carries `TessellationMetadata` as compact JSON (see `POST /api/v1/geometry/tessellate/meta` for the same payload as a typed JSON body). */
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
    tessellate_meta_api_v1_geometry_tessellate_meta_post: {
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
    list_materials_api_v1_materials_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MaterialLibraryResponse"];
                };
            };
        };
    };
    list_parts_api_v1_parts_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartListResponse"];
                };
            };
        };
    };
    create_part_api_v1_parts_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PartCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartResponse"];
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
    import_part_loft_api_v1_parts_import_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The `.loft` file bytes (raw request body, at most 67108864 bytes). */
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoftImportResponse"];
                };
            };
        };
    };
    get_part_api_v1_parts__part_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartResponse"];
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
    delete_part_api_v1_parts__part_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Still referenced by other documents; `details.dependents` names them. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DependencyConflictEnvelope"];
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
    update_part_api_v1_parts__part_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PartUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartResponse"];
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
    get_part_cut_list_api_v1_parts__part_id__cut_list_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CutListResponse"];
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
    get_part_cut_list_csv_api_v1_parts__part_id__cut_list_csv_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cut list as CSV (RFC 4180, CRLF, UTF-8), lengths in the document's display unit; `Content-Disposition` names the file. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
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
    duplicate_part_api_v1_parts__part_id__duplicate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartResponse"];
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
    evaluate_part_api_v1_parts__part_id__evaluate_post: {
        parameters: {
            query?: {
                /** @description Evaluate only the features BEFORE this one (the feature itself excluded), ignoring the stored rollback bar: the same body a rollback bar on the preceding feature would give. Read-only: the bar and tree_version do not move and the evaluation is not recorded. Omit to evaluate the part as stored. An id that is not a feature of this part is a 404 feature_not_found. */
                before?: string | null;
            };
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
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
    get_part_evaluation_request_api_v1_parts__part_id__evaluation_request_get: {
        parameters: {
            query?: {
                /** @description Evaluate only the features BEFORE this one (the feature itself excluded), ignoring the stored rollback bar: the same body a rollback bar on the preceding feature would give. Read-only: the bar and tree_version do not move and the evaluation is not recorded. Omit to evaluate the part as stored. An id that is not a feature of this part is a 404 feature_not_found. */
                before?: string | null;
            };
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EvaluateTreeRequest"];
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
    export_part_api_v1_parts__part_id__export_post: {
        parameters: {
            query: {
                /** @description Export file format: STEP (exact B-rep, mm) or one of the faceted meshes - STL (mm, no units in the file), 3MF (mm, units DECLARED in the file, one object per body) or GLB (binary glTF, metres and Y-up per the glTF spec - the same payload the viewport is served) */
                format: "step" | "stl" | "3mf" | "glb";
            };
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The exported CAD file of the part's current evaluated body, proxied byte-exact from the geometry service: STEP AP214 part 21 (`model/step`, exact B-rep, mm), binary STL (`model/stl`, faceted mesh, mm), 3MF (`model/3mf`, faceted mesh declaring millimetres, one object per body) or binary glTF (`model/gltf-binary`, faceted mesh in metres and Y-up per the glTF spec). `Content-Disposition` carries the suggested download filename. A tree that evaluates to no body is a 422 `tree_export_failed` envelope. */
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
    export_part_loft_api_v1_parts__part_id__export_loft_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The part as a `.loft` file (a data-only zip: manifest.json, tree.json, blobs/, cache/body.step; docs/FILE-FORMAT.md). Byte-identical for the same part on the same Loft build. `Content-Disposition` carries the suggested filename. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.loft+zip": string;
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
    get_feature_tree_api_v1_parts__part_id__features_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    create_feature_api_v1_parts__part_id__features_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeatureCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureMutationResponse"];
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
    import_step_api_v1_parts__part_id__features_import_post: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard: the tree_version the client last saw (as on every feature mutation) */
                expected_tree_version: number;
                /** @description User-facing name for the created import feature */
                name?: string;
            };
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        /** @description The STEP part-21 file bytes (raw request body). */
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureMutationResponse"];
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
    reorder_features_api_v1_parts__part_id__features_order_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeatureReorderRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    update_plugin_features_api_v1_parts__part_id__features_plugin_updates_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PluginUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PluginUpdateResponse"];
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
    get_feature_api_v1_parts__part_id__features__feature_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
                feature_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureResponse"];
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
    delete_feature_api_v1_parts__part_id__features__feature_id__delete: {
        parameters: {
            query: {
                /** @description Optimistic-concurrency guard */
                expected_tree_version: number;
            };
            header?: never;
            path: {
                part_id: string;
                feature_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
                };
            };
            /** @description Still referenced by later features or drawing views; `details.dependents` names them. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureDependentsEnvelope"];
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
    update_feature_api_v1_parts__part_id__features__feature_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
                feature_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeatureUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureMutationResponse"];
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
    feature_dependents_api_v1_parts__part_id__features__feature_id__dependents_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
                feature_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureDependents"];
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
    suppress_feature_api_v1_parts__part_id__features__feature_id__suppress_patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
                feature_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeatureSuppressRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureMutationResponse"];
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
    export_part_flat_pattern_api_v1_parts__part_id__flat_pattern_dxf_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The part's flat pattern as a profile-only DXF (`image/vnd.dxf`), proxied byte-exact from the geometry service: the cut outline (`VISIBLE`) and fold lines (`BEND`) at 1:1 in millimetres, and nothing else — no sheet border, title block, bend table or dimensions. `Content-Disposition` carries the suggested download filename. A part with no developable flat pattern is a 422 `flat_pattern_*` envelope, never an empty file. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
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
    move_part_api_v1_parts__part_id__move_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DocumentMove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartResponse"];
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
    get_part_parameters_api_v1_parts__part_id__parameters_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartParametersResponse"];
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
    put_part_parameters_api_v1_parts__part_id__parameters_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PartParametersUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartParametersResponse"];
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
    redo_part_api_v1_parts__part_id__redo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    move_rollback_bar_api_v1_parts__part_id__rollback_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RollbackBarMove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    part_thumbnail_api_v1_parts__part_id__thumbnail_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A 256x256 PNG of the document's current state: an isometric render of a part or assembly, or the first sheet of a drawing. `ETag` + `Cache-Control: private, no-cache`; a conditional request whose `If-None-Match` matches is a 304. A document that does not build is a 422 `thumbnail_failed`, one with nothing to draw a 422 `thumbnail_empty`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description The thumbnail the caller holds (its `ETag`) is current. */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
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
    undo_part_api_v1_parts__part_id__undo_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UndoRedoRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    list_part_versions_api_v1_parts__part_id__versions_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartVersionListResponse"];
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
    save_part_version_api_v1_parts__part_id__versions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PartVersionCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PartVersion"];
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
    restore_part_version_api_v1_parts__part_id__versions__seq__restore_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                part_id: string;
                seq: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PartVersionRestore"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FeatureTreeResponse"];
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
    list_plugins_api_v1_plugins_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PluginCatalog"];
                };
            };
        };
    };
    get_price_book_api_v1_price_book_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceBookResponse"];
                };
            };
        };
    };
    put_price_book_api_v1_price_book_put: {
        parameters: {
            query?: never;
            header?: {
                /** @description The book's version as read: its ETag (e.g. "3"), or "0" for a book never saved. Required; a save drafted from an older version is refused with 412 price_book_stale. */
                "If-Match"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PriceBookUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceBookResponse"];
                };
            };
            /** @description The book was saved since the If-Match version: `price_book_stale`, `details.version` its version now. */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceBookVersionEnvelope"];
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
            /** @description No If-Match: `price_book_version_required`. */
            428: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceBookVersionEnvelope"];
                };
            };
        };
    };
}
