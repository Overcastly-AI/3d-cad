# Vision

Owned by the `product-manager`. The founder decides. Longer reasons and the
full test tables: `git show 36ea73b8:docs/VISION.md`.

## What Loft is

The best open-source parametric 3D CAD: browser-based, self-hostable,
MIT-licensed, made by Overcastly AI (https://overcastly.com). "Loft" is a
working name.

We will not beat SolidWorks on a 30-year feature list. We compete on four
things a per-seat, cloud-locked incumbent cannot offer:

1. **Free and unlimited.** It runs on your hardware, so an extra seat costs
   nothing, and no document is held hostage.
2. **Your data, your files, your compute.** STEP-first, an open document
   store, and it runs fully air-gapped.
3. **Open and extensible.** The modeling API is Python (`loft-script`).
4. **Agent-native.** A planned MCP server will let a coding agent build and
   edit parts (MCP-SERVER).

Everything else is table stakes.

## The question

> **Would a working engineer model a real part in this today?**

People switch to escape Fusion's licensing, cost and lock-in. They stay only
if modeling does not cost them time. So:

- **Follow mainstream CAD conventions.** Put a feature, option or gesture where
  Fusion 360, SolidWorks and Onshape users expect it. Diverge only for a reason
  written down here.
- **Flow comes first.** The next step is visible from where the user is. A drag
  handle is the primary control, a typed value the precise fallback. There are
  no dead ends.
- **The viewport is the hero.** The chrome stays quiet and keyboard-first, and
  the tool should feel like Fusion or Plasticity.

## Base tooling and plugins

Base tooling is the core that Fusion 360, SolidWorks and Onshape share: sketch,
extrude, revolve, sweep, loft, hole, fillet, chamfer, shell, draft, pattern,
mirror, datums and assemblies.  A deprecated
feature keeps rebuilding every stored part but cannot be authored again; the
first is the extrude twist, now a Sweep with twist (founder, 2026-10-09).

Everything else is a plugin: a custom feature, as in Onshape, with a typed form
whose inputs live in the feature tree. At rebuild it expands into base features,
so it can never make geometry the base tools could not (RESEARCH §23).
First-party plugins ship with Loft, starting with the Build group of building
generators, lumber materials and a cut list (founder, 2026-10-15;
`reference-parts/buildings.md`). The Build group is an add-on, off by default
(founder, 2026-12-25).

## Reference parts

These drive priority. `qa-tester` models them end to end in the real app about
once a week, and whatever blocks them goes to the top of `docs/BACKLOG.md`.

Last run 2026-09-30 @ `9767a90`. All five were built and exact.

| Part                                                                                     | Exercises                                       | Time, gestures       | Found                                                                                       |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------- |
| Helical gear: m2, 24 teeth, 15° helix, bore + keyway (`reference-parts/helical-gear.py`) | helix, sketcher precision, pattern, parameters  | 21 min, ~90          | two typed-entry bugs cost redraws; not parametric                                           |
| Mounting bracket: plate, 4 bolt holes, boss on a face, picked-edge fillets               | sketch on face, multi-loop profiles, edge picks | 9 min, ~60           | a face click in plane-pick sketched on XY                                                   |
| Enclosure housing: draft, open-top shell, rim fillet                                     | draft, shell, fillet order                      | 6 min + 20 of rework | first pass filleted 2 unseen inner edges (overlapping marks)                                |
| Flanged duct: round-to-square loft, offset datum, flanges on both ends                   | loft, datums, sketch on face                    | 17 min, ~75          | Shell fails on the loft, so an inner loft was cut                                           |
| Pulley/hub: revolve, lightening holes, rim fillet                                        | revolve, cut patterns                           | 5.5 min, ~70         | chained lines took the 12-segment profile from 24 clicks to 13                              |

Add a sheet-metal bracket and a bolted two-part assembly when those areas are
next in line.

### Hard parts

`qa-tester`, headless Chromium at 1280x800, every value typed. Each part was
exported to STEP, compared with an independent build123d script, then an early
dimension was edited. Results of 2026-10-01 @ `ab31825`
(`docs/screenshots/hard-parts-2026-10-01/`):

| Part                                                                                                | Result                                                                                                               | Time, gestures     |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Molded enclosure half: 120x80x35, 1.5° draft, 2 mm shell, lip, 4 bosses, 4 ribs, screw holes        | partial: 49 623.6 mm³ (script 49 622.9), holes cut as extrudes, sharp lip corners; the width edit lost Fillet1       | over 60 min, ~650  |
| Sheet-metal bracket: 60x40x2 base, two 90° flanges, a relieved 45° flange, hem, hole near a bend    | partial: exact, but the flat pattern is refused (FLAT-PATTERN-PARTIAL); the base edit made Hole1 ambiguous           | 6.5 min, 68        |
| Duct transition: Ø60 to 80x40 loft over 100 mm, 2 mm wall, R80 swept bend, bolted flanges           | exact, before and after Ø60 -> Ø64, by an inner loft cut because Shell fails (LOFT-SHELL)                            | 13.5 min, 188      |
| Turned shaft: Ø60/30/25/20 revolve, 2 circlip grooves, keyway, chamfers, 6-hole flange, cross hole  | exact; one dimension on the typed profile tore it open (since fixed); the other edits rebuilt                        | 7.3 min, 131       |
| Impeller: Ø40 hub, twisted ruled-loft blade x7, R1 root fillets, Ø12 bore with keyway               | exact; hub Ø40 -> Ø44 lost all 14 fillet edges                                                                       | 7.6 min, 133       |

The lost picks led to DESIGN-INTENT-REFS. After its step 1, at `7916a63`, the
18-feature enclosure passed its edit and the bracket and impeller did not
(`docs/screenshots/hard-parts-rerun-2026-10-01/`). After steps 1-3, at
`fbaaa6c` on 2026-10-02, all three edits passed
(`docs/screenshots/hard-parts-rerun-2026-10-02/`):

| Part                          | Edit             | Volume after, mm³ | Check                              |
| ----------------------------- | ---------------- | ----------------- | ---------------------------------- |
| Bracket                       | base 60 -> 70    | 12 518.87         | equals the hand calculation        |
| Impeller                      | hub Ø40 -> Ø44   | 34 323.59         | script 34 323.59, empty difference |
| Enclosure (6-feature core)    | width 120 -> 130 | 45 490.69         | script 45 490.79, empty difference |

That run also found a correct fillet refused on a tangent chain (one pick
carried round an 8-edge loop). It is fixed: one pick now rounds its chain.

## Part complexity ladder and reference assemblies

Parts get harder in five levels, with 3-4 fully dimensioned parts per level
(`docs/reference-parts/ladder.md`). A part **passes** when it is built in the
app without a workaround, a named early-dimension edit rebuilds every later
feature, and its volume and key dimensions match an independent script to 1e-4.
A level is attempted only once the previous one passes with no open
wrong-geometry finding.

1. The five reference parts above.
2. Workshop parts: pillow block, sheet-metal tray, hydraulic manifold, ribbed bracket.
3. Molded, formed and swept: drafted and ribbed housing, 1U rack chassis, 3D bent tube, two-body knob.
4. Commercial, 100+ features: guide-rail grip, parametric heat sink, edited imported STEP, gearbox housing.
5. Hardest: ISO 4762 design-table family, area-law pump volute, four-runner intake manifold.

**Status (2026-10-09):** level 1 is built 5/5 but has not passed. Its two
wrong-geometry findings (EDGE-MARK-OVERLAP, SHELL-WRONG-SOLID) are fixed, but no
rerun has checked the five edits since.

Reference assemblies (`docs/reference-parts/assemblies.md`) pass the same way, in
order. Joints pick a joint origin on each part plus a motion type, as in Fusion
and Onshape (ASM-JOINTS).

- **A1 butt hinge:** 2 parts, a revolute joint limited to 0-180°.
- **A2 bench vice:** 7 parts, 12 instances, a slider, BOM, interference and a drawing.
- **A3 linear stage:** 16 parts, 73 instances, a sub-assembly, fastener patterns, an in-context edit and time budgets.

Reference buildings (`docs/reference-parts/buildings.md`, with the numbers) pass
the same way, built from Build-group plugins with no member drawn by hand:

- **B1 deck:** 12 x 16 ft with guard, pier footings, a stair and a cut list.
- **B2 shed:** 10 x 12 ft stud walls, a hosted door and window, a 6/12 gable roof.
- **B3 hip shed:** B2's walls under a 6/12 hip roof.
- **B4 L-shaped house:** six walls under a hip roof with a valley.
- **B5 shed on a floor:** B2's walls on a framed, sheathed floor, priced per sheet.
- **B6 timber frame:** two 8x8 bents, every joint a pegged mortise and tenon.
- **B7 small house:** 24 x 16 ft from one outline sketch, sided, roofed and priced, with a second story, drywall, a plan, elevations and a yard order. Missing: framing, foundation and electrical plans, and a span check.
- **B8-B10:** B7 on a slab, on a crawl space, and with two partitions (founder 2026-10-23).
- **B11 detached garage:** 24 x 24 ft with a 16 x 7 overhead door. Not built (GARAGE).
- **C1-C4 casework** (founder 2026-10-23, `casework.md`): a base cabinet, a kitchen run on B10's wall, a melamine vanity and a bath vanity. Built, with goldens.

## Daily-driver scorecard

Graded against SolidWorks, Fusion 360 and Onshape: ✅ better, ➖ parity,
❌ behind. Grades are from 2026-09-16. Re-grade a row only from a reference-part
run or a live-app check (BENCH-3 is next). The "Why" text is kept current.

| Area                       | Grade | Why                                                                                                                                                                                 |
| -------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sketching and constraints  | ➖    | Lines chain, body edges project into a sketch, and expressions and part parameters drive dimensions. 3D sketches hold points and lines only.                                        |
| Part modeling              | ➖    | Core features compose on real parts, with Through All, To Next and To Face extents. Shell fails on a round-to-square loft.                                                          |
| Selection and picking      | ❌    | Overlapping marks are fixed, one pick rounds its tangent chain, and a face or loop selects its edges. Not re-graded since.                                                          |
| Assemblies                 | ➖    | Joints with drag and limits, sub-assemblies, component patterns, mirrored components and in-context edits. No flexible sub-assembly. Re-grade from A1-A3.                           |
| Interop (import and export) | ➖    | STEP round-trips on foreign parts. No IGES.                                                                                                                                         |
| Drawings                   | ➖    | Views, sections, dimensions, PDF and DXF; a house's plan, elevations and yard order in feet-inch.                                                                                   |
| Sheet metal                | ➖    | Flanges, hems, flat-pattern DXF. The hard-parts bracket's flat pattern is refused.                                                                                                  |
| Workspace and documents    | ➖    | Parts, assemblies and drawings. Parts keep named, restorable versions; assemblies and drawings have none.                                                                           |
| Performance on real parts  | ❌    | On 4 cores, a 200-feature test part opens in 9.2 s on a quiet machine and about 12 s on a busy one, and an edit at feature 104 takes 7.0 s. The target for 1.0 is in `docs/ROADMAP.md`; the plan is RESEARCH §15.                   |
| Collaboration and versions | ❌    | Named part versions only: no automatic history, branches, compare or realtime presence.                                                                                             |
| Scripting API              | ➖    | `loft-script` shipped, versions included.                                                                                                                                           |
| Agent access (MCP)         | ❌    | Not started. Autodesk and Onshape shipped servers in 2026 (`docs/design/agents/`); ours must be better at catching wrong geometry, on your own hardware.                            |
| Free and unlimited         | ✅    | The air-gap claim is gated by `check-air-gap.py`.                                                                                                                                   |
| Your data, your files      | ✅    | The backup and restore drill runs in CI. A part and its named versions export and import as a `.loft` file (`docs/FILE-FORMAT.md`).                                                 |

## Not building (for now)

- CAM and simulation/FEA, until the modeling core is a daily driver. The
  scripting API is the answer for these.
- A native desktop app. Loft is browser-first.
- Cloud SaaS billing. Self-hosting comes first.

## Delegated decisions

Newest first. Each line's ID is in `docs/BACKLOG.md` or `git log --grep=<ID>`.
Reverse any by editing its line.

**2026-12-30 (founder: "Do what you need. You know best")**

- Compact frame: header and ribbon are one row; Render and Export are one Output drawer on the right; Units is a page of Document settings, with the unit as the last word of the view bar (COMPACT, `docs/design/compact/`).
- Timeline: direction A, a slim strip with folders, add and cut colors and play keys; a card says what each step did, pictures on it later (TIMELINE-2, `docs/design/timeline/`).
- One file: a design owns its parts and each part keeps its own feature list; one list, Designs, in place of Parts and Assemblies; new screws are copied into the design; a changed linked part shows at once in every design that uses it (ONE-FILE, `docs/design/one-file/`).

**2026-12-25 (founder)**

- The Build group is an add-on, off by default and switched on per user. Parts that hold building features open, rebuild and edit either way (ADDONS-BUILD).
- Realistic materials in the viewport, then a visual material picker, then a Render button, in that order (MATERIALS-REAL, RENDER-BUTTON). Blender stays out: it is GPL and a desktop program.

**2026-11-10 (product-manager, eleventh pass)**

- The permit set comes first, because B7 still cannot go to a permit desk: FRAMING-PLANS, FOUNDATION-PLAN, SPAN-CHECK, then GARAGE, ELECTRICAL-PLAN and WINDOW-CATALOG. Porches go to Next; dormers and plumbing to Later; house plus deck stays under HOUSE; a yard-order CSV is a Note.
- Span checks warn and never refuse, against the 2021 IRC tables, SPF #2 by default. A size the table lacks is checked as the nearest smaller one listed, or noted unchecked. Open for the founder: it changes `buildings.md`'s "not a structural design".
- An overhead door's rough opening is the door's size, under an LVL header on two jacks a side. Receptacles follow E3901.2.1's 6 ft rule. A catalog window frames the maker's minimum rough opening, Andersen first.

**2026-10-30 (tenth pass)**

- Order (product-manager): roofing, second story, drywall sheets with ceilings, drawing follow-ups, shed roof. Insulation goes to Next; mechanical, electrical and timber-frame houses stay in Later.
- Roofing is a choice on the roof, None by default: 7/16 OSB, synthetic underlayment, architectural shingles at 3 bundles a square plus 10%, drip edge, a 1x fascia one size deeper than the tails and a 1x6 rake board. Trim is nested on stock (ROOFING).
- An update adds by default what its new version frames (structure, named on the badge), never a covering or finish, which the user picks (kernel-architect, ROOFING).
- Deck sheets and fascia boards joint on a rafter's center, as APA asks (kernel-architect).
- An upper floor is a Floor on picked walls with no sills; its stairwell gets doubled trimmers and headers on hangers (SECOND-FLOOR).
- Ceilings are 1/2 in sag-resistant 4x12 sheets across the joists; walls stay 4x8 hung horizontally (GYPSUM-SHEETS).
- A shed roof is a Style on `loft.roof` with a typed high-wall height and a warning when the plane misses a plate (ROOF-SHED).
- Exterior finish defaults to None, and updates add none. A finish on an unsheathed wall warns `wall_finish_no_sheathing` (founder, SIDING-TRIM).

**2026-10-29 (ninth pass)**

- An update takes the new version's defaults for its new inputs, as in Onshape. It may add members but never silently: the badge names them, and a member that cannot fit is omitted with a warning, never a refused update (orchestrator, PLUGIN-UPDATE-ALL). An update that changes nothing gets no badge but rides in Update all. The founder may reverse "adds by default".
- A gable's siding belongs to the roof, which carries the end walls' finish up over the gable and buys it on the walls' line (kernel-architect, SIDING-TRIM).
- Siding is bought by net area plus an editable 10% waste, in whole boards or squares, not counted course by course (orchestrator).
- The stair is its own plugin: risers of at most 7.75 in, treads of at least 10 in, 2x12 stringers at most 18 in apart, a handrail from 4 risers (STAIRS).
- Drawings before siding. The plan cuts 48 in above the lowest floor, dimensions read in feet-inch to 1/16, and the cut list goes on the sheet as a yard order (HOUSE-DRAWINGS).
- "Homes in different materials" starts with the exterior finish: fiber-cement lap, vinyl, cedar bevel. Steel studs stay in Next.

**2026-10-28 (eighth pass)**

- Order (founder: "it's all needed, I don't care what comes first"): OPENING-UPDATE, DECK-FOOTINGS, CEILING-JOISTS, FOUNDATION-TAKEOFF, CASEWORK-B10. Gypsum sheets, gable studs and partition shapes go to Next.
- Stored Build features update one by one or all at once, as ordinary undoable edits, never automatically. Header spacers and foam are drawn, so they are priced (OPENING-UPDATE).
- Deck piers are Ø16 x 12 in under every post, bought as 80 lb bags (0.60 ft³) after the 5% allowance; ready-mix is a choice; one post base Each per post. The founder may reverse this (DECK-FOOTINGS).
- Ceiling joists are on by default for new gables, one 2x8 beside each inner common, as the rafter ties (CEILING-JOISTS).
- Each pour is ordered as its own delivery, rounded up to 1/4 yd³ after its own allowance. Vents and access doors are priced Each (FOUNDATION-TAKEOFF).

**2026-10-23 (sixth and seventh passes)**

- Order (founder: "It's all needed... You are leading this project"): in-flight work, ROOF-THROUGH-SHEATHING-UPDATE, OPENING-UNITS, HEADER-PLIES, FLOOR-JOIST-SPAN; STEEL-STUDS moves to Next.
- Splices use the fewest pieces, then the least waste; joints land on a stud or joist (IRC R602.3.2).
- Window and door units are drawn, picked by call size and priced Each (OPENING-UNITS, WINDOW-DOOR-UNIT).
- Sheets are counted as cut, with an offcut reused only where it covers a whole panel. This reverses the 2026-10-17 count by area, which under-buys (SHEET-COUNT-PIECES).
- Roofs stored before 1.4 get an opt-in, undoable update with a warning, because the fix changes another feature's sheathing.
- Floor joists bear on the Long walls by default, or Front and back, or Left and right. Draw order never changes framing (FLOOR-JOIST-SPAN).
- Hips and hip jacks notch the wall's OSB, as gable tails do (ROOF-HIP-SHEATHING-NOTCH).
- Foundations (founder: "Slab and crawl space."): SLAB, then CRAWL-SPACE, both driven by the building outline. The slab replaces the floor; on a crawl space the floor sits on the stem at Z 0.
- Crawl space: poured concrete, 8 in stem on a 16 x 8 in footing, 24 in high with a warning below 18 in, vents by R408.1.
- Concrete is ordered with an editable 5% allowance, rounded up to 1/4 yd³. Rebar and anchor bolts are listed, not drawn (bolts by R403.1.6).
- Partitions are centered on their sketch line, 2x4 with gypsum on both faces. The wall a partition meets frames its backing, ladder blocking by default.
- A cabinet run is one feature with an ordered list of boxes, in the house part. Default: frameless, 3/4 plywood, US stock sizes.

**2026-10-21 and 2026-10-22 (fourth and fifth passes)**

- Do not build or fork OCCT. Stay on the published, pinned OCP wheels, work around faults and report them upstream (founder).
- SeaweedFS (Apache-2.0) replaces MinIO (AGPL-3.0) as the bundled S3 store; any external S3 works by config (founder, RESEARCH §4, OBJECT-STORE).
- Order: CUT-OBJECTS-TO-CUT, ROOF-L-DOUBLED-COMMON, QA-B7-HOUSE, because wrong geometry goes first; then FORMULA-BARE-UNIT, BUILDING-OUTLINE, OPENING-FROM-END, CUT-LIST-PANEL.
- Cuts default to every body the tool meets, with a list to narrow it. Stored cuts keep the active body, so no saved part changes. Hole reuses the list (HOLE-SCOPE-UI).
- Doubled commons in stored 1.2.0 roofs are fixed in place, because every one is wrong. A reference to the dropped twin is flagged as lost, never rebound.
- A bare number added to or subtracted from a length reads in the part's unit, and the unit is written into the text at save. Factors stay plain. Stored formulas are flagged with a one-click fix, never rewritten silently (FORMULA-BARE-UNIT).
- One closed sketch drives the walls, floor and roof, with Defines Slope per wall (BUILDING-OUTLINE, which took in ROOF-GABLE-WALLS and SHEATHING-WALL-BASE).
- Openings measure from a chosen wall end, by default the one nearer the part origin (OPENING-FROM-END).
- The cut list is a full-height view grouped by system, member, profile and length (CUT-LIST-PANEL).

**2026-10-17 (first to third passes)**

- Order: AUTH-RATE-LIMIT-PROXY, then B1, B2, then WALL-MEMBER-RENUMBER, FLOOR-FRAME, SHEATHING and TIMBER-FRAME. The bike gaps (SKETCH-3D, ASM-MIRROR-COMPONENT, SKETCH-LINE-ANGLE, DRAWING-PARTS-LIST-LEVEL) lead Next, because the bike builds with workarounds.
- A wall frames the openings that name it as host. Pitch is rise per 12. B2's slab is a plain sketch and extrude.
- An angled member's cut length is its overall length, as in a SolidWorks weldment cut list.
- A hip is a Style on `loft.roof`, not a new plugin (founder: "Yes add hip and valley roofs next") (ROOF-HIP).
- A valley roof takes a footprint picked from the bearing walls, not two intersecting roofs (ROOF-VALLEY). Hips drop, valleys are not raised, both 2x8 by default (IRC R802.3).
- Prices (founder: "give me a price column on the cut sheet"): one price book per user, Each per stock length, linear foot or board foot. The offcut is paid for. A missing price is blank, never $0. USD in integer cents, rounded once per piece (PRICE-BOOK, CUT-LIST-PRICES, PRICE-BOOK-VERSION).
- Sheathing is a layer option on Wall and Floor; a panel's sheet is the shortest of 4x8, 4x9 and 4x10 that covers it (SHEATHING, ROOF-SHEATHING).
- Timber sections are S4S (8x8 is 7.5 x 7.5). One joint placement cuts both members. Blind mortise and tenons with pegs come first; cut lengths include the tenons.

**2026-10-16 (delegated by the founder: "launch an agent to understand the goal and answer them")**

- A drawing's parts list shows the top level by default, with Indented and Parts only as choices (DRAWING-PARTS-LIST-LEVEL).
- Line Length + Angle: yes, after Pipe, with the angle-to-axis dimension first (SKETCH-LINE-ANGLE).
- Rebuild speed: RESEARCH §15a step 1 first, step 4 in Next. PERF-REBUILD-LOCAL's 10 s replaces the 22 s target (PERF-REBUILD-200).
- In-context links in a sub-assembly resolve only in their own context assembly (ASM-IC-SUB-CONTEXT). In-context face references come later (ASM-IC-FACES).
- Script and API exports flag failed parts with `X-Loft-Omitted-Occurrences` and a loft-script warning (ASM-FAILED-PART-API).
- Drawing issues stay off the sheet; export shows the count without a confirm. Small parts auto-scale at 2:1; the first-angle bike is 1:50 on A4 (DRAWING-AUTOSCALE).
- `X-Forwarded-For` is trusted from the bundled proxy only (AUTH-RATE-LIMIT-PROXY).
- Twisted-body drawings use exact hidden-line removal within the budget, else a polygonal view flagged approximate (TWISTED-BODY-DRAWINGS).
- A shelled revolve at a shallow angle gets a true offset or a typed refusal (SHELL-REVOLVE-SHALLOW).
