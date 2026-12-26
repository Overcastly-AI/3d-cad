# Backlog

Owned by the `product-manager`; the orchestrator ticks items and appends
Notes. Each item is one line plus a one-line acceptance. Items are ranked by
what stops an engineer modeling a reference part (`docs/VISION.md`). The
backlog this replaced (190 open items) is in git:
`git show 5b6fd28:docs/BACKLOG.md`. Ticked items are dropped at triage; their
commits carry the ID (`git log --grep=<ID>`).

## Now

Ranked 2026-11-10 (eleventh pass) by the product-manager, by "would a
working builder use this today". The tenth pass is shipped or in flight
(below). B7 now goes up two stories, is dried in and has its ceilings, but
a builder still cannot take it to a permit desk: there is no framing plan
or foundation plan, nothing says a joist is too long for its size, and
there is no electrical plan. Nor can they model the commonest permit job
after a deck, a garage, for want of an overhead door and its header, or
order windows by the catalog code the yard quotes. The order is: the
permit set's structural sheets, the span check they are read against, a
garage, the electrical plan, then catalog windows. Spans are the 2021
IRC's tables for SPF #2 (Loft's `spf_lumber`), read from the published
tables. Porches, dormers and a house-plus-deck assembly wait (Next, Later).

Tenth pass, shipped (numbers in `buildings.md`; `git log --grep=<ID>`):

- [x] **ROOFING** (merging): deck, underlayment, shingles, drip edge, fascia and rake boards; trim nested on stock.
- [x] **SECOND-FLOOR**: a Floor on picked walls with a framed stairwell.
- [x] **GYPSUM-SHEETS**: drywall by the sheet and a hung ceiling.

In flight (not re-planned; the Notes and Next items they close are removed there):

- ROOF-SHED and HOUSE-DRAWINGS-2 (specs at the end of Now); roofing on hips and valleys (ROOFING-HIP), ROOF-RAKE-OVERHANG, ceiling joists lapped and on hips (CEILING-JOISTS-LAP, CEILING-JOISTS-HIP).
- Floor hangers, rim OSB and the stair reading its stairwell (FLOOR-HANGERS, SIDING-RIM-OSB, STAIRS-HEADROOM-DEFAULT); B7's deck nested on 20 sheets (DECK-NESTING-HAND).
- INSULATION; the far-origin classifier (FACE-IS-INSIDE-FAR); the timber frame.
- Security: a request body-size cap, control characters in names (Update all off the event loop: PLUGIN-UPDATE-OFFLOOP).
- The test-shard reprice, a two-story house QA journey, and the `docs/BUILDINGS.md` guide.

1. [ ] **FRAMING-PLANS** (kernel-architect for members drawn in plan per
       level and their tags; backend-builder for the sheet set; frontend-builder
       for the strings). A permit desk asks for floor and roof framing plans
       with each member's size, spacing and span, and B7's plan shows walls
       only. Chief Architect draws a framing plan per floor and for the roof
       with automatic framing labels; Revit tags a beam system `2x10 @ 16"
O.C.` on a structural plan. HOUSE-DRAWINGS gains one framing plan per
       floor platform and one for the roof: members drawn from above, one tag
       per run of like members (size, spacing, clear span in feet-inch),
       doubled members and headers tagged by plies, hangers marked. _Accept:_
       B7's floor plan draws 19 joists tagged once `2x10 @ 16" O.C.`, span
       15'-1" (181, sill face to sill face), its rims and PT sills tagged; its
       roof plan 26 commons `2x8 @ 24" O.C.`, span 7'-5 3/4" (96 - 5.5 - 0.75,
       plate face to ridge face), the 2x10 ridge, 11 ceiling joists `2x8 @ 24"
O.C.` span 15'-1" and 11 gable studs a side `2x6 @ 16" O.C.`; each of
       the 6 openings tagged `(3) 2x6` header; two-story B7's floor 2 shows
       17 joists, `(2) 2x10` trimmers and headers round a 3'-7 1/2" x 10'-0"
       opening, 4 tails and 8 hangers; the sheets print in the plan's set.
2. [ ] **FOUNDATION-PLAN** (kernel-architect for the plan and a typical
       section from the pours; backend-builder for the notes). The permit desk
       asks for a foundation plan with a footing section, and B8 and B9 have
       none. Chief Architect's foundation level draws stem walls with their
       footings dashed, dimensioned, with vents and a wall section; Revit's
       foundation plan shows footings as hidden lines and tags them. _Accept:_
       B9's plan dimensions the stem 24'-0" x 16'-0" outside and 8" thick, the
       footing dashed at 24'-8" x 16'-8" and 1'-4" wide, 5 vents `16x8` at
       2'-0", 12'-0" and 22'-0" on the front and 2'-0" and 22'-0" on the back,
       the `24x16` access at 12'-0" on the back, and notes 18 1/2" anchor bolts
       at 6'-0" max, 12" from ends, and 2 #4 continuous; its section at X 72
       draws the 16 x 8 footing's bottom 2'-10 1/2" and grade 1'-10 1/2" below
       the stem's top; B8's plan shows the 4" slab with its 12" edge dashed
       1'-0" inside, 19 bolts, and its section the edge 12" deep.
3. [ ] **SPAN-CHECK** (backend-builder for the tables as data and the
       warnings; kernel-architect for spans measured on the members). No
       mainstream CAD checks spans: builders read the IRC tables or the AWC
       span calculator, and the reviewer checks the framing plan against them.
       A warning, never a refusal, naming the table, its allowable span and the
       measured clear span, on floor joists (R502.3.1(2): 40 psf live, 10
       dead), rafters (R802.4.1(1): 20 psf roof live, ceiling not attached),
       ceiling joists (R802.5.1(1): no storage) and headers (R602.7(1): 30 psf
       ground snow, interpolated by building width as its footnote c allows);
       a size the table lacks is checked as the nearest smaller one listed, or
       noted as unchecked (an LVL). SPF #2 by default. Its spans feed
       FRAMING-PLANS' tags. _Accept:_ B7 passes: joists 181 <= 15'-5" (185),
       rafters 89.75 <= 14'-10" (178), ceiling joists 181 <= 18'-9" (225), the
       door's `(3) 2x6` header, checked as 2-2x6, 38 <= 66.33 (72 - 17 x 4/12
       at a 16 ft width); B7 30 ft deep warns on joists and ceiling joists
       (349 > 185 and > 225) but not on rafters (173.75 <= 178); B7's joists
       set to 2x8 warn (181 > 12'-3", 147); a 6'-0" front door (RO 74) warns
       on 2-2x6 and clears with 3-2x8 (104.33).
4. [ ] **GARAGE** (kernel-architect for an Overhead door type on
       `loft.opening` with an LVL header and doubled jacks, and goldens;
       backend-builder for the door unit and the LVL priced). A detached
       garage is the commonest permit job after a deck, and Loft has no
       overhead door and no header past R602.7(1)'s sawn sizes (4-2x12 reaches
       11'-8" at a 24 ft width; a 16 ft door takes an engineered beam). Chief
       Architect's Garage Door type and Revit's overhead door family cut the
       opening to the door's size from the slab, as Clopay and Wayne Dalton
       size their rough openings. New reference B11 (`buildings.md`): 24 x 24
       ft, 2x4 walls 9 ft (104 5/8 studs) on B8's slab, a 16 x 7 door centered
       on the front. _Accept:_ concrete 437 760 in³ = 9.38 yd³, x 1.05 = 9.85,
       **10.00 bought**; rebar 2 loops of 92 ft, **12 sticks**; the front
       plate cut at X 48..240 into two 48s, **19 anchor bolts** (2 + 2, 5,
       5 + 5); header 2-ply 1 3/4 x 11 7/8 LVL **198** (X 45..243, Z
       84..95.875) on 4 jacks of 82.5 and 2 kings, 13 cripples of 10.25; 1
       overhead door 16x7 Each; a 9 x 7 door gives a 114 header, 7 cripples
       and still 19 bolts; no interference.
5. [ ] **ELECTRICAL-PLAN** (kernel-architect for `loft.electrical`
       placing boxes on a room's wall faces; backend-builder for the counts
       priced Each; frontend-builder for the plan's symbols). Promotes
       MEP-PLACEHOLDERS, electrical first: many desks want an electrical plan
       for a new dwelling, and electricians bid by the box. Chief Architect's
       Auto Place Outlets sets receptacles at the room's code spacing, a
       switch by each door and a light per room; Revit places hosted device
       families. No wiring: receptacles so no point along the floor line of
       wall space is over 6 ft from one (E3901.2.1; a doorway breaks the
       space), one outdoor receptacle front and back (E3901.7), a switch at
       the door's latch side for a ceiling light (E3903.2), a smoke alarm
       (R314.3). _Accept:_ B7's one room, 916 of wall face less the door's 38
       RO = 878, takes ceil(878 / 144) = **7** receptacles 125.43 apart, the
       first 62.71 from a jamb, plus 2 outdoor, 1 switch, 1 light and 1 smoke
       alarm, each a priced line and a plan symbol; at 28 ft (974), still 7.
6. [ ] **WINDOW-CATALOG** (backend-builder for the catalog data and the
       price line; frontend-builder for the picker; kernel-architect for the
       opening version that reads it). Yards quote windows by catalog code,
       and framers frame the maker's minimum rough opening, which a nominal
       3040 does not give. Chief Architect's 3D Library carries Andersen,
       Pella and Marvin catalogs; Revit loads makers' families. A Catalog
       choice on a window: Andersen 400 Series Tilt-Wash double-hung first
       (its published unit size and minimum rough opening for every call
       size), Pella and doors after in the same data format. _Accept:_ B7's
       three 36 x 48 windows set to TW2846 (unit 33 5/8 x 56 7/8, rough
       opening 34 1/8 x 56 7/8) frame a 34 1/8 opening with its head at 82.5
       and its rough sill at 25 5/8, headers **37 1/8** `(3) 2x6`, and list 3
       `Andersen 400 TW2846` Each at the book's price; an unknown code is
       refused naming the nearest call sizes.

In flight, specified in the tenth pass:

- [ ] **HOUSE-DRAWINGS-2** (kernel-architect for elevation speed and the
      plan's below-cut items; backend-builder for the yard-order merge and
      feet-inch on every sheet; frontend-builder for the strings).
      HOUSE-DRAWINGS gave B7 a plan, elevations and a yard order, but a crew
      still scales widths off the plan, the yard reads one stock size on
      several lines, and an L-shaped house gets its bounding box's strings.
      Revit's elevations carry width and opening dimensions, and its plan's
      view range shows what lies below the cut; Chief's Materials List orders
      by stock. This adds elevation width strings to opening centers, the
      plan's strings on every exterior face, items below the cut (base
      cabinets, steps) drawn in projection, feet-inch on every sheet of an
      imperial part, one yard-order line per size, stock length and material,
      and fast elevations. Folds DRAWINGS-ELEVATION-WIDTHS,
      DRAWINGS-PLAN-RECT-ONLY, DRAWINGS-PLAN-FLOOR-ITEMS,
      DRAWINGS-IMPERIAL-ALL-SHEETS, DRAWINGS-YARD-ORDER-MERGE and
      DRAWINGS-ELEVATION-SPEED. _Accept:_ B7's front elevation reads 24'-0"
      and 5'-0", 7'-0", 7'-0", 5'-0", the back 12'-0" + 12'-0", each side
      16'-0" and 8'-0" + 8'-0"; B4's plan strings its six faces 10'-0",
      20'-0", 20'-0", 10'-0", 10'-0", 10'-0" (not a 20'-0" box); B10 with C2
      shows the base run's 24 in depth on the plan; an ordinary drawing of
      B7 prints 24'-0"; the yard order has one line per size, stock and
      material, its Qty the sum of the lines it merges and its total the cut
      list's to the cent; the 458-body house's four elevations in under 2 s
      (6.8 s now) on the same host.
- [ ] **ROOF-SHED** (kernel-architect for `loft.roof`'s Shed style and
      goldens). Sheds, lean-tos, porches and additions take a single slope,
      and Loft's roofs are only gable or hip. Chief Architect builds a shed
      roof from one wall that Defines Slope, with the opposite wall's plate
      higher and the side walls framed up to the plane; Revit makes one from
      a single slope-defining footprint edge. A Shed style: rafters from the
      low wall to the high wall with a full-plate seat on each, no ridge,
      overhangs at both ends, and the side walls' rake triangles framed as
      GABLE-END-STUDS frames a gable. The high wall's height is typed, and a
      plane that misses a plate by more than 1/16 in warns. Gambrel and
      dormers after. _Accept:_ B2's walls, the back one 29.125 taller (3/12
      over the 116.5 between the front plate's inner and the back plate's
      outer top corners), under a 3/12 shed: 7 rafters 2x6 at X 0.75, 24,
      ..., 120, 143.25, line 144 x √(1 + 1/16) = 148.4318, overall 149.8068
      (14 ft stock), heels 0.875; 6 rake studs a side at Y 19.5, 35.5, ...,
      99.5, long points (16k + 0.75) / 4 summing 85.125 (81.375 if laid out
      from the back); no interference.

## Next

Founder's top three, 2026-12-25 ("Add recommendation to the backlog"), ahead
of the rest of this section. They answer "how far are we from Fusion?":

1. [ ] **BENCH-3** (qa-tester): rerun the mechanical benchmark from scratch
       on the bracket, shaft and enclosure, plus two harder parts and an
       assembly of 50 or more parts. _Accept:_ gestures, time and gaps beside
       `benchmark-2026-12b.md` (~380 gestures, ~28 min; Fusion estimated at
       ~240 and ~22), and the scorecard in `docs/VISION.md` re-graded.
2. [ ] **PERF-BIG-PARTS** (kernel-architect): the next big project, taking in
       PERF-REBUILD-LOCAL below: first re-measure cold rebuild, single edit
       and orbit at 100, 200 and 500 features and on a 120-part assembly,
       then fix the largest cost. _Accept:_ PERF-REBUILD-LOCAL's bounds (200
       features cold in under 10 s, 100 in under 3 s) and growth close to
       linear up to 500, goldens unchanged.
3. [ ] **REAL-USERS** (founder finds the people; product-manager runs it):
       two or three working engineers each model a real part of their own.
       _Accept:_ what stopped or slowed each one is written down, with their
       consent, and ranked here above guesses.

Bike gaps first (rounds 2 and 3), then the hard-parts blockers, then speed.

- [ ] **FILLET-PARTIAL-RESOLVE**: when some of a fillet's picked edges no
      longer exist (an impeller going 7 -> 6 blades), the whole fillet fails.
      Fusion keeps the edges that still resolve and warns about the rest.
      _Accept:_ the fillet builds on the resolved edges with a per-edge
      warning; nothing resolves to an unpicked edge.
- [x] **MULTI-PROFILE-EXTRUDE**: disjoint closed regions extrude in one
      feature: Join fuses each, Cut cuts each, New Body makes one body per
      region with stable ids (RESEARCH §30; golden
      `extrude-multi-region-4-bosses-4-ribs-plate-100x80x8`).
- [x] **REVOLVE-MULTI-PROFILE**: Revolve takes several closed regions as
      Extrude does, so two grooves are one cut (RESEARCH §30; golden
      `revolve-cut-two-grooves-shaft-d30x100`).
- [x] **CENTRE-RECTANGLE**: center, then corner, with typed sizes; the
      diagonals keep it centered, and hold the virtual sharp of a rounded
      corner (`CoincidentConstraint.b_sharp`).
- [x] **SKETCH-VIEW**: a sketch opens square on, in orthographic, framed on
      the part and its sketches, and gives the view back on exit.
- [x] **EXTRUDE-EXTENTS**: Through All and Through All - Both (cut only),
      To Next and To Face (a picked face, datum or origin plane), measured
      at every rebuild (RESEARCH §31; five goldens).
- [x] **EDGE-LOOP-SELECT** (selection-face-loop.spec): select a face's edges or a loop for fillet and
      chamfer (one pick already rounds its tangent chain). _Accept:_ one
      gesture selects all the edges of a face or loop; an e2e test covers it.
- [ ] **FLAT-PATTERN-PARTIAL**: the bracket's flat pattern is refused, first
      for the centered 45° flange (the message does not name it), then for the
      Ø5 hole near a bend
      (`hard-parts-2026-10-01/bracket-flat-pattern-refused.png`). _Accept:_
      the bracket (two 90° flanges, a relieved centered 45° flange, a hem and a
      hole) unfolds with its hole, matching a hand-calculated flat length.
- [ ] **LOFT-SHELL**: Shell on a round-to-square loft fails (`StdFail_NotDone`)
      at 1 and 2 mm, as OCCT's offset does outside the app, and the message
      blames the thickness. Workaround: loft-cut an inner loft. _Accept:_ the
      hard-parts duct shells at 2 mm with both ends open, or the refusal names
      the loft faces rather than the thickness; a golden either way.
- [x] **DATUM-PLANE-VISIBLE** (selection-datum-plane.spec; on_face datums still undrawn): an offset datum plane is not drawn in the
      viewport (`duct-datum-not-drawn.png`), only a tree row and a plane-pick
      chip. _Accept:_ a datum is drawn as a sized, selectable plane, as origin
      planes are.
- [ ] **EMPTY-SKETCH-SAVE**: undoing the last entity of a saved sketch shows
      an empty sheet while the server keeps the old geometry. _Accept:_ an
      empty bound sketch saves as empty.
- [ ] **PERF-REBUILD-LOCAL** (RESEARCH §15a step 4, §15b; takes over
      BIG-PATTERN-COST): the local boolean (holes, in-chain add and cut) and
      the trimmed body-scope pattern landed; BRepFeat measured no cheaper
      than a whole-body cut. The 50x rotate is fixed (2.2 s); the 24x
      loft-cut gear is OCCT's B-spline cut and the adaptive volume. What is
      left is the per-feature whole-body passes (merge, face resolve,
      admission, fillet, publish). _Accept:_ 200 features rebuild cold in
      under 10 s and 100 in under 3 s (measured: see §15b).

### Workspace redesign (founder approved the mock-ups 2026-12-25)

Plan, pictures and the ten slices: `docs/design/workspace-redesign/README.md`.
The timeline stays (with a switch to hide it), identical components group, and
Cabinets is its own add-on: the orchestrator's calls, for the founder to change.

- [x] **UI-PART-BROWSER** (frontend-builder; slice 4, first): one browser with
      sketches under their features, icons, status only when wrong, the failure
      pinned, search. _Accept:_ matches `shots/1` and `shots/3`; every action
      now on a row is in its right-click menu and on the keyboard. The rows, the
      timeline and the 3D view open one menu (`RightClickMenu`), and an action has
      one name, icon and key in all of them.
- [ ] **RIGHT-CLICK** (frontend-builder; founder, 2026-12-25: "embrace the right
      click more"): a right-click menu on everything that can be selected, in
      parts, sketches, assemblies and drawings, with the likeliest commands
      first and Repeat last command. Slices R1 to R4 are done, with the
      drawing's sheet and parts list from R5 and R6 (CTXMENU-SELECT-STICKS
      fixed); left: drawing edges and sheet tabs, several components at once. _Accept:_ the
      map in `docs/design/workspace-redesign/right-click.md` is live, right-drag
      still pans, and each menu also opens by keyboard and long press.
- [x] **ADDONS** (frontend-builder; slice 2): Construction, Cabinets and Twisted
      prism are add-ons, off by default, switched in Settings and kept on the
      account; the list is the plugin manifests' `addon`.
- [x] **UI-HEADER** (frontend-builder; slice 1): one Export button, a menu on
      the document's name, the unit and the account at the top of every
      document; the export blocks left the ribbons and the right panels.
- [x] **UI-RIGHT-PANEL** (frontend-builder; slice 5): the right panel is the
      body, feature, face or component selected, with the whole part or
      assembly folded under it and its mass in view; every material row opens
      the picker; Escape selects nothing.
- [x] **UI-SELECT-FACE** (frontend-builder; slice 6): a click selects a face
      with no command open: what it is, its size, what made it, and the next
      command starts from it. A selected feature lights only the faces it made.
- [ ] **UI-SLICES** (frontend-builder): the other slices, in the README's order.

### Agents (founder, 2026-12-25; ranked by measured trials, `docs/design/agents/`)

An agent built and changed real parts in Loft: one model family, six briefs.

- [x] **DUPLICATE-NESTED-UUIDS** (backend-builder; blocking, now a note):
      Duplicate leaves the source part's ids inside nested face names. A
      shelled box with a hole in its inside floor goes from 15,526.867 to
      15,552.000 mm³ with `subshape_unresolved` before any edit; a `.loft` copy
      loses picked edges at its next edit. _Accept:_
      `docs/design/agents/probes/duplicate_repro.py` prints the same volume and
      no errors three times, and a rib-root fillet on a duplicate and on a
      `.loft` copy keeps its 8 rounds when the wall goes from 2 to 3 mm.
- [ ] **AGENT-CHECK** (kernel-architect, backend-builder): after a change,
      report what changed and what looks wrong. Loft said "ok" to 8 lost
      rounds, a hole broken out of an end face and a 0.12 mm web; a prototype
      caught all three, with 1 false alarm in 3 good edits. _Accept:_ those
      three edits each return a named warning through loft-script with the
      feature and the size in mm, and the three good edits return none.
- [x] **SCRIPT-ASSEMBLY-CALLS** (backend-builder): loft-script refuses assembly
      evaluate and interference with `ContractMismatch`, because the contract
      says `EvaluateAssemblyRequest-Input`. _Accept:_ a loft-script test
      evaluates a bolted plate and block and gets 0 clashes with M6x25 and 2
      with M6x30.
- [ ] **AGENT-DESCRIBE** (backend-builder): one short text for a part: size,
      parameters, features, named faces, plane directions, warnings. The
      bracket's tree and overlay are 101,856 characters; a prototype needed
      1,865. An unstated XZ normal (-Y) put a plate on the wrong side.
      _Accept:_ the bracket describes in under 3,000 characters, with every
      feature value, every face name and each sketch plane's normal.
- [ ] **SCRIPT-VERBS** (backend-builder; after AGENT-DESCRIBE): typed
      loft-script verbs for hole, fillet, chamfer, shell, pattern, mirror,
      revolve, undo and mates, picking faces and edges by exact name or rule.
      All three builds needed hand-built wire types. Over five edits 124 of 129
      faces were found again by name, 59 by coordinates. _Accept:_ briefs A, C
      and D are scripted without importing `loft_wire` or typing a face
      coordinate; an ambiguous name is refused with the candidates listed.
- [ ] **ERRORS-WITH-A-WAY-OUT** (kernel-architect): 2 of 6 numeric-limit errors
      gave a working value; finding a fillet's limit took 7 calls. _Accept:_
      too-large fillet, chamfer and shell and a too-deep hole return a value
      that works when used, and `join_off_body` gives the gap and its direction.
- [ ] **AGENT-DRAFTS** (backend-builder, frontend-builder; after
      DUPLICATE-NESTED-UUIDS and AGENT-CHECK): several changes apply to a draft
      as one step, all or nothing; a person sees the difference and accepts or
      discards. Two of three builds left debris after a failed step. _Accept:_
      a failed batch leaves the tree version unchanged; accept makes one
      restorable version; discard leaves nothing.
- [ ] **MCP-SERVER** (backend-builder; after the first five): the ten tools in `docs/design/agents/README.md`, with revocable, expiring keys scoped
      to read, draft, accept or export, and names returned as data. Fusion and
      Onshape already offer servers. _Accept:_ 15 scored tasks run from one
      command with no silent failure in three runs; a revoked key fails on its
      next call; a read key cannot write; a part named with an instruction to
      delete others cannot cause a delete under the default key.
- [ ] **DESIGN-RULES** (idea, after AGENT-CHECK): rules stored on a part (mass,
      clearance, minimum wall, fits), checked after every change by anyone.
- [ ] **AGENT-POINTING** (idea, not tested): the user's selection reaches the
      agent, and the agent can highlight what it means.

### Assemblies (ranked by what stops A1, then A2, then A3 in `docs/reference-parts/assemblies.md`)

- [x] **ASM-CYL-FACE-ORIGIN** (A2, RESEARCH §35): an axis came only from a
      circular edge. Fusion and Onshape snap a joint origin to a cylindrical face's
      axis. _Accept:_ the A2 lead screw's joint is placed by clicking its face
      and the tapped hole's face, and it survives a diameter edit.
- [x] **FASTENER-LIBRARY**: Insert fastener, ISO 4762, 4017, 4032 and 7089,
      M3 to M12 (RESEARCH §36).
- [ ] **ASM-FASTENER-CLASH** (A2): Clash lists a library fastener in its own
      thread apart from the real clashes. _Left:_ A2's five screws are modeled
      by hand, nothing says they are screws, and they still list as clashes.
      _Accept:_ at o = 0, 40 and 80, A2 lists exactly 5 threaded engagements
      apart from the real clashes, and there are none of those.

### Plugins and buildings (ranked by what stops B1-B10 in `docs/reference-parts/buildings.md`, then C1-C3 in `casework.md`)

Founder, 2026-10-15: decks, sheds, rafters, windows and doors without drawing
every member; 2026-10-23: foundations, interior walls and casework. A plugin
registers a custom feature that expands into base features (RESEARCH §23),
preinstalled. B1-B10 and C1-C4 build and price; B7 is roofed, two
stories and drywalled (tenth pass). Now carries the permit set's framing,
foundation and electrical plans, span checks, a garage (B11) and catalog
windows.

- [ ] **PORCH-ROOF** (after ROOF-SHED and ROOF-RAKE-OVERHANG): a shed
      roof on a beam and posts, its high end on a ledger on a house wall
      under the eave, as Chief's porch roof and Revit's attached roof do.
      _Accept:_ B7 with an 8 x 24 ft front porch frames the ledger,
      rafters, beam and posts the PM derives when it is promoted, with no
      interference with the eave.
- [ ] **STEEL-STUDS** (the founder's homes in different materials): a
      light-gauge steel choice on `loft.wall` with C studs and tracks
      (362S162-33 and 362T125-33), as Chief Architect's metal-stud wall
      types offer. _Accept:_ B2's walls in steel give the same layout
      counts, with Stud and Track lines in the cut list.
- [ ] **PARTITION-SHAPES** (INTERIOR-WALLS' open ends; folds
      INTERIOR-WALLS-ENDS): L and crossing partitions, a free end, one
      partition feature meeting another's, gypsum on a partition's end,
      and ends read from the solved sketch, not the stored midpoint.
      _Accept:_ B10 with P1 crossed by a full-width line frames with no
      interference and the backing the script gives.

## Later

- [ ] **HOUSE**: composes walls, floor platform and roof into an assembly of
      sub-assemblies (needs ASM-A3), with one cut list. _Accept:_ B2 built as
      wall, floor and roof sub-assemblies gives the same cut list as the
      one-part build; then B7 with B1's deck as two parts in one assembly
      and one cut list.
- [ ] **DORMER** (after ROOF-SHED): a shed or gable dormer framed into a
      roof's rafters with doubled trimmers and headers, as Chief's Auto
      Dormer. _Accept:_ derived on B7 when promoted.
- [ ] **ASM-IC-FACES** (was a note): in-context offset-from and up-to a
      neighbor's face (Fusion and SolidWorks both). _Accept:_ a plate's
      extrude up to a rail's top face follows the rail's height edit.
      _Decided 2026-10-16 (delegated by founder to product-manager):_ later —
      projected edges carry A3's in-context edit, and neither the bike nor
      B1/B2 needs a face link (plugins host by inputs, §23).
- [ ] **PLUMBING-PLACEHOLDERS** (MEP-PLACEHOLDERS' rest, after
      ELECTRICAL-PLAN): fixtures placed as symbols counted Each, no routing.
      _Accept:_ B10 with C4 lists 1 lavatory and its supply stops.
- [ ] **PLUGIN-THIRD-PARTY**: install a Python plugin Loft did not ship,
      run in a sandbox (founder 2026-10-15; RESEARCH §23). _Accept:_ an
      installed example plugin expands and rebuilds like a first-party one,
      and a plugin that opens a socket, reads a file, imports the kernel or
      loops forever gets a typed error on its feature and nothing else.

## Founder decisions

The eighth- to eleventh-pass calls (2026-10-28 to 2026-11-10) are in
VISION's delegated log; reverse any there. Open for the founder:

- Eleventh pass: the permit set before more building types (framing and
  foundation plans, span checks, electrical plan), with a garage (B11)
  and catalog windows after. Reorder or cut?
- SPAN-CHECK changes what `buildings.md` promises ("not a structural
  design"): Loft would warn against the IRC tables (SPF #2, 40/10 psf
  floors, 20 psf roof live, 30 psf ground snow for headers) and still
  never refuse or claim a design. Ship it, or keep Loft silent on spans?
- WINDOW-CATALOG ships makers' names and published sizes (facts, not
  their drawings) in an MIT repo, Andersen first. Acceptable, or keep
  catalogs a user-imported file?
- Electrical is promoted from Later on the 2026-10-30 rule ("promote if a
  permit set needs it"); plumbing stays in Later.
- Shipped, ratify or reverse: the tenth pass's roofing defaults
  (architectural shingles, synthetic underlayment, 7/16 OSB; no rake
  overhang until ROOF-RAKE-OVERHANG, now in flight).
- Triage proposal (2026-11-10), on top of the three below. Close as moved
  to Now's In flight: ROOFING-HIP, ROOF-RAKE-OVERHANG, CEILING-JOISTS-LAP,
  CEILING-JOISTS-HIP, FLOOR-HANGERS, SIDING-RIM-OSB,
  STAIRS-HEADROOM-DEFAULT, DECK-NESTING-HAND, FACE-IS-INSIDE-FAR (already
  removed from Notes). Close without work: TIMBER-GIRT-MIN (harmless),
  TIMBER-RATIONALE-TEXT, CEILING-SYSTEM (a grouping label). Merge:
  ROOFING-RAKE-LIP into ROOF-RAKE-OVERHANG (the rake is rebuilt there);
  CEILING-HIP into CEILING-JOISTS-HIP. Promote to Next: TREE-BOUND-1500 (a
  sided two-story house will meet the gateway's 90 s timeout, a failed
  build) and ROOFING-BUNDLES (starter and ridge cap by the bundle, as a
  yard sells them). Lumber-yard export: the cut list already downloads as
  CSV; a yard-order CSV after HOUSE-DRAWINGS-2's merge is a Note, not an
  item, as no yard format is common to BisTrack, Spruce and the rest.
- Shipped, ratify or reverse: an update adds what its new version adds by
  default, named on its badge (PLUGIN-UPDATE-ALL), except siding, which
  no update adds; siding bought by net area plus 10%.
- Triage proposal (2026-10-30), on top of the two below. Close as done:
  CASEWORK-UPDATE (removed; PLUGIN-UPDATE-ALL, 437016a). Close without
  work: SIDING-FC-MASS, KERNEL-HOLE-POKE-TOLERANCE and
  DECK-RESIZE-STAIR-REFUSAL (behavior records), KERNEL-FAR-CUT-ISLANDS
  once the release note says it. Merge: SIDING-TYPED-CORNERS and
  SIDING-INSIDE-CORNER-TRIM into SIDING-CORNERS; STAIRS-LANDING and
  STAIRS-GUARD into STAIRS-DECK-2 (a pad and guards a deck permit asks
  for); UPDATE-DRYRUN-PICKERS and UPDATE-CABINETS-REFUSAL into
  UPDATE-PREVIEW. Promote to Next: STAIRS-DECK-2, ROOF-RAKE-OVERHANG
  (after ROOFING), CEILING-JOISTS-LAP with CEILING-JOISTS-HIP (rafter ties
  past 24 ft and on hips), and FACE-IS-INSIDE-FAR (a classifier that
  fails 300 in out is wrong geometry waiting for a house).
- Triage proposal (2026-10-29), on top of the one below. Close without
  work: DECK-FOOTINGS-LAZY-IMPORT (code hygiene), OPENING-UPDATE-RETRY.
  Merge: CASEWORK-HARDWARE-MATERIAL, DECK-FOOTINGS-GALV and
  FOUNDATION-VENT-MATERIAL into HARDWARE-MATERIALS (one galvanized-steel
  and one plastic library material). Promote: CEILING-JOISTS-HIP to Next
  (a hip house still has no rafter ties).

- Deck piers bought as 80 lb bags by default (ready-mix a choice), or
  ready-mix as the slab is?
- Triage proposal (2026-10-28). Close as done: B7-OPENING-UNITS-PRICE and
  B7-OPENING-SIZES (OPENING-UNITS), B7-HOUSE-STRETCH (BUILDING-OUTLINE),
  B7-OFFSET-FROM-START (OPENING-FROM-END), ROOF-HIP-TAIL and
  ROOF-HIP-SHEATHING-NOTCH (closed in their roof releases). Close without
  work: SLAB-PRICE-DOWNGRADE (downgrade path only), CASEWORK-FRONT-GRAIN.
  Merge: ENV-E2E-PORT and the two `:5173` lines into E2E-PORT; the two
  GATEWAY_ORIGIN lines into ENV-GATEWAY-ORIGIN; PLUGIN-UI-ICON and
  BUILD-MIXED-ICONS into PLUGIN-TOOL-ICONS; HOLE-SCOPE-PATTERN into
  HOLE-SCOPE-REPEAT; FILLET-SEVERAL-BODIES into MULTIBODY-FILLET; the two
  "typed coordinate cannot start with 0" lines into one. Promote: none
  beyond this pass's folds.

## Notes

One line each. The founder triages weekly; most are closed without work.

- BODY-NUMBERS: a selected body shows its mass but not its volume or size,
  because `BodyLumpInfo` carries neither; geometry has to send them.
- FACE-AREA: a selected curved face shows its diameter or radius but no area;
  `OverlayFace` sends an area for flat faces only.
- FACE-SELECT-MANY: Ctrl- or Shift-click does not add a second face to the
  selection; a command's own picking takes several.
- FACE-SELECT-KEYS: no key picks a face with no command open; the keyboard
  reaches faces through a command's marks.
- COMPONENT-MATERIAL: a component's material is read-only in an assembly; the
  picker writes to an open part.
- Material picker: a swatch cannot be dragged onto a body or face yet; pick the target, then click.
- Material picker: clicking a body in the viewport does not change the target while the picker is open.
- Material picker: building products are always listed; they should follow the Building add-on switch once it exists.
- ROLLBACK-MOVE-MARKER: while rolled back, the marker follows its feature, so moving that feature down also builds the row it passed.
- ROLLBACK-MOVE-FOLD: while rolled back, a sketch moved past the marker can fold under its feature and then cannot be moved back by itself (undo works).
- ROLLBACK-MOVE-UNDO: while rolled back, undoing a move sends the marker to the end.
- BODY-NAMES-REGION-EXPORT: a renamed second region of an extrude or revolve keeps its name in the Bodies list, but a STEP export writes the default one (`GET /parts/{id}/body-names` drops ids that are not a feature's or member's), on originals and copies alike.
- COPY-DORMANT-MEMBERS: a material or color set on a generated member that the plugin does not make right now (a stud, after the wall was shortened) comes back on the original when the member does, but not on a copy.
- DUPLICATE-STALE-NAMES: a part duplicated or re-imported before DUPLICATE-NESTED-UUIDS still holds its source's ids in some picks; duplicate the source again or re-pick them. An operator command could clear only the names that hold an id the part does not have and let the backfill rename picks that still match exactly; not automatic, because on an edited copy a cleared name can resolve to another face.
- PLUGIN-BOUND-ROUNDING: in a mm part, a plugin field refuses its own printed maximum (a wall's Stud spacing says "Must be 203.2 mm to 609.6 mm" and refuses 609.6).
- ADDONS-MATERIALS: building products in the material picker (OSB, gypsum, shingles) do not follow the Construction switch yet; they can once the picker lands.
- VIEW-ROWS-TWICE: the part page's right-click view rows (`routes/part/viewportMenu.tsx`) repeat `shortcuts/viewRows.tsx`; the part page can use the shared one.
- RIBBON-SEARCH-BOX: the mock-ups show a "Search commands /" box at the right end of the ribbon; the search opens by `/` and Ctrl+K only.
- DRAWING-NAME-MENU: the menu on a drawing's name holds Rename only; drawings have no versions, copy or document settings yet.
- DIM-AUTO-PLACE: no control puts a moved dimension back to automatic placement (typing 0 used to).
- DIM-DIRECTION-IMPOSSIBLE: Direction offers choices that cannot work (Vertical on two level centers prints "cannot be placed"); hide or disable them.
- LINE-LOOP-BY-POSITION: closing a line loop compares positions, so if a save moves the chain's first point, clicking it joins the lines but leaves the Line tool drawing.
- DIM-TOL-DIGITS: adding a tolerance at automatic precision prints extra digits (116.62 becomes 116.61904 ±0.1).
- EVALUATE-STALE-RUNS: the page aborts a superseded evaluate, but the gateway's `/parts/{id}/evaluate` does not notice (only the previews use `_forward_droppable`), so geometry still builds every old version in its queue, ahead of the current one.
- ASM-CONE-FACE-ORIGIN: a conical face (countersink, taper) offers no axis yet; its rims do.
- ASM-PATTERN-CYL-AXIS: a component pattern's direction and axis still need an edge, not a cylindrical face.
- ASM-PATTERN-COPY-PICK: a joint picked on a feature pattern's copy has no history name, so a spacing change breaks it (clearly) instead of following the copy.
- JOINT-ROW-STALE-ORIGIN: a joint row's origin readout (`useJointDrive`) comes from the stored pick, so an edit that moves the origin leaves it behind; the solve is right.
- JOINT-THREAD-FLIP-HINT: the joint preview says "B passes through A" for a thread in its tap drill (see ASM-FASTENER-CLASH).
- UNDO-REDO-E2E-60S: `assembly-undo-redo.spec.ts` runs out its default 60 s on a loaded box (load 11), with or without this change.
- FLAT-DXF-E2E: no e2e spec clicks Flat DXF (`export-flat-dxf`, now in Sheet metal ▾).
- FILLET-LOOP-RULE: a double-clicked loop is stored as its picked edges; it should be stored as a loop rule, as Fusion does, so a loop that gains an edge upstream is re-taken (next wave).
- FILLET-RULE-PLANE-GAP: a picked face stands for every coplanar face on the body, even across a gap, which is more than Fusion takes.
- FILLET-PREVIEW-STALE: the edge-preview highlights stay stale briefly after a tree change, until the new preview answers.
- BLEND-PREVIEW-MANY-BODIES: every evaluation re-checks every body (`features/tree.py`, publish-time re-check) and re-meshes the part, which is most of the shaded preview's time on a 470-body part; per-body mesh and validity caching would cut it.
- BLEND-PREVIEW-TINY-RADIUS: at a radius of a few pixels on screen the brass and ink outlines hide most of the blend tint, so concave/convex reads from the dialog, not the body.
- KERNEL-ERROR-WORDING: revolve, mirror, sweep, loft, draft, pattern and boolean failures still say "failed in the kernel (ValueError)"; fillet and chamfer now say what does not fit.
- BLEND-PREVIEW-RUNNING: an abandoned preview leaves geometry's queue, but one already running holds the worker until its blend ends (plus up to 2.5 s finding the failing edge), so Create's rebuild can wait behind it.
- BLEND-PREVIEW-MID-TREE: editing a fillet or chamfer mid-tree previews the part without its later features.
- DIALOG-KEYS-HOLE-ROW: `feature-dialog-keys.spec.ts:151` misses its 5 s wait for the new Hole row on a loaded box, before and after the blend preview.
- FILLET-RULES-FACE-PLANAR: a rule side takes planar faces only (the shared face-pick overlay); a cylindrical boss wall must be named through its feature.
- FILLET-RULES-TANGENT-OFF: "Tangent chain" off cannot stop OCCT's own propagation along G1 edges (kink < 0.1 rad), so the preview shows those chained edges in the hover brass; a truly unchained blend needs a split edge.
- RIB-DRAFT-PULL: a drafted Rib widens square to its line; Fusion also lets you pick the pull direction (a sloped gusset in a mold that opens upward).
- RIB-FOOT-FILLET: Fusion's Rib and Web dialogs also take a fillet radius for the foot; in Loft that is a rule fillet afterwards.
- RIB-WEB-SPLINE: a Web refuses a spline line (`rib_line_unsupported`); its offset sides are not exact. A Rib takes one.
- RIB-CURVE-PICK: a rib uses every line of its sketch; Fusion lets you pick some of them.
- RIB-ACTIVE-BODY: a rib joins the active body only, not a chosen one.
- RIB-PATTERN-REGROW: a patterned rib repeats the trimmed rib as built and does not re-grow to the walls at each copy (Onshape's "reapply").
- RIB-BOSS-HOLE: a web line drawn to the center of a boss with a blind screw hole also fills a strip across the hole. Kept literal for now: the preview shows it, and the hole can be placed after the web.
- RIB-WIDE-SLOT: a web wider than a top-open slot in a divider passes through and fills the next compartment.
- EXTRUDE-LINE-CONTACT: a rib that would only touch a boss or wall along a line is refused (`rib_line_contact`); Extrude still builds such a joint, an edge with four faces.
- SHELL-FILLETED-BYTES: an open box with its bottom edges filleted first and shelled after keeps its faces but not its edge order between processes (kernel/shell.py documents it); shell first, then round the inside.
- FILLET-RULES-PATTERN: faces made by a pattern belong to the pattern, so "ribs x floor" misses patterned rib copies unless the pattern feature is named too.
- FILLET-RULES-CARD-HEIGHT: at 1280x800 the rule section scrolls inside the card (two feature lists); a compact feature picker would keep the preview count above the fold.
- TYPED-RECT-OVERCONSTRAINED: a typed closed profile (four sides of 20 at 90°) stores a length on the closing side on top of the closing coincident, so a plain typed rectangle solves but shows the over-constrained warning; skip the closing side's length when the close lands on the start point.
- DRAFT-PREVIEW-INCLINED: the Draft ghost is drawn on the client from the pick mesh; it is exact for faces parallel to the pull and approximate for inclined ones (the kernel result can differ slightly).
- DELETE-CASCADE: Delete on a feature with dependents only opens the panel that names them; the server refuses the delete, so "delete with dependents" needs server work.
- HOLE-EXTRA-FORMULA: extra Hole drill points are clicked positions only; they take no X/Y fields or formulas, unlike the first point.
- HOLE-EXTRA-EXPRESSION: extra Hole points are stored as fixed world points, so they do not follow an expression-driven change to the first point or the body.
- SAVING-TAIL-EDITOR: a shortcut held during a save opens its editor when the save ends; if the evaluate is still in flight the new editor can show "Saving…" for a moment.
- QA-SEL4-LOAD: qa-sel4-verify "draft: OTHER prefix" and "a click on a DIFFERENT face" time out at 60 s under load 16 on the base commit too (reachability sweeps); not caused by this branch.
- TYPED-180-DRIFT: a typed 180° continuation of a slanted segment records no collinear/parallel, so it can drift when other dimensions change.
- TYPED-ANGLE-HV: a relative typed angle that lands on an axis is stored as H/V, so editing the reference segment later doesn't carry the new line with it.
- TAP-EDIT-SAFARI: `editsOnClick` reads `pointerType` on the click event; browsers that deliver click as a plain MouseEvent (older Safari) make a tap select only.
- OFFSET-SELF-CROSS: an inward offset deep enough that two non-neighboring offset curves cross (a thin U) is built, not refused; SolidWorks reports it. Check offset curves pairwise for crossings. Review: also outward (a spiral polygon offset 1.6-2.5 mm crosses); only the post-extrude body check catches it.
- OFFSET-EXPRESSION-WEB: the Offset panel takes a length, not an expression; the kernel evaluates `expression` on an offset (named and referenced like any dimension), so the panel could take `wall/2`.
- OFFSET-DRAG: an offset copy is fixed by the solve but can still be dragged in the sketcher (the next solve puts it back); refuse the drag as for projected entities.
- OFFSET-BIDIRECTIONAL: SolidWorks' Bi-directional and Cap ends options are not offered.
- PROJECT-FACE-GROWS: a projected face is stored as its edges, so an edge added to the face later (a fillet on the rim) is not projected; Fusion re-derives a projected face's loops.
- PROJECT-THIN-FACE: a 2 mm rim is narrower than the two edge pick corridors at fit zoom, so a face pick on it needs a zoom in; a face pick could win over edges where the pointer is on the face between two edges.
- OFFSET-LIP-TOPOLOGY: the lip's face/edge count (32/81 to 36/88, same volume, each deterministic) depends on the rim sketch's entity order and direction: how many inner lip sides merge with the shell wall below (LIP-SEAM-UNIFY). In the 36/88 form a fillet can pick the extra seam edges at z=35, and topology names change when entities are reordered.
- OFFSET-CHAIN-INDEX: `chain_from_seed` scans every curve per step (`offset_chain.py:184-213`), about 2.7 s at the 2000-curve cap; index the curve ends.
- OFFSET-STALE-SOURCE: an offset of a projected source that went broken follows the stale coordinates and reports ok; only the projection warns.
- OFFSET-OPEN-SIDE: an open chain offsets to the left of the clicked curve's stored direction, not to the cursor's side as in Fusion (Flip and the preview cover it).
- OFFSET-PANEL-HUD: the offset panel opens at the picked curve and can sit under the bottom HUD (coordinates, snap), where Flip cannot be clicked; clamp it inside the free viewport.
- FIT-2X-SLOW: at deviceScaleFactor 2 under a loaded runner a fit in the sketch never settled in 20 s; the 2x shot refresh of the lip spec times out before its fifth shot.
- LOFT-SCRIPT-OFFSET: loft-script's sketch API has no offset() for the new constraint.

- PATTERN-GRID-SOURCES: a pattern's sources are features only; bodies and faces as sources (SolidWorks' Bodies to Pattern / Faces to Pattern) need a kernel tool-recording path first.
- PATTERN-GRID-GHOSTS: a `features`-scoped grid still ghosts the whole BODY's silhouette at each instance (the CRAFT-11 known limit); the instance marks are right, the outlines are not.
- PATTERN-GRID-RING-GHOSTS: a circular pattern has marks but no ghosts; a rotated silhouette is the missing piece.
- DRAWING-PDF-SCRIPTS: the PDF's font covers Latin, Greek and Cyrillic; a title in another script (Chinese, Arabic) still prints boxes. The screen, SVG and DXF show it.
- DRAWING-RECOMPOSE-BLANK: every edit blanks the sheet to "Composing sheet" until the new one is drawn; keep the old one up (grayed, not editable) as SolidWorks does.
- DRAWING-SECTION-FULL-SHEET: on a sheet with no free spot at all an automatic section still lands on another view; the sheet check reports it and offers a size or scale that fits.
- PATTERN-GRID-CYL-SIG: a `cylinder_face` axis ref matches on axis line + radius; editing the bore's diameter re-resolves, moving the bore makes the pattern `subshape_unresolved` (no adjacency tier like edges have).
- PATTERN-SEED-NOTICE: saved docs with a pattern/mirror of a pattern/mirror now rebuild with the seed added, silently; a one-time notice on open is wanted.
- PATTERN-SKIP-INDEX: skip is keyed by index, so a skip past the count is ignored and flip/symmetric moves a skipped instance to the other side; the dialog should say so.
- PATTERN-AXIS-OWNER: a `cylinder_face` axis resolves against the active body, while an edge axis resolves against its owner body.
- PATTERN-NESTED-CAP: nested features-scope patterns compound their placed tools per level; cap the total placed tools, not only each level's count.
- DRAFTER-FUSED-NAMING: a rim on a face where a coaxial sketched bore fuses with a boss (not a Hole feature) loses its persistent name after a thickness edit, so its diameter/callout is flagged "reference lost" instead of following.
- DRAWING-INCH-TABLES: the thread schedule and the bend table stay in mm on an inch sheet.
- FIT-CLASS-GAPS: JS7 and coarser, and K6 and N7 up to 3 mm, are not offered (no second source, or two allowed roundings); such a size prints "(NO TABLE VALUE)".
- DIMENSION-MOVE-REPLACES: moving a dimension still appends a new one and deletes the old; the new PATCH would keep its id.
- DRAFTER-ALIGNED-SECTION: slanted (aligned) and stepped section lines are refused as section_plane_not_principal; SolidWorks offers both.
- DRAFTER-ORDINATE: no ordinate or baseline dimensions yet.
- DRAFTER-PRECISION-UI: `precision` is on the wire but the web has no field to set it, and there are no tolerances (±, limits) yet.
- DRAFTER-TITLE-BLOCK: the title block's fields are not editable (drawn by, material, revision).
- DRAFTER-LEADER-CAPTION: a leader can still cross a neighboring view's caption on a crowded sheet; the caption only moves below its own view's dimensions.
- DRAWING-CBORE-CALLOUT: a counterbore or countersink made by cuts (no Hole feature) is not called out as one: its Ø reads as its own blind hole and the bore below as a plain hole; a part mixing such holes with plain ones of the same Ø refuses the callout, since the count cannot say which; Hole features carry CBORE / CSK.
- DRAWING-CLEVIS-COUNT: a clevis pin bore through two ears (one axis, open air between) reads as one hole, which matches one drill pass; two separately drilled coaxial holes in the ears would read the same.
- DRAWING-CALLOUT-MISALIGNED: two walls drilled 0.005 mm out of line read "2X Ø6 THRU" (each wall is its own hole through open air), where one drill pass reads "Ø6 THRU"; more than 0.01 mm out is refused.
- DRAWING-CALLOUT-HALF-ARC: a hole made by a plain cut (no Hole feature) and later cut back to one arc of half a turn or less is not counted; on the solid it cannot be told from a half-round notch. Hole features are known by name and refuse.
- HOLE-POINT-NAMES: a Hole feature's points now have ids and drawings follow them, but its face names still count (`hole:<n>`), so a fillet or mate on a hole's face follows the renumbered neighbor after a point is removed.
- HOLE-POINT-IDS-IMPORT: `.loft` import does not repair duplicate hole ids in a hand-edited file until the hole is next saved; and a script that sends no ids, drops the first hole and adds one a pitch past the end reads as the row moving.
- SKETCH-ID-REUSE: a sketch reopened after its newest circle was deleted gives that id to the next curve drawn, so a drawing's dimension on the deleted circle moves to the new one (`nextIdIndexAfter`); never reuse an id.
- DRAWING-ASM-DIM-UI: assembly views print dimensions that come through the API, but the web cannot pick edges on them yet.
- DRAWING-SECTION-DIA-PLACE: a diameter picked on a sectioned bore's wall is placed at once, without the ghost to position it; it can be dragged afterwards.
- DRAWING-SECTION-CENTRES: hole centers cannot be picked on a section view (no center marks there); dimension to the walls instead.
- DRAWING-SHORTENED-EDGE: a model edge the section plane shortened, or that is partly hidden, cannot be dimensioned on that view.
- DRAWING-DXF-VALUE-LINE: in a DXF, a callout's value can still sit on its own leader line (text blanking is viewer-dependent there).
- SECTION-LINE-BOUNDS: a cut-line section's end points have no magnitude bound on the wire, so a far-off line from a script is accepted (it is redrawn across the view, but the plane offset is unchecked).
- DRAFTER-STACK-ORDER: stacked linears take lanes in authoring order, not shortest-inside as drafters stack them.
- NAMES-ECHO-422: a client holding a name read before the names rule (a control, bidi or line-separator character) and echoing it in a FeatureUpdate/PartUpdate gets a 422; reads now return the cleaned name, so only a stale cache hits it.
- NAMES-MORE-TYPES: InstanceName, FolderName, SheetName and VersionName do not refuse the names rule's characters yet (stored ones are already cleaned on read by `documents.db.StoredName`).
- NAMES-LOFT-HASH: a named version whose stored tree holds a pre-rule name exports cleaned, so re-importing that .loft reports the version as hand-edited (tree_sha256 differs).
- BODY-CAP-EXPIRED-TOKEN: an expired but validly signed token on a >4 MiB request to a 64 MiB route gets 413, not 401, so the web's refresh-and-replay never fires and a large feature PATCH after a laptop sleep fails once; `GatewayBodyLimits._signed_in` could decode with verify_exp=False (signature still checked).
- NAMES-WRITE-RAW: instance, folder, sheet and version names still accept control characters on write (stored raw, cleaned only on read), and a client can send them directly in a geometry/assembly/* body.
- BODY-CAP-ASSEMBLY-DEDUPE: an assembly request repeats each part's tree per instance, so 500 instances of a part with a 1 MiB imported STEP exceed the 64 MiB body cap; sending each part_key's tree once would make the cap a per-part bound.
- BODY-CAP-REVOKED-TOKEN: the 64 MiB tree tier checks the bearer token's signature and expiry before the body, not the session; a logged-out token can send one large body before its 401 (at most JWT_TTL_S after logout).
- PLUGIN-UPDATE-OFFLOOP-MEMO: a tree read still validates every custom row several times (once per `_to_response`, per dry run, per warning); a per-request load cache would cut the remaining cost of a cold Update all (2.7 s for 15 decks, profiled) roughly in half, but loaded envelopes are mutable pydantic models, so it needs a frozen copy or proof nothing mutates them.
- PLUGIN-UPDATE-OFFLOOP-POOL: each request queued for an expansion thread keeps its DB connection and FOR UPDATE lock, so a burst of 34 waiting or running can exhaust SQLAlchemy's pool (15) and turn ordinary GETs into pool-timeout 500s instead of a clean 503.
- PLUGIN-UPDATE-OFFLOOP-HOSTS: Update all re-frames a host once per opening it updates (B7's front wall 3 times, with its roof each time), most of B7's 2 s; re-framing each host once after its openings would need the per-opening refusal kept.
- PLUGIN-UPDATE-OFFLOOP-JOB: an Update all that cannot finish in 8.5 s is refused (503 `documents_over_budget`, nothing written) rather than run as a job with progress; if a real house hits it, make it a polled job as Fusion shows Compute All.
- REGION-BODY-REFS: a New Body multi-region extrude's or revolve's bodies after the first are not features, so Objects To Cut lists, Boolean operands and body renames (all keyed by a feature id) cannot name them yet; `cut_bodies: "all"` still cuts them.
- REGION-BODY-MIRROR: a features-scope mirror of a New Body multi-region extrude or revolve reflects nothing (its tool record names one body).
- REGION-SPLIT: crossing or touching sketch loops are refused for an add; Fusion splits them into their smaller closed areas.
- EXTRUDE-REGION-SELECT: an extrude cannot pick some of a sketch's regions; every closed region extrudes (Fusion picks profiles one by one).
- ISLAND-IN-HOLE: a closed loop inside a hole of another region is refused rather than extruded as its own region.
- TO-NEXT-SCOPED-CUT: a To Next cut with narrowed Objects To Cut still stops at bodies outside that scope.
- EXTENT-TRIM-NAMES: a To Face or To Next extrude whose end is tilted or curved trims its prism and names none of its faces yet (a square end keeps the blind extrude's names).
- EXTENT-NEXT-MULTI-FACE: To Next refuses a profile whose next faces are at different depths (several steps under one profile); SolidWorks ends each part of it on its own face.
- EXTENT-PREVIEW: the Extrude ghost and depth gauge are hidden for Through All, To Next and To Face (the kernel measures those ends against the bodies); Fusion previews them.
- CEILING-REORDER-NONSTRICT: a reorder that puts a `loft.ceiling` above an Interior wall keeps the wall's stale members until rebuild, which then flags them with CEILING-ORDER's refusal; the reorder itself is not refused (reorders re-expand non-strictly).
- CEILING-STAGGER: B7's ceiling has every course's end joint on the one joist at X 145.5 (the only joint two 4x12s across 277 in can share); GA-216 staggers end joints a joist apart where the room allows.
- CEILING-SYSTEM: ceiling board lists under Walls with the wall gypsum (one Drywall group would read better, as a quote groups it); its product is its own line.
- CEILING-HIP: `loft.ceiling` refuses a hip, which frames no ceiling joists yet (CEILING-JOISTS-HIP).
- GYPSUM-WALL-FIRST: a wall's gypsum runs up to its top plate's top and the ceiling stops at the board's face; crews hang the ceiling first and butt the wall board under it, so each ceiling edge is 1/2 in short of the framing it would bear on.
- ROOFING-RAKE-LIP: the 1x6 rake board (3/4 in) cut into a 5/4 corner board leaves the board's outer 1/4 in standing up to the plate in front of the rake's foot; a 5/4x6 rake with a sided wall would sit flush.
- ROOFING-BUNDLES: starter and ridge cap are bought by the whole foot; yards sell them by the bundle (about 100 ft of starter, 25-33 ft of ridge cap), as Chief's materials list can.

- SIDING-TYPED-CORNERS: a typed (line) wall 1.5.0 is sided end to end with no corner boards; only outline walls trim their outside corners.
- SIDING-INSIDE-CORNER-TRIM: an outline's inside corner gets no trim; its two sidings close it with a 5/16 x 7/16 in slot.
- KERNEL-FAR-CUT-ISLANDS: the far-origin profile classifier fix (SIDING-TRIM) changes how stored CUT sketches with nested loops more than ~300 in from the origin rebuild: the island is now kept, a correction (the old rebuild wrongly cut it away). Release notes: say so.
- KERNEL-HOLE-POKE-TOLERANCE: a profile's inner loop that pokes out of its outer loop by under 1e-4 mm now counts as contained (the 2D classifier's ON state), where it was refused before.
- SIDING-FC-MASS: fiber-cement lap is a flat 5/16 in slab at 75 pcf, about 1.95 lb/ft² of wall, roughly 15% lighter than James Hardie's 2.3 lb/ft² (the laps' overlap is not modeled).
- UPDATE-DRYRUN-PICKERS: an update offer's dry run checks the feature and its host only, not its pickers or the tree after earlier updates in the same Update all.
- UPDATE-CABINETS-REFUSAL: a cabinets 1.0 -> 1.1 update that 1.1 refuses (a run past a partition) only surfaces as an Update all skip, with no preview on the row.
- DECK-RESIZE-STAIR-REFUSAL: on `loft.deck` 1.3.0 a deck edit that leaves a stair past the edge (narrowed under it) now refuses the deck write, naming the stair; before 1.3.0 the stair alone failed.
- TREE-BOUND-1500: SECOND-FLOOR raised MAX_TREE_FEATURES 1000 -> 1500 (B7 two stories is 1 078, evaluated in 57 s cold, 708 MB, a 1.22 MB request); 1500 is about 80 s under the gateway's 90 s GEOMETRY_TIMEOUT_S, so a three-story or sided and finished two-story house will meet it again.
- YARD-ORDER-CSV: the yard order (HOUSE-DRAWINGS) prints on the sheet only; the cut list downloads as CSV, and a yard would take the merged order the same way (Chief exports its Materials List to CSV).
- STAIRS-RISER-VOID: closed risers start on top of the tread below, leaving a 0.75 x 1 in void behind each tread's back edge, over the seat, under the riser board.
- STAIRS-LANDING: a deck stair's stringers bear on grade with no landing pad or footing (DCA6 asks for one), and its handrail posts stand on grade unanchored.
- STAIRS-INTERIOR-RAIL: a free stair's handrail stands on posts (the top one as tall as the rise + 36 in); an interior stair beside a wall would take wall brackets.
- STAIRS-GUARD: open sides over 30 in up only warn (`stair_guard_required`); the stair frames no guard of its own.

- SLAB-PRICE-DOWNGRADE: migration 0027's downgrade deletes the foundation prices without bumping price_books.version, so an open draft's If-Match still matches (0025's downgrade does the same).
- CASEWORK-HARDWARE-MATERIAL: hinges and slides are keyed to steel_1018 in the price book, so a book cannot price a nickel or zinc hinge apart.
- CASEWORK-FRONT-GRAIN: a drawer front's plywood grain is fixed vertical, like a door's; many shops run it across.
- INTERIOR-WALLS-READ-PLAN: outline.read_plan now drops dangling lines for wall, roof and floor 1.1-1.3 too, so an outline sketch with a stray line reads where it used to be refused.
- ci-apt-debs: a warm dpkg -i failure falls back to apt and never re-seeds, so that key stays slow until the image changes.
- OPENING-NEARER-LOFT-IMPORT: a hand-made .loft storing measure_from "nearer" keeps it on import (refresh_expansions does not settle), so the opening floats with the wall until the next edit settles it (loft_file.py:131).
- OPENING-REFUSAL-FRAME: the end-stud refusal message gives positions from the wall start even when the opening is measured from the end or center (wall.py:601).
- OPENING-MEASURE-SWITCH: changing Measured from in the dialog moves the opening; Revit converts the distance so it stays put. Frontend follow-up with the both-ends readout.
- BARE-UNIT-SURFACES: `expression_bare_mm` rides on `FeatureResponse.formula_warnings` and `PartParametersResponse.formula_warnings`, but the web shows it (with "Read as in") only on a feature editor's field; the parameters table, sketch dimensions and the feature tree do not show it yet, and the sketcher's echo still reads a bare term as mm until the save writes the unit.
- BARE-UNIT-COMPARE: `min`/`max`/`atan2` arguments compared with a length also take the part unit (`max(wall, 3)` is stored as `max(wall, 3 in)`), one step past the spec's added/subtracted rule, because a bare 3 there is the same silent mm.
- BARE-UNIT-SAME-TEXT: a sketch dimension typed with exactly the text of an older unfixed dimension in the same sketch is kept as typed (a dimension has no id, so "left as stored" matches by text) and carries the warning.
- BARE-UNIT-SAME-EDIT: one edit that changes a legacy dimension and adds a new one with the same text leaves the new one reading mm; the text match also ignores length vs angle.
- BARE-UNIT-LIST-POINTERS: list params are matched by pointer position, so a reorder counts the moved formulas as entered and writes the unit into them.
- BARE-UNIT-DISPLAY-NOISE: `storedLengthInput` can show a formula's value as 6.000000000000001 in the editor's form.
- BUILD-MIXED-ICONS: at the band's mixed tier Wall and Deck share an icon with no label.
- OPENING-FOAM-PRICE: an insulated header's XPS foam (opening 1.5.0, "Two plies, foam between") is drawn and listed by size but unpriced: no foam sheet product exists at a header gap's 2-1/2 or 4-1/4 in.
- OPENING-UPDATE-RETRY: on a stale tree_version the web silently retries an explicit-id update once.
- OPENING-UPDATE-GW-TEST: the gateway test echoes /plugin-updates as UndoRedoRequest, so only the empty-list 422 covers its feature_ids check.
- DECK-FOOTINGS-SYSTEM: `classify_body` sends every concrete pour to Foundation whichever plugin poured it, so a pour a future plugin wants under its own system cannot be.
- DECK-FOOTINGS-STANDOFF: the post base's standoff is not modeled; the post still runs from grade (Z 0) to the beam, where an ABU66 raises it about 1 in.
- DECK-FOOTINGS-OVERHANG: a corner pier (Ø16 under a post centered 2.75 in from the end) overhangs the deck's edge in plan by 5.25 in; Chief steps the end posts in.
- DECK-FOOTINGS-LAZY-IMPORT: `group_pieces` imports `cut_list_foundation` (and `cut_list_casework`) inside the function to break the module cycle.
- DECK-FOOTINGS-GALV: post bases are priced as `steel_1018`, casework hardware's steel; a galvanized-steel library material would name them truly.
- OPENING-SHEET-MEMBERS: CUT_TO_SIZE_PLUGINS sends any window/door sheet-good member to Walls with no panel gap; implicit for future opening members.
- FOUNDATION-INSTANCE-POURS: each copy of a placed part is rounded as its own delivery, which over-orders many small identical pads placed as instances.
- FOUNDATION-SAME-NAME-POURS: pours from separate features with the same member name share a line but round separately; untested.
- FOUNDATION-VENT-MATERIAL: vents and access doors carry steel_1018 as a placeholder; real units are plastic or galvanized.
- CEILING-JOISTS-SILENT-NONE: a hip or typed-bearing roof set to joists beside each common frames none and says nothing.
- CASEWORK-B10-PARTITION-ENDS: the corner tests assert exact run ends only on e1-e4; on partition faces they prove no overlap but not that a run reaches the corner.
- CASEWORK-B10-INSIDE-CORNER: `_finished_span`'s inside-corner branches are untested (B10 is a rectangle).
- E2E-ASSEMBLY-FLAKE: assembly-joint-motions.spec.ts:190 failed once on CI (batch48, assemblyFlow.ts:270 row not found) and passed 8/8 locally on base and tip.
- CASEWORK-FACE-INPUT: 1.1.0's Face input shows for a wall too, where it is ignored (a wall's run is on its inside face).
- CASEWORK-PARTITION-NAME: the run-past-a-partition refusal names "partition e6" by its line id, as the partition refusals do, while the form lists it as "Partition 2".
- CASEWORK-MEASURE-LABELS: on a partition the cabinets form still reads Measured from "Wall start" / "Wall end" (the partition's start and end).
- PIECES-REBAR: the Pieces total still counts a rebar line's runs, bought in sticks rather than Each.
- GABLE-THROUGH-CORNER: a through end wall's gable OSB stops at the framing's corner, so above the plate a 7/16 x 7/16 column is left open beside the eave wall's corner rip (B7 turned; not B7).
- GABLE-RIDGE-PARTIAL: a gable stud partly under the ridge board is cut square across its full width at the board's underside, leaving a gap under the rafters beyond the board (no B7 stud is under the ridge).

- SKETCH-LINE-ANGLE-WHEN: the L / ∠ cells arm after the end click (type 450 Tab 73 Enter then); keys typed BEFORE the end click stay the X / Y point cells (G2, sketch-line-length-tab), whereas Fusion's box takes length and angle mid-drag. Founder to decide whether the mid-drag keys should become L / ∠.
- SKETCH-LINE-ANGLE-ZERO: the angle cell takes (0, 180) as `AngleConstraint` does; 0 or 180 is refused with a message rather than becoming Horizontal (or Collinear to the previous segment), which Fusion does.
- SKETCH-LINE-ANGLE-WIRE: the angle-to-axis dimension is the existing `angle` constraint against the `x-axis` datum line (no wire change); planegcs holds 450 at 73° to 3e-14° with 0 DOF. A typed angle drops the inferred H/V on that line. No document angle-unit setting exists; the cell reads degrees.

- SKETCH-3D-ARCS: a 3D sketch holds points and lines only; Fusion and SolidWorks also draw arcs and splines in 3D, and there is no angle dimension (a typed coordinate covers the bike).
- SKETCH-3D-PREVIEW: the 3D sketch editor draws the points as typed; a dimension moves them only after Create/Save (the server solves; there is no client-side 3D solve as there is for 2D).
- SKETCH-3D-FORMULAS: 3D sketch dimensions take numbers, not parameters or formulas (pointers into `constraints` are refused, as for 2D sketches, and a 3D dimension has no `expression`).
- SKETCH-3D-STAY-STEP: Pipes on the splayed chain stays move 4e-5 mm (centroid) and 0.05 mm^3 through a STEP round trip, the build123d twin identically (OCCT re-approximating oblique tube-tube faces), so the golden pipes only the main triangle; the stays are checked against the twin in tests.
- SKETCH-3D-SEAT-STAY-VOIDS: piping the seat stays as rings into the seat cluster closes three internal voids (a correct union of ring tubes); a real frame copes the stays, which needs the cope cut (bike.md, not reached).
- SKETCH-3D-EDIT-VERTEX: editing a 3D sketch that is not at the tip offers no model-vertex snaps (the overlay is the tip body's); origin and earlier sketch points are offered.
- SKETCH-3D-FIT: Fit (0) frames the body, not a 3D sketch alone, so a skeleton drawn before any body can sit off screen (the 2D sketch's bike.md finding); the editor's Join buttons reach points out of view.
- SKETCH-3D-SWEEP: a Sweep's path is still a whole 2D sketch; a 3D sketch's lines are a path for Pipe and Plane Along Path only.
- SKETCH-3D-SCRIPT: loft-script has no `Part.sketch_3d` yet; a script builds one through the raw feature API.
- TIMBER-CLEARANCE: joints are line to line (tenon = mortise, peg = hole); hsbCAD and Cadwork offer mortise-depth and width clearances and a drawbore offset, which a shop sets before cutting.
- TIMBER-OPPOSED: an inner bent's post takes two girt tenons at one height, each shortened to half the post less 1/4 in (3.5 in an 8x8); framers also stagger the girts or house them, which the plugin does not offer.
- TIMBER-PEG-PROUD: pegs are cut flush with the post faces (B6's 7.5); real pegs are left proud and trimmed, so a peg cut list would add an allowance.
- TIMBER-BENTS: at most 8 bents (44 joints, ~570 features, an 11 s build); the 1 000-feature tree bound, not time, is the limit beyond that.
- TIMBER-BODY-SPLIT: a frame's bodies weld into one mesh component in the viewport (tenon corners are mortise corners, peg circles are hole circles), so the Bodies panel cannot hide a post to show its mortise; the evaluate payload carries no per-body face ranges.
- TIMBER-SPECIES: the frame defaults to Douglas fir-larch (`dfl_lumber`), whose density is NDS's kiln-dried value; timbers are sold green and weigh more until seasoned.

- WALL-UPDATE-REBIND: re-pinning a 1.0.0 wall or deck to 1.1.0 renames every member, so it is a 409 while any member is referenced; 1.1.0 keeps 1.0.0's (role, index) for the same inputs, so documents could rebind the references in the same step (Onshape's update badge). No pin-update UI exists yet.
- ROOF-PICKER-SUPPRESS: suppressing a wall a roof picks does not run the roof's referenced-member check (a write to the wall does, ROOF-MEMBER-RENUMBER); the roof then fails at rebuild, as before.
- MEMBER-NAME-WIRE-TEXT: `loft_wire.plugins.MemberNameField`'s description names wall and deck 1.1.0 only; loft.roof 1.3.0 names members too (text only, regenerates contracts).
- HOLE-ACTIVE-BODY: the Hole feature (and the on_face datum) resolves the picked face against the ACTIVE body, the last one built, so on a framed part a hole on a stud face is `hole_off_body` or cuts the last member; Fusion's Hole cuts the picked face's body. The renumber goldens use a Boolean subtract naming the stud.
- BOOLEAN-EMPTY-CUT: a Boolean subtract whose tool misses its target removes nothing with no error or warning (how 1.0.0's renumbered hole vanished); SolidWorks' Combine reports a tool that does not intersect.
- WALL-GUARD-STRICT: the 1.0.0 guard compares a referenced member's placement, so a 1.0.0 joist that only lengthens (a deeper deck) is refused too; an ordinal id cannot tell growth from a renumber.
- HOLE-SCOPE-UI: `scope_bodies` (a through-all Hole's Feature Scope) is wire and kernel only; the Hole dialog has no body list yet (SolidWorks' Feature Scope box).
- HOLE-SCOPE-LIST: the Hole's Feature Scope lists every body of the part (64 rows on a framed wall, scrolling); SolidWorks picks scope bodies in the viewport.
- HOLE-SCOPE-REPEAT: a pattern or mirror of a scoped Hole repeats its bore in the owner body only, not in the scoped bodies.
- CUT-LIVE-LIST: a new cut's Objects To Cut lists its bodies only once it is built (Edit); Fusion lists them live while the dialog is open, which needs a draft evaluate. The same gap: a narrowed cut's Edit lists only the bodies it cuts, so a body left out comes back through "Cut every body it meets", not a row.
- CUT-SCOPE-REPEAT: a pattern or mirror of a cut that met several bodies repeats it in the active body only (as HOLE-SCOPE-REPEAT).
- CUT-ACTIVE-AFTER: a cut that does not cut the active body makes the first body it cut active (the Hole's owner rule), so a following merged add fuses there.
- CUT-LEGACY-UPGRADE: a cut saved before Objects To Cut keeps the active body; its dialog offers "Cut every body it meets", one cut at a time.
- CUT-PLUGIN-CUTS: plugin expansions (`loft.twisted_prism` cut) still emit cuts without `cut_bodies` (active body); changing that is a plugin version bump.
- OWNER-SCAN-MOVED: the owner screen shortcuts an exact match only; a pick that resolves at the named or durable tier still scans every body (0.16 s at 200 boxes).
- MULTIBODY-FILLET: a fillet, chamfer, shell or draft with picks on two bodies is refused (`subshapes_on_several_bodies`); Fusion applies one fillet across bodies.
- REF-BACKFILL-MULTIBODY: the name backfill reads only the active body, so a stored pick on another body stays unnamed (safe: it never names a wrong face).
- MULTIBODY-ACTIVE-REFS: sheet-metal flange/hem/relief edges and body-scope pattern/mirror still resolve on the active body, not the owner of the pick (sketch projection follows the owner since CUT-OBJECTS-TO-CUT).
- B2-E2E-INTERFERENCE: a part has no interference check (only assemblies have Clash), so a building's members cannot be checked for overlap in the UI; SolidWorks' Interference Detection and Fusion's Interference both run on a multibody part.
- THUMB-WARM: thumbnails render on first library view, not on save; Fusion renders at save. A warm after the modeler leaves the editor would hide the first-view wait.
- THUMB-GRID: the registers show 48 px thumbnails in a list; Fusion and Onshape also offer a grid view with large tiles.
- THUMB-ASM-PARTIAL: an assembly with any component that fails to build shows the placeholder rather than the components that did build.
- PIPE-VIEWPORT-PICK: the Pipe path is picked from a list of sketch curves (plus preselected model edges); Fusion also picks sketch curves in the viewport.
- PIPE-SECTIONS: only circular (and hollow) sections; Fusion's Pipe also has square and triangular sections and a partial "distance" along the path.
- PIPE-PATH-PLANE-SPLINE: a Plane Along Path on a spline or a curved model edge is placed by the server only, so the client does not offer it as a sketch plane until it can place it.
- PIPE-MATRIX: `pipe` is exempt from the composition matrix (CUT_ROW_EXEMPT / CATALOGUE_EXEMPT, allowlist +3) on the grounds that sweep_cut covers its funnel; a `pipe_cut` row would remove the exemption.
- ASM-SUB-FLEXIBLE: sub-assemblies are rigid only; SolidWorks' flexible mode (the wheel's own revolute still turning inside the bike) is not built.
- ASM-SUB-BALLOONS: each part inside a sub-assembly draws its component's balloon, so a two-part wheel shows "1" twice; Fusion shows one per component.
- ASM-PAT-PARAMS: assemblies have no parameter table, so a pattern's count / spacing / angle expressions are arithmetic with units only; Fusion's user parameters drive them.
- ASM-PAT-HOLE-SET: "On holes" takes every circle of the seed hole's radius on its face, not the holes of one hole feature (two same-size hole features on one face are one set); SolidWorks picks the feature.
- ASM-CLASH-PATTERN-PREVIEW: Check interference while a Pattern or Mirror is pending measures the saved assembly, not the previewed copies (a pending Joint is measured as shown).
- ASM-MIRROR-EXPORT-STATE: a component mirror that places nothing is flagged on its row only; the export strip still reads Ready (patterns show there).
- ASM-SUB-PAT-WARNING: a pattern warning inside a sub-assembly (a seed in no hole) does not show in the parent; a failed pattern does.
- ASM-PAT-SEVERAL-WARNING: "Each hole gets two bolts" overstates when the second plate is turned about one shared hole (only that hole gets two), and is missing when the bolt fills half the second plate or less.
- ASM-PAT-MOVE-PREVIEW: a Move preview of a pattern's seed leaves its copies in place until the commit.
- ASM-PAT-RECT: a linear pattern runs in one direction; Fusion's rectangular pattern has a second direction and SolidWorks a sketch-driven pattern.
- ASM-IC-NESTED-MENU: Edit in Place is offered for top-level parts; a part inside a sub-assembly resolves through its occurrence id (tested), but the tree offers no menu for it.
- ASM-IC-SUB-CONTEXT: a link resolves only when its own context assembly is evaluated; a link made in the carriage sub-assembly keeps its last values while the stage is evaluated. _Decided 2026-10-16 (delegated by founder to product-manager):_ keep the own-context rule — SolidWorks does this and Fusion updates an assembly context only in the design that made it (sync on demand), so neither re-resolves through every parent; close unless the stage shows a link as out of context without saying where to open it.
- ASM-IC-COPIES: documents refuses a link to a pattern copy (its occurrence is not stored), although geometry would resolve one.
- ASM-IC-BREAK-ALL: Break link works one sketch selection at a time; SolidWorks' External References dialog lists and breaks or locks every reference of a part.
- ASM-IC-WRITE-RETRY: a failed in-context write-back is only logged (the next committed evaluation rewrites it, since the stored value still differs); it is not retried or flagged to the user.
- ASM-IC-UNDO: undo/redo can restore an older last-resolved value; it is corrected by the next committed evaluation of the context assembly, not at the undo itself.
- ASM-PAT-STALE-BOUND: a hole pattern's count is stored at write for the write-time bound of the assemblies above it; when the part later gains holes that stored count is stale until the pattern is rewritten. Geometry refuses any tree that then places more than 500 parts (typed `assembly_too_large`, before per-part work), so the stale count is a late refusal rather than a hang. The gateway could re-count on every write to an ancestor.
- ASM-SUB-TREE: the component tree lists a sub-assembly as one row and cannot be expanded to its parts (Fusion's browser can).
- ASM-SUB-DRIVE: dragging or driving a joint whose moving side is a sub-assembly is untested (the e2e joins a part onto a grounded sub-assembly).
- ASM-SUB-LIMIT-RACE (77884a3 review): part inserts take no per-owner advisory lock, so two concurrent inserts into different assemblies of one tree can push it slightly past 500; the top assembly then 422s on evaluate/BOM until an instance is removed (recoverable, nothing lost). Also add a query-count test for an insert into a sub-assembly many assemblies contain.
- ASM-PAT-HOLE-PERF (303f000 review): the groove check (`Face.is_inside` per coplanar face, patterns.py:357) is quadratic: one evaluate of a counterbore grid takes 0.14 s at 25, 2.1 s at 100, 28 s at 400; test only level faces whose bounding box holds the center. A tube flush inside a larger hole still counts the outer groove rim, and a flush pin body over a hole drops that hole (untested).
- ASM-IC-WRITE-STALE (8265fe9 review): write-back does not compare part tree versions, so an older in-flight committed evaluation that finishes last can store a curve from an older version of the referenced part (until the next committed evaluation; out-of-context rebuild only); send and compare each part's `tree_version`. No test proves the browser's `buildEvaluateAssemblyRequest` passes the gateway's match, so client/server drift would silently stop write-back: add a parity test or an e2e asserting a value was written.
- ASM-FAILED-PART review (79e6727): the API export gap was ASM-FAILED-PART-API (done). A timed-out pick overlay is cached with `staleTime: Infinity` and the request is not aborted (holds an admission slot); a top-level part with a missing tree gets no failure entry. Bike round 2's BIKE2-DRAWING-BOM-LEVEL and BIKE2-NO-MIRROR-COMPONENT are Next items; minor: revolve axis "Z" vs pattern "z", a second Drawing click silently makes "drawing 2".
- DRAWING-AUTOSCALE review (bd9416b, 31bec29): `resolve_view_anchors` drops the title-block shift if any auto-placed standard view lacks `clear_title_block`, so a loft-script user adding a standard view to a laid-out sheet moves the arrangement back (no UI path today); the 0020 migration test does not check the server default on an ORM insert without a value. _Decided 2026-10-16 (delegated by founder to product-manager):_ keep all three — issues stay off the sheet and in the check strip, as Fusion and SolidWorks never print warnings onto a drawing, and export shows the issue count beside the button with no extra confirm; Auto at 2:1 for small parts is the ISO 5455 enlargement a SolidWorks auto-scale picks; the first-angle bike at 1:50 on A4 is right, because a fixed sheet size wins over scale and the user picks A3 for 1:20.
- ASM-FAILED-PART-API review (a992b8d): `part_name_of` names a part whose first bodiless occurrence is a sub-assembly pattern copy "X (2)"; the header truncation loop re-serializes per dropped part (quadratic, bounded by the instance cap); SheetIssueStrip gives no Open part button for a failed part without `part_document_id` and two same-named ones share a React key; the web could read `EvaluateAssemblyResult.omitted` instead of folding rows in `partFailures.ts`.
- PLUGIN-CAP review (380836d): a tree over the cap (reached through undo, or stored before the fix) still exports a .loft through `refresh_expansions`, and that file (or a version saved from it) is then refused on import/restore, with the whole import refused if any one version is over; `_check_vanished_members` and `check_members_authorable` run on writes only, not on undo/redo (with PLUGIN-UNDO-CAP). Process: the PLUGIN-REGISTRY builder pushed a338197 unreviewed against its brief; reviewed after the fact (blocking cap bug fixed in 380836d).
- TOOLBAR-MORE review (864f857): a verb letter pressed while a group's ▾ menu is open starts the command but leaves the menu open (Flyout.tsx ~180; close on command start or band lock); "Plane along path" is gated on `canPipe` (a path sketch) while its requirement line says "a sketch curve or edge", so a body-only part can't enable it from edges; `openCreatePlaneAlongPath` ignores preselection seeding.
- PERF-STEP1 review (bafa5f9): with faces keeping their TShapes, the "exactly one holder kept the original shape" naming rule settles more often, so picks that used to fall back to the geometric tiers may now resolve by name — correct, but untested on old saved parts; add a stored-part fixture check.
- AUTH-PROXY review (3d70fc6): OPERATIONS §7 should say a CDN/proxy in front of nginx puts everyone back in one bucket (nginx overwrites XFF) and that uvicorn's FORWARDED_ALLOW_IPS (default 127.0.0.1) applies before TRUSTED_PROXIES; after the 30 s cache expires concurrent auth requests each resolve `web` (single-flight it); log/audit lines that record a client address must use `client_address()`.
- ASM-MIRROR review (70ed729): the symmetry check costs up to 3 axes x 2 booleans per unique part/sub-assembly with no time cap; an OCCT boolean that returns an empty result without raising reads as gap 0 (symmetric) — validate the result; a sub-assembly is checked only as a whole, so a left/right pair inside it is copied, not reflected per arm (combined geometry still correct). Copy symmetry also: a part symmetric only about a plane off its local axes is flagged.
- LAYOUTISSUE-AT: `ComposedLayoutIssue.at` (the banner anchor) is still on the wire although nothing stamps issues on the sheet since BIKE2-DRAWING-SCALE; drop it or give it a reader.

- LINE-ENTRY-TAB review (90db343): a Tab left in a circle's drag box survives a click/canvas-Esc and refuses the next circle at the same center ("10" Tab, later "100"; clear `tabbed` on draft change); "W" Tab "/2" is refused as a second value without saying why; the error text overlaps the X AXIS label.
- PLUGIN-CAP: a custom feature's effective size cap is the part's 1,000-feature tree bound counted after expansion (RESEARCH §23); the wire's per-plugin `MAX_PLUGIN_EXPANSION` (5,000) is moot under it and could drop to 1,000 in a wire change.
- PLUGIN-UNDO-CAP: undo/redo restores a prior tree state without re-checking the expanded bound (each state was within it when written); an overflow would surface only as the evaluation's `plugin_expansion_too_large`.
- PLUGIN-UI-BAND-1280: the Build group fills the command band at 1280: Export's format codes now shed to icons there (tooltips keep them), and the next tool or group needs the band's "more" flyout (`toolbar-overflow.spec.ts` point 4).
- PLUGIN-UI-ICON: the manifest has no icon, so every plugin tool and tree chip wears one generic custom-feature glyph; an `icon` key from the design glyph set is a wire change.
- PLUGIN-UI-MEMBERS: member rows are read-only labels; picking one does not select or light that member's faces alone (the custom row lights all of them), and the missing-plugin e2e stubs the catalog rather than importing a `.loft` from another server.
- APEX-BUTTONS: Extrude and Revolve enable with only an apex (point-only) sketch present; clicking does nothing.
- APEX-SWEEP-PATH: `defaultSweepPathId` and the sweep path picker still offer apex sketches (the kernel refuses with a typed `PathEmptyError`).
- APEX-OTHER-LISTS: the BaseFlange editor and the revolve axis map still list apex sketches (typed kernel refusal, no crash).
- LOFT-IMPORT-TWIST: a crafted `.loft` can still import a NEW twisted extrude; the import skips the `extrude_twist_deprecated` check by design, so legacy files keep loading.
- BACKFILL-GIVEUP-ACTIVE: an actively editing user can stale three backfill runs and give the part up; unnamed picks then wait for a `--part` sweep.
- BACKFILL-JOURNAL-TRIGGER: the `gave_up` journal row stores the reason in `trigger` (elsewhere open/sweep); give it its own column.
- BACKFILL-FAILURE-VERSION: `POST /ref-names/failure` ignores the body's `tree_version`, so a late report counts against the current version.
- BACKFILL-MULTI-REPLICA: the `in_flight` dedupe is per gateway process; with replicas only documents' backoff limits duplicates.
- CARRY-REF-ANCHOR: `carry_ref_names` matches on signature only, not the ref's `feature_id`; a ref moved to another anchor with an identical signature inherits the name (untested).
- CARRY-REF-DUP-SIG: `known.setdefault` keeps the first name when two stored picks share a bare signature; nothing asserts signatures are unique.
- CARRY-REF-BROAD-EXCEPT: `update_feature` wraps the registry load in `except Exception`; narrow it to validation/migration errors.
- CARRY-REF-NO-EXPIRY: the carry never expires; a backfill-named pick a user strips by hand (same signature) gets its name back on every save.
- FEATURES-IMPORTS-BACKFILL: `features.py` now imports `documents.ref_backfill`; new coupling, no cycle today.
- DUPLICATE-NAMES-NULLED: `duplicate.py:98` nulls hashed topo names in assembly and drawing duplicates, where part ids don't change, so those copies lose the named tier needlessly.
- `.loft` version feature ids that exist only in another part's versions or undo ring pass the import id check, giving a 409 on restore or a 500 on the other part's redo (LOFT-VERSIONS review).
- The feature-id check in `documents.versions._version_state` is not atomic, so a concurrent claim of an id gives a 500 instead of a 409 (LOFT-VERSIONS review).
- On SQLite, racing version saves give a 500 (unique seq) because FOR UPDATE is ignored (LOFT-VERSIONS review).
- Accounts have no display name, so a version's author is an optional, unverified name the client sends; add an account display name and record that instead (LOFT-VERSIONS).
- UNDO-ROLLBACK-BAR: moving the rollback bar is not an undo step, so Ctrl+Z after it takes back the last edit (redo returns it); documented as deliberate in `documents.history`.
- MATERIAL-STALE-RETRY: after a version conflict the material picker re-sends the whole assignment it had on screen, replacing a material another window just set (undo brings it back); plan it from the fresh part, as `saveAppearances` does.
- VERSIONS-SAVE-NULL-VERSION: usePartVersions.ts:118 sends `expected_tree_version: null` when the tree hasn't loaded, so the server skips the version check.
- CTRL-S-OTHER-MODALS: Ctrl+S inside other modals (delete confirm, shortcut sheet) still opens the browser's Save page.
- An aligned `point_distance` between two points drawn coincident reads `conflicting`: planegcs P2PDistance has no gradient at zero, so the solve cannot pull them apart (review of 564aa68).
- An impossible pair of a point-line and an aligned point distance reads `diverged` with no constraint named, so the sketcher cannot flag which one to remove (review of 564aa68).
- No image scan covers the pulled SeaweedFS (or postgres/redis) image; a weekly trivy scan of the shipped and pulled images (plus `pnpm audit` / pip-audit) would catch advisories without reddening unrelated commits.
- OBJECT-STORE-EXTERNAL-PROFILE: with an external `S3_URL` the bundled seaweedfs still boots and geometry still waits on it; a compose profile could skip it (review of the SeaweedFS swap).
- OBJECT-STORE-ALIASES: drop the deprecated MINIO_ROOT_USER / MINIO_ROOT_PASSWORD / MINIO_PORT compose fallbacks and LOFT_MINIO_SMOKE after the next release.
- `scripts/e2e.sh` with a non-default `GATEWAY_PORT` still proxies Vite to :8000 unless `GATEWAY_ORIGIN` is also set, so every spec fails at register with a 500.
- PARAM-FIELD-KIND: a driven field's unit comes from its name (`*_deg` angle, `*_mm`/x/y/z/radius length, `k_factor`/`relief_ratio` unitless, ints whole); a new float field named otherwise cannot take a formula until listed in `loft_wire/feature_expressions.py`.
- PARAM-SKETCH-SYNTAX: a sketch dimension whose formula does not parse is still accepted at write and reported by geometry as `sketch_invalid`, as before step 4; only names it cannot resolve are a 422.
- PARAM-PUT-OUT-OF-RANGE: a parameter PUT that drives a feature out of range is accepted; the feature keeps its last good numbers and goes sick on evaluation (Fusion's behavior), rather than the PUT being refused.
- PARAM-SKETCH-TYPO-422: a sketch dimension formula naming an unknown name (a typo, not a parameter) is now a 422 `expression_unknown_name` at save instead of a `sketch_invalid` at rebuild.
- PARAM-INT-REF-FIELDS: an int formula is accepted on any int leaf, including reference fields such as `index`/`constraint_index`; restrict int pointers to counts.
- PARAM-STALE-MEASURE: a feature whose formula no longer resolves keeps its last good numbers; the web's measure/pick requests build it from them with no `input_error`, so a pick can land on a body the viewport shows as failed.
- PARAM-DRAFT-PREVIEW: the web's edit preview sends an UNSAVED draft; geometry drops a draft dimension's `= W` and uses whatever `value_mm` the draft carries until it is saved (step 8 should resolve drafts on the server).
- PARAM-LEGACY-TYPO: a sketch stored before step 4 whose dimension formula names an unknown name now builds from its stored `value_mm` (the geometry boundary drops the formula) instead of failing `sketch_invalid`.
- PARAM-POINTER-REMINT: `.loft` import re-mints ids inside params but not inside `expressions` pointers; no drivable field is keyed by a feature id today.
- SCRIPT-PARAM-VERBS: only extrude, sweep twist, plane at angle and the sketch dimension helpers take formulas; `create_feature` with `expressions` covers every other field.
- `scripts/e2e.sh` does not derive `GATEWAY_ORIGIN` from `GATEWAY_PORT`, so specs on non-default ports fail with a register 500 (local only; CI uses the defaults).
- `scripts/e2e-teardown.sh --self-test` flakes under load (a polite process takes over 5 s to exit), turning `just lint` red locally.
- The full lane (32 min) never finishes while builders push faster than that; before a merge to main the orchestrator holds pushes until the tip's `full lane complete` is green.
- CI's lint jobs do not run `just lint`, so the self-tests of scripts/e2e-job-verdict.sh and scripts/e2e-teardown.sh run only locally.
- scripts/e2e.sh has no HUP trap: closing a local terminal leaves the `setsid` services holding their ports.
- `sketch-typed-line-sequence.spec.ts`'s 75 ms spline case passes on the pre-fix code, so it guards nothing; its 0/20 ms cases do.
- Enter cannot finish a spline while point-entry cells are open but unfocused (Escape first); Enter key-repeat can finish one early.
- A mouse-drawn line still gives the next digits to its size cell (FB-16, kept on purpose); Fusion sends them to the next entity.
- SNAP-4 grounding does not follow concentric, midpoint or symmetric, so those still read OVER-CONSTRAINED on a redundant Fix.
- A mixed Fix selection skips a held point silently; the catalog's Fix row reads "needs a point" when the point is merely already held.
- The orchestrator's GitHub integration gets 403 on workflow_dispatch; the full lane runs on the newest claude/** tip instead. Granting Actions write would allow per-SHA runs.
- The Extrude editor's legacy twist note prints the raw stored angle (e.g. 31.280937437761875°).
- The Sweep editor has no viewport preview, so a twist is only described in text before Save.
- `sweep-twist.spec.ts` rewrites its committed screenshots on every run.
- `regionsCentroid` (`apps/web/src/viewport/profileLoops.ts`) has no production caller; `docs/design/twisted-extrude.md` still describes the Extrude twist UI.
- Shell (Arc) refuses some valid thicknesses: all-edge fillet r2 at t 2.0 to 2.0001, and a vertical-edge fillet r2 around t 2.
- Gateway proxy tests (`test_{parts,features,folders,assemblies}_proxy.py`) parametrize on `uuid.uuid4()`, so their test ids change every run.
- A hand-canceled `ci` run skips `pytest complete`, and GitHub counts a skipped required check as passing.
- A line drawn with the pointer still arms its length cell for the next digits (FB-16), so typing the next line's start point right after it resizes it; only typed lines hand the keys on.
- `sweep_profile`'s docstring says the path's position is unused; OCCT places the body on the path's side (see `kernel/twist.py`).
- A straight twist path far from the profile makes it orbit the path like a coil; the Sweep editor may want a hint.
- Measure panel deltas still read mm in an inch document (same class as SKETCH-DRO-UNITS).
- A "Finish sketch" click during a live save is silently dropped (2 in 10
  under load).
- Third-party OCCT readers (FreeCAD) may open our re-oriented twisted solids
  inside-out; our own reader corrects this.
- A drawing's projection-convention symbol shows on screen but is missing
  from prints.
- There is no touch Playwright project; touch QA is done by hand.
- Code comments cite deleted design and QA docs; read them with
  `git show 5b6fd28:<path>`.
- README "What does NOT exist yet" still lists the scripting surface, which
  has shipped (for `tech-writer`).
- Canceling (Esc) or deleting a fillet keeps its edge picks: the next Fillet opened with "3 edges picked", one of them a bottom edge never meant.
- The offset datum editor shows a red "Add a feature that creates a body before picking a face" while offsetting from XY (`duct-datum-face-warning.png`).
- A long horizontal orbit drag rolls the camera to a bottom view (not a turntable), and there is no Back view button; reaching a part's back took 3 tries.
- View keys (0-4) are ignored while a command's value cell has focus, and the view bar is hidden during sketch face-pick.
- A fillet at a rectangle corner coincident with the origin drops that coincidence (no point reference to a virtual sharp yet), so the rounded profile is no longer grounded; SolidWorks keeps it on the sharp.
- A fillet still drops `equal` between its trimmed legs (a square's equal sides); Fusion keeps it measured to the virtual sharps.
- Circular pattern shows no preview; the body changes only on Create (`hub-circular-no-preview.png`).
- There is no center-point rectangle; the duct's centered squares needed their corners aimed by the DRO.
- An empty dark panel covers the sketch viewport under the tree header (`sketch-empty-panel.png`).
- A typed coordinate cannot start with `0` (it is Fit); `-0` works but nothing says so.
- An unresolved fillet edge reads "The referenced face can no longer be found" in the tree row, although the banner says edge.
- A 2 mm annular end face (the duct's swept end) is about 4 px wide and its plane-pick mark is buried; a click did nothing, and only Tab plus Enter on the hidden mark picked it (`duct-end-annulus-face-hard-to-pick.png`).
- Clicking the hole gauge's floating "D 10" depth cell does not focus it, and the next typed "25" became the Diameter (stored Ø25).
- An XZ offset of +20 puts the plane at y = -20 (the XZ normal is -Y), so the cross-hole cut missed; the sign is only discoverable after the cut fails.
- Extrude has no Through All (Symmetric shipped); the shaft's cross hole needs a sized cut.
- ~~There is no Rib command; ribs were drawn as rectangles on the floor and extruded to height.~~ Done: Create > Rib, as a rib or a web (RIB-WEB).
- Reverting a dimension edit in a finished sketch took two part-level Undos; the first changed nothing visible.
- Double-clicking a failed row whose error card is expanded opened the datum two rows above (the shaft's Extrude3 opened Plane2).
- The sketch Fillet tool ignored the two-line pick (no corner editor opened) on 3 of 8 lip corners whose legs carry symmetric constraints.
- After a dimension edit, the stored entity keeps its old coordinates (circle r30 next to a radius-32 constraint) until the kernel solves, so API readers see stale geometry.
- The file-size ratchet exempts any `fixtures/` directory (real source moved there escapes, though the stale entry shows) and does not measure .js/.mjs.
- 71f70e9 loosened `LID_CHECK_SHARE` 0.75 -> 1.0, and on faces past the 2,500-sample cap the shell check's spacing is much coarser than t (no counterexample found).
- The split modules (evaluate, compose, drawings) turn off pyright `reportPrivateUsage` file-wide; kernel threads/mirror/pattern and faults docstrings still name `features.evaluate._*`.
- `test_provenance.py:476` passes with its `_REBUILD_CACHE` patch a no-op (it asserts laddered == ladderless).
- During a fillet edit: tip-body face highlights paint over the preview body, the timeline is unheld until the preview lands, mass properties show the tip, a failed preview is silent, and extrude/flange/hem edits have no preview.
- The sketch corner reconcile compares against the store when the result arrives, not when the fillet was asked for; a drag in between reads as a trim.
- SHELL-ROUND-ASYM: an open 2 mm shell of a drafted, R5-rounded box leaves one of its four inner R3 rounds 5.2e-8 mm^2 off its mirror twins (edges fitted at 1e-6 mm), so the STEP round trip moves the volume 1.1e-6 mm^3; `offset_edges` tightens only spline walls. Golden `revise-width-drafted-fillet-shell-130x80x35` has its volume/area STEP round-trip check as a strict xfail (conftest `KNOWN_ROUNDTRIP_DEFECTS`) until it is fixed.
- DESIGN-INTENT-REFS step 2 leaves no naming hook on sweep, twisted extrude/sweep, a body-scope cut pattern or `mirror_cut` (their new faces are unnamed and picks there use the geometric tiers, as before).
- DESIGN-INTENT-REFS step 3 leaves no naming hook on the corner-relief feature's notch or on a shell wall offset from anything but a plane or cylinder; merged-face history is read only for the sheet-metal folds (other ops' cleans keep the step 1-2 surface rule).
- FILLET-BLEND-ROUNDTRIP: OCCT fits the R1 rolling-ball blends between a B-spline blade side and the hub cylinder at 3.2e-5 mm; a STEP round trip re-reads each blend 4.2e-6 mm^2 off, moving the impeller's volume 2.0e-5 mm^3 (the pure build123d cross-check moves 2.4e-5; centroid, bounds and topology hold at 1e-7). Goldens `revise-hub-d44-blade-root-fillet` and `revise-hub-d44-qa-blade-root-fillet` (2.5e-7 mm^3) have their volume/area STEP round-trip check as a strict xfail (conftest `KNOWN_ROUNDTRIP_DEFECTS`) until it is fixed.
- The rib-root edges (2.2 mm floor segments beside a 1.5 mm rib) were buried in nearly every view at 1280x800, so the rib-root fillet was dropped. Root edges on a Shell floor also carry no topo_name (step 3).
- Hole: a countersink overhanging a boss rim by 0.05 mm is accepted (volume cannot see a thin crescent); the drill starts a bbox diagonal outside the face, so material above the plane on a C-shaped body is cut and counted.
- Edge marks: a back edge whose hidden run lies under the pointer can beat the front edge (seen only as an x-ray hover); a picked edge resolved again is silently un-picked; `CORNER_ROOM_PENALTY_PX` is 6 px, its comment says 12.
- Naming: a merged coplanar face's name flips with dimensions (3 samples), so stored names go stale more often; `_containing` checks only 3 interior points.
- Sketch: applying a user Tangent at a sharp corner silently makes a cusp; endpoint-tangent glyphs sit at the leg midpoint and overlap; old fillet sketches with plain coincident joins are not backfilled.
- A new Fillet pre-selects a deleted fillet's edges, off-screen ones included (also a saved Shell's faces: a saved pick is anchored to the body before it, so deleting or undoing the feature makes it live again and it seeds the next command or New Sketch); New Sketch's plane picker resets the camera and hides the view bar; at 1280x800 a fitted face sketch runs under the side panels and picks there are lost.
- `scripts/e2e.sh`, `vite.config.ts` and `playwright.config.ts` hard-code web :5173, so parallel e2e needs a throwaway config.
- BLEND-SERVER-COLD: the blend server now starts at boot by default (every fillet, chamfer and draft runs there, and so do a sealed analytic Shell's Intersection build and a 500+-face Shell's offset); with `BLEND_SERVER_PREWARM=false` the first of them waits 5-9 s (6.3 s measured, against 69 ms prewarmed).
- BOOLEAN-INPUT-PCURVES: the booleans behind pattern, circular cut pattern, mirror and a failed severing subtract add pcurves and locations to the input body's edges (no geometry or tolerance change; later cuts match). Left as is: the rebuild ladder forks for it (CM-6b).
- Upstream the planegcs address-order fix (`vendor/planegcs-loft.patch`) to spookylukey/planegcs (FreeCAD's PlaneGCS has the same ordering); a released wheel would drop the source build and its Eigen/Boost CI step.
- `scripts/check-build-context.py` checks workspace members against the Dockerfile COPYs but not non-workspace `path` sources such as `vendor/planegcs`, so a second one could be missed until `deploy-path`.
- Fillet preview: the rolling-ball band and edge highlight show only the clicked edges, not the chain that will round. Needs the chain per overlay edge (a loft-wire field, `just gen`, `FilletGauge`/`ChamferGauge`).
- Naming: a fillet's source edge that is one boundary run cut by a seam (impeller blade 0's r3 root at hub 44) gets no name, because `edge_names` for a subset demands exactly one common edge and ignores `_one_run`, which the whole-body path honors. Its fillet face is then unnamed, and so is the blade-top blend edge on it (no `topo_name`).
- Fillet: faces rounded from propagated chain edges are unnamed (the feature names sources from the clicked edges only, `features/modify.py`).
- Edge flange CENTERED is saved as OFFSET 5 from end_a, so after bracket base 60 -> 70 the 50 mm flange sits 5/15 mm from the edge ends and its editor reads OFFSET (`bracket-centred-flange-saved-as-offset.png`). Fusion keeps Symmetric extents.
- After the 8-edge rim R1 on the enclosure, the app's Volume reads 45 398.31 while its STEP reads 45 397.08 (script 45 397.18, empty difference): a 2.7e-5 gap, against 2e-6 before that fillet.
- Moto frame: after a mirror leaves 2 lumps, a merging `extrude` that bridges them fails `boolean_failed` ("produced 1 lumps from a 2-lump body"); Fusion and SolidWorks join them. The golden uses `merge: false` + a `boolean` union instead. Repro: `test_cross_tube_extrude_joins_the_mirrored_rails` (strict xfail).
- Tube-frame gaps against SolidWorks Weldments / Fusion frames, beyond DATUM-PLANE-ANGLE and SWEEP-CLOSED-PATH: sweep paths are planar sketches anchored at the profile (no 3D sketch); no structural-member placement along edges, no mitre/cope/end-trim at joints, no cut list.
- Moto frame round trip: the 704,000 mm^3 frame drifts 1.3e-5 mm^3 / 0.18 mm^2 through STEP (a pure-build123d twin drifts the same), above the absolute 1e-7 `ROUNDTRIP_TOL`, so its golden carries a reviewed `roundtrip_tolerance` 0.5; a relative bound would size this without per-golden overrides.
- Shell: the 906-face slotted lid is now a typed `ShellTimeout` in 54 s (was 317 s and a gateway timeout); a solid needs a faster offset of many-holed faces (OCCT's Arc alone takes 77-89 s CPU) or a larger budget and gateway timeout.
- Shell: the `_arc` 60 s wall-clock backstop also raises `ShellTimeout`, so on a loaded host a body under its 40 s CPU budget can be refused; the outcome depends on load as well as speed (the comment says load does not move it).
- Shell: a sealed shell on the Intersection route now builds it twice (in the child, then in-process) and needs the blend server; with the server cold or down, Arc's bytes ship instead.
- Shell: on a sealed analytic body of 500+ faces the in-process Intersection build now runs on the untouched input rather than Arc's result; untested, and it could change those bytes.
- `test_offset_history_on_a_slotted_lid_stays_cheap` compares two timings taken in one process; it may flake on a loaded CI runner.
- Shell: tessellating the 2936-face lid result takes 10-12 s, and the admission BRepCheck repeats 2-3 s of work.
- Blend isolation (41d07a0): the three sheet-metal unfold goldens were not compared before and after (they do not load through the evaluate path).
- Fillet `_retry` now reseams around the whole tangent chain, so a stored part that passed only on a reseam retry could pick another seam candidate (none seen in the goldens).
- Fillet/chamfer on sheet metal: one pick now spreads across the bend's tangent edges (chains of up to 5 edges), as Fusion does.
- Removal probe (0375d30): the 120-tool agreement sweep in `test_removal_probe_cost.py` uses only convex boxes and cylinders; add a ring tool and a body with a void.
- Boolean guard (BOOLEAN-COINCIDENT-TUBE): the sheet-metal edge flange and bend relief (`boolean_recording`, edge_flange.py) are not guarded; a retry there must keep the face-naming history, and thin plates do not hit the tube-on-bend case.
- Boolean guard: at 1e-6 a spline-tool pattern trips the cheap bound every rebuild and confirmation integrates every copy (100 instances: 1.08 s -> 2.05 s); congruent copies could share one integration.
- Boolean guard: tubes ending 0.5-12.6 mm past a bend centerline are refused `invalid_body`; the fuzzy retry would build them to 0.08 mm^3 but is limited to BRepCheck-valid results (decision deferred).
- A tube ending 0.1 mm past the skin is refused `boolean_disjoint` ("the bodies do not touch"), which misleads.
- The server enforces no sketch-frame immutability; it relies on the web's `fixed` pins on origin/axes, so a script-built sketch without them could move the frame.
- SKETCH-PROJECT-EDGES step 1 (489582e): step 3 should refuse a coincident between two projected points; contracts and TS allow `projection` on point/spline though the server returns 422; `projected.py` clears arc rules by planegcs's tag numbering (test-pinned).
- Sketch solver: dragging a free arc end 60 mm onto a fixed point collapses its start onto its end (a fixed-constraint control diverges).
- CI: the e2e "planegcs build prerequisites" apt step has no timeout or retry; one hung 45 min on 0fbd6cf, and the orchestrator cannot re-run jobs (403).
- Shell: a sealed cross-bored plate plus a box varies byte-wise across processes (Arc's sealed hollow face order follows memory addresses), related to SHELL-EDGE-DETERMINISM. A 500+-face solid offset in the child differs from in-process only in signed zeros.
- LIP-SEAM-UNIFY: a sketch-on-face lip flush with a wall keeps a seam face per wall (34 faces where a unified body has 19); the join's clean unifies 1 of 16 pairs, with or without projection (revise-width-lip-projected-rim-130x80x35).
- A sketch projection whose edge a suppressed feature made still fails the sketch with `references_suppressed`; Fusion keeps the sketch and marks the projection sick. (A projection merely picked after a suppressed feature now builds, RESEARCH §39.)
- After a failed body feature, edge rules, whole-body patterns and mirrors, To Next and ribs always wait (RESEARCH §39), even where the failure is far from them; SolidWorks tries them.
- After a failed body feature, a sketch with a projection that was ALREADY lost waits too, though the failure is not why.
- SHELL-SHARP-DEFAULT (433f521): add the reviewer's 4-process sharp-bytes run as test_shell_determinism cases; sharp skips canonical face ordering (stable by OCCT behavior, not code); the concave-edge analysis runs in-process, off the budget (0.7 s on a 906-face lid); a failing sharp shell says only `shell_failed`, and should suggest Rounded.
- EDGE-REF-CONCENTRIC (8e34dae) over-refusal (typed, tree kept): Hole rims on resize (Hole naming in progress); circles on unnamed ops (import, boolean tools, unnamed sweep/loft, patterned holes). The name guard keeps unnamed candidates, so one differently named plus one unnamed candidate now resolves to the unnamed one (was ambiguous; untested). `_same_radius` uses 1e-6 mm on a circumcenter radius.
- SKETCH-PROJECT-EDGES step 2 (3203624): `_current_a` trusts canonical_endpoints' exact order (a near-tie on a rotated part could swap a line's ends); `_a_slot_is_start` could swap ends if the datum rotates more than 90 deg; projection uses active_body, not the ref's feature_id (multi-body parts).
- `.loft`: keeping ids gives a cross-tenant existence oracle (a re-mint reveals that a uuid exists); low risk, since uuid4 cannot be guessed.
- `.loft`: the golden is byte-exact against zlib 1.3, so a zlib-ng build fails it (the test explains why). Export reads the tree and the evaluation request separately; a stale cache gives an import warning. The import error text is truncated (full text in the title attribute).
- `assemblies.py:306`: assembly evaluation fetches a referenced part without an owner check; reachable only through a dangling reference (normally prevented by the delete-with-dependents 409). Add the check.
- DESIGN-INTENT-BACKFILL: mates and drawing dimension anchors are not backfilled (no named tier to feed); a failed or stale run backs off (10 min, 1 h) and gives up after three; the on-open run costs one cold rebuild on the modeler's own geometry worker, and their next request may queue behind it; the QA dry run on real saved parts was not run in the sandbox (no QA database).
- DESIGN-INTENT-BACKFILL: names lost after the write by undo/redo to a pre-backfill snapshot are never retried (a stale editor save keeps them: the PATCH carries stored names onto unchanged picks), since the part stays checked; only `--part` names them again.
- DESIGN-INTENT-BACKFILL: an open triggers only on unnamed picks in the evaluated prefix, so unnamed picks past the rollback bar are left to the sweep.
- BREAK-LINK-ICON: Break link uses CloseIcon, the same as Delete.
- UNDO-PROJECTION-STATUS: undo/redo doesn't restore `projections`, so a sick mark can be stale until the next solve.
- SKETCH-FACE-REOPEN-ZOOM: reopening a sketch on a face parks the camera tighter than the face.
- PROJECT-ARC-GONE-ELLIPSE: an arc or circle projected from a corner that a LATER edit drafts goes sick (`kind_changed`/`unsupported_curve`); project the edge again. A curve projected as a spline follows either way.
- OFFSET-SPLINE-CORNER: an offset chain with a projected curve is refused where the curve meets its neighbor at a sharp corner (it is not extended or trimmed); a drawn spline cannot be offset at all.
- IN-CONTEXT-PROJECT-CURVE: Edit in Place projects only straight and circular edges of another component, not an ellipse or B-spline.
- CHAINSTART-NOT-CLEARED: `chainStart` is never cleared by setTool, Escape or undo; it is harmless today but fragile.
- CHAIN-CLOSE-MOVED-START: closing compares against the stored chainStart, so if the solver moved the first vertex, a click there joins it but does not end the chain.
- CHAIN-PRESS-DRAG: a press-drag mid-chain places only the press point.
- SHELL-HEAL-VOLUME-GUARD (was a Next item): `conform_solid` measures volume after `split_pinched_faces`, so the split itself is never volume-checked (shell_heal.py claims it is).
- SPLIT-SKETCHSCENE (was a Next item): `SketchScene.tsx` is 2,182 lines (the draw boxes moved out); split into modules and hooks with no behavior change when it next blocks work.
- SPLIT-WIRE-FEATURES (was a Next item): `loft_wire/features.py` is 4,419 lines; one module per family, re-exported, `just gen-verify` zero diff.
- Sweep self-check (`BRepAlgoAPI_Check`, SWEEP-CLOSED-PATH review): costs 0.8 s of the moto frame's 5.7 s rebuild (0.30 s + 0.51 s on its two rail sweeps); 0.5-28 ms on the other sweep goldens.
- PROPOSAL-REFIT-AFTER-ORBIT (CRAFT-12 review): if the modeler orbited before the proposal appeared, a later layout change does not re-check the proposal against the narrower rect; the chrome event should set `refitDue` itself.
- PROPOSAL-FIT-DOUBLE-MOVE: Fit while an overrunning proposal is live frames the body, then eases out to the proposal (two moves).
- CRAFT12-NEGATIVE-SETTLE: preview-overrun.spec.ts:281's negative case still settles with waitForCameraRest; use waitForCameraStill.
- ENV-E2E-PORT: Playwright reuses an existing server on :5173 (`reuseExistingServer`), so parallel agents test each other's code unless each sets its own web port.
- LOFT-DIMEXPR-INDEX (step 5 review): `dimension_expressions` pointers are keyed by constraint index; a hand edit that moves a plain dimension to that index silently moves the formula (warning `loft_tree_edited` only). Store the dimension's name in the entry and check it on read.
- LOFT-COMMENT-PIN: golden-v1.2.loft has only empty parameter comments, so a non-empty comment's round trip is not pinned.
- DRAW-BOX-LINE-LETTERS: mid-line (a chain is always mid-gesture) letters are still tool shortcuts and digits open X / Y; only a rectangle's and circle's size box owns the keyboard mid-drag.
- DRAW-BOX-PREVIEW: a size typed mid-drag is not previewed on the rubber band, and a click while typing places at the cursor and drops the typed text.
- DRAW-BOX-MODIFY-FIELDS: the sketcher's offset and corner (fillet/chamfer) value boxes still take numbers only.
- PROFILE-PICK (after QA-PROJECTED-PROFILE): no profile/region picking, so a projected face outline drawn round circles is cut as a plate with holes, and a projected edge crossing a sketch loop never splits it into regions as in Fusion.
- PREVIEW-OPEN-CHAIN (after QA-PROJECTED-PROFILE): the ghost still drops an open chain of SKETCH curves that the commit refuses `profile_not_closed`; the sketcher flags open ends, the editor does not.
- QA-DRAWING-CENTRE-LINES (after QA-DRAWING-CENTRE-MARKS): a hole seen side-on gets no center line (Fusion draws one along its axis); center marks have no per-view off switch, because views carry no display options yet.
- CENTRE-DIM-SECTION-VIEW: hole-center dimensions refuse in section and flat-pattern views (`dimension_not_placeable`), because measurement knows no projection frame for them; arcs (slot ends) get no center mark.
- QA-FILLET-PICK-REFRAME (minor): the camera sometimes reframes on a fillet edge pick, so the next click picks the wrong edge.
- QA-SKETCH-PLANE-REFRAME: the sketch plane pick reframes before the click, so a face click aimed from the old view lands on a datum plane.
- QA-SKETCH-ON-FACE-DATUM: sketching on a face adds a Plane1 datum and puts the sketch origin at the face center, not the part origin.
- QA-JOINT-PICK-LABELS: the joint picker labels fillet-arc centers "Hole center", and overlapping markers from two parts take the topmost.
- QA-JOINT-RESET-ON-ADD: adding a second joint reset the first from 11 deg to its 0 deg limit.
- QA-JOINT-ANGLE-LIVE: the joint angle in the tree updates only on drag release.
- QA-JOINT-PICK-FREEZE: one ~30 s freeze on the joint origin-B pick (not reproduced; 0.67 s next try).
- QA-CREATE-OPENS: creating an assembly or drawing leaves you on the register; creating a part opens it.
- QA-DRAWING-SCALE: auto-layout drew at 1:2 though the setup showed 1:1.
- QA-DRAWING-OVERALL-DIM: a linear dimension on a filleted edge gives 90/40, not overall; "Distance to edge" asks for the type in two menus in a row.
- QA-SKETCH-LABEL-OVERLAP: dimension labels overlap at a small hole near a corner.
- QA-1280-LAYOUT: at 1280x800 the Parameters table scrolls sideways, the fillet radius popup covers the Material panel, and Fit sketch leaves part of the profile under the position readout.
- JOINT-LEGACY-SIGNATURES: joints saved before overlay names existed (no `topo_name`) still lose their joint when the hole moves.
- JOINT-RESOLVE-PROVENANCE: assembly mates don't report when a reference was re-found by a fallback tier (features do).
- DRAWING-NOTICE-RACE (export-warning review): a drawing's server compose and `/extents` are two solves, so a part edit landing between them can leave the Partial notice and the sheet out of step.
- DRAWBOX-W-ONLY (draw-box review): typing only W before the pointer moves makes a zero-height rectangle that is silently not placed and the box clears.
- DRAWBOX-STALE-TEXT: a canceled drag restarted at the same first point shows the old typed text.
- JOINT-SPLIT-CROSS (strict-name re-review): a hole moved across a slot onto the other piece of a split face comes back unresolved rather than followed (loud, not a wrong pick).
- DRAWING-TIER1-SWAP (drawings re-review): drawing anchor tier 1 has no name check, so if a dimensioned hole moves and another hole now sits exactly where it was, the dimension lands on the new hole (value at that spot is correct; Fusion would follow the original). Pre-existing.
- PROFILE-SKETCH-ACROSS-PROJECTED (projected-profile review): a sketch line drawn across a projected rectangle still fails profile_not_closed; Fusion gives two regions.
- PROFILE-ENTITIES-DEFAULT: `SolvedSketchData.profile_entities` defaults to [] rather than absent, so a payload without it shows no ghost instead of the old fallback.
- PROFILE-JUNCTION-TOL: profile_edges junction grouping is first-come per axis and can differ from Wire.combine when several ends sit within ~1e-4 mm.
- HOLE-POSITION-EXPR-CLASH: a hole with both a /position/x expression and face_x/y lets face_x/y silently win; the validator should reject the combination.
- HOLE-FACE-NORMAL-CHANGE: if an edit changes a hole face's normal, the hole keeps the stale stored frame (as before).
- CENTRE-MARK-PICK-REFUSED (center-marks review): section and flat-pattern views draw pickable center marks but measure refuses center dimensions there, so the error only shows after placing.
- CENTRE-MARK-SVG-ATTRS: center-mark `<g>` carries cx/cy attributes (not valid SVG); use data- attributes.
- DATUM-PICK-STUCK (plane-at-angle review): if the datum editor's identity changes while open, the edge pick button stays on "Picking..." until clicked again; switching kind away from angle while armed leaves the pick armed (next click ignored).
- DATUM-PICK-E2E-GAPS: the edge-pick e2e covers neither the curved-edge refusal nor Escape mid-pick.
- JOINT-PLANAR-PARENT (motions review): a planar slide PATCHes B's placement; when B is the solve parent rather than the child the slide may not stick. Unverified.
- JOINT-CARD-OVERLAP: the joint drive card overlaps the inspector's DOF text (revolute and planar).
- MEASURE-FROM-EVAL-REQUEST, rest (step 8 did the part's measure and pick): assembly overlays (`AssemblyPage.tsx` `buildEvaluateTree`) and drawing requests (`useDrawingData.ts`) still build from GET features, so a sick feature still shows its last good body there.
- VALUEFIELD-PARITY: `apps/web/src/features/expr.ts` is a TS port of `loft_wire/expr.py` for the field's hint and preview; nothing checks the two agree beyond the vitest cases (the server re-resolves on write, so a drift shows as a 422 on the field, never as stored geometry).
- SKETCH-UNKNOWN-NAME-APPLY: the sketcher's dimension box applies a formula naming an unknown name; documents refuses the sketch sync (422, since step 4) and the diagnostic stamp now says why, but the box could refuse it before Apply as the feature editors do.
- JOINT-ESC-INFLIGHT (S5b review): Esc while the joint OK POST is in flight closes the dialog but the joint is still created (`useJointDialog.ts` cancel ignores `submitting`).
- JOINT-DRAG-BUSY: a joint drag released while the previous value PATCH is committing is dropped and the part snaps back.
- JOINT-DRAG-REFRESH-ERR: a failed graph refresh after a successful drag PATCH reports "could not be driven".
- JOINT-HANDLE-RMB: a right/middle press on a jointed part is consumed without selecting it.
- JOINT-REDUNDANT-DRIVEN: two identical driven joints on one pair read under_constrained DOF 1, not redundant (redundancy is only checked at DOF 0).
- JOINT-XREF-FLIP: a slanted face edited across equal alignment with two axes turns the joint's X by 90 deg (least-aligned-axis rule).
- JOINT-CIRCLE-NOFACE: a circle_centre with no perpendicular planar face keeps OCCT's gp_Circ direction (deterministic, not guaranteed outward).
- JOINT-VALUE-MERGE (joints review): PATCH `value` replaces both axes, so `{rot_deg}` on a cylindrical joint nulls `lin_mm`; the joint dialog (S5b) must send both axes, or merge per axis.
- JOINT-PATCH-NOOP: a PATCH that changes nothing still bumps doc_version and records an undo step.
- JOINT-LABEL-ORDER: "Revolute 2" in errors is by mate order, so it renumbers when an earlier joint is deleted (no name column).
- INPUT-ERROR-NO-BODY (step 2 review): `tree_no_body_error` and the assembly/drawings `_part_no_body_error` report the first `error`, which may be a parameter `input_error` rather than the build failure that left no body.
- INPUT-ERROR-REF-CODE (step 2 review): a face/edge reference on a feature skipped for `input_error` fails as `subshape_unresolved`, not `reference_unresolved` naming the sick feature.
- ASM-MOVE-PREVIEW (Move build): each triad drag step re-renders the assembly page (~1.2 s per step under software GL); a scene-only preview store is the fix.
- ENV-GATEWAY-ORIGIN: `scripts/e2e.sh` with a custom `GATEWAY_PORT` also needs `GATEWAY_ORIGIN` (Vite proxies to :8000), else register returns 500; belongs in docs/ENVIRONMENT.md.
- JOINT-EDIT-MOTION (S5b): `MateUpdate` has no `motion`, so the dialog locks the motion of a stored joint; Fusion lets you change it in Edit Joint (needs the field, or delete-and-recreate as one undo step).
- JOINT-DRAG-A-SIDE (S5b): dragging drives a joint from its B part only; pressing A when B is grounded selects instead of turning A.
- JOINT-POSITIONED-COUNT (S5b): "Positioned by Revolute 1" is a count (remaining DOF == driven joint axes); the solver could report which DOF are driven instead.
- JOINT-PREVIEW-COST (S5b): every settled dialog edit runs an evaluate AND an interference check (the Flip hint); a solve-only interference on the two parts would be cheaper.
- JOINT-ORIGIN-FACE-CENTRE (S5b): the drag axis point uses the stored face centroid, while the solver follows a resized face's current center; harmless to the value, the handle sits off-center until the parts are re-picked.
- JOINT-ONE-SIDED-LIMIT (S4b): with only a max of 90°, a hinge driven to 170° is pinned to 90° (a lone bound reads on (-180°, 180°], RESEARCH §22); check against Fusion's one-sided limits.
- JOINT-BALL-DRAG (S4b web): a ball joint has no joint drag; Move's free triad turns it (the solver keeps a ball's authored orientation, and its translation snaps back on the re-solve).
- HOLE-DRILL-POINT (ladder 2c, PART-PARAMETERS step 9): Hole has no drill point angle, no "To" (up-to-object) extent and no pipe (G) thread, so 2c's ports and M6 holes are revolve cuts of their half-sections and P's depth is the formula `H - pass_z`; Fusion's Hole has all three.
- SCRIPT-FACE-PICK (step 9): loft-script cannot pick a face, so a script cannot place a Hole (or a thread callout) without hand-building a face signature; 2c's M6 holes carry no M6 callout.
- BOOLEAN-KEEP-TOOLS (ladder 3d, step 9): a Boolean always consumes its tool body; Fusion's Combine has "Keep Tools". 3d's body 2 is an annulus plus a patterned flute fill instead of band minus body 1.
- SCRIPT-POINT-DIMS (step 9): loft-script's Sketch has no sugar for point dimensions (`point_distance`, `point_line_distance`); the parametric reference parts place vertices through `docs/reference-parts/formula_sketch.py`.
- LADDER-3D-BORE (step 9): read literally, "band minus body 1" fills the D-bore from Z 6 to 15 with a second lump; `knob.py` reads the band as round body 1, and ladder.md should say which is meant.
- ASM-FAILED-PART-PLACEHOLDER: a failed part is omitted from the viewport rather than drawn as a placeholder box; its row and the pick status name it.
- ASM-FAILED-PART-IN-PLACE: Edit in Place drops a failed context part's edges silently (the other parts' edges are offered); it does not say which part has none.
- BIG-PART-MESH (was a Next item): a real imported part's mesh payload is 142 MB; quantize or compress meshes, measuring before and after.
- STEP-ZERO-SOLIDS (was a Next item): a STEP import that yields no solids has no recovery path; heal or partial import with an honest report.
- TWISTED-BODY-DRAWINGS (was a founder decision): exact HLR is slow and the polygonal fallback loses the arcs. _Decided 2026-10-16 (delegated by founder to product-manager):_ exact HLR within the per-view budget, and past it the polygonal view flagged "approximate" in the check strip (SolidWorks' draft-quality views) — a drawing must never pass faceted arcs off as exact.
- SHELL-REVOLVE-SHALLOW (was a founder decision): a shelled revolve at a shallow angle — true offset or OCCT's extension? _Decided 2026-10-16 (delegated by founder to product-manager):_ a true offset, or a typed refusal where OCCT cannot make one — Fusion and SolidWorks shells are uniform thickness, and a non-uniform wall is wrong geometry.
- SHEET-METAL-DOUBLE-MERGE: the edge flange (`clean_shape(body.fuse(flange))`) and corner relief still face-merge a build123d boolean twice, unguarded by the integrity guard; step 1 left them so sheet-metal goldens stay byte-identical (RESEARCH §15a).
- LUMBER-DENSITY-MC: wood densities are at 12% moisture content (Wood Handbook convention); pressure-treated lumber usually ships wet and weighs 30-50% more than the kiln-dried 582 kg/m^3 shown (review of bc0428a); the SPF source should say NLGA SPF (SG 0.42), not SPF-South (0.36), and the LVL figure is a manufacturer design weight (42 lb/ft^3), not a consensus standard.
- MATERIAL-PICKER-GROUPS: the material dropdown is one flat list of 14; Fusion and SolidWorks group by category (metal, plastic, wood, masonry).
- ASM-MIRROR-DERIVED-DOC: an opposite hand is a derived part that lives in the assembly (BOM line "<part> (opposite hand)", own mesh and STEP product, rebuilt from the source) rather than a separate part document; SolidWorks writes a new part file the user can open, draw and add features to.
- ASM-MIRROR-SUB-HAND: a sub-assembly seed mirrors as a copy only; SolidWorks can also make an opposite-hand sub-assembly.
- ASM-MIRROR-COPY-ORIENT: a copy reflects along the seed axis most aligned with the plane normal about its box center (SolidWorks' bounding-box-center default); SolidWorks also lets the user cycle the copy's orientation. An asymmetric part's copy is flagged, not refused.
- ASM-MIRROR-DATUM: assemblies have no datum planes, so a mirror plane is an origin plane (with an offset) or a picked planar face.
- CUT-LIST-MASS-MATERIAL: the cut list reads a member's material from its plugin metadata, but mass still uses only the part's assignment, so the imported B1 deck lists southern pine while the Material panel says "No material"; DECK (or documents) should apply member materials to the bodies.
- CUT-LIST-STOCK-18FT: stock lengths are 8/10/12/14/16/20 ft as specified; yards also sell 18 ft (buildings.md says "whole even feet"), and longer than 20 ft gets no stock suggestion.
- CUT-LIST-NESTING: each piece is cut from its own stock length (offcut shown per piece); Chief Architect and cut-list optimizers nest several short pieces into one stock board.
- CUT-LIST-SCRIPT: loft-script has no `cut_list()` helper; the gateway routes are generated into `_operations.py` only.
- CUT-LIST-OPPOSITE-HAND: an opposite-hand (or mirrored-copy) part counts on its source's cut-list lines, since a mirror of a straight member is the same stock; a left/right pair with asymmetric end cuts is not told apart, as SolidWorks' cut list would by body.
- DECK-DIAGONAL: decking runs across the joists only; Medeek Deck also lays 45° and picture-frame decking.
- PLUGIN-TOOL-ICONS: every plugin tool gets the same generic icon, so at 1280 the icon-only Build group shows Deck and Twisted prism as two identical glyphs; the manifest has no icon field.
- DECK-SIZE-CAP: each member is two features (section sketch + extrude), so the corner of the bounds (40 x 24 ft freestanding at 8 in o.c., 2x4 decking, guard) expands to 1,111 and is refused `feature_limit_exceeded`; a 40 x 24 ft deck at 12 in o.c. with guard fits.
- UNIT-FT-ULP: `toMm(16, "ft")` is 16 x 304.8, one ulp off 192 x 25.4; the form now hides the noise, and the plugin rounds its inches to 1e-9, but other consumers of a foot-typed length see 4876.800000000001.
- BIKE3-CUTLIST-MERGED (bike round 3, b8b1eb0): four Pipes on one skeleton merge into one body by default, so the cut list shows one "Unclassified · 50 × 498.93" member 699.82 long; with `merge: false` it lists 608.42 / 500 / 539.67 / 150, matching the skeleton by hand. A SolidWorks weldment keeps each member a separate cut-list item by default (`bike-r3-cut-list.png`, `bike-r3-cut-list-separate.png`).
- BIKE3-CUTLIST-ROUND: a Ø44 tube reads "Unclassified · 44 × 44 mm" with no stock, and each row is named "Body" rather than after its Pipe; Fusion and SolidWorks would say "Tube Ø44 × 1.2".
- BIKE3-PARTS-404: typing `/parts` (the breadcrumb's word) gives a bare "Not Found" page; the parts library lives at `/`.
- DRAWING-BALLOONS: a drawing has no balloons yet; the parts list's circled numbers are the only ones. When balloons land they must stamp the BOM's `item` in the sheet's structure (4.3 in Indented, the parts-only number in Parts only).
- DRAWING-PARTS-LIST-ORDER: the drawing numbers every level in instance order (a rename never renumbers) while the assembly page sorts by name, so the same Indented BOM can number a child 4.1 on the drawing and 4.2 on the assembly page.
- Bike round 3: SKETCH-3D (Create has no 3D sketch), SKETCH-LINE-ANGLE (the Line box shows L only, `bike-r3-line-box.png`) and DRAWING-PARTS-LIST-LEVEL (the drawing lists Frame 1 / Crankset 1 with no structure choice and no balloons, while the assembly BOM has all three levels, `bike-r3-drawing.png`) are still open.
- WALL-DRAW: a wall is placed by typing its start, direction and length in the form; Chief Architect and Revit draw it with two clicks in plan, chained round a building.
- BUILD-ROW: the Build row is a web-side list (Wall, Deck) and every other plugin sits in BUILD ▾; Window and Door sit in BUILD ▾ (the row is full at 1280, toolbar-overflow); Roof must still be measured, as the manifest has no row priority (see PLUGIN-TOOL-ICONS).
- WALL-EPS-OVERLAP: `joist_centres` keeps a layout center within `<= ... + _EPS` of the end stud, so a layout stud may overlap it by 1e-9 in; harmless, could be strict.
- BUILD-MENU-CAPTION: in BUILD ▾ a disabled plugin no longer shows its "Finish X first" / "Loading the part" caption.
- ROOF-OVERHANG-MIN-1.0: 1.1.0 refuses an overhang between 0 and 1/16 in; a roof pinned to 1.0.0 (released, so unchanged) still accepts one and fails at rebuild with a clean feature error.
- ROOF-TAIL-JACKS: a hip jack layout point whose cheek would cut into its seat (or lie past the wall, under the overhang) is not framed; framers fill it with a tail jack nailed to the hip. B3 needs none (its next point is the fascia corner); at 16 in o.c. the next point is 4 in past each corner, under the overhang, and is left empty.
- ROOF-PYRAMID: a hip roof needs length >= span + one rafter thickness; a square (pyramid) roof, its four hips meeting on a post or king block, is refused.
- ROOF-HIP-TAIL (closed in 1.2.0): hip and valley tails are ripped to the commons' depth; 1.1.0 hips keep the 1.8 in hang (released). The rip also makes the hip's heel on the corner the commons' 1.75 (was 3.556).
- ROOF-HIP-SEAT-SPAN: the hip's seat is cut level everywhere inside both walls' faces (buildings.md), not just over the plates; at 1/12 that flattens the 2x8's bottom about 25 in in from the corner.
- OPENING-DELETE-REFUSED: deleting or suppressing a door is refused 422 when its wall cannot re-expand for an unrelated reason (a broken wall formula, another opening that no longer fits).
- OPENING-PARAM-OVERLAP: a parameter change that makes two openings overlap keeps the wall's stale stored framing (`retabled`); the error shows only at evaluation.
- OPENING-PARTIAL-CRIPPLE: a replaced layout stud only partly inside the rough opening gets no top cripple, leaving up to one spacing unsupported over a header end.
- OPENING-HOST-FOLD: the web's `foldCustomResults` takes a memberless row's host from the first object-valued input, not the declared host input.
- ROOF-TWIN-DRIFT (ROOF-HIP review): the hip twin-drift test allows the twin up to 1e-2 (measured 3.1e-3), so it proves STEP drifts without Loft code but not that the 1e-3 bound covers OCCT's drift in general.
- PRICE-CSV-TOTAL-LABEL (PRICE-BOOK review): the CSV Total row reads plain "Total" even when deleted parts are not listed; `cut_list.total_label` should add "N deleted parts not listed".
- PRICE-BOOK-USER-DELETE: `price_books.owner_id` has no cascade on user delete (as every documents table); an account-deletion path must purge price books.
- PRICE-BOOK-DB-UNIQUE: `price_book_entries` has no DB unique index on (book, material, profile, unit, stock_length); only the pydantic model enforces one price per key. Add it as a backstop.
- PRICE-JS-SAFE-INT: line quantity is unbounded, so a total above 2^53 cents is possible in theory; bound quantity or send totals as strings.
- ROOF-HIP-SIZE: the largest hip roof (480 x 720 in, 12 o.c., 36 overhang) is 988 features / 201 bodies and built in 32 s against the gateway's 90 s timeout; a slow box has little headroom. 1.2.0 refuses a roof of over 160 members (a 114-member L built in 12.5 s); 1.1.0 still accepts it.
- ROOF-SUPPRESSED-WALL (ROOF-VALLEY review): a suppressed picked wall still bears the roof (the roof reads its inputs); SolidWorks would suppress the dependent roof.
- ROOF-REFUSAL-NAMES: roof refusals name walls by pick position ("Wall 1"), not by the user's feature names.
- ROOF-PICKER-A11Y: the wall picker's error is not tied to it by `aria-describedby`, and it lists walls under Style Gable, where a pick is refused.
- B3-SPEC-HIP-LENGTH: buildings.md's B3 still lists 1.1.0's hip 109.438; a B3 inserted now (1.2.0, ripped tail) gives 108.836, explained only in B4's section.
- FLOOR-SLIVER-BAY (FLOOR-FRAME review): a layout joist whose clear gap to the end joist is tiny but over 1e-9 in (e.g. 0.01 in) is kept as a sliver bay; a framer would drop it or double the end joist.
- FLOOR-WIDTH-FRAME-HANDEDNESS: the "width" frame is left-handed, so its sections wind clockwise; the kernel accepts it, but nothing pins that.
- FLOOR-DIRECTION-NOISE: `direction_deg` within 1e-12 of a multiple of 90 misses the exact table, leaving 1e-16 corner noise (cosmetic).
- TIMBER-SWEEP-MIN (TIMBER-FRAME review): the overlap-sweep fixture lacks the minimum-size frames (6x6/6x6 and 12x12 at 72x72x48); they pass in a probe; add them.
- TIMBER-GIRT-MIN: `girt_height_mm` minimum 6 in is stricter than a 6x6 beam (5.5) needs; harmless.
- TIMBER-RATIONALE-TEXT: the 12x16 round-trip rationale says 6.5x headroom where it is 6.7x.
- SEAT-STAMP-FACE-MARKS: face marks (`useSurfaceMarkBurial`) still re-seat on a 1e-3 mm camera stamp; the half-pixel `SeatPoseStamp` edge marks now use would cut their damping tail too.
- SEAWEED-READY-RACE (SeaweedFS review): after a restart on existing data the ready marker can precede volume registration, so a first GET of an old object returned 500 for ~1 s; probe a sentinel object before `ready`.
- SEAWEED-STOP-MARGIN: `weed` stops in ~28 s against the 40 s `stop_grace_period`; little margin.
- SEAWEED-CRED-ARGV: credentials pass on curl's argv inside the container, and the native helper's module commit is only asserted to be 4.48 by a comment.
- HOLE-OWNER-NO-MULTIBODY-FIXTURE (HOLE-ACTIVE-BODY review): no stored tree fixture exercises the owner path (0 of 89 resolver calls on a multi-body part); only `test_hole_owner_body.py` covers it.
- HOLE-SCOPE-PATTERN: a pattern or mirror of a scoped hole repeats the bore in the owner body only.
- FILLET-SEVERAL-BODIES: a fillet whose edges span two bodies is refused; Fusion fillets each body.
- FLAT-DXF-BUSY-HIDDEN: Flat DXF closes its menu on click, so "Writing flat DXF…" is only seen by reopening it.
- OPENING-DRAG: a door or window moves by its Offset field; Revit and Chief Architect also drag it along its wall in the viewport (and show temporary dimensions to the nearest opening).
- OPENING-HOST-MISSING-PLUGIN: a door whose plugin a server lacks is not handed to its wall there, so the wall (if that server has `loft.wall`) re-expands without framing it.
- OPENING-TREE-CHEVRON: a door or window row shows the unfold chevron though it has no members of its own (its framing is under its wall).
- OPENING-END-STUD: an opening whose king would overlap a wall's end stud is refused; Chief Architect lets the king replace the end stud at a corner.
- OPENING-CRIPPLE-JACK: bottom cripples sit only at the replaced layout centers inside the rough opening, so a sill end between a jack and the first cripple is unsupported for up to one spacing; framers add a cripple beside each jack.
- PLUGIN-PITCH-INPUT: plugin inputs have length, angle, count and choice kinds; a roof pitch typed as 6/12 needs a ratio input (a wire change) or a choice list of x/12. ROOF took the choice list (1/12 .. 24/12, stored `rise_6`); half pitches and a formula-driven pitch still need the ratio input.
- ROOF-HIP-BACKING: hips are dropped, not backed, and valleys are not raised (buildings.md); Chief Architect also offers backed hips, and an unbacked valley's edges sit 0.265 below the planes at 6/12.
- ROOF-SKELETON-GENERAL: ROOF-VALLEY takes walls at multiples of 90° and one pitch; angled walls, per-plane pitches and flying hips are later rungs.
- PRICE-PART-COST: purchased parts (joist hangers, screws, a bike's crankset) have no price; SolidWorks' Cost custom property on a part, summed in the assembly BOM, is the convention. Founder to say whether the BOM (not just the cut list) needs it.
- DRAWING-PARTS-LIST-COST: the drawing's parts list has no Cost column; the drawing's cut-list panel gets prices through CUT-LIST-PRICES, and neither is on the exported sheet (CUT-LIST-PDF).
- PRICE-BOOK-MISSING: a deleted part an assembly still places is listed in `missing`, not as a line, so the total neither prices it nor counts it among the unpriced lines; the panel should say the total leaves it out.
- PRICE-BOOK-KEY-DRIFT: entries store library keys (`spf_lumber`, `us_2x4`); renaming or removing a key from the closed library would make a stored book fail to read, so such a change needs a data migration of `price_book_entries`.
- PRICE-BOOK-CUT-LIST-HOP: every cut list (JSON and CSV) now reads the caller's book from documents, one extra internal request per call; cache it per request if the panel polls.
- ROOF-VALLEY-SHAPES: 1.2.0 frames a rectangle or an L (4 or 6 picked walls); T, U and other outlines, and a side built of two collinear walls, are refused.
- ROOF-VALLEY-NEAR-EQUAL: an L whose arms differ by under 12 in (but are not equal) is refused; the narrow arm's ridge-end node would crowd the hip from it to the main ridge.
- ROOF-VALLEY-LAYOUT: 1.2.0 lays commons out on center every spacing from the ridge-end common's center (B4's 60, 84, ...); 1.1.0's side commons are laid from that common's outer face (the deck joist rule). Equal on B3 and B4; they differ only on a ridge longer than one spacing plus one thickness.
- ROOF-VALLEY-SKIPPED: a layout line whose valley cheek would cut its seat (wing-48's wing left Y 120) is not framed, as ROOF-TAIL-JACKS; framers fill it by hand.
- ROOF-WALL-EDIT-STALE: a roof re-expands from its walls at each evaluation, but a wall edit does not re-validate the roof at write time; an edit that breaks the outline shows as the roof's rebuild error.
- ROOF-LOW-PLATE-CUTTERS: 1.1.0's cutters stand on Z 0, so a typed plate under ~70 in with a 36 in overhang at a steep pitch could clip a tail below Z 0; 1.2.0 stands them on a datum below the lowest tail (1.1.0 is released, unchanged).
- CUT-LIST-PRICES-STOCK-QTY: the panel has no Stock qty column (it equals Qty until CUT-LIST-NESTING; the Ext. price tooltip shows it); add the column when nesting makes them differ. The CSV has it.
- CUT-LIST-PRICES-STOCK-LENGTHS: the dialog mirrors `STOCK_LENGTHS_FT` in `api/priceBook.ts` because `/api/v1/materials` does not serve it; serve it beside the profiles and drop the copy (a drift is a 422 on save, not silent).
- CUT-LIST-PRICES-EDIT-PRICED: clicking a priced cell does nothing; it could open the book on the entry that priced it, as a blank opens a new one.
- CUT-LIST-PRICES-DRAWING-RUN: the drawing's 320 px side panel hides the Run (qty x length) column to fit the two price columns; a wider drawing panel would bring it back.
- SHELL-EDGE-DETERMINISM (was in Next): the sealed cross-bored rod rebuilds with 21 or 20 edges depending on OCCT's address order (46c075f); volume and faces agree, so it is a determinism nit, not wrong geometry.
- FLOOR-IDS: `loft.floor` 1.0.0 names joists by slot with integer indices (`joist/0`, `joist/1` the end joists, `joist/k+1` slot k), so it does not have WALL-MEMBER-RENUMBER's bug; if that fix adds string slot names, the floor can adopt them in a 1.1.0.
- WALL-SHEATHING-JOINTS: outside corners are lapped only where one wall butts another square on the same base (B2's corners); a mitered or offset corner, walls on different bases and T-junctions keep butt ends, and a wall end within 1/8 in past a joint still leaves a hair panel (only openings snap).
- SHEATHING-OVER-RIM: wall sheathing stops at the wall's base; on a platform floor real OSB laps the rim joist down to the sill (Chief's sheathing extension), which would also tie the walls to the floor.
- SUBFLOOR-OPTIONS: the subfloor offers 23/32 plywood only; 23/32 T&G OSB (AdvanTech) is the common alternative, and the panels are not glued or T&G in the model.
- SHEATHING-TREE-SIZE: each panel is a sketch and an extrude, so an 80 x 80 ft floor at 8 in o.c. with its subfloor is 676 features of the 1,000-feature tree (PLUGIN-CAP).
- PRICE-BOOK-428: a client that PUTs the price book without If-Match now gets 428 (OPERATIONS upgrade notes); loft-script has no price-book helper, so only raw API callers are affected.
- B7-TAILS-THROUGH-OSB (BUILDING-OUTLINE, wrong geometry in released versions): a gable's heel sits on the framing's outside face, so on sheathed walls each 12 in tail passes through the eave wall's OSB below the plate's top. The round's typed B7 (roof 1.3.0 on walls 1.2.0) shares 43.1006 in^3 over 36 pairs, so its 264 895.4795 in^3 counts that twice. Roof 1.4.0 on an outline notches the OSB round the tails (264 852.3789 in^3, no interference); stored 1.0-1.3 roofs keep the overlap. Since roof 1.5.0 (ROOF-THROUGH-SHEATHING-UPDATE) a stored roof is warned with the overlap, and one that picks its walls offers an undoable Update to 1.5.0; a typed roof, as the round's B7 gable, is warned only.
- ROOF-HIP-SHEATHING-NOTCH (closed in roof 1.5.0): a hip on sheathed outline or picked walls notches every common, jack and hip out of the OSB (golden `b3-outline-hip-sheathed`).
- ROOF-VALLEY-SHEATHING-NOTCH: roof 1.5.0 refuses a roof on sheathed walls where a member's trim acts inside the OSB, since its notch would then not be the member: a valley cheek inside the OSB near an L's inside corner, or a hip whose overhang is under the sheathing's thickness. B4-like Ls frame; the cut would need the trimmed member as its tool.
- ROOF-TYPED-THROUGH-OSB: a roof on its typed bearing picks no walls, so Update cannot notch it and it keeps the warning (the QA round's typed B7). Rebuilding the house on an outline fixes it; a gable on picked single walls (ROOF-BEARING-WALLS) would let Update fix it in place.
- OUTLINE-ANGLES: an outline's lines must run along the sketch axes (horizontal or vertical, read without a solver), so a house turned 30 deg or with a 45 deg bay is refused. Angle dimensions are nonlinear and need the solver's answer in documents.
- FLOOR-OUTLINE-SHAPES: floor 1.2.0 fills a rectangular outline only; an L floor needs its joists laid out per arm (Chief frames each room's floor).
- OUTLINE-HOST-STANDALONE: an outline wall laps its own corners only; a later single wall butting an outline wall's end gets its corner rip, but the outline wall never emits a return for an earlier single wall.
- B7-HOUSE-STRETCH (QA-B7): lengthening B7 24 -> 28 ft takes 8 feature edits (floor, three walls, roof and the front wall's three openings). Nothing is linked: walls do not join, floor and roof do not read the walls (ROOF-GABLE-WALLS), and openings sit at an offset from a clockwise wall's start. The front wall's door and windows therefore jump 48 in unless each offset is retyped, in an order that avoids a transient framing overlap (the door's new place is refused until the window beside it moves). In Chief Architect you drag one wall.
- B7-OFFSET-FROM-START (QA-B7): on a front wall drawn clockwise (X 288 -> 0), the window "at X 60" needs offset 228, so every front-wall offset is mirrored by hand. Revit and Chief show temporary dimensions from the nearest wall end (see OPENING-DRAG).
- B7-MIXED-FRACTION (QA-B7): "11 15/32" is refused ("Unexpected '15'") and "11-15/32" is accepted as 11 - 15/32 = 10.53125, so a framer's usual notation silently drops a wall 15/16 in into the subfloor (no interference check: B2-E2E-INTERFERENCE). Chief Architect reads both as 11 15/32; Fusion's expressions subtract, as Loft does.
- B7-OPENING-UNITS-PRICE (QA-B7): the door and the four windows are not cut-list or price-book lines, so a house's price leaves out its doors and windows. Chief's materials list prices them.
- B7-OPENING-SIZES (QA-B7): Window defaults to 24 x 36 and has no size list, so each of B7's three 36 x 48 windows has two fields retyped. Chief and Revit pick from a catalog (3048, 2436).
- B7-TREE-STATUS-DASH (QA-B7, seen once): after editing Wall 1's start and length on a solved B7, the tree showed "—" instead of OK for Wall 4 and Window 5 until the next edit.
- PERF-LOCAL-REMAINING: at N=200 a local hole still costs ~114 ms, a quarter of it face resolve (`_planar_cores` integrates every planar face) and a fifth the whole-body `UnifySameDomain`; fillets ~226 ms, rung forks 0.84 s, publish ~1.8 s (RESEARCH §15b).
- PERF-LOCAL-SCOPE: the `boolean` feature, mirror and pattern still take the whole-body boolean; only extrude/revolve add and cut and Hole try the local path.
- PERF-LOCAL-HOLE-POCKET: `hole.py` measures the pocket from the local faces even when the guard then forces the fuzzy retry, so pocket and body can come from different booleans.
- PERF-LOCAL-TRIPWIRE: the local boolean's only runtime check is its volume bounds; a CI tripwire comparing local and whole-body volumes on a fixed set would catch drift on an OCCT upgrade (also fix `pattern.py`'s docstring: an emptied trimmed copy is dropped, not passed through).
- GEAR-LOFT-CUT-COST: the 24x ruled helical gear's 3.6-19 s is section count times host load; ~41 % OCCT's B-spline cut and ~27 % the final adaptive volume at VOLUME_EPS 1e-10 (not a bug; RESEARCH §15b).
- SKETCH-DOF-PER-ENTITY (benchmark 2026-12): fully-defined ink is whole-sketch only (free = blue, DOF 0 = scribe white) because the solver reports total DOF; per-entity black/blue as in SolidWorks and Fusion needs per-entity freedom from the solver.
- E2E-LOAD-TIMEOUTS: under load average ~20 some craft9c, fillet-chamfer and constraints specs time out in fixture setup or at `fillet-mode-pick`; traces show setup waits, not assertion failures.
- PICK-BOX-ORBIT (benchmark 2026-12, founder decision): while an edge set is being picked, a left-drag from EMPTY canvas draws a box instead of orbiting (SolidWorks' left-drag); a press on the model still orbits. Outside picks nothing changed.
- PICK-FILTER-BODIES: the selection filter offers only what the armed pick accepts, so Bodies never shows yet; a fillet that takes a whole body's edges would be its first user. Vertices have no key because V is body visibility.
- PICK-TOOLS-SCOPE: Select Other and box select are wired for edge picks (fillet, chamfer, edge flange, hem); face picks (shell, draft, sketch plane), hole points and measure have the filter or the mark fade only.
- SELECT-OTHER-UNIT: Select Other rows name edge lengths in mm whatever the document unit.
- PICK-DRAG-RELEASE: an orbit drag that starts and ends on the model can pick an edge on release, because r3f clicks have no travel check (Alt-drags now do it too).
- PICK-BOX-GAPS: a box samples at most 64 points per edge span, so an edge seen only through a gap narrower than about 23 px on a 1500 px span can be missed; an edge with a vertex behind the camera is skipped entirely.
- PICK-HOLD-CANCEL: pointercancel does not clear the hold timer, so a canceled pen press can still open Select Other.
- SKETCH-BOX-POINTS: a sketch box takes curves only; a standalone point inside it is skipped.
- PICK-TOUCH-HYBRID: a faded pick mark lets a tap through only where the primary input has no hover; on a touch laptop a tap can still land on an unseen mark.
- APPEARANCE-FACE-COPIES: a body copied by a mirror or a pattern starts uncolored; Fusion's copies take the seed's face colors.
- APPEARANCE-JOINED-WALL: when two features' walls join into one face it takes the older feature's name (as feature references do); if a cut then leaves only the newer feature's part, a color put on it follows the older feature when that one moves.
- APPEARANCE-UNNAMED-FACES: faces the naming gives no name of their own (the sides of some sweeps, some fillet, shell and boolean faces) are known by their place, so their color is kept but not shown once their feature moves.
- APPEARANCE-PINNED-VIEW: for an occurrence pinned to a saved version the assembly page evaluates the part's present features and draws its present colors (`evaluateRequest.ts:105`), while an export uses the version's colors (nothing in the app can pin yet).
- APPEARANCE-FACE-KEYBOARD: the Appearance panel's face pick gives flat faces a keyboard mark; curved faces take the pointer only.
- APPEARANCE-NESTED-TWIN: an opposite-hand twin placed by a mirror INSIDE a sub-assembly draws gray (its row names no part); exports color it.
- LOOK-HOVER-MANY-BODIES: with 60 bodies in realistic view, hovering a swatch blocks the page for up to 0.8 s on a software renderer.
- LOOK-WEAK-GPU: the realistic style has only been timed on a software renderer here; time an orbit of the largest assembly on an integrated GPU and retune the step-down (18 frames a second) if needed.
- LOOK-DRAWINGS: a shaded drawing view and exports carry a stored look's color only, never its grain; a body with a material and no appearance exports uncolored, as before.
- APPEARANCE-ORPHANS: an appearance whose body's creating feature is deleted stays stored (harmless, never drawn); nothing prunes it.
- E2E-SCREEN-OF-OCCT-ORTHO: in the front ortho view `screenOfOcct` returned a stale screen point right after the view change; section-appearance.spec derives points from lit pixels instead.
- FACE-SEAT-FRAMES: face marks (`useSurfaceMarkBurial.ts`) still place their seats inside rendered frames, asking for one per slice; edge marks do it between frames.
- SEAT-OFFER-SWAP: when the offered edges change to a different set of the same count, edge marks keep the old set's seats until the next pass, which now waits for a moving camera to stop (`useEdgeMarkAnchors.ts:819`); return `fallback` until the current set is published.
- SEAT-LATE-GAUGE: gauges are re-read only after a rendered frame, so one mounted after the last frame may leave a mark seated under it; refresh the keep-outs when a pass starts.
- SECTION-RIM-PICK: with a section exactly on a face, that face's rim edges count as removed and cannot be picked until the plane moves (`sectionView.ts:159`).
- PREVIEW-SECTION-PICK: with a section on, a click on material a fillet preview adds passes through to what is behind it, since picks follow the body before the fillet (`ModelMesh.tsx`).
- REQUEST-ID-500: an unhandled 500 carries the request id in its body but not in the `X-Request-ID` header (`py_kit/app.py`).
- RIB-LINE-CONTACT-COUNT: `rib_line_contact` counts edges, so it can refuse a good rib when the body already has a line contact and the rib covers part of it; compare contact length instead (`kernel/rib.py`).
- RIB-V-TIP: a one-sided V whose tip is on a wall with its thickness inside shows a corner of thickness x cos(apex) past the other leg, and is refused at 90 degrees or wider.
- RIB-LEG-ALONG-WALL: two joined web lines whose corner is on or in a thin divider, one of them within about 3 degrees of it and wider than the metal left behind it, build a strip behind the divider (7 to 105 mm^2) or are refused; drafted or not.
- RIB-SHALLOW-LANDING: a web line that crosses another within about 5 degrees and ends just past it loses the sliver of its drawn end beyond that web (5 mm^2 in one of 163 layouts).
- RIB-CROWDED-ENDS: where three or more web ends come within two thicknesses of one place, about 5% of random layouts keep a small hole between them (under 3 mm^2) or a thin wall beside another, and 5 to 20% are refused in words; all as before the tip rule.
- RIB-DRAFT-ORDER: where three or four drafted web ends crowd one place, the order of drawing can still change the foot slightly (33 mm^3 of 13 478) or get the web refused (`rib_opening`), in 2 of 360 clusters; older than the tip rule, and not seen undrafted.
- RIB-JOG-NAMES: the end faces of a jog between two webs set off sideways, and some of the floor's pieces beside a web, have no face name.
- RIB-THIN-NECK: two webs that face each other set off sideways by about 0.97 of their thickness are joined by a very thin neck.
- RIB-FLOOR-REPICK: a later sketch on a piece of the floor beside a web that changed shape can need picking again (`subshape_ambiguous`).
- SHELL-OPEN-LOOP: the 120x80 enclosure's volume moves through STEP, and it starts before Shell: drafted and corner-filleted it holds, the R3 foot fillet moves it by 0.75 mm^3, and shelled it moves by 0.28 (6e-6). Shell also leaves the floor's edges overlapping by 0.00076 mm at the corners. The boolean guard allows for that (`properties.common_volumes`); the reported volume does not.
- RIB-NARROW-BOSS: a web ending on a boss narrower than itself is refused, while one ending short of it runs round it to the wall (`kernel/web_walls.py`).
- PATTERN-COPY-FACE-NAMES: some pattern copies have no face name (the 3-hole and 6-hole goldens), so thickening the plate makes a joint at the far end or middle of a copy's bore error; the near end and Concentric hold.
- WRONG-CAUSE-SPLIT: a cut that leaves the body in pieces is blamed on its profile when a corner of it also touches its own edge off the body (whats_wrong.py `boolean_failed`); keep the "in N pieces" message there.
- SECTION-GHOST-SEATS: ghosting a body with a section on changes the cut face but not the offered edges, so edge marks may keep old seats until the camera moves (`EdgeBandLayer.tsx:197`).
- DRAWING-EXPORT-NOTES: a second export pressed while one runs is dropped silently (P then D gives only the PDF); Ctrl+Z right after Enter, while that save is in flight, is ignored; the refused-save message doesn't say that the PDF issued beside it lacks the edit.
- FASTENER-LENGTH-FOLLOW: a placed screw's length stays when its plates get thicker; one that no longer reaches through its nut is flagged in the component list and parts list, but a screw in a tapped hole that loses engagement or bottoms out is not, nor is a stack inside a sub-assembly. Without a shared stack, a nut more than 3 thread diameters past a screw's tip is taken to be something else's and not flagged; nor is a screw or nut placed by hand with no mate. Two opposed joints on one line whose nuts were inserted separately are not flagged either: position can't say whose nut it is. A recessed hole made wider leaves a countersunk head at its old height until it is edited.
- FASTENER-EDIT-UNEVEN: "Every hole like it" warns of holes whose parts differ when inserting; editing a stack that a pattern repeats does not check the copies' holes.
- FASTENER-EDIT-MATES: changing a fastener's type can break a mate the user made to its head; the preview shows the fastener but names the broken mate only after OK.
- FASTENER-EDIT-LINKS: a part sketched in context from a fastener's edges is not re-linked when that fastener changes size.
- FASTENER-CSK-WIDE: a 90 degree head in a wider-angled countersink (120) is seated by the outer rim, so it overlaps the plate; the dialog says the angles differ and Clash lists it.
- ASM-SECTION: an assembly has no section view; to look inside a bolted joint, import its STEP into a part.
- FASTENER-RANGE: metric coarse M3 to M12 only; no fine or inch threads, button or set screws, or partly threaded bolts (ISO 4014).
- FASTENER-MODELLED-CLASH: a threaded rod modeled by hand under a library nut lists as a clash, since it can't be told from a dowel.
- FASTENER-CALLOUT-SIZE: a hole's callout is matched by diameter within its part, so a plain hole of the same diameter as a tapped one beside it counts as tapped.
- SKETCH-OVERDEFINE-LARGE: in a sketch of 50 or more entities, a conflict is named only when its dimensions sit within about 48 entities of the one added; a longer closed chain gets the general message.
- SKETCH-OVERDEFINE-SYMMETRIC: Horizontal plus Symmetric on one line, where one repeats the other, is not reported as over-defined.
- SKETCH-LARGE-SOLVE: a 600-line fully dimensioned sketch takes about 86 s to rebuild on a busy machine, nearly all of it the solve; the gateway gives up at 90 s.
- OVERDEFINE-CARD-GAPS: the over-defined card can miss or misfire: an inch
  part with `W + 1` typed never gets it (a failed solve never settles); opening
  sketch B straight from A keeps A's finding (reset on a `featureId` change, not
  on `bind`); redo of an undone conflict shows neither card nor flags.
- DIM-REFUSED-LABEL: a dimension formula the server refuses (an angle of 180 or
  more, a driven dimension sharing a parameter's name) still shows the browser's
  value beside the error; apply both rules in `sketch/liveReadouts.ts`.
- DRAW-VIEW-HOME: a hand-placed view stopped by a smaller sheet's border does not return to its exact place on the larger sheet; notes and dimension texts do.
- DRAW-NOTE-EDIT: a note on a drawing can only be deleted; it needs edit text and move, like a dimension, in its right-click menu and by double-click.
- DRAW-FIT-UNASKED: the drawing page asks for Fit offers on every version of a sheet with an issue; on a large assembly, ask only when Fit is opened.
- SEARCH-DRAWING: the `/` command search works in the part, sketch and assembly workspaces but not on the drawing page yet.
- ASM-MANY-COPIES: an assembly of 490 copies still draws every component, ground shadow and edge set one by one; instancing them would cut the frame further (about 1,500 draws now).
- MIRROR-GHOST: Mirror shows no ghost of the features it will reflect; `FeatureGhosts` can draw one with a reflected placement.
- MARK-YIELD-TOUCH: a touch move skips `updateYield` (`pickMarkLayer.tsx`), so a mark that yielded to a mouse keeps yielding to a finger until the next mouse move.
- PATTERN-GHOST-EMPTY: a pattern previews no ghost, and says nothing, when a scoped feature has no faces left on the body or the overlay request failed (`PatternPreviewLayer.tsx`).
- SEAM-VERTEX: the point where a seam meets a cylinder's rim is still offered as a vertex (measure, 3D sketch snap, hole point); SolidWorks and Fusion have no vertex on a full circle.
- SEAM-NUMBERS: edge labels ("Edge 14") use the kernel's numbering, which holds the hidden seams, so numbers can skip.
- SHELL-SEALED-BYTES: a Shell with no opened face is not byte-reproducible on some bodies: the same sound tree, built twice, differs in the last digits of volume and in the mesh and STEP bytes (seeds 100 and 111 of `test_failed_feature_dependents.py`; older than RESEARCH §39).
- After a failed body feature in a part of several bodies, a cut of "all" bodies leaves the active body in doubt, so later joins, cuts and shells wait until a feature picks its body.
- REVISION-ID: revision table rows have no stable id, so an open cell follows its row by what the row says and refuses when two rows read the same; an `id` on `Revision` (loft-wire, filled in for stored rows) would make that exact.
- DRAW-GRAB-UNDER-FRAME: a dimension value between a part and its caption, or beside the next view, lies under a view's drag frame and cannot be picked up on the sheet; the panel's Move works.
- DRAW-GHOST-INSIDE: a new edge-to-edge dimension's ghost opens inside the part, though it prints outside it when it is put down without being moved.
- EDIT-FIRST-BODY: editing the feature that makes the first body (or anything before it) still draws the finished part, since no body comes before it; nothing on it can be picked. Fusion shows an empty scene with the preview.
- SKETCH-REPLANE: a saved sketch cannot be moved to another plane or face; its plane is set when it is made.
- BROWSER-WIDTH: the part browser is 320 px wide, not the mock-up's 280, because it shares its column with the feature editors.
- BROWSER-NESTED-MOVE: a sketch under its feature moves only with that feature; nothing on screen moves it alone in the build order.
