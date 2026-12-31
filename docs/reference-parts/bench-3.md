# BENCH-3: the ladder in the running app, December 2026

Level 1 was run on 2026-12-30 and level 2 on 2026-12-30 and 31, on
`claude/kernel-speed` (from `d5a46411`), on a native stack in headless Chromium
at 1600 x 1000. A script drove the real screen with real clicks and keys.
References: `level-1.py` and `level-2.py` (plain build123d) and
`helical-gear.py` (formulas), all independent of Loft's own numbers.

## Wrong geometry

All were silent. All are fixed on this branch, each with a test that failed
first.

1. **A second typed rectangle kept the first one's height.** In one sketch,
   100 x 100 and then `56 Tab 56 Enter` from the same start point stored
   56 x 10056. Any two shapes of the same tool from the same point were
   exposed. Repro: `apps/web/e2e/draw-box-second-shape.spec.ts`.
2. **A loft through ring sections came back solid.** Ø60/Ø56 to
   60/56 square should be a tube of 33 231 mm³. It was a plug of
   257 829 mm³, reported as built. A loft follows one outline per section, so
   the section is now refused by name, with the way to do it (a second loft
   cut). Repro: `test_section_with_a_hole_is_refused_not_lofted_solid`.

Found on part 2b, all in the flat pattern:

3. **The blank of a tray was a mirror image.** On an XY base it was drawn from
   below while the bend table said UP, so folding it as labeled gave the
   opposite hand. Repro: golden `holed-pan-relieved-unfold`.
4. **A cut that opens the outline was left off the blank**: a slot in a rim, a
   cut-off corner, a window across a bend. The flat pattern is now refused.
   Repro: `test_sheet_metal_lost_cuts.py`.
5. **A hem on a relieved tray that opens downward was labeled the wrong way.**
   Repro: `test_sheet_metal_blank_labels.py`.

Found on part 2c, both in the sketcher:

6. **A formula typed for a line's length lost its name and its minus.** `H-26`
   gave a 26 mm line: H ran the Horizontal shortcut and the minus was dropped.
   Repro: `apps/web/e2e/line-length-by-parameter.spec.ts`.
7. **Editing a height turned a 1 mm edge round.** At `H` 50 -> 60 the port's
   spot face went the other way, so the port was sealed inside the block with
   nothing reported. In 1500 random edits the old solver reversed an edge in
   435, the new one in 46, all of which the constraints force. Repro:
   `test_sketch_step_flip.py`.

## Result: level 1 is built 5 of 5, and every edit is exact

Volumes in mm³. The STEP column is the file exported after the edit and read
back by OCCT outside the app; the ladder allows 1e-4.

| Part | Built | Edit | After the edit | STEP against reference | Rebuild | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Bracket | 52 938.179 | plate 8 -> 10 | 64 078.445 | < 1e-13 | 1.9 s | pass |
| Enclosure | 29 148.283 | length 100 -> 120 | 33 778.945 | 3e-12 | 2.4 s | pass |
| Hub | 191 434.570 | Ø120 -> Ø130 | 250 285.497 | < 1e-13 | 3.0 s | pass |
| Duct | 106 761.078 | `D` 60 -> 64 | 105 628.871 | < 1e-14 | 1.9 s | exact, by a workaround (LOFT-SHELL) |
| Gear | 36 470.463 | helix 15° -> 20° | 38 685.979 | 1.7e-5 (1.3e-5 before) | 7.2 s | exact; see below |

Sizes match to 1e-4 mm on every part.

The gear built by hand in the app comes from typed involute points, so its
helix angle cannot be edited. The edit was made in the Parameters panel on the
same gear built by `helical-gear.py`, where every size is a formula. Typing
such a sketch by hand is not realistic in any of the three products.

## Effort

A click, a key and a typed value each count as one gesture. The Loft time is
the driver's, with no thinking in it. The human time is an **estimate** at 3 s
per gesture. The Fusion counts are **estimates** from its documented commands,
steps below; no license was used.

| Part | Clicks | Typed | Keys | Total | Driver | Human (estimate) | Fusion (estimate) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bracket | 27 | 16 | 22 | 65 | 53 s | 3.3 min | 60 |
| Enclosure | 16 | 7 | 11 | 34 | 34 s | 1.7 min | 35 |
| Hub | 50 | 6 | 37 | 93 | 57 s | 4.7 min | 63 |
| Duct | 43 | 19 | 28 | 90 | 70 s | 4.5 min | 63 |
| Gear | 38 | 60 | 85 | 183 (157 clean) | 184 s | 7.9 min | about 150 |

An edit took 3 to 7 gestures. In December the bracket took about 105 clean
gestures. The two gaps to Fusion:

- **Hub, +30.** The profile was clicked on the grid and dimensioned afterwards,
  at 3 to 4 gestures a dimension. Typing each length while drawing also works
  in Loft and would close most of it.
- **Duct, +27.** Shell fails on the loft, so the inside is two more sketches
  and a second loft.

### Fusion steps behind the estimates

- **Bracket (60).** Sketch on XY, rectangle, `100 Tab 60`, finish (9). Extrude
  8 (3). Sketch on the top face, circle Ø30, finish (7). Extrude 15 (4). Hole
  with two edge distances (8). Rectangular pattern 2 x 2 (12). Bore concentric
  to the boss (5). Fillet R5 on 4 edges with one orbit (8). Fillet R2 (4).
- **Enclosure (35).** Sketch, center rectangle, finish (10). Extrude 30 (3).
  Draft: plane, 4 faces, 2° (10). Shell: top face, 2 (5). Fillet R1 on 4 edges
  (7).
- **Hub (63).** Sketch on XZ, 12 lines with typed lengths, one offset
  dimension, finish (33). Revolve about Z (5). Hole at radius 35 (11). Circular
  pattern of 6 (9). Fillet R2 on 2 edges (5).
- **Duct (63).** User parameter `D` (6). Circle `D` on XY (7). Offset plane 80
  (5). Square 60 (9). Loft (5). Shell 2, both ends open (6). Bottom flange:
  sketch and extrude (11). Top flange (14).
- **Gear (about 150).** Blank (10). Two 8-point splines, two lines and two arcs
  from typed sketch points (about 95). Axis sketch (8). Sweep with twist (8).
  Circular pattern of 24 (9). Bore and keyway (17). Most Fusion users would run
  a gear add-in instead.

## Where an engineer would get stuck

Ranked by what it cost here. None gives wrong geometry.

1. **LOFT-SHELL** (open): Shell with both ends open fails on the round-to-square
   loft.
2. Sweep and Loft open with the first two sketches of the part, even when an
   earlier extrude already used them. On the gear, Enter then swept the blank's
   circle around the tooth gap. It was refused clearly; fixing the picks took 8
   gestures.
3. With an under-defined profile, changing the hub's Ø120 also moved its inner
   walls. The app showed DOF 11, and the solid was asymmetric until every radius
   was dimensioned.
4. Revolve's default axis changed from Z to X once the heights were
   dimensioned to the X axis.
5. Collinear on two lines that are both already vertical reads OVER-CONSTRAINED.
6. A profile point clicked on the axis is not constrained to it.
7. A key such as `E` pressed right after Finish sketch is dropped while the
   sketch still solves.
8. Draft and Fillet mark hidden faces, but a click there takes the visible face
   in front. It needs Alt+click or an orbit.
9. Hole measures a face from the part origin; a sketch on that face puts its
   origin at the face center. The two disagree on the same face.
10. After a sketch on a face the view stays at Top. Home and Iso can put the
    part's right corner under the property panel.

## Level 2: built 4 of 4, and every edit is exact

References: `level-2.py`, plain build123d. The specs are in
[ladder.md](ladder.md).

| Part | Built | Edit | After the edit | STEP against reference | Rebuild | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 2a Pillow block | 142 202.034 | center height 40 -> 50 | 166 202.034 | 3.6e-6 (3.5e-6 before) | 1.8 s | pass, M6 by a workaround |
| 2b Tray | 55 380.442 | `H` 25 -> 30 | 60 000.442 | 3e-14 | 3.0 s | pass, after the fixes above |
| 2c Manifold | 229 429.946 | `H` 50 -> 60 | 276 409.242 | 5.3e-9 (6.6e-9 before) | 1.5 s | pass, after the fixes above; ports by a workaround |
| 2d Ribbed bracket | 98 638.540 | `V` 70 -> 90 | 114 638.540 | 1.5e-11 (1.8e-11 before) | 2.1 s | pass |

- **2a.** The base-to-tower fillets and the M6 hole follow the new height. The
  3.6e-6 comes from the reference's tapped hole meeting the bore; the hole's
  volume by formula, 245.804 mm³, is Loft's.
- **2b.** The flat DXF reads 244.7858 x 164.7858, then 254.7858 x 174.7858,
  with the four holes and the cutout in place. Before this branch it could not
  be made at all: a tray with corner reliefs and holes was refused.
- The cutout is centered on the flat of the front flange, Z 3 to the rim.
  Centered on the outside height it would dip 0.5 mm into the bend, and a cut
  through a bend is refused.
- **2c.** P, A and the plug form one connected cavity, 9 627.58 mm³ before the
  edit and 10 648.28 mm³ after, and P still breaks into the passage. Each port
  is a revolved half-section, because Hole has no drill point and no "To"
  extent.
- **2d.** The ribs keep their 40 mm legs at `V` 90. The R2 rolls over the R5 in
  one command. The reference rounds full-height blocks and then cuts them to
  45 degrees, because build123d's own fillet fails where a rib runs out to a
  point. Loft's fillet handles it.

### Effort on level 2

Counted as on level 1. "Raw" is what the driver did, with wrong turns and
redraws. "Clean" takes those out by hand, so it is an **estimate**, as are the
human time (3 s per clean gesture) and the Fusion count.

| Part | Clicks | Typed | Keys | Raw | Clean | Driver | Human | Fusion |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2a Pillow block | 140 | 33 | 89 | 262 | 150 | 248 s | 7.5 min | 115 |
| 2b Tray | 90 | 27 | 41 | 158 | 140 | 144 s | 7.0 min | 75 |
| 2c Manifold | 64 | 94 | 128 | 286 | 175 | 253 s | 8.8 min | 90 |
| 2d Ribbed bracket | 63 | 37 | 55 | 155 | 130 | 201 s | 6.5 min | 100 |

An edit took 3 to 6 gestures. The gaps to Fusion are the missing slot tool and
hole on a boss (2a), one command per flange and relief (2b), and Hole's missing
drill point and "To" extent (2c).

Fusion steps behind the estimates:

- **2a (115).** Parameter (6). Profile with its circle, tangents and dimensions
  (40). Symmetric extrude (5). Bore (6). Chamfer two edges (5). Slot, cut and
  mirror (20). Tangent plane, point and M6 hole (18). Fillets R5 (6) and R2 (9).
- **2b (75).** Sheet metal rule (5). Parameter (6). Rectangle (9). Base flange
  (3). Edge flange on four edges, reliefs included (9). Hole (10) and pattern
  (12). Cutout (16). Flat pattern and DXF (5).
- **2c (90).** Parameter (6). Block (12). Counterbored holes for P, "To" the
  passage (14), and A (14). Passage (10) and its plug port (12). M6 hole (10)
  and pattern (12).
- **2d (100).** Parameter (6). L profile (22). Symmetric extrude (5). Offset
  plane and rib line (14). Rib (5) and mirror (5). Fillets R5 (4) and R2 (9).
  Two holes (15) and their patterns (15).

### Where an engineer would get stuck on level 2

1. The sketcher has no slot tool. Fusion, SolidWorks and Onshape all have one.
2. Hole takes flat faces only. Clicking the round boss does nothing and says
   nothing, so the M6 hole was an offset plane, a sketch and a cut, with no
   thread callout.
3. Edge Flange and Corner Relief take one edge or corner each, so the tray
   takes eight commands. Fusion takes all four edges at once and adds the
   reliefs itself.
4. A flange's length is measured from the tangent line, so a 25 high tray is
   typed as `H-3`, and a 200 base is drawn 194.
5. A coincident constraint between a point and an axis does nothing and says
   nothing.
6. The origin of a sketch on a face is the center of its area, so it moves
   when the face gains a hole or a relief.
7. The reason a flat pattern failed is cut off on the sheet.
8. Hole has no drill point, no "To" extent and no pipe threads. Each manifold
   port took a plane, a typed half-section and a revolve.
9. Revolve lists its axes by the length they were drawn at, not their length
   now. After an edit, "Vertical · 26" is a 24 mm line.
10. A line that closes a dimensioned chain gets an inferred Horizontal or
    Vertical, and the sketch then reads OVER-CONSTRAINED.
11. A typed start point leaves no dimension, so the profile stays at DOF 2.
12. With Fillet open, a drag in empty space draws a selection box, so the view
    turns only by dragging on the part. The first drag after opening still
    orbits. Nothing on screen says so.
13. On the front of an upright, Hole's Y runs down (`Y→-Z`). The form says so,
    and a wrong sign is reported as off the body, but up should be positive.
14. `H` opens Shell. In Fusion it is Hole.

## Part specs

Sizes in mm, Z up. `level-1.py` is the exact statement.

- **Bracket.** Plate 100 x 60 x 8 with a corner at the origin; four Ø9 through
  holes 10 from the edges (a hole and a 2 x 2 pattern); Ø30 x 15 boss at the
  plate's center with a Ø14 through bore; R5 on the plate's corners; R2 at the
  boss root.
- **Enclosure.** 100 x 60 x 30, centered; 2° draft on four sides from the
  bottom; 2 mm shell, open at the top; R1 on the outer rim.
- **Hub.** Half profile (r, z): (10,0) (20,0) (20,15) (50,15) (50,5) (60,5)
  (60,35) (50,35) (50,25) (20,25) (20,40) (10,40), revolved about Z; six Ø18
  holes at radius 35; R2 on both outer rims.
- **Duct.** Ø60 at Z 0 to 60 x 60 at Z 80, 2 mm wall; bottom flange Ø100 x 6
  below Z 0, bored to the wall; top flange 100 x 100 x 6 above Z 80 with a
  56 x 56 opening.
- **Gear.** `helical-gear.py`: module 2, 24 teeth, 20° pressure angle, 15°
  helix, 20 wide, Ø10 bore with a 3 x 1.4 keyway.
