# Backlog

Owned by the `product-manager`; the orchestrator ticks items and appends Notes.
Items are ranked by what stops an engineer modeling a reference part
(`docs/VISION.md`). Ticked items are dropped at triage; their commits carry the
ID (`git log --grep=<ID>`). Longer texts: `git show 36ea73b8:docs/BACKLOG.md`;
the backlog before that: `git show 5b6fd28:docs/BACKLOG.md`.

## Now

**The order of work is `docs/ROADMAP.md`, "Now" (2026-12-30):** speed, compact
workspace, one file, equations, BENCH-3. The building items below wait for it.

Ranked 2026-11-10 (eleventh pass) by "would a working builder use this today".
B7 cannot go to a permit desk yet, and
nobody can model a garage or order windows by catalog code. Spans come from the
2021 IRC tables for SPF #2.

In flight, not re-planned: ROOF-SHED and HOUSE-DRAWINGS-2 (below);
ROOFING-HIP, ROOF-RAKE-OVERHANG, CEILING-JOISTS-LAP, CEILING-JOISTS-HIP,
FLOOR-HANGERS, SIDING-RIM-OSB, STAIRS-HEADROOM-DEFAULT, DECK-NESTING-HAND,
INSULATION, FACE-IS-INSIDE-FAR; the timber frame; a request body-size cap and
control characters in names; the test-shard reprice; a two-story house QA
journey; `docs/BUILDINGS.md`.

1. [ ] **FRAMING-PLANS** (kernel-architect, backend-builder, frontend-builder):
       one framing plan per floor platform and one for the roof, as Chief
       Architect and Revit draw them. One tag per run of like members (size,
       spacing, clear span), plies on doubled members and headers, hangers
       marked. _Accept:_ B7's floor plan tags 19 joists once, `2x10 @ 16" O.C.`,
       span 15'-1", with its rims and PT sills; its roof plan tags 26 commons
       `2x8 @ 24" O.C.` span 7'-5 3/4", the 2x10 ridge, 11 ceiling joists `2x8 @
       24" O.C.` span 15'-1" and 11 gable studs a side `2x6 @ 16" O.C.`; each of
       the 6 openings is tagged `(3) 2x6`; two-story B7's floor 2 shows 17
       joists, `(2) 2x10` trimmers and headers round a 3'-7 1/2" x 10'-0"
       opening, 4 tails and 8 hangers; the sheets print in the plan's set.
2. [ ] **FOUNDATION-PLAN** (kernel-architect, backend-builder): a foundation
       plan with footings dashed and a typical section, for B8 and B9. _Accept:_
       B9's plan dimensions the stem 24'-0" x 16'-0" outside and 8" thick, the
       footing dashed at 24'-8" x 16'-8" and 1'-4" wide, 5 vents `16x8` at
       2'-0", 12'-0" and 22'-0" on the front and 2'-0" and 22'-0" on the back,
       the `24x16` access at 12'-0" on the back, and notes 18 1/2" anchor bolts
       at 6'-0" max, 12" from ends, and 2 #4 continuous; its section at X 72
       draws the 16 x 8 footing's bottom 2'-10 1/2" and grade 1'-10 1/2" below
       the stem's top; B8's plan shows the 4" slab with its 12" edge dashed
       1'-0" inside and 19 bolts, and its section the edge 12" deep.
3. [ ] **SPAN-CHECK** (backend-builder, kernel-architect): a warning, never a
       refusal, naming the table, its allowable span and the measured clear
       span, on floor joists (R502.3.1(2), 40/10 psf), rafters (R802.4.1(1), 20
       psf roof live, ceiling not attached), ceiling joists (R802.5.1(1), no
       storage) and headers (R602.7(1), 30 psf ground snow, interpolated by
       building width). A size the table lacks is checked as the nearest smaller
       one, or noted unchecked. The spans feed FRAMING-PLANS' tags. _Accept:_ B7
       passes: joists 181 <= 185, rafters 89.75 <= 178, ceiling joists 181 <=
       225, the door's `(3) 2x6` header checked as 2-2x6, 38 <= 66.33; B7 at 30
       ft deep warns on joists and ceiling joists (349) but not on rafters
       (173.75); 2x8 joists warn (181 > 147); a 6'-0" front door (RO 74) warns
       on 2-2x6 and clears with 3-2x8 (104.33).
4. [ ] **GARAGE** (kernel-architect, backend-builder): an Overhead door on
       `loft.opening`, cut to its size from the slab, with a priced LVL header.
       Reference B11: 24 x 24 ft, 2x4 walls 9 ft (104 5/8 studs) on B8's slab, a
       16 x 7 door centered on the front. _Accept:_ concrete 437 760 in³ = 9.38
       yd³, x 1.05 = 9.85, **10.00 bought**; rebar 2 loops of 92 ft, **12
       sticks**; the front plate cut at X 48..240 into two 48s, **19 anchor
       bolts** (2 + 2, 5, 5 + 5); header 2-ply 1 3/4 x 11 7/8 LVL **198** (X
       45..243, Z 84..95.875) on 4 jacks of 82.5 and 2 kings, 13 cripples of
       10.25; 1 overhead door 16x7 Each; a 9 x 7 door gives a 114 header, 7
       cripples and still 19 bolts; no interference.
5. [ ] **ELECTRICAL-PLAN** (kernel-architect, backend-builder,
       frontend-builder): `loft.electrical` places boxes on a room's walls,
       priced Each, with plan symbols and no wiring. Receptacles leave no point
       of wall space over 6 ft from one (E3901.2.1; a doorway breaks the space),
       plus one outdoors front and back (E3901.7), a switch at the door's latch
       side for a ceiling light (E3903.2) and a smoke alarm (R314.3). _Accept:_
       B7's one room, 916 of wall face less the door's 38 RO = 878, takes
       ceil(878 / 144) = **7** receptacles 125.43 apart, the first 62.71 from a
       jamb, plus 2 outdoor, 1 switch, 1 light and 1 smoke alarm, each a priced
       line and a plan symbol; at 28 ft (974), still 7.
6. [ ] **WINDOW-CATALOG** (backend-builder, frontend-builder, kernel-architect):
       a Catalog choice on a window that frames the maker's minimum rough
       opening. Andersen 400 Series Tilt-Wash first; Pella and doors after.
       _Accept:_ B7's three 36 x 48 windows set to TW2846 (unit 33 5/8 x 56 7/8,
       rough opening 34 1/8 x 56 7/8) frame a 34 1/8 opening with its head at
       82.5 and its rough sill at 25 5/8, headers **37 1/8** `(3) 2x6`, and list
       3 `Andersen 400 TW2846` Each at the book's price; an unknown code is
       refused naming the nearest call sizes.

In flight, specified in the tenth pass:

- [ ] **HOUSE-DRAWINGS-2** (kernel-architect, backend-builder,
      frontend-builder): width strings on elevations and every exterior face of
      the plan, items below the cut drawn, feet-inch on every sheet, one
      yard-order line per size, stock length and material, fast elevations.
      _Accept:_ B7's front elevation reads 24'-0" and 5'-0", 7'-0", 7'-0",
      5'-0", the back 12'-0" + 12'-0", each side 16'-0" and 8'-0" + 8'-0"; B4's
      plan strings its six faces 10'-0", 20'-0", 20'-0", 10'-0", 10'-0", 10'-0";
      B10 with C2 shows the base run's 24 in depth on the plan;  an ordinary
      drawing of B7 prints 24'-0"; each yard-order Qty is the sum of the lines
      it merges and the total is the cut list's to the cent; the 458-body
      house's four elevations take under 2 s (6.8 s before) on the same host.
- [ ] **ROOF-SHED** (kernel-architect): a Shed style on `loft.roof`: rafters
      from the low wall to the high wall with a full-plate seat on each, no ridge,
      overhangs at both ends, rake triangles framed as GABLE-END-STUDS frames a
      gable. The high wall's height is typed, and a plane that misses a plate by
      more than 1/16 in warns. Gambrel and dormers after. _Accept:_ B2's walls, the
      back one 29.125 taller, under a 3/12 shed: 7 rafters 2x6 at X 0.75, 24, ...,
      120, 143.25, line 148.4318, overall 149.8068 (14 ft stock), heels 0.875; 6
      rake studs a side at Y 19.5, 35.5, ..., 99.5, long points (16k + 0.75) / 4
      summing 85.125; no interference.

### Being found by engineers

- [ ] **FOUND-1**: new README, docs site, repository description, topics and preview picture (writer has it; the founder publishes).
- [ ] **FOUND-NAME**: "Loft" is a modeling command in every CAD program, so a search never finds us. Shortlist names that are free as a GitHub organization, package and .com or .dev, before any launch. The founder picks.
- [ ] **FOUND-DEMO**: a public demo that opens on a real part with no sign-up. _Accept:_ first look in under 10 s; limits and cleanup hold with 50 visitors. Needs hosting from the founder.
- [ ] **FOUND-MCP**: the MCP server moves up: CAD repositories with an "mcp" or "ai-agents" topic hold several of the top places on GitHub.
- [ ] **FOUND-LAUNCH**: one launch, after the fillet drag fix, the first-session test with 3 to 5 engineers, and the demo.

## Next

Founder's top three, 2026-12-25, ahead of the rest of this section. They answer
"how far are we from Fusion?":

1. [ ] **BENCH-3** (qa-tester): rerun the mechanical benchmark from scratch on
       the bracket, shaft and enclosure, plus two harder parts and an assembly
       of 50 or more parts. _Accept:_ gestures, time and gaps beside
       `benchmark-2026-12b.md` (~380 gestures, ~28 min; Fusion estimated at ~240
       and ~22), and the scorecard in `docs/VISION.md` re-graded.
2. [ ] **PERF-BIG-PARTS** (kernel-architect): re-measure cold rebuild, single
       edit and orbit at 100, 200 and 500 features and on a 120-part assembly,
       then fix the largest cost. _Accept:_ PERF-REBUILD-LOCAL's bounds, and
       growth close to linear up to 500, goldens unchanged.
3. [ ] **REAL-USERS** (founder finds the people; product-manager runs it): two
       or three working engineers each model a real part of their own. _Accept:_
       what stopped or slowed each one is written down, with their consent, and
       ranked here above guesses.

Then bike gaps, hard-parts blockers and speed.

- [ ] **FILLET-PARTIAL-RESOLVE**: when some of a fillet's picked edges no longer
      exist (an impeller going 7 -> 6 blades), the whole fillet fails. _Accept:_
      the fillet builds on the resolved edges with a per-edge warning, as in
      Fusion; nothing resolves to an unpicked edge.
- [ ] **FLAT-PATTERN-PARTIAL**: the bracket's flat pattern is refused, first for
      the centered 45° flange (which the message does not name), then for the Ø5
      hole near a bend
      (`hard-parts-2026-10-01/bracket-flat-pattern-refused.png`). Holes beside a
      partial flange now develop; the bracket itself is not retried. _Accept:_ the
      bracket (two 90° flanges, a relieved centered 45° flange, a hem and a
      hole) unfolds with its hole, matching a hand-calculated flat length.
- [ ] **FLAT-BEND-NUMBERS**: bend-table row 1 is not always bend line 1, though the
      wire doc says so, and the lines carry no number, so a tray with mixed angles or
      radii is ambiguous (`unfold.py`: lines sort by position, rows by id). _Accept:_
      both sorted by one key, a number on each line in the drawing and the DXF, and
      a mixed tray folds right from the table alone.
- [ ] **FLAT-PATTERN-OPEN-CUTS**: a notch in a rim, a cut-off corner or a window
      across a bend, cut after the last fold, has no place on the blank. It was left
      out silently until December 2026; now the flat pattern is refused. _Accept:_
      the four cases in `test_sheet_metal_lost_cuts.py` unfold with the cut, at the
      hand-calculated place.
- [ ] **LOFT-SHELL**: Shell on a round-to-square loft fails (`StdFail_NotDone`)
      at 1 and 2 mm, and the message blames the thickness. _Accept:_ the hard-parts
      duct shells at 2 mm with both ends open, or the refusal names the loft faces;
      a golden either way.
- [ ] **EMPTY-SKETCH-SAVE**: undoing the last entity of a saved sketch shows an
      empty sheet while the server keeps the old geometry. _Accept:_ an empty
      bound sketch saves as empty.
- [ ] **PERF-REBUILD-LOCAL** (RESEARCH §15a step 4, §15b): the local boolean and
      the trimmed pattern landed; what is left is the per-feature whole-body
      passes (merge, face resolve, admission, fillet, publish). _Accept:_ 200
      features rebuild cold in under 10 s and 100 in under 3 s.

Shipped, IDs kept: MULTI-PROFILE-EXTRUDE and REVOLVE-MULTI-PROFILE (RESEARCH
§30), CENTRE-RECTANGLE, SKETCH-VIEW, EXTRUDE-EXTENTS (RESEARCH §31),
EDGE-LOOP-SELECT, DATUM-PLANE-VISIBLE (`on_face` datums are still not drawn).

### Workspace redesign (founder approved the mock-ups 2026-12-25)

Plan, pictures and the ten slices: `docs/design/workspace-redesign/README.md`.
The orchestrator's calls, for the founder to change: the timeline stays (with a
switch to hide it), identical components group, Cabinets is its own add-on.
Shipped, IDs kept: UI-HEADER (slice 1), ADDONS (2), UI-PART-BROWSER (4),
UI-RIGHT-PANEL (5), UI-SELECT-FACE (6).

- [ ] **RIGHT-CLICK** (frontend-builder; founder: "embrace the right click
      more"): a right-click menu on everything selectable in parts, sketches,
      assemblies and drawings, likeliest commands first, with Repeat last command.
      Left: drawing edges and sheet tabs, and several components at once
      (CTXMENU-SELECT-STICKS is fixed). _Accept:_ the map in
      `docs/design/workspace-redesign/right-click.md` is live, right-drag still
      pans, and each menu also opens by keyboard and long press.
- [ ] **UI-SLICES** (frontend-builder): the other slices, in the README's order.

### Workspace, second round (founder, 2026-12-30)

- [ ] **COMPACT**: Render and Export move to a drawer, Units moves to Document
      settings (a quiet readout stays), header, ribbon, tree and panels get a
      little tighter. Mock-ups first.
- [ ] **TIMELINE-2**: the slim strip (direction A in `docs/design/timeline/`).
      Resting on a step shows the part's earlier shape as an outline in the view,
      with what the step added or cut (founder). _Accept:_ on a 40-step part the
      outline is there within 0.5 s once warm, the camera and undo don't move,
      and a real edit is no slower.
      Measured 2026-12-31 (processor time, nothing prepared): gearbox, 35 steps,
      earlier shape 0.32 s + added and cut piece 0.18 s + mesh 0.03 s (medians;
      worst step 0.82 s in all). 200-feature part, 10 steps: 1.7 + 0.5 + 0.06 s,
      worst 8.4 s. So prepare the steps near the pointer, not the whole part, and
      above about 100 features show the faces the step made until the shape is ready.
- [ ] **NUMBER-FORMAT**: sizes as decimals, fractions of an inch or significant
      digits; fractions typed in any size field (closes B7-MIXED-FRACTION).

- [ ] **SKETCH-CONSTRUCTION-MODE** (frontend-builder): with nothing selected,
      Construction (N) stays on and everything drawn is construction until it is
      turned off, as in Fusion; the strip says so. Then: a diameter dimension
      across a centerline for revolve profiles, and an infinite construction
      line. _Accept:_ a shaft's half-profile is dimensioned by its diameters.

- [ ] **PATTERN-BODY-AFTER-CUT**: a NEW pattern or mirror of "This body" repeats the
  whole body, as Fusion does, also right after a cut. Today it repeats the cut. Stored
  features keep what they do now, so no existing part changes shape.
- [ ] **MATERIALS-TARGET**: with the picker open, a click on a body in the
      view makes it the target, and a swatch can be dragged onto a body or face.
- [ ] **DRAWING-RELEASED-COPY** (before 1.0): a sheet is redrawn from the part
      each time, so revision A changes when the part or its material does. Issuing
      a revision should keep that sheet and its files as issued, as a shop and an
      inspector rely on. Check first what a part version already keeps. _Accept:_
      issue A, change the part, open A: the same PDF, byte for byte.
- [ ] **ONE-FILE** (founder: "assemblies from a single open file", as Fusion): a
      design holds several parts, each drawn in place beside the others, saved,
      versioned, copied and exported as one file; parts from elsewhere can still
      be linked. Plan and mock-ups first: `docs/design/one-file/`.

### Equations (founder, 2026-12-30; in this order, after COMPACT)

1. [ ] **EXPR-IF-POWER**: `if(test, a, b)` with comparisons, `and`, `or`, `not`,
       and `^` in formulas. _Accept:_ `if(L > 500 mm, 6, 4)` drives a pattern's
       count, and the build follows L across 500; units are checked in both
       branches and in the test; `W^2` of a length is refused in plain words.
2. [ ] **ASM-PARAMETERS**: a parameter table on the assembly that drives mates,
       patterns and the parameters of its parts. _Accept:_ one width changed in
       the assembly resizes three parts and undo is one step; a part that is
       used in two assemblies is never changed without saying so.
3. [ ] **EQUATION-CURVE**: a sketch curve from x(t), y(t) or r(t). _Accept:_ an
       involute and a cam profile within 0.001 mm, with goldens and STEP
       round-trip.
4. [ ] **CONFIGURATIONS**: one part in many sizes from a table of parameters and
       suppressed features, picked when it is placed in an assembly. _Accept:_
       a flat washer with 8 sizes; the parts list names the size.

### Agents (founder, 2026-12-25; ranked by measured trials, `docs/design/agents/`)

Shipped, IDs kept: DUPLICATE-NESTED-UUIDS (Duplicate renames ids inside nested
face names), SCRIPT-ASSEMBLY-CALLS.

- [ ] **AGENT-CHECK** (kernel-architect, backend-builder): after a change,
      report what changed and what looks wrong. _Accept:_ the trial's three bad
      edits (8 lost rounds, a hole broken out of an end face, a 0.12 mm web) each
      return a named warning through loft-script with the feature and the size in
      mm, and its three good edits return none.
- [ ] **AGENT-DESCRIBE** (backend-builder): one short text for a part: size,
      parameters, features, named faces, plane directions, warnings. _Accept:_
      the bracket describes in under 3,000 characters (its tree and overlay are
      101,856), with every feature value, face name and sketch-plane normal.
- [ ] **SCRIPT-VERBS** (backend-builder; after AGENT-DESCRIBE): typed
      loft-script verbs for hole, fillet, chamfer, shell, pattern, mirror, revolve,
      undo and mates, picking faces and edges by exact name or rule. _Accept:_
      briefs A, C and D are scripted without importing `loft_wire` or typing a face
      coordinate; an ambiguous name is refused with the candidates listed.
- [ ] **ERRORS-WITH-A-WAY-OUT** (kernel-architect): 2 of 6 numeric-limit errors
      gave a working value. _Accept:_ too-large fillet, chamfer and shell and a
      too-deep hole return a value that works when used, and `join_off_body`
      gives the gap and its direction.
- [ ] **AGENT-DRAFTS** (backend-builder, frontend-builder; after AGENT-CHECK):
      several changes apply to a draft as one step, all or nothing; a person
      sees the difference and accepts or discards. _Accept:_ a failed batch
      leaves the tree version unchanged; accept makes one restorable version;
      discard leaves nothing.
- [ ] **MCP-SERVER** (backend-builder; after the first five): the ten tools in
      `docs/design/agents/README.md`, with revocable, expiring keys scoped to
      read, draft, accept or export, and names returned as data. _Accept:_ 15
      scored tasks run from one command with no silent failure in three runs; a
      revoked key fails on its next call; a read key cannot write; a part named
      with an instruction to delete others cannot cause a delete under the
      default key.
- [ ] **DESIGN-RULES** (idea, after AGENT-CHECK): rules stored on a part (mass,
      clearance, minimum wall, fits), checked after every change by anyone.
- [ ] **AGENT-POINTING** (idea, not tested): the user's selection reaches the
      agent, and the agent can highlight what it means.

### Assemblies (ranked by what stops A1, then A2, then A3 in `docs/reference-parts/assemblies.md`)

Shipped, IDs kept: ASM-CYL-FACE-ORIGIN (RESEARCH §35), FASTENER-LIBRARY (ISO
4762, 4017, 4032 and 7089, M3 to M12; RESEARCH §36).

- [ ] **ASM-FASTENER-CLASH** (A2): Clash lists a library fastener in its own
      thread apart from real clashes; A2's five hand-modeled screws still list as
      clashes. _Accept:_ at o = 0, 40 and 80, A2 lists exactly 5 threaded
      engagements apart from the real clashes, and there are none of those.

### Plugins and buildings (ranked by what stops B1-B10 in `docs/reference-parts/buildings.md`, then C1-C3 in `casework.md`)

B1-B10 and C1-C4 build and price.

- [ ] **PORCH-ROOF** (after ROOF-SHED and ROOF-RAKE-OVERHANG): a shed roof on a
      beam and posts, its high end on a ledger on a house wall under the eave.
      _Accept:_ B7 with an 8 x 24 ft front porch frames the ledger, rafters,
      beam and posts the PM derives when it is promoted, with no interference
      with the eave.
- [ ] **STEEL-STUDS**: a light-gauge steel choice on `loft.wall` with C studs
      and tracks (362S162-33 and 362T125-33). _Accept:_ B2's walls in steel give the
      same layout counts, with Stud and Track lines in the cut list.
- [ ] **PARTITION-SHAPES** (rest of INTERIOR-WALLS): L and crossing partitions,
      a free end, one partition feature meeting another's, gypsum on a partition's
      end, and ends read from the solved sketch. _Accept:_ B10 with P1 crossed by a
      full-width line frames with no interference and the backing the script gives.

## Later

- [ ] **HOUSE**: composes walls, floor platform and roof into an assembly of
      sub-assemblies (needs ASM-A3), with one cut list. _Accept:_ B2 built that
      way gives the same cut list as the one-part build; then B7 with B1's deck
      as two parts in one assembly and one cut list.
- [ ] **DORMER** (after ROOF-SHED): a shed or gable dormer framed into a roof's
      rafters with doubled trimmers and headers. _Accept:_ derived on B7 when
      promoted.
- [ ] **ASM-IC-FACES**: in-context offset-from and up-to a neighbor's face.
      _Accept:_ a plate's extrude up to a rail's top face follows the rail's
      height edit. _Decided 2026-10-16:_ later; neither the bike nor B1/B2 needs
      it.
- [ ] **PLUMBING-PLACEHOLDERS** (after ELECTRICAL-PLAN): fixtures placed as
      symbols counted Each, no routing. _Accept:_ B10 with C4 lists 1 lavatory and
      its supply stops.
- [ ] **PLUGIN-THIRD-PARTY**: install a Python plugin Loft did not ship, run in
      a sandbox (founder 2026-10-15; RESEARCH §23). _Accept:_ an installed example
      plugin expands and rebuilds like a first-party one, and a plugin that opens a
      socket, reads a file, imports the kernel or loops forever gets a typed error
      on its feature and nothing else.

## Founder decisions

The eighth- to eleventh-pass calls are in VISION's delegated log; reverse any
there. Open for the founder:

- Eleventh pass (the order of Now): reorder or cut?
- SPAN-CHECK changes what `buildings.md` promises ("not a structural design"):
  Loft would warn, never refuse or claim a design. Ship it, or stay silent?
- WINDOW-CATALOG ships makers' names and published sizes (facts, not their
  drawings) in an MIT repo, Andersen first. Acceptable, or keep catalogs a
  user-imported file?
- Electrical is promoted from Later; plumbing stays in Later.
- Shipped, ratify or reverse: roofing defaults (architectural shingles,
  synthetic underlayment, 7/16 OSB, no rake overhang until ROOF-RAKE-OVERHANG).
- Shipped, ratify or reverse: an update adds what its new version adds by
  default, named on its badge (PLUGIN-UPDATE-ALL), except siding; siding is
  bought by net area plus 10%.
- Deck piers bought as 80 lb bags by default, or ready-mix as the slab is?
- SKETCH-LINE-ANGLE: keys typed before the end click stay X / Y; Fusion takes
  length and angle mid-drag. Should Loft?
- PRICE-PART-COST: does the assembly parts list need prices for purchased parts,
  or only the cut list?
- Triage proposals (2026-10-28 to 2026-11-10). The merges are made in the Notes
  below. Still to approve:
  - Close without work: TIMBER-GIRT-MIN, TIMBER-RATIONALE-TEXT, CEILING-SYSTEM,
    SIDING-FC-MASS, KERNEL-HOLE-POKE-TOLERANCE, DECK-RESIZE-STAIR-REFUSAL,
    DECK-FOOTINGS-LAZY-IMPORT, OPENING-UPDATE-RETRY, SLAB-PRICE-DOWNGRADE,
    CASEWORK-FRONT-GRAIN; KERNEL-FAR-CUT-ISLANDS once the release note says it.
  - Promote to Next: TREE-BOUND-1500, ROOFING-BUNDLES, STAIRS-DECK-2.

## Notes

One line each, grouped by area. The founder triages weekly; most are closed
without work.

### Interface and picking

- QUEUED-OK-ESCAPE: Escape after an OK that is still waiting for an earlier save does not cancel it; the edit is saved.
- QUEUED-OK-TAB-CLOSE: closing the tab while an OK waits loses that edit without a warning (no `beforeunload`).
- UNDO-NOTICE-WORDS: after the first of two waiting undos ran and the second was dropped, the notice says nothing was undone.
- COPY-HERE-SUB: "Make a copy here" copies a linked part, not a linked sub-assembly (docs/design/one-file, slice 2).
- HOLD-REPICK: a component whose face is gone can be released, but not held on another face; it is moved or joined by hand instead (docs/design/one-file, slice 3).
- HOLD-FROM-A-FACE: "New component" is not in the right-click menu of a face in the 3D view; it is started from the band, then the face is clicked.
- HOLD-LOST-STATUS: with a held component's face gone the Solve panel still says "Well constrained"; the notice in the view is what says it.
- HOLD-HOST-NO-BODY: a joint to a part with no body, while a held part has one, is refused as naming a whole sub-assembly.
- PART-UNDO-SECOND-PRESS: on a part, a second Ctrl+Z pressed while the first is still being saved is dropped; the assembly page now queues it (read in the code, not tested).
- SOLVING-STUCK-ONCE: once, on an overloaded machine, one part request had no answer for about 29 s and the assembly panel stayed on "Solving..."; not seen again in three repeats.
- PICK-HIDDEN-MARKS: Draft and Fillet mark hidden faces, but a click there takes the face in front (BENCH-3).
- KEY-AFTER-FINISH: a command key pressed right after Finish sketch is dropped while the sketch still solves (BENCH-3).
- VIEW-AFTER-FACE-SKETCH: the view stays at Top after a sketch on a face; Home and Iso ignore the property panel's width (BENCH-3).
- PICK-DRAG-SKETCH-RETURN: on the sketch sheet an orbit that comes back to its start still counts as a click (`gestureOf`).
- PICK-HOLD-WANDER: after a Select Other hold that wanders and comes back, the list can miss its first click.
- SELECT-GAP: after an undo or another window's edit, a clicked face stays lit,
  and tools start from it, until this window has the new tree.
- FACE-CENTER-TIE: a circle snapped to a face center is not tied to it: it stays
  when the face is resized. Fusion projects the center point.
- SELECT-EDGES: edges picked in a saved command still seed the next one after an
  undo, if the body has them, though nothing lights them.
- DECIMALS-TREE: values in the assembly tree's mate rows and in command panels' notes keep their own precision, not the document's decimals.
- SETTINGS-ANGLES: decimal places apply to lengths, areas, volumes and masses; angles keep their own.
- ROLLBACK-MOVE-MARKER: while rolled back, moving the marker's feature down also builds the row it passed.
- ROLLBACK-MOVE-FOLD: while rolled back, a sketch moved past the marker can fold under its feature and cannot be moved back alone (undo works).
- ROLLBACK-MOVE-UNDO: while rolled back, undoing a move sends the marker to the end.
- Renaming a body to "Body 3" while another has that default name shows two "Body 3" rows; each saves to its own body.
- After Esc closes a right-click menu in the 3D view, keyboard focus is left on the page body.
- UNDO-ROLLBACK-BAR: moving the rollback bar is not an undo step (deliberate, `documents.history`).
- VIEW-ROWS-TWICE: `routes/part/viewportMenu.tsx` repeats `shortcuts/viewRows.tsx`; use the shared one.
- DELETE-CASCADE: Delete on a feature with dependents only names them; "delete with dependents" needs server work.
- SAVING-TAIL-EDITOR: an editor opened by a shortcut held during a save can show "Saving…" for a moment.
- TAP-EDIT-SAFARI: `editsOnClick` reads `pointerType` on click; an older Safari makes a tap select only.
- BODY-DBLCLICK-RENAME: a click on a body opens its feature's editor and moves the panel, so a double-click cannot rename; right-click Rename works.
- CTRL-S-OTHER-MODALS: Ctrl+S inside other modals still opens the browser's Save page.
- APEX-BUTTONS: Extrude and Revolve enable with only a point-only (apex) sketch; clicking does nothing.
- APEX-SWEEP-PATH: the sweep path picker still offers apex sketches (typed `PathEmptyError`).
- APEX-OTHER-LISTS: the base flange editor and revolve axis map still list apex sketches (typed refusal).
- QA-CREATE-OPENS: creating an assembly or drawing leaves you on the register; creating a part opens it.
- QA-1280-LAYOUT: at 1280x800 the Parameters table scrolls sideways and the fillet popup covers the Material panel.
- BIKE3-PARTS-404: typing `/parts` gives a bare "Not Found"; the library lives at `/`.
- THUMB-WARM: thumbnails render on first library view, not on save as in Fusion.
- THUMB-GRID: the registers list 48 px thumbnails; Fusion and Onshape also offer a grid.
- THUMB-ASM-PARTIAL: an assembly with a failed component shows the placeholder, not the components that built.
- BREAK-LINK-ICON: Break link uses the same icon as Delete.
- TOOLBAR-MORE: a command letter pressed while a ▾ menu is open leaves it open; "Plane along path" needs a path sketch though it says "or edge".
- SEARCH-DRAWING: the `/` command search does not work on the drawing page.
- BROWSER-WIDTH: the part browser is 320 px wide, not the mock-up's 280, because it shares its column with the feature editors.
- BODY-NUMBERS: a selected body shows no volume or size, because `BodyLumpInfo` carries neither.
- FACE-AREA: a selected curved face shows no area; `OverlayFace` sends one for flat faces only.
- FACE-SELECT-MANY: Ctrl- or Shift-click adds no second face to the selection; a command's own picking takes several.
- FACE-SELECT-KEYS: no key picks a face with no command open.
- COMPONENT-MATERIAL: a component's material is read-only in an assembly; the picker writes to an open part.
- RIBBON-SEARCH-BOX: the mock-ups' "Search commands /" box is not in the ribbon; `/` and Ctrl+K open the search.
- DRAWING-NAME-MENU: a drawing's name menu holds Rename only (no versions, copy or settings yet).
- PLUGIN-BOUND-ROUNDING: in a mm part, a plugin field refuses its own printed maximum (a wall's Stud spacing, 609.6 mm).
- BROWSER-NESTED-MOVE: a sketch under its feature cannot be moved alone in the build order.
- PICK-BOX-ORBIT (founder decision): while edges are being picked, a left-drag from empty canvas draws a box instead of orbiting.
- PICK-FILTER-BODIES: the selection filter never offers Bodies or a key for Vertices (V is body visibility).
- BOX-SELECT-ORBIT: with an edge pick armed, a drag in empty space boxes instead of orbiting and nothing says so; the first drag after opening Fillet still orbits (BENCH-3).
- PICK-TOOLS-SCOPE: Select Other and box select work for edge picks only, not faces, hole points or measure.
- SELECT-OTHER-UNIT: Select Other names edge lengths in mm whatever the document unit.
- Measure panel deltas still read mm in an inch document (as SKETCH-DRO-UNITS).
- PICK-BOX-GAPS: a box can miss an edge seen only through a narrow gap or with a vertex behind the camera.
- PICK-HOLD-CANCEL: pointercancel does not clear the hold timer, so a canceled pen press can open Select Other.
- PICK-TOUCH-HYBRID: on a touch laptop a tap can land on a faded, unseen pick mark.
- MARK-YIELD-TOUCH: a mark that yielded to a mouse keeps yielding to a finger until the next mouse move (`pickMarkLayer.tsx`).
- SEAT-STAMP-FACE-MARKS: face marks re-seat on a 1e-3 mm camera stamp; use the edge marks' half-pixel `SeatPoseStamp`.
- FACE-SEAT-FRAMES: face marks place their seats inside rendered frames; edge marks do it between frames.
- SEAT-OFFER-SWAP: when the offered edges change to another set of the same count, marks keep the old seats until the camera stops (`useEdgeMarkAnchors.ts`).
- SEAT-LATE-GAUGE: a gauge mounted after the last frame can leave a mark seated under it.
- SECTION-GHOST-SEATS: ghosting a body with a section on can leave edge marks on old seats until the camera moves.
- SECTION-RIM-PICK: with a section exactly on a face, that face's rim edges cannot be picked (`sectionView.ts`).
- PREVIEW-SECTION-PICK: with a section on, a click on material a fillet preview adds passes through it.
- Edge marks: a back edge under the pointer can beat the front edge; a picked edge resolved again is silently un-picked.
- SEAM-VERTEX: the point where a seam meets a cylinder's rim is still offered as a vertex.
- SEAM-NUMBERS: edge labels ("Edge 14") count hidden seams, so numbers can skip.
- QA-FILLET-PICK-REFRAME: the camera sometimes reframes on a fillet edge pick, so the next click picks the wrong edge.
- PROPOSAL-REFIT-AFTER-ORBIT (CRAFT-12): after an orbit, a later layout change does not re-check the proposal against the narrower view.
- PROPOSAL-FIT-DOUBLE-MOVE: Fit during an overrunning proposal frames the body, then eases to the proposal.
- EDIT-FIRST-BODY: editing the first body's feature still draws the finished part, and nothing on it can be picked.
- A long horizontal orbit drag rolls the camera to a bottom view, and there is no Back view button.
- View keys (0-4) are ignored while a value cell has focus, and the view bar hides during a sketch face-pick.
- A 2 mm annular end face is about 4 px wide and its plane-pick mark is buried; only Tab plus Enter picked it (`duct-end-annulus-face-hard-to-pick.jpg`).
- Rib-root edges beside a 1.5 mm rib were buried in nearly every view at 1280x800.
- Double-clicking a failed row whose error card is open opened the datum two rows above.
- An unresolved fillet edge reads "The referenced face can no longer be found" in the tree row.
- An empty dark panel covers the sketch viewport under the tree header (`sketch-empty-panel.jpg`).
- A new Fillet pre-selects a deleted fillet's edges, off-screen ones included, and a deleted Shell's faces seed the next command.
- New Sketch's plane picker resets the camera and hides the view bar; at 1280x800 a fitted face sketch runs under the side panels.
- There is no touch Playwright project; touch QA is by hand.

### Appearance

- FOLDER-DELETE-RACE: deleting a folder while a part is made in it or saved out to it can answer 500 (nothing is lost), or say the name is taken.
- APPEARANCE-FACE-COPIES: a body copied by a mirror or pattern starts uncolored; Fusion's take the seed's colors.
- APPEARANCE-JOINED-WALL: a face joined from two features takes the older one's name, so its color can follow the older feature.
- APPEARANCE-UNNAMED-FACES: the color of a face with no name is kept but not shown once its feature moves.
- APPEARANCE-PINNED-VIEW: the page draws a pinned occurrence in present colors, exports in the version's (nothing can pin yet).
- APPEARANCE-FACE-KEYBOARD: curved faces have no keyboard mark in the Appearance panel.
- APPEARANCE-NESTED-TWIN: an opposite-hand twin inside a sub-assembly draws gray; exports color it.
- APPEARANCE-ORPHANS: an appearance whose body is gone stays stored; nothing prunes it.
- LOOK-HOVER-MANY-BODIES: with 60 bodies in realistic view, hovering a swatch blocks the page up to 0.8 s on a software renderer.
- LOOK-WEAK-GPU: the realistic style has only been timed on a software renderer; time it on an integrated GPU.
- LOOK-DRAWINGS: shaded views and exports carry a look's color, never its grain; a body with a material and no appearance exports uncolored.
- RENDER-WEBGPU: the picture renderer (`three-gpu-pathtracer` 0.0.27) is moving to WebGPU; revisit it when three.js goes to 0.187.
- RENDER-CARD-TIMING: pictures have only been timed on a software renderer; time a 4K pass on an integrated and a discrete card.
- RENDER-DENOISE: a draft is grainy; the library has a denoiser that could smooth it.

### Sketching

- COLLINEAR-VERTICAL: Collinear on two lines that are both vertical reads over-constrained (BENCH-3).
- PROFILE-ON-AXIS: a point clicked on a sketch axis is not constrained to it (BENCH-3).
- LINE-LOOP-BY-POSITION: if a save or the solver moves the chain's first point, clicking it joins the lines but leaves the Line tool drawing (was also CHAIN-CLOSE-MOVED-START).
- CHAINSTART-NOT-CLEARED: `chainStart` is never cleared by setTool, Escape or undo; harmless today.
- CHAIN-PRESS-DRAG: a press-drag mid-chain places only the press point.
- SKETCH-OVERDEFINED-SLOW: checking an over-defined 60-line chain of equal and parallel lines took 7 to 8 s, and it counts as a quick job.
- SKETCH-OVERDEFINE-LARGE: at 50 or more entities a conflict is named only within about 48 entities of the one added.
- SKETCH-OVERDEFINE-SYMMETRIC: Horizontal plus Symmetric that repeats it is not reported as over-defined.
- SOLVE-STEP-COST: a large under-constrained sketch whose edit would turn an edge round can take 5 s (103 lines) where it took 0.6; fully constrained ones stay under 0.4 s.
- TANGENT-CIRCLE-SIDE: an edit can move a tangent circle to the other side of its line, because nothing checks a circle's side.
- SKETCH-LARGE-SOLVE: a 600-line fully dimensioned sketch takes about 86 s to rebuild on a busy machine; the gateway gives up at 90 s.
- OVERDEFINE-CARD-GAPS: the over-defined card is missing on an inch part with `W + 1` typed and after a redo, and stale after opening another sketch.
- SKETCH-DOF-PER-ENTITY: fully-defined ink is for the whole sketch only; per-entity color needs per-entity freedom from the solver.
- DIM-REFUSED-LABEL: a dimension formula the server refuses still shows the browser's value beside the error (`sketch/liveReadouts.ts`).
- TYPED-RECT-OVERCONSTRAINED: a typed rectangle also stores a length on its closing side, so it shows the over-constrained warning.
- TYPED-180-DRIFT: a typed 180° continuation records no collinear or parallel, so it can drift.
- TYPED-ANGLE-HV: a relative typed angle that lands on an axis is stored as H/V, so it does not follow a later edit of its reference.
- SKETCH-LINE-ANGLE-WHEN: the L / ∠ cells arm after the end click only (see Founder decisions).
- SKETCH-LINE-ANGLE-ZERO: an angle of 0 or 180 is refused; Fusion makes it Horizontal or Collinear.
- SKETCH-LINE-ANGLE-WIRE: the angle-to-axis dimension is an `angle` constraint against `x-axis`; a typed angle drops the inferred H/V, and the cell reads degrees only.
- SKETCH-ID-REUSE: a reopened sketch reuses a deleted circle's id, so a drawing's dimension moves to the new curve (`nextIdIndexAfter`).
- SKETCH-REPLANE: a saved sketch cannot be moved to another plane or face.
- SKETCH-BOX-POINTS: a sketch box select skips a standalone point.
- SKETCH-FACE-REOPEN-ZOOM: reopening a sketch on a face parks the camera tighter than the face.
- SKETCH-UNKNOWN-NAME-APPLY: the dimension box applies a formula with an unknown name; the server then refuses the save. Refuse it before Apply.
- QA-SKETCH-PLANE-REFRAME: the plane pick reframes before the click, so a click aimed from the old view lands on a datum.
- QA-SKETCH-ON-FACE-DATUM: sketching on a face adds a Plane1 datum with its origin at the face center, not the part origin.
- QA-SKETCH-LABEL-OVERLAP: dimension labels overlap at a small hole near a corner.
- LINE-ENTRY-TAB: a Tab left in a circle's box refuses the next circle at the same center; "W" Tab "/2" is refused without saying why.
- DRAW-BOX-LINE-LETTERS: mid-line, a lower-case parameter name still runs tool shortcuts; a capital starts a formula.
- TYPED-POINT-FREE: a typed X / Y start point leaves no dimension, so the profile stays at DOF 2; Fusion dimensions it (BENCH-3).
- CLOSING-LINE-REDUNDANT: the H/V inferred on a line that closes a dimensioned chain makes the sketch over-constrained (BENCH-3).
- TYPED-LENGTH-NO-HV: a typed length from an off-grid point gets no H/V, so the line is about 1° off unless 90 is typed (BENCH-3).
- DEV-FIRST-KEY: on the dev server only, keys of a typed line can be dropped while the machine is busy (StrictMode mounts the cell twice): the closed-profile test fails there on main too, and passes 10 of 10 on a production build under the same load. Run the browser tests on the production build (`vite preview` with `E2E_NO_VITE=1`): truer to what people use, and lighter.
- DRAW-BOX-PREVIEW: a size typed mid-drag is not previewed, and a click while typing drops the text.
- DRAW-BOX-MODIFY-FIELDS: the offset, fillet and chamfer boxes in the sketcher take numbers only, not formulas.
- DRAWBOX-W-ONLY: typing only W before the pointer moves silently places nothing.
- DRAWBOX-STALE-TEXT: a canceled drag restarted at the same point shows the old typed text.
- A line drawn with the pointer keeps its length cell armed (FB-16, on purpose), so typing the next line's start resizes it.
- A typed coordinate cannot start with `0` (it is Fit); `-0` works but nothing says so.
- Enter cannot finish a spline while point-entry cells are open but unfocused; Enter key-repeat can finish one early.
- SNAP-4 grounding does not follow concentric, midpoint or symmetric, so those read OVER-CONSTRAINED on a redundant Fix.
- A mixed Fix selection skips a held point silently; the Fix row then reads "needs a point".
- An aligned `point_distance` between coincident points reads `conflicting`, because planegcs has no gradient at zero.
- An impossible pair of point-line and aligned point distances reads `diverged` with no constraint named.
- Dragging a free arc end 60 mm onto a fixed point collapses its start onto its end.
- Applying Tangent at a sharp corner silently makes a cusp; endpoint-tangent glyphs overlap at the leg midpoint.
- A sketch fillet at a corner on the origin drops that coincidence, and drops `equal` between its legs.
- The sketch Fillet tool ignored the two-line pick on 3 of 8 lip corners with symmetric constraints.
- The corner reconcile compares when the result arrives, so a drag in between reads as a trim.
- A "Finish sketch" click during a live save is dropped (2 in 10 under load).
- After a dimension edit, the stored entity keeps its old coordinates until the kernel solves, so API readers see stale geometry.
- The server does not enforce a fixed sketch frame; a script-built sketch without the web's `fixed` pins could move it.
- Reverting a dimension edit in a finished sketch took two Undos.
- SKETCH-PROJECT-EDGES: refuse a coincident between two projected points; projection uses the active body, not the pick's owner.
- PROJECT-FACE-GROWS: a projected face is stored as its edges, so an edge added later is not projected.
- PROJECT-THIN-FACE: a 2 mm rim is narrower than its edge pick corridors at fit zoom.
- PROJECT-ARC-GONE-ELLIPSE: an arc projected from a corner that a later edit drafts goes sick; project it again.
- UNDO-PROJECTION-STATUS: undo does not restore `projections`, so a sick mark can be stale until the next solve.
- A projection of an edge a suppressed feature made fails the sketch (`references_suppressed`).
- PROFILE-PICK (after QA-PROJECTED-PROFILE): no region picking or splitting (was also PROFILE-SKETCH-ACROSS-PROJECTED, EXTRUDE-REGION-SELECT, REGION-SPLIT).
- PREVIEW-OPEN-CHAIN: the ghost drops an open chain that the commit refuses `profile_not_closed`.
- PROFILE-ENTITIES-DEFAULT: `profile_entities` defaults to [], so a payload without it shows no ghost.
- PROFILE-JUNCTION-TOL: junction grouping can differ from `Wire.combine` when ends sit within about 1e-4 mm.
- OFFSET-SELF-CROSS: a deep offset whose curves cross (a thin U, a spiral) is built, not refused; only the body check after the extrude catches it.
- OFFSET-EXPRESSION-WEB: the Offset panel takes a length only; the kernel already takes a formula.
- OFFSET-DRAG: an offset copy can be dragged until the next solve puts it back; refuse the drag.
- OFFSET-BIDIRECTIONAL: SolidWorks' Bi-directional and Cap ends are not offered.
- OFFSET-LIP-TOPOLOGY: the lip's face and edge count depends on the rim sketch's entity order (LIP-SEAM-UNIFY), and a fillet can pick the extra seams.
- OFFSET-CHAIN-INDEX: `chain_from_seed` scans every curve per step, 2.7 s at 2,000 curves.
- OFFSET-STALE-SOURCE: an offset of a broken projected source follows the stale coordinates and reports ok.
- OFFSET-OPEN-SIDE: an open chain offsets to the left of its direction, not to the cursor's side.
- OFFSET-PANEL-HUD: the offset panel can sit under the bottom readout, where Flip cannot be clicked.
- OFFSET-SPLINE-CORNER: an offset chain with a projected curve is refused at a sharp corner; a drawn spline cannot be offset.
- SKETCH-3D-ARCS: a 3D sketch (SKETCH-3D) holds points and lines only, with no angle dimension.
- SKETCH-3D-PREVIEW: a dimension moves the 3D points only after Create/Save.
- SKETCH-3D-FORMULAS: 3D dimensions take numbers only.
- SKETCH-3D-STAY-STEP: pipes on splayed stays move 4e-5 mm and 0.05 mm³ through STEP, as the plain OCCT twin does.
- SKETCH-3D-SEAT-STAY-VOIDS: piping the seat stays as rings closes three internal voids; a real frame needs a cope cut.
- SKETCH-3D-EDIT-VERTEX: editing a 3D sketch that is not last offers no model-vertex snaps.
- SKETCH-3D-FIT: Fit frames the body, not a 3D sketch alone.
- SKETCH-3D-SWEEP: a 3D sketch is a path for Pipe and Plane Along Path only, not Sweep.
- SKETCH-3D-SCRIPT: loft-script has no `Part.sketch_3d`.

### Formulas and units

- BARE-UNIT-SURFACES: the "Read as in" warning shows only on a feature editor's field, not in the parameters table, sketch dimensions or tree.
- BARE-UNIT-COMPARE: `min`, `max` and `atan2` arguments compared with a length also take the part unit.
- BARE-UNIT-SAME-TEXT: a dimension typed with the exact text of an older unfixed one keeps the old mm reading (also BARE-UNIT-SAME-EDIT).
- BARE-UNIT-LIST-POINTERS: list formulas match by position, so a reorder writes the unit into the moved ones.
- BARE-UNIT-DISPLAY-NOISE: the editor can show 6.000000000000001.
- UNIT-FT-ULP: `toMm(16, "ft")` is one last digit off 192 x 25.4.
- PARAM-FIELD-KIND: a driven field's unit comes from its name; a new float field must be listed in `loft_wire/feature_expressions.py`.
- PARAM-SKETCH-SYNTAX: a dimension formula that does not parse is accepted at write and reported as `sketch_invalid`; an unknown name is a 422 (PARAM-SKETCH-TYPO-422).
- PARAM-PUT-OUT-OF-RANGE: a parameter that drives a feature out of range is accepted; the feature goes sick, as in Fusion.
- PARAM-INT-REF-FIELDS: an int formula is accepted on reference fields such as `index`; restrict it to counts.
- PARAM-STALE-MEASURE: measure and pick use a broken formula's last good numbers, so a pick can land on a body shown as failed.
- MEASURE-FROM-EVAL-REQUEST: assembly overlays and drawing requests have the same fault.
- PARAM-DRAFT-PREVIEW: an unsaved draft's preview ignores its `= W` and uses the draft's `value_mm`.
- PARAM-LEGACY-TYPO: an old sketch with an unknown name builds from its stored `value_mm` instead of failing.
- PARAM-POINTER-REMINT: `.loft` import re-mints ids in params but not in `expressions` pointers; no field needs it today.
- VALUEFIELD-PARITY: `features/expr.ts` is a port of `loft_wire/expr.py`; only vitest cases check that they agree.
- INPUT-ERROR-NO-BODY: a "no body" error reports the first `error`, which may be a parameter's, not the build failure's.
- INPUT-ERROR-REF-CODE: a reference on a feature skipped for `input_error` fails as `subshape_unresolved`, not `reference_unresolved`.

### Part modeling: fillet, chamfer, rib, shell

- FILLET-LOOP-RULE: a double-clicked loop is stored as its edges; store it as a rule, so it takes an edge gained upstream.
- FILLET-RULE-PLANE-GAP: a picked face stands for every coplanar face on the body, more than Fusion takes.
- FILLET-RULES-FACE-PLANAR: a rule side takes planar faces only.
- FILLET-RULES-TANGENT-OFF: "Tangent chain" off cannot stop OCCT's own spread along smooth edges.
- FILLET-RULES-PATTERN: "ribs x floor" misses patterned copies unless the pattern is named too.
- FILLET-RULES-CARD-HEIGHT: at 1280x800 the rule section scrolls inside the card.
- FILLET-PREVIEW-STALE: preview highlights are stale until the new preview answers.
- BLEND-PREVIEW-MANY-BODIES: every evaluation re-checks and re-meshes every body, most of the preview's time at 470 bodies; cache per body.
- BLEND-PREVIEW-TINY-RADIUS: at a radius of a few pixels the outlines hide the blend tint.
- BLEND-PREVIEW-RUNNING: an abandoned preview that is already running holds the worker until it ends.
- BLEND-PREVIEW-MID-TREE: editing a fillet mid-tree previews the part without its later features.
- During a fillet edit, face highlights cover the preview and a failed preview is silent; extrude, flange and hem edits have no preview.
- Fillet preview: the band shows only the clicked edges, not the chain that will round.
- Canceling or deleting a fillet keeps its edge picks for the next Fillet.
- MULTIBODY-FILLET: a fillet, chamfer, shell or draft with picks on two bodies is refused (was also FILLET-SEVERAL-BODIES).
- FILLET-BLEND-ROUNDTRIP: the impeller's R1 blends move 2.0e-5 mm³ through STEP; two `revise-hub-d44-*` goldens keep that check as a strict xfail.
- After the 8-edge rim R1 on the enclosure, Volume reads 45 398.31 while its STEP reads 45 397.08.
- A fillet's `_retry` reseams the whole tangent chain, so a stored part could pick another seam (none seen).
- On sheet metal, one fillet pick spreads across the bend's tangent edges, as in Fusion.
- KERNEL-ERROR-WORDING: revolve, mirror, sweep, loft, draft, pattern and boolean failures still say "failed in the kernel (ValueError)".
- DRAFT-PREVIEW-INCLINED: the Draft ghost is approximate for faces inclined to the pull.
- RIB-DRAFT-PULL: a drafted Rib widens square to its line; Fusion lets you pick the pull direction.
- RIB-FOOT-FILLET: Fusion's Rib and Web (RIB-WEB) take a foot fillet; Loft uses a rule fillet.
- RIB-WEB-SPLINE: a Web refuses a spline line; a Rib takes one.
- RIB-CURVE-PICK: a rib uses every line of its sketch.
- RIB-ACTIVE-BODY: a rib joins the active body only.
- RIB-PATTERN-REGROW: a patterned rib does not re-grow to the walls at each copy.
- RIB-BOSS-HOLE: a web line to the center of a boss fills a strip across its screw hole; place the hole after the web.
- RIB-WIDE-SLOT: a web wider than a top-open slot fills the next compartment.
- RIB-LINE-CONTACT-COUNT: `rib_line_contact` counts edges, so it can refuse a good rib; compare contact length.
- EXTRUDE-LINE-CONTACT: Extrude still builds a joint that touches along a line, which a rib refuses.
- RIB-V-TIP: a one-sided V with its tip on a wall shows a corner past the other leg, and is refused at 90° or wider.
- RIB-LEG-ALONG-WALL: two web lines cornering in a thin divider can build a strip behind it or be refused.
- RIB-SHALLOW-LANDING: a web line crossing another within about 5° and ending just past it loses a sliver of its end.
- RIB-CROWDED-ENDS: three or more web ends within two thicknesses can keep a small hole or be refused.
- RIB-DRAFT-ORDER: with crowded drafted ends, drawing order can change the foot slightly or refuse the web.
- RIB-JOG-NAMES: the end faces of a jog between two webs, and some floor pieces, have no face name.
- RIB-THIN-NECK: two facing webs set off by about 0.97 of their thickness join by a very thin neck.
- RIB-FLOOR-REPICK: a later sketch on a floor piece beside a changed web can need picking again.
- RIB-NARROW-BOSS: a web ending on a boss narrower than itself is refused (`kernel/web_walls.py`).
- SHELL-FALSE-LOST-FACE: a closed rounded shell of a plate with a rib leaning 10 degrees, turned 30 degrees about Z, is refused ("the body lost a face") though OCCT builds the right volume.
- SHELL-PROPER-LEANING-RIB: a leaning rib sunk well into its plate and exactly twice the wall thick never builds in OCCT (0 of 60 orders); it is refused with the half-wall message.
- SHELL-TWO-ANSWERS: the same shape can get two answers, each stable, as drawn and after a move or a STEP round trip (the closed plate with a 6 mm rib at 3 mm).
- SHELL-LOCATED-BODY: a closed shell of a body that carries a location is often refused where the same body with the move baked in builds (2 mm pipe tee, 10 of 10); perhaps the cause of SHELL-FALSE-LOST-FACE.
- SHELL-ROUND-ASYM: STEP moves a drafted, rounded shell's volume 1.1e-6 mm³; golden `revise-width-drafted-fillet-shell-130x80x35` keeps that check as a strict xfail.
- SHELL-OPEN-LOOP: the 120x80 enclosure's volume moves 0.28 mm³ through STEP, starting at the R3 foot fillet.
- SHELL-SHARP-DEFAULT: add the 4-process run to test_shell_determinism; a failing sharp shell should suggest Rounded.
- SHELL-HEAL-VOLUME-GUARD: the volume is measured after `split_pinched_faces`, so the split is never checked.
- SHELL-REVOLVE-SHALLOW: a shelled revolve at a shallow angle. _Decided 2026-10-16:_ a true offset, or a typed refusal where OCCT cannot make one.
- Shell (Arc) refuses some valid thicknesses: all-edge fillet r2 at t 2.0 to 2.0001, and vertical-edge r2 around t 2.
- Shell: the 906-face slotted lid is a typed `ShellTimeout` in 54 s; it needs a faster offset or a larger budget.
- Shell: the 60 s wall-clock limit can refuse a body under its CPU budget on a loaded host.
- Shell: a sealed analytic shell builds twice and needs the blend server.
- Shell: tessellating the 2,936-face lid takes 10-12 s, and admission repeats 2-3 s of checking.
- Shell: `LID_CHECK_SHARE` went from 0.75 to 1.0, and past 2,500 samples the check's spacing is much coarser than t (no counterexample found).

### Part modeling: hole, extrude, cut, pattern, boolean

- SWEEP-LOFT-DEFAULTS: Sweep and Loft open on the part's first two sketches, even ones another feature already used (BENCH-3).
- REVOLVE-AXIS-DEFAULT: the default axis moves from Z to X once heights are dimensioned to the X axis (BENCH-3).
- LOFT-RING-SECTIONS (decided as SolidWorks does): a section with a hole is refused, with a second loft cut as the way; it used to build a solid.
- REVOLVE-AXIS-STALE-LENGTH: the axis list names lines by their drawn length, not the solved one ("Vertical · 26" for a 24 mm line) (BENCH-3).
- HOLE-UPRIGHT-Y: on the front of an upright Hole's Y runs down (`Y→-Z`), so an engineer types the height with a minus (BENCH-3).
- KEY-H-SHELL: `H` opens Shell; in Fusion it is Hole (BENCH-3).
- HOLE-FACE-ORIGIN: Hole measures a face from the part origin, a sketch on it from the face center (BENCH-3).
- HOLE-EXTRA-FORMULA: extra Hole points take clicked positions only, and do not follow a formula-driven first point (HOLE-EXTRA-EXPRESSION).
- HOLE-POINT-NAMES: hole face names still count (`hole:<n>`), so a fillet or mate follows the renumbered neighbor after a point is removed.
- HOLE-POINT-IDS-IMPORT: import does not repair duplicate hole ids in a hand-edited file; a script that sends no ids can read as the row moving.
- HOLE-SCOPE-LIST: the Hole's Feature Scope (HOLE-SCOPE-UI, shipped) lists every body; SolidWorks picks them in the viewport.
- HOLE-SCOPE-REPEAT: a pattern or mirror of a scoped Hole repeats in the owner body only (was also HOLE-SCOPE-PATTERN).
- CUT-SCOPE-REPEAT: the same for a cut that met several bodies.
- HOLE-OWNER-NO-MULTIBODY-FIXTURE (HOLE-ACTIVE-BODY, fixed): only `test_hole_owner_body.py` covers the owner path.
- HOLE-POSITION-EXPR-CLASH: a hole with both a /position/x formula and face_x/y lets face_x/y silently win.
- HOLE-FACE-NORMAL-CHANGE: a hole keeps its old frame when its face's normal changes.
- SKETCH-SLOT: the sketcher has no slot tool (BENCH-3, 2a).
- HOLE-ON-CYLINDER: Hole ignores a click on a round face without a word, so a tapped hole in a boss is a plane, a sketch and a cut (BENCH-3, 2a).
- POINT-ON-AXIS: Coincident with a point and a sketch axis does nothing and says nothing (BENCH-3, 2a).
- FLANGE-MULTI-EDGE: Edge Flange takes one edge and Corner Relief one corner, eight commands for a tray (BENCH-3, 2b).
- FACE-SKETCH-ORIGIN: a face sketch's origin is the center of the face's area, so it moves with holes and reliefs (BENCH-3, 2b).
- FLAT-ERROR-CLIPPED: the reason a flat pattern failed is cut off and overlaps the view label on the sheet (BENCH-3, 2b).
- FLAT-SECOND-BODY: a separate body with a hole, or one on a bend's axis, stops the sheet-metal body's flat pattern; pick the sheet-metal solid once, before the checks in `unfold_sheet_metal`.
- RELIEF-ANGLE: a corner relief beside a flange that is not at 90° has no flat pattern; it is refused by name.
- HOLE-DRILL-POINT: Hole has no drill point angle, no "To" extent and no pipe thread, so ladder part 2c uses revolve cuts.
- Hole: a countersink overhanging a boss rim by 0.05 mm is accepted; the drill can cut material above the plane on a C-shaped body.
- Clicking the hole gauge's "D 10" cell does not focus it, and the next typed value becomes the Diameter.
- REGION-BODY-REFS: only the first body of a multi-region New Body can be named by Objects To Cut, Boolean or rename.
- REGION-BODY-MIRROR: a features-scope mirror of such an extrude or revolve reflects nothing.
- ISLAND-IN-HOLE: a closed loop inside another region's hole is refused.
- TO-NEXT-SCOPED-CUT: a To Next cut with narrowed Objects To Cut still stops at bodies outside the scope.
- EXTENT-TRIM-NAMES: a To Face or To Next extrude with a tilted or curved end names none of its faces.
- EXTENT-NEXT-MULTI-FACE: To Next refuses a profile whose next faces are at different depths.
- EXTENT-PREVIEW: Through All, To Next and To Face have no ghost.
- CUT-LIVE-LIST: a new cut's Objects To Cut (CUT-OBJECTS-TO-CUT) lists its bodies only once built.
- CUT-ACTIVE-AFTER: a cut that misses the active body makes the first body it cut active.
- CUT-LEGACY-UPGRADE: a cut saved before Objects To Cut keeps the active body until its dialog changes it.
- CUT-PLUGIN-CUTS: plugin expansions still cut the active body only.
- OWNER-SCAN-MOVED: a pick resolved by name still scans every body (0.16 s at 200 boxes).
- MULTIBODY-ACTIVE-REFS: sheet-metal edges and body-scope pattern and mirror resolve on the active body, not the pick's owner.
- REF-BACKFILL-MULTIBODY: the name backfill reads only the active body, so picks on others stay unnamed.
- BOOLEAN-EMPTY-CUT: a Boolean subtract that misses its target says nothing.
- BOOLEAN-KEEP-TOOLS: a Boolean always consumes its tool; Fusion's Combine has Keep Tools.
- BOOLEAN-INPUT-PCURVES: pattern, mirror and some cuts add pcurves to the input's edges, so the rebuild ladder forks for it (CM-6b).
- PATTERN-GRID-SOURCES: a pattern's sources are features only, not bodies or faces.
- PATTERN-GRID-GHOSTS: a features-scoped grid ghosts the whole body's silhouette (the CRAFT-11 limit).
- PATTERN-GRID-RING-GHOSTS: a circular pattern has marks but no ghosts (`hub-circular-no-preview.jpg`).
- PATTERN-GHOST-EMPTY: a pattern shows no ghost and says nothing when a scoped feature has no faces left.
- MIRROR-GHOST: Mirror shows no ghost.
- PATTERN-GRID-CYL-SIG: a `cylinder_face` axis is matched by line and radius, so moving the bore loses it.
- PATTERN-AXIS-OWNER: a `cylinder_face` axis resolves on the active body, an edge axis on its owner.
- PATTERN-SEED-NOTICE: stored patterns of patterns now rebuild with the seed added, silently; show a one-time notice.
- PATTERN-SKIP-INDEX: skip is by index, so flip or symmetric moves a skipped copy to the other side.
- PATTERN-NESTED-CAP: nested patterns have no cap on total placed tools.
- PATTERN-COPY-FACE-NAMES: some pattern copies have no face name, so thickening the plate breaks a joint at a copy's far end.
- DRAFTER-FUSED-NAMING: a rim where a sketched bore fuses with a boss loses its name after a thickness edit, so its dimension is flagged lost.
- WRONG-CAUSE-SPLIT: a cut that splits the body is blamed on its profile when a corner also touches its own edge off the body.
- An XZ offset of +20 puts the plane at y = -20, because the XZ normal is -Y; nothing says so.
- The offset datum editor shows a red "Add a feature that creates a body" while offsetting from XY (`duct-datum-face-warning.jpg`).
- DATUM-PICK-STUCK: if the datum editor's identity changes, the edge pick button stays on "Picking...".
- DATUM-PICK-E2E-GAPS: no e2e covers the curved-edge refusal or Escape mid-pick.
- The Extrude editor's legacy twist note prints the raw stored angle.
- The Sweep editor has no viewport preview; a straight twist path far from the profile makes a coil, which could use a hint.
- `sweep_profile`'s docstring says the path's position is unused; OCCT places the body on the path's side.
- PIPE-VIEWPORT-PICK: the Pipe path is picked from a list, not in the viewport.
- PIPE-SECTIONS: circular sections only; Fusion also has square and triangular, and a partial distance.
- PIPE-PATH-PLANE-SPLINE: the client does not offer a Plane Along Path on a spline or curved edge as a sketch plane.
- PIPE-MATRIX: `pipe` is exempt from the composition matrix; a `pipe_cut` row would remove that.
- B2-E2E-INTERFERENCE: a part has no interference check; only assemblies have Clash.
- After a failed body feature, edge rules, whole-body patterns, mirrors, To Next and ribs always wait (RESEARCH §39), as does a sketch whose projection was already lost.
- After a failed body feature in a multi-body part, a cut of "all" makes later features wait until one picks its body.

### Kernel, naming and speed

- FLAT-HOLE-PAIRING: `cutouts.py` pairs hole loops by sorted neighbors, so float noise can refuse a valid tray as a "pocket" (XZ sketch turned 30 degrees); pair by nearest.
- FLAT-REFUSAL-WORDS: a tiny edge round and hems that collide at a corner are refused as "a notch or cut-off corner".
- FLAT-MIXED-SIDES: flanges both up and down on one base, and two partial-width flanges on one base, have no flat pattern.
- STITCH-GLB-GROUPS: `test_stitch.py`'s `_besides_order` could also compare area and volume for each face group; triangle connections are not checked.
- STITCH-TILT-ALARM: a boss or pocket tilted 1e-6 to 1e-5 rad against its face can raise a real alarm; it costs one long build.
- BODY-NAMES-REGION-EXPORT: a renamed second region of an extrude or revolve keeps its name in the Bodies list, but a STEP export writes the default one.
- DUPLICATE-STALE-NAMES: a part duplicated before DUPLICATE-NESTED-UUIDS still holds its source's ids in some picks; duplicate it again or re-pick them.
- BODY-NAMES-REGION-EXPORT: STEP writes the default name for a renamed second region of an extrude or revolve (`GET /parts/{id}/body-names` drops its id).
- COPY-DORMANT-MEMBERS: a material or color on a member the plugin does not make right now returns with it on the original, not on a copy.
- DUPLICATE-NAMES-NULLED: `duplicate.py` clears names in assembly and drawing copies, which did not need it.
- DESIGN-INTENT-REFS: sweeps, twists, a body-scope cut pattern, `mirror_cut`, the corner-relief notch and curved shell walls have no face names.
- DESIGN-INTENT-BACKFILL: mates and drawing anchors are not backfilled; names lost by undo, or past the rollback bar, wait for the sweep or `--part`.
- BACKFILL-PROJECTED-SKETCH: a sketch that projects an old pick repeats it in its result, so the first rebuild after naming restarts from the checkpoint before it.
- BACKFILL-GIVEUP-ACTIVE: an active editor can stale three backfill runs and give the part up.
- BACKFILL-JOURNAL-TRIGGER: the `gave_up` row stores its reason in `trigger`; give it a column.
- BACKFILL-FAILURE-VERSION: a late failure report counts against the current version.
- BACKFILL-MULTI-REPLICA: the `in_flight` check is per gateway process.
- CARRY-REF-ANCHOR: `carry_ref_names` matches on signature only, so a moved ref can inherit a name (untested).
- CARRY-REF-DUP-SIG: nothing asserts that bare signatures are unique; the first name wins.
- CARRY-REF-BROAD-EXCEPT: `update_feature` wraps the registry load in `except Exception` (FEATURES-IMPORTS-BACKFILL is closed: no cycle).
- CARRY-REF-NO-EXPIRY: a name a user strips by hand comes back on every save.
- EDGE-REF-CONCENTRIC: over-refuses hole rims on resize and circles on unnamed operations.
- Naming: a merged coplanar face's name can flip with dimensions (it answers to both since FACE-REF-JUMP), and `_containing` checks only 3 points.
- FACE-REF-DRAFT-JOINED: after a draft tilts a joined face, nothing says which part of it was whose: the second name is dropped, but if the first part is then cut away, a pick on it still takes what is left.
- FACE-REF-SEAM-BAND: two full-turn cylinders or spheres with turned seams that share only a thin band can read as sharing nothing, so a name is dropped that could have stayed.
- FACE-REF-PIECES-PLANE: a sketch on a face that is now in several pieces is ambiguous, though all of them lie on one plane.
- FACE-REF-PIECE-GONE: a pick on one piece of a split face takes the last piece left of that face, on the same plane, when its own piece is gone.
- FACE-REF-REMADE-WALL: a wall that an earlier feature now makes answers to that feature only; a pick on the later one's wall there is lost.
- FACE-REF-EQUAL-PADS: two equal pads trade places and one of them is cut: a pick on it takes the face now in exactly the same place, of the same size.
- FACE-REF-OLD-JOINED-NAME: a pick main stored on a wall two pads share carries one pad's name; if the pads then trade places and change height, it follows that pad (5 of 20,619 such picks; main refuses them).
- FACE-REF-COPY-NAMES: faces made by a whole-body mirror or pattern of a cut stay unnamed (naming them renamed the faces a copy merged with), so a pick among them is refused more often than it need be.
- EDGE-REF-RESIZE: about 1 in 6 edges still on the part are not found after a random edit in the grid test (never a wrong edge).
- Naming: a fillet's source edge cut by a seam gets no name, nor do faces rounded from a chain's unclicked edges.
- PERF-STEP1: more picks now resolve by name; untested on old saved parts.
- LIP-SEAM-UNIFY: a lip flush with a wall keeps a seam face per wall (34 faces where 19 would do).
- KERNEL-FAR-CUT-ISLANDS: a stored cut with nested loops over 300 in from the origin now keeps its island; say so in the release notes.
- KERNEL-HOLE-POKE-TOLERANCE: an inner loop poking out by under 1e-4 mm now counts as contained.
- COPY-POCKET-CLOSED: a pattern or mirror can leave a cut, blind or through-all, closed inside thicker material, and says nothing.
- DIM-ARC-END: a point-to-point dimension on an arc's end, made through the API, can measure from the arc's other end (`_endpoint`, `drawings/measure.py`); take the end nearest the stored point.
- COPY-SKIN: a copy more than 0.01 mm under its face, from a roughly typed API direction, is closed by a thin skin.
- COPY-SKIN-EXTRUDE: an extruded cut's copy a hair under its face leaves a skin over it; holes no longer do (`kernel/tool_ends.py`).
- GRID-PITCH: the ground grid is a fixed 25 mm, so a large fitted part shows few lines; step the pitch with zoom (1-2-5, or inch fractions by the unit setting).
- FIT-ROD-END: a part over about 1,600 times longer than thick (20 m x 12 mm) should lose its end face seen end-on in perspective: the near plane has a 20 mm floor (`projection.ts`; calculated, not run).
- LINK-MOVED-ROUND-TRIP: a link that moves and moves back between two reads of the tree, with the build made in between, could still keep the wrong shape. Sure only if each build reports the link values it used (wire change).
- OVERLAY-LINK-RACE: pick data is matched to a mesh by tree version only, so just after a link moves it can briefly belong to the next shape (`bodyOverlay.ts`).
- VIEW-DROP-SWITCH: a view dropped while the sheet is saving goes back, with no message, if the user switches sheets before it is saved.
- MESH-CARRY (tried 2027-01-01, closed): copying the mesh of unchanged faces across an edit matched a fresh mesh in all 37 edits tried, but saved only 1 to 6% of Enter-to-mesh on the three timed edits. On the tray one large face costs nearly as much to mesh as the whole part.
- ASM-SOLVE-STUCK: after deleting copies and pressing Ctrl+Z at once, an assembly can stay "solving" with no request out, until the next edit (1 run in 12 on 71939265, more on a busy machine; `assembly-tree.spec.ts`, "Ctrl+Z is not lost"). Cause not found.
- STEP-SHAPE-HIDDEN: a hidden body shows again in the shape drawn before a timeline step; the earlier mesh is the whole part, not one per body.
- FIRST-KEY-LOST: O pressed right after a part loads did not open Hole once in 13 runs (`feature-dialog-keys.spec.ts`). Not explained.
- RELIEF-REACH: a corner relief cuts from the base to the body's box, so it could reach sheet folded back under the base (read, not reproduced).
- PERF-LOCAL-REMAINING: at 200 features a local hole costs about 114 ms, fillets 226 ms, publish 1.8 s (RESEARCH §15b).
- PERF-GC-PASS: `gc.freeze()` at worker start was tried and dropped. It saves 0.14 s of a 200-feature edit on average, and after 200 rebuilds the worker held 836 MB against 735 (one run each). Python freezes 375 objects itself, so test for it with a flag.
- PERF-LOCAL-SCOPE: `boolean`, mirror and pattern still use the whole-body boolean.
- PERF-LOCAL-HOLE-POCKET: a hole's pocket and body can come from different booleans when the guard retries.
- PERF-LOCAL-TRIPWIRE: add a CI check comparing local and whole-body volumes, for OCCT upgrades; fix `pattern.py`'s docstring on emptied copies.
- GEAR-LOFT-CUT-COST: the ruled helical gear takes 3.6-19 s (RESEARCH §15b).
- BIG-PART-MESH: a real imported part's mesh payload is 142 MB; quantize or compress.
- REBUILD-TIME-LIMIT-REPEAT: a feature that fails on a time limit is not cached, so its part is rebuilt slowly at every open.
- STEP-SHAPE-TIME-LIMIT: a feature that hits its time limit makes every later hover on the timeline run it again.
- STEP-SHAPE-S3-CHECK: with the S3 store, each cached hover answer downloads its meshes only to check that they exist.
- ADMISSION-ONE-USER-FILLS: one user's heavy jobs can take all 8 places in a worker's queue; cap them per user.
- ADMISSION-CACHED-COLD: cached and cold rebuilds share an average, so a cold burst looks cheap and times out.
- STALE-OVERLAY: superseded overlay, measure and drawing requests are not aborted.
- BLEND-SERVER-COLD: with `BLEND_SERVER_PREWARM=false` the first fillet, chamfer or draft waits 5-9 s.
- Blend isolation: the three sheet-metal unfold goldens were not compared before and after.
- Removal probe: the 120-tool sweep uses only convex tools; add a ring tool and a body with a void.
- Boolean guard (BOOLEAN-COINCIDENT-TUBE): the edge flange and bend relief are not guarded.
- Boolean guard: a spline-tool pattern integrates every copy each rebuild.
- Boolean guard: tubes ending 0.5-12.6 mm past a bend centerline are refused `invalid_body`.
- A tube ending 0.1 mm past the skin is refused "the bodies do not touch", which misleads.
- SHEET-METAL-DOUBLE-MERGE: the edge flange and corner relief face-merge twice, unguarded, to keep their goldens byte-identical (RESEARCH §15a).
- Edge flange CENTERED is saved as an offset, so it goes off center when the base grows (`bracket-centred-flange-saved-as-offset.jpg`).
- Moto frame: an extrude bridging two mirrored lumps fails `boolean_failed` (a strict xfail test covers it).
- Moto frame: STEP moves it 1.3e-5 mm³ and 0.18 mm², so its golden carries `roundtrip_tolerance` 0.5; a relative bound would avoid that.
- Moto frame: the sweep self-check (SWEEP-CLOSED-PATH) costs 0.8 s of its 5.7 s rebuild.
- Tube frames, beyond DATUM-PLANE-ANGLE and SWEEP-CLOSED-PATH: no member placement along edges and no miter, cope or end trim at joints.
- Third-party OCCT readers (FreeCAD) may open our re-oriented twisted solids inside-out.
- STEP-ZERO-SOLIDS: a STEP import with no solids has no recovery path.
- Upstream the planegcs order fix (`vendor/planegcs-loft.patch`); a released wheel would drop the source build.
- SPLIT-SKETCHSCENE: split `SketchScene.tsx` when it next blocks work.
- SPLIT-WIRE-FEATURES: split `loft_wire/features.py`, one module per family.
- The split modules turn off pyright `reportPrivateUsage` file-wide, and some docstrings still name `features.evaluate._*`.

### Assemblies

- ONE-FILE: an own part whose component was deleted is kept until its design is, even once no undo step needs it. Nobody sees it; clear these with design versions (slice 5), which also need such rows.
- ONE-FILE: renaming an own part that two or more components show leaves their names as they are.
- ONE-FILE: two own parts of one design may share a name, so the bill of materials can show two equal lines.
- ONE-FILE: with a component that has no solid yet in the design, the right panel's Combined properties still says "Without the part that did not build".
- ONE-FILE: the header of an own part says "Parts" and leads to the Parts list, which does not have it; it should name the design.
- ASM-CONE-FACE-ORIGIN: a conical face offers no axis; its rims do.
- ASM-PATTERN-CYL-AXIS: a component pattern's axis still needs an edge.
- ASM-PATTERN-COPY-PICK: a joint picked on a feature pattern's copy breaks when the spacing changes.
- ASM-SUB-FLEXIBLE: sub-assemblies are rigid only.
- ASM-SUB-BALLOONS: a two-part sub-assembly shows its balloon twice.
- ASM-SUB-DRIVE: driving a joint whose moving side is a sub-assembly is untested.
- ASM-SUB-LIMIT-RACE: two concurrent inserts can push a tree past 500 parts; it refuses to evaluate until one is removed.
- ASM-SUB-PAT-WARNING: a pattern warning inside a sub-assembly does not show in the parent.
- ASM-PAT-PARAMS: assemblies have no parameters, so pattern formulas are arithmetic only.
- ASM-PAT-HOLE-SET: "On holes" takes every same-radius circle on the face, not one hole feature's.
- ASM-PAT-HOLE-PERF: the groove check is quadratic (28 s at 400 counterbores), and a flush pin over a hole drops that hole (untested).
- ASM-PAT-SEVERAL-WARNING: "Each hole gets two bolts" can overstate or be missing.
- ASM-PAT-MOVE-PREVIEW: a Move preview of a pattern's seed leaves its copies in place.
- ASM-PAT-RECT: a linear pattern has one direction; no sketch-driven pattern.
- ASM-PAT-STALE-BOUND: a hole pattern's stored count goes stale when the part gains holes, so `assembly_too_large` comes late.
- ASM-CLASH-PATTERN-PREVIEW: Clash during a pending Pattern or Mirror measures the saved assembly.
- ASM-MANY-COPIES: 490 copies are drawn one by one (about 1,500 draws); instance them.
- ASM-MOVE-PREVIEW: each triad step re-renders the page (about 1.2 s on software GL).
- ASM-SECTION: an assembly has no section view.
- ASM-MIRROR-EXPORT-STATE: a mirror that places nothing is flagged on its row only; the export strip reads Ready.
- ASM-MIRROR-DERIVED-DOC: an opposite hand lives in the assembly, not as its own part document.
- ASM-MIRROR-SUB-HAND: a sub-assembly mirrors as a copy only.
- ASM-MIRROR-COPY-ORIENT: the user cannot cycle a mirrored copy's orientation; an asymmetric part's copy is flagged.
- ASM-MIRROR-DATUM: assemblies have no datum planes to mirror about.
- ASM-MIRROR: the symmetry check has no time cap; an empty boolean reads as symmetric; a left/right pair inside a sub-assembly is copied, not reflected.
- ASM-IC-NESTED-MENU: Edit in Place has no menu for a part inside a sub-assembly.
- ASM-IC-SUB-CONTEXT: a link resolves only in its own context assembly (_decided 2026-10-16_); close unless the stage hides where to open it.
- ASM-IC-COPIES: a link to a pattern copy is refused.
- ASM-IC-BREAK-ALL: Break link works on one selection at a time.
- ASM-IC-WRITE-RETRY: a failed in-context write-back is only logged; the next evaluation rewrites it.
- ASM-IC-WRITE-STALE: an older evaluation that finishes last can store an old curve; compare `tree_version`. Also test that the browser's request passes the gateway's match.
- ASM-IC-UNDO: undo can restore an older resolved value until the next evaluation.
- IN-CONTEXT-PROJECT-CURVE: Edit in Place projects only straight and circular edges.
- ASM-FAILED-PART: a timed-out pick overlay is cached forever; a part with a missing tree gets no failure entry. BIKE2-DRAWING-BOM-LEVEL and BIKE2-NO-MIRROR-COMPONENT have shipped.
- ASM-FAILED-PART-API: a part can be named after a copy "X (2)"; a failed part without `part_document_id` has no Open button.
- ASM-FAILED-PART-PLACEHOLDER: a failed part is omitted from the viewport; its row names it.
- ASM-FAILED-PART-IN-PLACE: Edit in Place drops a failed part's edges without saying so.
- `assemblies.py` fetches a referenced part without an owner check, reachable only through a dangling reference; add the check.
- JOINT-ROW-STALE-ORIGIN: a joint row's origin readout comes from the stored pick (`useJointDrive`); the solve is right.
- JOINT-THREAD-FLIP-HINT: the preview says "B passes through A" for a thread in its tap drill (ASM-FASTENER-CLASH).
- JOINT-LEGACY-SIGNATURES: joints saved before overlay names still break when the hole moves.
- JOINT-RESOLVE-PROVENANCE: mates do not say when a reference was found by a fallback.
- JOINT-SPLIT-CROSS: a hole moved to the other piece of a split face comes back unresolved.
- JOINT-PLANAR-PARENT: a planar slide may not stick when B is the solve parent (unverified).
- JOINT-CARD-OVERLAP: the joint card overlaps the inspector's DOF text.
- JOINT-ESC-INFLIGHT: Esc while OK is saving closes the dialog but still creates the joint.
- JOINT-DRAG-BUSY: a drag released during the previous save is dropped.
- JOINT-DRAG-REFRESH-ERR: a failed refresh after a good drag reports "could not be driven".
- JOINT-HANDLE-RMB: a right or middle press on a jointed part does nothing.
- JOINT-REDUNDANT-DRIVEN: two identical driven joints read under-constrained, not redundant.
- JOINT-XREF-FLIP: a slanted face edited across equal alignment turns the joint's X by 90°.
- JOINT-CIRCLE-NOFACE: a circle center with no square planar face keeps OCCT's direction, not always outward.
- JOINT-VALUE-MERGE: PATCH `value` replaces both axes, so `{rot_deg}` clears `lin_mm`; send both.
- JOINT-PATCH-NOOP: a PATCH that changes nothing still adds an undo step.
- JOINT-LABEL-ORDER: "Revolute 2" renumbers when an earlier joint is deleted.
- JOINT-EDIT-MOTION: a stored joint's motion cannot be changed; Fusion's can.
- JOINT-DRAG-A-SIDE: dragging drives a joint from B only.
- JOINT-POSITIONED-COUNT: "Positioned by Revolute 1" is a count, not the solver's answer.
- JOINT-PREVIEW-COST: every settled dialog edit runs an evaluation and an interference check.
- JOINT-ORIGIN-FACE-CENTRE: the drag handle uses the stored face center, so it sits off a resized face.
- JOINT-ONE-SIDED-LIMIT: with only a max of 90°, a hinge driven to 170° stops at 90° (RESEARCH §22); check against Fusion.
- JOINT-BALL-DRAG: a ball joint cannot be dragged; Move's triad turns it.
- QA-JOINT-PICK-LABELS: fillet-arc centers read "Hole center", and overlapping markers take the topmost.
- QA-JOINT-RESET-ON-ADD: adding a second joint reset the first from 11° to its 0° limit.
- QA-JOINT-ANGLE-LIVE: the tree's joint angle updates only on release.
- QA-JOINT-PICK-FREEZE: one 30 s freeze on an origin-B pick (not reproduced).
- FASTENER-LENGTH-FOLLOW: a screw's length does not follow its plates. One that misses its nut is flagged, but not a tapped screw, a stack inside a sub-assembly or a hand-placed nut. A widened recess leaves a head at its old height.
- FASTENER-EDIT-UNEVEN: editing a patterned stack does not check the copies' holes.
- FASTENER-EDIT-MATES: changing a fastener's type can break a mate on its head, named only after OK.
- FASTENER-EDIT-LINKS: a sketch made from a fastener's edges is not re-linked when its size changes.
- FASTENER-CSK-WIDE: a 90° head in a wider countersink overlaps the plate; the dialog and Clash say so.
- FASTENER-RANGE: metric coarse M3 to M12 only; no fine or inch threads, set screws or ISO 4014 bolts.
- FASTENER-MODELLED-CLASH: a hand-modeled threaded rod under a library nut lists as a clash.
- FASTENER-CALLOUT-SIZE: a plain hole of a tapped hole's diameter counts as tapped.

### Drawings

- CALLOUT-CHANGED-AT-BIRTH: a new counterbore callout is marked "Changed ... Confirm" at once.
- DIM-GHOST-OFFSET: while a drawing dimension is being placed, the ghost shows its offset, not its size.
- TOLERANCE-EMPTY: general tolerance "By decimal places" prints nothing until values are entered, and does not say so.
- DRAWING-FRACTIONS: a drawing dimension has decimals only; fractional and feet-and-inches dimensions, with a fractional tolerance, are a later slice.
- DIM-AUTO-PLACE: no control returns a moved dimension to automatic placement.
- DIM-DIRECTION-IMPOSSIBLE: Direction offers choices that cannot work; hide them.
- DIM-TOL-DIGITS: a tolerance at automatic precision prints extra digits (116.61904 ±0.1).
- DRAFTER-PRECISION-UI: the web has no field for `precision`.
- DIMENSION-MOVE-REPLACES: moving a dimension appends a new one and deletes the old; PATCH would keep its id.
- DRAFTER-ALIGNED-SECTION: slanted and stepped section lines are refused.
- DRAFTER-ORDINATE: no ordinate or baseline dimensions.
- DRAFTER-LEADER-CAPTION: a leader can cross a neighboring view's caption.
- DRAFTER-STACK-ORDER: stacked dimensions go in authoring order, not shortest inside.
- DRAWING-PDF-SCRIPTS: a PDF title in Chinese or Arabic prints boxes.
- DRAWING-RECOMPOSE-BLANK: every edit blanks the sheet until the new one is drawn; keep the old one, grayed.
- DRAWING-SECTION-FULL-SHEET: on a full sheet an automatic section lands on another view; the check reports it.
- DRAWING-INCH-TABLES: the thread schedule and bend table stay in mm on an inch sheet.
- FIT-CLASS-GAPS: JS7 and coarser, and K6 and N7 up to 3 mm, print "(NO TABLE VALUE)".
- DRAWING-CBORE-CALLOUT: a counterbore made by cuts reads as two holes, and mixed with plain ones of the same Ø it refuses the callout.
- DRAWING-CLEVIS-COUNT: a bore through two ears reads as one hole, as would two drilled separately.
- DRAWING-CALLOUT-MISALIGNED: walls drilled 0.005 mm out of line read "2X"; over 0.01 mm is refused.
- DRAWING-CALLOUT-HALF-ARC: a plain-cut hole left as half a turn or less is not counted.
- DRAWING-ASM-DIM-UI: the web cannot pick edges on assembly views.
- DRAWING-SECTION-DIA-PLACE: a diameter picked on a sectioned bore is placed at once, without a ghost.
- CENTRE-DIM-SECTION-VIEW: section and flat-pattern views refuse center dimensions, though they draw pickable marks (was also DRAWING-SECTION-CENTRES, CENTRE-MARK-PICK-REFUSED).
- CENTRE-MARK-SVG-ATTRS: center marks carry invalid cx/cy attributes; use data- attributes.
- QA-DRAWING-CENTRE-LINES (after QA-DRAWING-CENTRE-MARKS): a hole seen side-on gets no center line, and marks have no per-view switch.
- DRAWING-SHORTENED-EDGE: an edge cut by the section or partly hidden cannot be dimensioned.
- DRAWING-DXF-VALUE-LINE: in a DXF a callout's value can sit on its leader.
- SECTION-LINE-BOUNDS: a section line's end points have no size limit on the wire.
- DRAWING-NOTICE-RACE: a part edit between two solves can leave the Partial notice and sheet out of step.
- DRAWING-TIER1-SWAP: if another hole lands exactly where a dimensioned one was, the dimension moves to it.
- QA-DRAWING-SCALE: auto-layout drew at 1:2 though the setup showed 1:1.
- QA-DRAWING-OVERALL-DIM: a dimension on a filleted edge is not overall; "Distance to edge" asks for the type twice.
- DRAWING-AUTOSCALE: a script that adds a standard view to a laid-out sheet moves the arrangement back (decisions: VISION, 2026-10-16).
- LAYOUT-RESUME: a half-finished layout cannot be resumed once the drawing is re-read; undo it and lay out again.
- LAYOUTISSUE-AT: `ComposedLayoutIssue.at` has no reader since BIKE2-DRAWING-SCALE; drop it.
- TWISTED-BODY-DRAWINGS: exact hidden-line removal is slow. _Decided 2026-10-16:_ exact within the budget, then polygonal flagged "approximate".
- DRAWING-BALLOONS: no balloons yet; they must show the parts list's `item` (DRAWING-PARTS-LIST-LEVEL).
- DRAWING-PARTS-LIST-ORDER: the drawing numbers in instance order, the assembly page by name, so 4.1 and 4.2 can differ.
- DRAWING-PARTS-LIST-COST: no Cost column, and neither it nor the cut list is on the exported sheet (CUT-LIST-PDF).
- DRAWING-EXPORT-NOTES: a second export during one is dropped; Ctrl+Z during a save is ignored.
- REVISION-ID: revision rows have no stable id, so two that read the same are refused.
- DRAW-VIEW-HOME: a view stopped by a smaller sheet's border does not return on the larger one.
- DRAW-VIEW-FAILED-DROP: a view whose drop failed for want of a connection seems to stay where it was dropped until the sheet is next drawn (`DrawingSheet.tsx`, seen in the code only).
- DRAW-FIT-UNASKED: Fit offers are asked on every version of a sheet with an issue; ask when Fit opens.
- DRAW-GRAB-UNDER-FRAME: a value between a part and its caption cannot be picked up; the panel's Move works.
- DRAW-GHOST-INSIDE: a new edge-to-edge dimension's ghost opens inside the part though it prints outside.
- FLAT-DXF-BUSY-HIDDEN: Flat DXF closes its menu, so "Writing flat DXF…" is not seen.

### Plugins and updates

- PLUGIN-CAP: a custom feature's real limit is the part's 1,500-feature bound (RESEARCH §23), so `MAX_PLUGIN_EXPANSION` (5,000) does nothing; a tree over it exports a `.loft` that import refuses (PLUGIN-REGISTRY).
- PLUGIN-UNDO-CAP: undo does not re-check the bound.
- TREE-BOUND-1500: two-story B7 is 1,078 features and 57 s cold; the 1,500 bound is about 80 s, near the gateway's 90 s.
- PLUGIN-UPDATE-OFFLOOP-MEMO (PLUGIN-UPDATE-OFFLOOP): a tree read validates each custom row several times; a per-request cache would halve a cold Update all.
- PLUGIN-UPDATE-OFFLOOP-POOL: about 34 queued expansions can use up the database pool and turn plain reads into 500s; return 503.
- PLUGIN-UPDATE-OFFLOOP-HOSTS: Update all re-frames a host once per opening.
- PLUGIN-UPDATE-OFFLOOP-JOB: an Update all over 8.5 s is refused (`documents_over_budget`); make it a job if a real house hits it.
- UPDATE-PREVIEW: an update's dry run skips the feature's pickers, and a refused cabinets update shows only as a skip (was UPDATE-DRYRUN-PICKERS, UPDATE-CABINETS-REFUSAL, CASEWORK-UPDATE).
- PLUGIN-TOOL-ICONS: the manifest has no icon, so every plugin tool and tree chip wears one glyph (was also PLUGIN-UI-ICON, BUILD-MIXED-ICONS).
- PLUGIN-UI-BAND-1280: the Build group fills the band at 1280; the next tool needs the "more" flyout.
- PLUGIN-UI-MEMBERS: picking a member row does not light that member alone; the missing-plugin e2e stubs the catalog.
- BUILD-ROW: which plugins sit on the Build row is a web-side list; the manifest has no priority.
- BUILD-MENU-CAPTION: a disabled plugin in BUILD ▾ no longer says why.
- PLUGIN-PITCH-INPUT: inputs have no ratio kind, so roof pitch is a list of whole x/12 and takes no formula.
- MEMBER-NAME-WIRE-TEXT: `MemberNameField`'s description leaves out loft.roof 1.3.0.
- WALL-UPDATE-REBIND: re-pinning a 1.0.0 wall or deck renames its members, so it is refused while one is referenced; the refs could be rebound (WALL-MEMBER-RENUMBER).
- WALL-GUARD-STRICT: a 1.0.0 joist that only lengthens is refused too.

### Buildings

- BUILD QA (QA-B7), closed and kept for their IDs: B7-HOUSE-STRETCH and ROOF-GABLE-WALLS (BUILDING-OUTLINE), B7-OFFSET-FROM-START (OPENING-FROM-END), B7-OPENING-UNITS-PRICE and B7-OPENING-SIZES (OPENING-UNITS), ROOF-HIP-TAIL (roof 1.2.0), ROOF-HIP-SHEATHING-NOTCH (roof 1.5.0; golden `b3-outline-hip-sheathed`).
- B7-TAILS-THROUGH-OSB: tails of stored 1.0-1.3 roofs pass through the wall's OSB; since 1.5.0 they are warned and offered an update (ROOF-THROUGH-SHEATHING-UPDATE).
- ROOF-TYPED-THROUGH-OSB: a typed roof picks no walls, so it keeps the warning (ROOF-BEARING-WALLS).
- B7-TREE-STATUS-DASH: seen once: two solved rows showed "—" instead of OK.
- WALL-DRAW: walls are typed, not drawn with clicks in plan.
- WALL-EPS-OVERLAP: a layout stud may overlap the end stud by 1e-9 in; harmless.
- WALL-SHEATHING-JOINTS: mitered, offset or T corners, and walls on different bases, keep butt sheathing ends.
- SHEATHING-OVER-RIM: wall sheathing stops at the wall's base instead of lapping the rim.
- SHEATHING-TREE-SIZE: an 80 x 80 ft floor at 8 in spacing with its subfloor is 676 features (PLUGIN-CAP).
- SUBFLOOR-OPTIONS: 23/32 plywood only, no tongue-and-groove OSB.
- FLOOR-IDS: `loft.floor` names joists by slot index; it can take string names later (FLOOR-FRAME).
- FLOOR-SLIVER-BAY: a layout joist 0.01 in from the end joist is kept.
- FLOOR-WIDTH-FRAME-HANDEDNESS: the "width" frame is left-handed; nothing pins that.
- FLOOR-DIRECTION-NOISE: a direction within 1e-12 of 90° leaves 1e-16 corner noise.
- FLOOR-OUTLINE-SHAPES: floor 1.2.0 fills a rectangular outline only.
- OUTLINE-ANGLES: outline lines must run along the sketch axes, so no 45° bay or turned house.
- OUTLINE-HOST-STANDALONE: an outline wall gives no corner return for an earlier single wall.
- INTERIOR-WALLS-READ-PLAN: an outline with a stray line now reads where older versions refused it.
- OPENING-DRAG: a door or window moves by its Offset only, not by dragging.
- OPENING-MEASURE-SWITCH: changing Measured from moves the opening; Revit converts the distance.
- OPENING-REFUSAL-FRAME: the end-stud refusal always counts from the wall's start.
- OPENING-NEARER-LOFT-IMPORT: a hand-made `.loft` with "nearer" keeps it, so the opening floats until edited.
- OPENING-DELETE-REFUSED: deleting a door is refused when its wall cannot re-expand for another reason.
- OPENING-PARAM-OVERLAP: a parameter that makes openings overlap keeps stale framing until evaluation.
- OPENING-PARTIAL-CRIPPLE: a stud partly inside the opening gets no top cripple.
- OPENING-CRIPPLE-JACK: a sill end beside a jack has no cripple.
- OPENING-END-STUD: an opening whose king meets the end stud is refused.
- OPENING-HOST-FOLD: `foldCustomResults` takes the first object input as the host.
- OPENING-HOST-MISSING-PLUGIN: a door whose plugin a server lacks is left out of its wall's framing there.
- OPENING-TREE-CHEVRON: a door row shows an unfold arrow with nothing under it.
- OPENING-FOAM-PRICE: header foam is listed but has no price product.
- OPENING-UPDATE-RETRY: on a stale version the web silently retries an update once.
- OPENING-UPDATE-GW-TEST: only the empty-list case covers the gateway's `feature_ids` check.
- OPENING-SHEET-MEMBERS: any window or door sheet member goes to Walls.
- ROOFING-RAKE-LIP (fix in ROOF-RAKE-OVERHANG): the 3/4 in rake board leaves 1/4 in of a 5/4 corner board standing.
- ROOFING-BUNDLES: starter and ridge cap are bought by the foot; yards sell bundles.
- ROOF-PICKER-SUPPRESS: suppressing a picked wall skips the roof's member check (ROOF-MEMBER-RENUMBER).
- ROOF-SUPPRESSED-WALL: a suppressed wall still bears its roof.
- ROOF-WALL-EDIT-STALE: a wall edit that breaks the roof's outline shows only at rebuild.
- ROOF-REFUSAL-NAMES: refusals say "Wall 1" by pick order, not the wall's name.
- ROOF-PICKER-A11Y: the wall picker's error is not tied to it for screen readers, and shows under Gable.
- ROOF-OVERHANG-MIN-1.0: a roof on 1.0.0 accepts a 0-1/16 in overhang and fails at rebuild.
- ROOF-TAIL-JACKS: a hip jack point whose cheek would cut its seat is left empty; framers add a tail jack.
- ROOF-PYRAMID: a square hip roof is refused.
- ROOF-HIP-SEAT-SPAN: the hip's seat is level across the walls, not only over the plates.
- ROOF-HIP-SIZE: the largest hip roof builds in 32 s; 1.2.0 refuses over 160 members (ROOF-HIP).
- ROOF-HIP-BACKING: hips are not backed and valleys not raised.
- ROOF-SKELETON-GENERAL: right angles and one pitch only.
- ROOF-VALLEY-SHAPES: a rectangle or an L only; T, U and split walls are refused (ROOF-VALLEY).
- ROOF-VALLEY-NEAR-EQUAL: an L whose arms differ by under 12 in is refused.
- ROOF-VALLEY-LAYOUT: 1.2.0 spaces commons from centers, 1.1.0 from faces.
- ROOF-VALLEY-SKIPPED: a layout line whose valley cheek cuts its seat is not framed.
- ROOF-VALLEY-SHEATHING-NOTCH: 1.5.0 refuses sheathed roofs where a member's trim acts inside the OSB.
- ROOF-LOW-PLATE-CUTTERS: 1.1.0 can clip a tail on a very low plate; 1.2.0 does not.
- ROOF-TWIN-DRIFT: the hip twin test does not prove the 1e-3 bound covers OCCT's drift.
- B3-SPEC-HIP-LENGTH: `buildings.md`'s B3 lists 109.438; a new B3 gives 108.836.
- GABLE-THROUGH-CORNER: a through end wall's gable OSB leaves a 7/16 in column open at the corner (GABLE-END-STUDS).
- GABLE-RIDGE-PARTIAL: a gable stud partly under the ridge is cut square, leaving a gap.
- CEILING-JOISTS-SILENT-NONE: a hip or typed roof set to frame joists frames none and says nothing (with CEILING-JOISTS-HIP; was also CEILING-HIP).
- CEILING-REORDER-NONSTRICT: moving a ceiling above an interior wall shows its refusal only at rebuild (CEILING-ORDER).
- CEILING-STAGGER: B7's ceiling end joints all land on one joist; GA-216 staggers them.
- CEILING-SYSTEM: ceiling board lists under Walls.
- GYPSUM-WALL-FIRST: the ceiling stops at the wall board; crews hang the ceiling first (GYPSUM-SHEETS).
- SIDING-CORNERS: typed walls get no corner boards, and inside corners no trim (was SIDING-TYPED-CORNERS, SIDING-INSIDE-CORNER-TRIM; SIDING-TRIM).
- SIDING-FC-MASS: fiber-cement is about 15% light, because laps are not modeled.
- YARD-ORDER-CSV: the yard order prints on the sheet only (HOUSE-DRAWINGS).
- STAIRS-DECK-2: a deck stair has no landing pad and frames no guard; its posts are unanchored (was STAIRS-LANDING, STAIRS-GUARD).
- STAIRS-RISER-VOID: closed risers leave a 0.75 x 1 in void behind each tread.
- STAIRS-INTERIOR-RAIL: a stair beside a wall has rail posts, not brackets (SECOND-FLOOR).
- DECK-RESIZE-STAIR-REFUSAL: narrowing a deck under its stair is refused, naming the stair.
- DECK-DIAGONAL: decking runs across the joists only.
- DECK-SIZE-CAP: the largest deck at the closest spacing expands to 1,111 features.
- DECK-FOOTINGS-SYSTEM: every pour lists under Foundation.
- DECK-FOOTINGS-STANDOFF: the post base's 1 in standoff is not modeled.
- DECK-FOOTINGS-OVERHANG: a corner pier overhangs the deck's edge by 5.25 in.
- DECK-FOOTINGS-LAZY-IMPORT: `group_pieces` imports inside the function to break a cycle.
- FOUNDATION-INSTANCE-POURS: each copy of a part rounds its concrete up alone.
- FOUNDATION-SAME-NAME-POURS: same-name pours share a line but round apart (untested).
- HARDWARE-MATERIALS: hinges, slides, post bases, vents and access doors are priced as `steel_1018`; add galvanized steel and plastic (was CASEWORK-HARDWARE-MATERIAL, DECK-FOOTINGS-GALV, FOUNDATION-VENT-MATERIAL).
- CASEWORK-FRONT-GRAIN: a drawer front's grain is always vertical.
- CASEWORK-FACE-INPUT: the Face input shows for a wall, where it is ignored.
- CASEWORK-PARTITION-NAME: a refusal says "partition e6"; the form says "Partition 2".
- CASEWORK-MEASURE-LABELS: on a partition the form still reads "Wall start".
- CASEWORK-B10-PARTITION-ENDS: tests do not prove a run reaches a partition's corner.
- CASEWORK-B10-INSIDE-CORNER: `_finished_span`'s inside corners are untested.
- TIMBER-CLEARANCE: joints fit line to line, with no clearances or drawbore (TIMBER-FRAME).
- TIMBER-OPPOSED: two girt tenons in one post are shortened; staggered or housed girts are not offered.
- TIMBER-PEG-PROUD: pegs are cut flush.
- TIMBER-BENTS: at most 8 bents.
- TIMBER-BODY-SPLIT: a frame is one mesh, so a post cannot be hidden to show its mortise.
- TIMBER-SPECIES: densities are kiln-dried; green timbers weigh more.
- TIMBER-SWEEP-MIN: add the minimum-size frames to the overlap test.
- TIMBER-GIRT-MIN: the 6 in minimum girt height is stricter than a 6x6 needs.
- TIMBER-RATIONALE-TEXT: a golden's text says 6.5x headroom; it is 6.7x.
- LUMBER-DENSITY-MC: densities are at 12% moisture; treated lumber ships 30-50% heavier.

### Cut list and prices

- CUT-LIST-MASS-MATERIAL: the cut list knows a member's material, but mass uses only the part's assignment.
- CUT-LIST-STOCK-18FT: no 18 ft stock.
- CUT-LIST-NESTING: each piece takes its own stock; optimizers nest several.
- CUT-LIST-SCRIPT: loft-script has no `cut_list()`.
- CUT-LIST-OPPOSITE-HAND: a left/right pair with different end cuts is one line.
- PIECES-REBAR: the Pieces total counts rebar runs.
- BIKE3-CUTLIST-MERGED: four Pipes merge into one cut-list member by default (`bike-r3-cut-list.jpg`, `bike-r3-cut-list-separate.jpg`).
- BIKE3-CUTLIST-ROUND: a tube reads "44 × 44 mm" and "Body"; say "Tube Ø44 × 1.2".
- CUT-LIST-PRICES-STOCK-QTY: no Stock qty column until CUT-LIST-NESTING; the CSV has it.
- CUT-LIST-PRICES-STOCK-LENGTHS: `api/priceBook.ts` copies `STOCK_LENGTHS_FT`; serve it (CUT-LIST-PRICES).
- CUT-LIST-PRICES-EDIT-PRICED: clicking a priced cell does nothing.
- CUT-LIST-PRICES-DRAWING-RUN: the drawing's panel hides the Run column.
- PRICE-CSV-TOTAL-LABEL: the CSV total does not say when deleted parts are left out (PRICE-BOOK); nor does the panel (PRICE-BOOK-MISSING).
- PRICE-PART-COST: purchased parts have no price (see Founder decisions).
- PRICE-BOOK-USER-DELETE: an account-deletion path must purge price books.
- PRICE-BOOK-DB-UNIQUE: only the wire model enforces one price per key; add a database index.
- PRICE-BOOK-KEY-DRIFT: renaming a library key needs a data migration.
- PRICE-BOOK-CUT-LIST-HOP: every cut list makes one extra request for the book.
- PRICE-BOOK-428: a PUT without If-Match gets 428; loft-script has no price-book helper.
- PRICE-JS-SAFE-INT: a total over 2^53 cents is possible in theory.
- SLAB-PRICE-DOWNGRADE: migration 0027's downgrade does not bump `price_books.version`.

### Files, versions, security and scripting

- NAMES-ECHO-422: a stale client that echoes an uncleaned name gets a 422.
- NAMES-MORE-TYPES: instance, folder, sheet and version names still accept control characters on write (was also NAMES-WRITE-RAW).
- NAMES-LOFT-HASH: a version holding an old name re-imports as hand-edited.
- BODY-CAP-EXPIRED-TOKEN: an expired token on a request over 4 MiB gets 413, not 401, so the web does not refresh it.
- BODY-CAP-REVOKED-TOKEN: a logged-out token can send one large body before its 401.
- BODY-CAP-ASSEMBLY-DEDUPE: an assembly request repeats each part's tree per instance, so many copies of an imported part exceed 64 MiB; send each tree once.
- AUTH-PROXY: OPERATIONS §7 should say that a CDN in front of nginx puts everyone in one bucket; logs must use `client_address()`.
- REQUEST-ID-500: an unhandled 500 lacks the `X-Request-ID` header.
- CREATE-LOST-REPLY: a new part, assembly, drawing or folder whose reply is lost is made twice when resent, and an identical object another window adds as the very next version is taken for ours; both need a client-made id.
- VERSIONS-SAVE-NULL-VERSION: `usePartVersions.ts` sends a null version before the tree loads, so the check is skipped.
- LOFT-VERSIONS: ids that exist only in another part's versions pass the import check and fail later; concurrent claims give a 500.
- LOFT-VERSIONS: accounts have no display name, so a version's author is an unverified name.
- LOFT-IMPORT-TWIST: a crafted `.loft` can import a new twisted extrude, by design.
- LOFT-DIMEXPR-INDEX: `dimension_expressions` are keyed by index, so a hand edit can move a formula; store the name.
- LOFT-COMMENT-PIN: no golden pins a non-empty parameter comment.
- `.loft`: re-minting reveals that a uuid exists; low risk.
- `.loft`: the golden needs zlib 1.3 bytes; export reads the tree and request separately; import errors are truncated on screen.
- LOFT-SCRIPT-OFFSET: loft-script has no `offset()`.
- SCRIPT-PARAM-VERBS: only extrude, sweep twist, plane at angle and sketch dimensions take formulas; use `create_feature` for others (PART-PARAMETERS).
- SCRIPT-FACE-PICK: loft-script cannot pick a face, so it cannot place a Hole without a hand-built signature.
- SCRIPT-POINT-DIMS: no helper for point dimensions; see `docs/reference-parts/formula_sketch.py`.
- LADDER-3D-BORE: `ladder.md` should say that 3d's band is "minus round body 1".
- OBJECT-STORE-EXTERNAL-PROFILE: with an external `S3_URL` the bundled store still starts.
- OBJECT-STORE-ALIASES: drop the old MINIO_* settings and LOFT_MINIO_SMOKE after the next release.
- SEAWEED-READY-RACE: after a restart, a first read can return 500 for about 1 s.
- SEAWEED-STOP-MARGIN: `weed` stops in about 28 s of its 40 s.
- SEAWEED-CRED-ARGV: credentials pass on curl's command line inside the container.
- No scan covers the pulled SeaweedFS, postgres or redis images; add a weekly trivy, `pnpm audit` and pip-audit run.

### Tests, CI and docs

- PICKING-SPEC-LOAD: on a busy 4-core machine `rib-root-picking` loses one of 8 quick edge clicks, and the box-select case in `picking-tools` picks nothing; both also at `d5a46411`.
- E2E-PORT: web port :5173 is hard-coded and Playwright reuses a running server, so parallel agents test each other's code (was ENV-E2E-PORT).
- ENV-GATEWAY-ORIGIN: `scripts/e2e.sh` with a custom `GATEWAY_PORT` also needs `GATEWAY_ORIGIN`, else register returns 500.
- E2E-LOAD-TIMEOUTS: under load some specs time out in setup: craft9c, fillet-chamfer, constraints, `assembly-undo-redo` (UNDO-REDO-E2E-60S), `feature-dialog-keys` (DIALOG-KEYS-HOLE-ROW), qa-sel4-verify (QA-SEL4-LOAD), the 2x lip shots (FIT-2X-SLOW).
- E2E-ASSEMBLY-FLAKE: assembly-joint-motions.spec.ts failed once on CI and passed 8/8 locally.
- E2E-SCREEN-OF-OCCT-ORTHO: `screenOfOcct` returns a stale point right after a view change.
- FLAT-DXF-E2E: no spec clicks Flat DXF.
- CRAFT12-NEGATIVE-SETTLE: preview-overrun.spec.ts should use waitForCameraStill.
- `sketch-typed-line-sequence.spec.ts`'s 75 ms spline case guards nothing.
- `sweep-twist.spec.ts` rewrites its committed screenshots on every run.
- `test_offset_history_on_a_slotted_lid_stays_cheap` compares two timings and may flake.
- `test_provenance.py` passes with its `_REBUILD_CACHE` patch doing nothing.
- Gateway proxy tests use random ids as parameters, so their names change every run.
- `scripts/e2e-teardown.sh --self-test` flakes under load and turns `just lint` red.
- scripts/e2e.sh has no HUP trap, so closing a terminal leaves services on their ports.
- CI's lint jobs do not run `just lint`, so some script self-tests run only locally.
- The full lane (32 min) never finishes while builders push faster; hold pushes before a merge to main.
- The GitHub integration gets 403 on workflow_dispatch and re-runs; Actions write would allow them.
- A hand-canceled `ci` run skips `pytest complete`, which GitHub counts as passing.
- The e2e "planegcs build prerequisites" step has no timeout; one hung 45 min.
- ci-apt-debs: a warm install that fails falls back to apt and never re-seeds.
- `scripts/check-build-context.py` misses non-workspace path sources such as `vendor/planegcs`.
- The file-size check exempts any `fixtures/` folder and does not measure .js or .mjs.
- `regionsCentroid` has no production caller; `docs/design/twisted-extrude.md` still describes the Extrude twist.
- Code comments cite deleted design docs; read them with `git show 5b6fd28:<path>`.
