# Mechanical benchmark, second run, December 2026

Rerun of [benchmark-2026-12.md](benchmark-2026-12.md) on 2026-12-24 by
`qa-tester`, at `42815cb5`. Same parts, same counting rule.

## Blocking

**No data loss, crash, hang or wrong part geometry was found.** One item is
borderline and needs a decision:

- **ASM-HOLE-PATTERN-SEED: "On holes" can put bolts in mid-air and call it
  well constrained.** Steps: bracket and M8 bolt, rigid joint in the hole at
  (90, 10); Pattern > On holes; tick the bolt; Pick hole; click the *visible*
  hole at (90, 50); OK. Two of the four bolts hang 40 mm outside the plate.
  Loft reports WELL CONSTRAINED, 0 DOF, "No interferences found", and exports
  are "Ready" (`11-asm-hole-pattern.png`).
  The card does ask for "the hole the seed sits in", and the result is
  visibly wrong and undoes cleanly. But that hole is covered by the bolt head,
  there is no preview, and nothing checks that the seed is in the picked hole.
  With the correct hole picked (hide the bolt first) all four seat exactly.

## Before and after

| Measure | December | This run | Fusion 360 (estimate) | SolidWorks (estimate) |
| --- | --- | --- | --- | --- |
| Bracket gestures, logged / clean | 130 / ~105 | **58 / ~55** | ~45 | ~45 |
| Bracket time, agent / human estimate | 10.3 / ~6 min | **4.6 / ~3.5 min** | ~3 min | ~3 min |
| Bracket features | 8 | 10 (a hole and a 2 x 2 pattern) | 6 | 7 |
| Shaft gestures | 334 / ~200 | **237 / ~155** | ~105 | ~110 |
| Shaft time | 21.6 / ~14 min | **12.8 / ~10 min** | ~7 min | ~7 min |
| Shaft features | 13 | 13 | 10 | 10 |
| Enclosure gestures | 321 / ~200 | **223 / ~170** | ~90 | ~95 |
| Enclosure time | 52 / ~35 min | **14.2 / ~14 min** | ~12 min | ~12 min |
| Enclosure features | 25 | 18 | 11 | 12 |
| **Total gestures, logged / clean** | **785 / ~505** | **518 / ~380** | **~240** | **~250** |
| **Total time, agent / human estimate** | **84 / ~55 min** | **32 / ~28 min** | **~22 min** | **~22 min** |
| Drawing: gestures to four views | 9 | 7 | not estimated | not estimated |
| Drawing: overall size reads 100 | no (90) | yes, by picking two edges | yes | yes |
| Drawing: hole callout, section through the bore | impossible | 3 gestures each | yes | yes |
| Drawing: all bracket sizes dimensioned by mouse | no | **no** (Ø14 bore) | yes | yes |
| Assembly: gestures to a seated, checked bolt | ~12 | 12 without misfires | not estimated | not estimated |
| December's 15 gaps | 15 open | 4 fixed, 10 partly, 1 open | | |

All Fusion 360 and SolidWorks figures are **estimates** carried over from
December. No licence was used in either run. Human times and clean counts are
estimates too.

**What the comparison can and cannot say.** About half of the bracket saving
is method: one Hole plus a 2 x 2 pattern replaced four typed circles. I also
knew the parts. Shaft and bracket times include the edit. Machine load was 6
to 9 while modelling (December: up to 12), and 10 to 15 for the drawing.

## Method

Native stack (SQLite, gateway 8760, Vite 5760), headless Chromium at
1600x1000, deviceScaleFactor 2, plus a look at 1280x800. All geometry was made
with mouse and keyboard in the browser. A gesture is one click, key, typed
value or drag; a native dropdown counts as two. "Clean" drops misfires a
practised user would not repeat. Time is agent wall clock, from creating the
part. Screenshots: `docs/screenshots/benchmark-2026-12b/`.

This build has no fastener library, so the bolt was modelled by hand.

## Checks

| Part | App volume, mm³ | Independent value | STEP re-read | Mass |
| --- | --- | --- | --- | --- |
| Bracket, plate 8 | 52 938.18 | 52 938.18 (new script) | not exported | |
| Bracket, plate 10 | 64 078.44 | 64 078.44 (new script) | 64 078.44, 100 x 60 x 25 | 173.01 g in 6061, hand 173.01 |
| Shaft, Ø30 | 76 652.77 | 76 652.81 (new script) | not exported | |
| Shaft, Ø32 | 80 490.75 | 80 490.81 (new script) | 80 490.75, 60 x 60 x 108 | 633.46 g in 1018, hand 633.46 |
| Enclosure, 120 long | 52 289.95 | 52 289.25 (December script) | not exported | |
| Enclosure, 130 long | 55 143.62 | 55 143.34 (December script) | **55 142.69**, 130 x 80 x 36.5 | 57.35 g in ABS, hand 57.35 |
| Bolt | 2 237.99 | 2 237.99 by hand | in the assembly | |
| Bracket and four bolts | 73 030.41 | 73 030.41 by hand | 73 030.41, five solids | |

Every STEP file is valid, and each part is one solid. The enclosure's nine
earlier stages equal December's app values to 0.01 mm³. Its app volume is
0.93 mm³ (17 ppm) above an adaptive integration of its own STEP file: far too
small to matter in a mass, but large enough to trip the guard described next.

**Edits.** Plate 8 to 10: 3 gestures, all rebuilt. Shaft Ø30 to Ø32: all
rebuilt, but only after the sketch failed once (see gap 12). Enclosure 120 to
130: 6 gestures, all OK, but the lip and right-hand bosses stayed behind, as
in December, because the lip was typed and not offset from the rim.

## December's 15 gaps

| # | Gap | Now | Evidence |
| --- | --- | --- | --- |
| 1 | Picking in a busy model | **Partly** | No re-frame or coasting; Alt+click Select Other reached a hidden edge first time; rib roots took one rule instead of 15 minutes. But marks still take clicks: a click exactly on the Ø30 shoulder edge took the Ø25 root (`05-shaft-ch.png`). |
| 2 | Silent wrong-edge picks | **Fixed** | The same mis-pick happened, and was obvious before Create: blue, "concave", 78.54 mm. Edges that cannot take the radius say "fails". |
| 3 | Several closed loops | **Partly** | Extrude takes them. Revolve does not: two groove rectangles give PROFILE_UNSUPPORTED, worded for extrude. The shaft still needs two sketches and two revolves. |
| 4 | Offset / Convert from model edges | **Partly** | Project and Offset exist, but Project skipped the four drafted corner arcs ("4 of those edges cannot be projected"), so the lip was typed again: about 50 gestures, not associative (`04-project-skipped.png`). |
| 5 | Typed line changes meaning | **Partly** | The angle is relative to the last segment, 0 to 180°, side by cursor (Fusion's rule), and nothing on screen says so. Typing 90 / 180 the SolidWorks way made a garbage profile. Length alone can leave a line about 1° off with no H or V. |
| 6 | Feature-aware fillet | **Fixed** | "Between Extrude4, Pattern2 and this face": 8 edges and their tangents in one feature, 52 289.95. |
| 7 | 2D, multi-source, pattern of pattern | **Fixed** | Boss and hole in one 2 x 2 pattern. Pattern of a rib pattern keeps its seed: 50 420.71, as by hand. |
| 8 | Drawing dimensions | **Partly** | Overall 100, edge to hole centre, placement, "4X Ø9 THRU" and no 3-decimal default. But the Ø14 bore cannot be clicked, section edges cannot be dimensioned, and I found no tolerance or undo. |
| 9 | Sections only on origin planes | **Partly** | Line on the parent view, snapped to the bore, with arrows and hatch: three gestures (`08-drawing-section.png`). One section per sheet. |
| 10 | Digit keys collide with fields | **Open** | F focuses Radius; pressing 4 for isometric set the radius to 4. |
| 11 | Section view, appearances | **Fixed** | Capped, hatched section that stays on while filleting (`03-section-fillet.png`); per-body finish and colour. No per-face colour; material does not set colour. |
| 12 | Fully-defined colour, typed positions | **Partly** | Blue is free, white is defined. But redundant dimensions are accepted silently; changing one then fails the sketch and all 12 features after it, with "no conflict was diagnosed" (`06-diverged.png`). |
| 13 | Feature dialogs | **Partly** | Fillet opens on Pick edges; one click selects, double-click edits; Hole keeps its settings. Enter still fails after clicking an option (Hole > C'bore, Mirror > plane) and after the picks of an assembly Joint, while the button says "Enter". |
| 14 | Command search, shortcut sheet | **Partly** | `/` and `?` work. Search finds nothing for "plane", "datum", "offset" or "delete". |
| 15 | Thin edges, no box select | **Partly** | Black edges in the part; window and crossing select in sketch and part. Assembly edges are still thin grey, so a bolt end vanishes into the plate from below. |

### Other notes from December

| Item | Now |
| --- | --- |
| Centre rectangle | **Open.** Not in this build: Rectangle is corner to corner only |
| Undo of a typed shape, sketch box select | Fixed |
| Dimension tool ends after one value | Fixed, it stays armed |
| Sketch toolbar shifts after the first entity | Open, about 91 px. Selecting a feature also shifts Modify by about 98 px |
| Face sketch adds a datum, origin at the face centre | Open |
| Fillet preview is an outline | Fixed, shaded |
| Draft hidden, no real preview | Partly: on the bar with a body preview, but the neutral plane is an origin plane plus a typed offset |
| Delete key, timeline right-click | Fixed |
| Circular pattern axis | Partly: it can be picked, but my first click on the cylinder missed. Not retested |
| Through All on extrude | Fixed |
| Offset-plane sketch frames the plane, not the part | Open, and the view is in perspective, so the body does not line up with the sketch (`07-sketch-perspective.png`) |
| Normal-to, sketch inference lines | Normal-to not found. Inference lines not retested |
| Editable title block | Open: title, scale and size only |
| Joint on a cylindrical face | Fixed: hover the shank, then click its axis end |
| Pattern driven by the part's holes | New and useful, with the hazard above |

Not exercised: several points in one Hole, a diameter dimension across a
revolve axis, detail views, and the Concentric mate (it is in the menu).

## New defects

None is blocking under the project's definition.

1. **WEB-FALSE-GUARD: Web is refused on the benchmark enclosure.** Steps:
   on XY +14 draw a line from (30, 20) to (30, 50) in the drafted, filleted,
   shelled box; Rib > Web, 1.2 thick. "Boolean union produced a solid that
   cannot be right: its volume 49027.177 exceeds the sum of the bodies
   (49026.959)" (`02-web-refused.png`). To next, 12 and 12.5 mm all fail.
   Extruding the same 1.2 mm wall by hand works and reports the same
   49 027.18, so this looks like integration error (0.22 mm³) and not bad
   geometry. Web works in a plain box.
2. **DRAW-CONCENTRIC-PICK: in a drawing, the inner of two concentric circles
   cannot be clicked.** The outer circle's hit area is a filled disc over it.
   The bracket's Ø14 bore always selects Ø30; the counterbore's Ø6 always
   selects Ø11 (`09-drawing-bore-covered.png`). Only keyboard focus reaches
   the bore.
3. **DRAW-SECTION-DIM: section edges offer dimensions that never resolve.**
   Pick both bore walls in A-A, choose Distance between edges and place it:
   the row reads "unresolved" with a paragraph about edge signatures.
4. **DRAW-ERROR-PRINTS: the app's error text goes into the PDF.** A hole
   callout is offered on a boss; it prints "HOLE_CALLOUT DIM: WRONG EDGE TYPE
   FOR THIS DIMENSION" on the exported sheet.
5. **DRAW-NO-UNDO: Ctrl+Z does nothing in a drawing,** and there is no Undo
   button. A double-click on a dimension moves it.
6. **ASM-TWO-COMMANDS: Pattern and Joint can be open together.** Start
   Pattern while a Joint is pending: the Pattern card covers the Joint card,
   and Esc does not close Pattern although Cancel says "Esc"
   (`12-asm-two-commands.png`).
7. **ASM-CLASH-PREVIEW: Check interference during a pending Joint** paints the
   previewed (clear) position red, because it tests the saved one.
8. **SECTION-OFFSET-FOCUS: Enter leaves focus in the section Offset field,**
   so the next shortcut is typed into it ("-15f").
9. **FAIL-STOPS-ALL: one failed feature stops every later one,** related or
   not. Suppressing a rib errors its pattern and skips the holes and mirror.
10. **PATTERN-GHOST: a feature pattern previews copies of the whole body,**
    and zooms out for them.
11. **SEAM-EDGES: cylinder seams count as edges.** "Edges parallel to Z" says
    it will round 10 edges where the bracket has 4. The result is right.
12. Smaller: Mirror does not default to the plane just made; Create stays
    enabled on a fillet marked "fails"; the C'bore preview is a plain circle;
    the view cube covers the export band when Section and Fillet are both
    open; callout text blanks the outline it crosses; a machined part's
    drawing shows a priced cut list.

## Where the new features meet

These combinations are exact against hand calculation on a 100 x 60 x 30 box
with 3 mm walls:

| Step | Volume, mm³ | Check |
| --- | --- | --- |
| Shell, one web 2 x 54 x 12, patterned to three | 42 948 / 44 244 / 46 836 | exact |
| R1 rule fillet on the patterned ribs | 46 905.53 | 6 x 54 x (1 - π/4) |
| Counterbored hole, then mirrored | 46 720.57 / 46 535.61 | 184.96 each |
| R0.5 on a rib edge, picked with the section on | 46 532.71 | exact |
| Hole Ø6 to Ø7 | 46 502.08 | both holes follow |
| Web 2 to 3 | 48 476.71 | pattern and fillets follow |
| Pattern of the rib pattern | 50 420.71 | STEP 50 420.71 |

- Seven undos and seven redos across web, pattern, fillet, hole, plane and
  mirror returned every volume exactly.
- The drawing of that part gives "2X Ø6 THRU, CBORE Ø11 x 1.5 DEEP" for the
  hole and its mirror (`10-drawing-mirror.png`). It updated by itself when
  the ribs changed.
- At 1280x800 the part workspace and sketcher still fit, with icon-only
  groups.

## Top 10: what stops a SolidWorks or Fusion user switching today

Size is my guess at the work: S is about a day, M a few days, L a week or
more of a developer's time.

1. **They cannot finish the bracket drawing (S, then M).** The bore has no
   clickable circle, its section edges do not dimension, and there is no
   undo. The hit area is small work; section dimensions are medium.
2. **They cannot release any drawing (L).** No tolerance control or editable
   title block (part number, material, revision, drawn by) that I could find,
   and one section per sheet.
3. **The enclosure lip is not associative (M).** Project skips drafted corner
   arcs. It cost about 50 of 223 gestures, and the lip breaks at 130 long.
   In Fusion or SolidWorks it is one offset, about 5 gestures (estimate).
4. **Over-defined sketches break later, without a reason (M).** A one-number
   shaft edit failed 13 features and named no dimension. Both rivals offer a
   driven dimension straight away.
5. **Bolting up can go wrong silently (S), and there are no fasteners in this
   build (L).** Every bolt is modelled by hand.
6. **Web refuses the part it is meant for (S).** Moulded boxes have draft and
   fillets; the workaround costs about 15 gestures.
7. **Sketch framing and perspective (M).** Geometry opens off screen, growth
   follows an unseen cursor, and the body does not line up. It caused one
   wrong-way groove and several extra zooms.
8. **Line entry (S).** Unlabelled relative angles and near-horizontal lines
   with no constraint. The first shaft profile was lost: about 21 gestures.
9. **Keyboard rhythm (S).** Enter that does nothing after an option click,
   digits going into fields, search without "plane". Small, but constant.
10. **Marks over edges, and one-region Revolve (S to M).** The shaft chamfer
    mis-pick is now visible but still happens; two grooves need two revolves.

**Overall.** Loft now makes all three parts exactly, in roughly 1.5 times the
gestures and 1.3 times the time I estimate for the two rivals; in December it
was about 2 and 2.5 times. Part modelling is no longer the main reason to
leave. Drawings are.
