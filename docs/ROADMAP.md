# Roadmap

Where we are and what comes next. The orchestrator keeps "Now" true; the
`product-manager` owns the rest. The detail lives in `docs/BACKLOG.md`.

## Now (2027-01-01)

In order. The mechanical core comes first; new building features wait.

1. **Picks that hold:** features, dimensions and mates stay on their face after
   an edit. Plain and cut faces are done; swept and trimmed faces are next.
2. **ONE-FILE:** several parts in one design, drawn in place. Parts of its own
   and edit-in-place are done; "Start on a face" is next.
3. **BENCH-3:** the ladder's level 1 again, then level 2, then A1 to A3, and the
   tools they lack (sketch slot, drill point, To extent).
4. **Equations:** if/then and powers, then assembly parameters.
5. **Speed on big parts:** one rebuild per edit is done (RESEARCH §15); the 3 s
   gate is still missed.

## Loft 1.0: the finish line

Set by the orchestrator at the founder's request; the founder can change any
line. Loft is 1.0 when all of these hold on one commit:

| Gate | Passes when | Today |
| --- | --- | --- |
| **Real parts** | Ladder levels 1 to 3 pass, each with its early edit | Level 1 built, not passed |
| **Real assemblies** | A1, A2 and A3 pass, made in one file | Not re-run; a design now owns its parts, placing by face is in work |
| **Speed** | 200 features: opens in 5 s, an edit at feature 8 shows in 3 s, on 4 cores | In review: opens in 9.2 s, an edit at feature 104 in 7.0 s; at feature 8 no quicker than opening. The 3 s is missed and no safe way to it is known (RESEARCH §15g) |
| **Right every time** | 30 days with no new wrong-geometry or lost-work fault in main | Faults found in the last week |
| **Clicks** | The level 1 parts take no more clicks than in Fusion | Not measured |
| **Shop drawings** | A shop makes a part from Loft's drawing and it measures right | Not tried |
| **Real people** | 5 engineers each finish a part of their own, unaided; 3 come back for a second | None yet |
| **Safe to keep** | Automatic history for every document; restore drill passes | Named versions of parts only |

Not in 1.0: CAM, simulation, freeform surfacing, realtime teamwork.

## Shipped

- **Foundation and MVP:** monorepo, three FastAPI services, generated
  contracts, compose stack, sketch, extrude, STEP/STL export.
- **Parametric core:** constraint sketcher (planegcs), feature tree with
  rollback and undo/redo, extrude, revolve, sweep, loft, fillet, chamfer,
  shell, draft, hole, patterns, mirror, datum planes, multi-body, materials
  and mass, and topological naming for faces and edges.
- **Assemblies v1:** instances, five mate types, interference, BOM, assembly
  STEP.
- **Interop and drawings:** STEP import, STEP/STL/3MF/GLB export, drawings
  with views, sections, dimensions and PDF/DXF.
- **Sheet metal v1:** base and edge flanges, hems, flat pattern, DXF.
- **Scripting:** the `loft-script` Python API (`import loft`).
- **Files and versions:** the `.loft` part file (format 1.2) and named,
  restorable part versions.
- **Self-hosting:** air-gapped operation, backup/restore drill, license gates.

## Next

1. The blockers from the reference parts (see `docs/VISION.md`).
2. Sketcher precision for real parts: trig in expressions and named
   parameters shared across features.
3. Performance on real parts: the cold-rebuild wall and large imports.
4. MCP server on top of `loft-script`.
5. Assemblies a working engineer can use: joints, drag, limits, component patterns
   and in-context edits, driven by the reference assemblies A1-A3.
6. Building generators beyond B1-B11 and C1-C4: porches, partition
   shapes, CMU stem walls and steel studs (RESEARCH §23).

## Later

Versions for assemblies and drawings, version-pinned references, realtime
collaboration,
Helm/HA deployment, SSO/OIDC, a whole-house assembly, and
third-party plugins.
