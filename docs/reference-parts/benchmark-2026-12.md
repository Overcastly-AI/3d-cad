# Mechanical benchmark against Fusion 360 and SolidWorks, December 2026

Run 2026-12-17 by `qa-tester` on `claude/frontend-workflow-redesign-8ae3su`
at `a68d32c8`, on a native stack (SQLite, ports 8710-8712, Vite 5710), in
headless Chromium at 1600x1000, deviceScaleFactor 2. Every value was typed and
every pick was a real click in the viewport. The Build menu was ignored.
Screenshots: `docs/screenshots/benchmark-2026-12/`.

**How the numbers were taken.** Gestures are counted from a log the driver
writes for every click, key, typed field and drag (a typed value is one
gesture). "Clean" gestures drop the ones spent on a misfire that a practised
user would not repeat; "logged" keeps everything. Time is the agent's wall
clock from "create part" to the last feature. It includes the agent reading
each screenshot, so it overstates what a practised human needs; a human
estimate is given beside it. Fusion 360 and SolidWorks figures are
**estimates** from how those tools work (no licence was used), counted the
same way.

Each part was checked against an independent build123d script
(kept outside the repo; the build steps are given in each part's spec) to 0.01 mm³.

## Part 1: mounting bracket

**Spec.** Plate 100 x 60 x 8 on XY, corner at the origin. Four Ø9 through
holes 10 from each edge. A Ø30 x 15 boss centred on the top face, with a
Ø14 through bore. R5 on the four vertical plate corners (picked edges), R2
at the boss root (picked edge). Edit: plate 8 -> 10.

**Result: built and exact.** 8 features (Sketch1, Extrude1, Plane1, Sketch2,
Extrude2, Hole1, Fillet1, Fillet2). App 52 938.18 mm³, script 52 938.18.
Edit 8 -> 10: all 8 rebuilt, app 64 078.44, script 64 078.44, extents
100 x 60 x 25.

| Measure | Loft (this run) | Fusion 360 (estimate) | SolidWorks (estimate) |
| --- | --- | --- | --- |
| Time | 10.3 min agent wall clock; ~6 min human estimate | ~3 min | ~3 min |
| Gestures | 130 logged, ~105 clean | ~45 | ~45 |
| Steps | 8 features (a face sketch adds a datum) | 6 (two radius sets in one Fillet) | 7 (two Fillet features) |

Where the clean count goes: 8 hole-position dimensions at 4 gestures each
(select centre, shift-select edge, D, Enter) are 32 of the 105. In
SolidWorks Smart Dimension is 3 clicks and a typed value with no tool
switch, and most users would draw one hole and use a sketch pattern or the
Hole Wizard's multi-point placement; in Fusion the same.

**Fusion 360 path (estimate, ~45 gestures).** Create Sketch, click XY (2).
Centre rectangle from the origin, Tab-type 100 and 60 (5). Circle x4 with
typed Ø9 (8), or one and a rectangular sketch pattern (6). Dimension 2
positions + Equal/Symmetric (8). Finish, E, type 8, Enter (4). Sketch on the
top face, circle at the projected centre, Ø30 (5). E, 15, Enter (3). Hole:
click face, snap to the boss centre, Ø14, Through All (5). Fillet: click 4
edges + 1 edge, R5 — then a second fillet set in the same dialog, R2 (9).

**SolidWorks path (estimate, ~45 gestures).** Same shape; the Hole Wizard
places the bore by snapping to the boss's centre point on its Positions tab,
and one Fillet feature takes two radii only via "Multiple radius fillet"
(otherwise two features).

### Blocked, worked around or guessed (bracket)

1. **No centre rectangle.** Rectangle is corner-to-corner only, so the plate
   cannot be centred on the origin in one gesture. Drew it from the origin
   instead. SolidWorks and Fusion both ship Center Rectangle in the same
   flyout.
2. **The first typed rectangle landed in the wrong place.** First corner
   clicked at about (-50, -30); after typing W 100 Tab H 60 Enter the
   rectangle ran from about (-65, -58) to (35, 2). A second attempt, with
   the first click snapped to the origin, landed correctly. Not reproduced a
   third time, so it is a note, not a proven defect.
3. **Ctrl+Z in the sketch did not remove the stray rectangle.** It undid
   something (the counter went 10 -> 19 applied after the redraw) but the
   rectangle stayed; I had to Shift-click its 4 edges and press Delete.
4. **No box (window/crossing) select in the sketch.** A drag over empty
   sketch space selects nothing and does not pan. SolidWorks and Fusion
   both box-select with left-drag.
5. **Dimensions are selection-first constraints, not a Smart Dimension
   tool.** Distance is "pick centre, Shift-pick edge, press D, Enter"; the
   dimension appears with a prefilled value. It works, but there is no
   single tool that you click entity-then-place like Smart Dimension, and
   `D` is shown for both Distance and Diameter in the menu.
6. **Fully-defined colour is absent.** At DOF 0 the lines stay the same
   white as at DOF 8; the only signal is the "DOF 0 · CONVERGED" text in the
   bottom panel. SolidWorks turns under-defined geometry blue and defined
   black, Fusion blue/black likewise.
7. **The sketch toolbar shifts under the cursor.** After the first entity
   the "· N applied" counter widens the header and every button moves right
   by ~90 px; a click on where Finish was opened the Relational menu.
8. **Sketching on a face makes a datum (`Plane1`) and puts the sketch
   origin at the face centre**, not the part origin. The boss landed where
   I wanted only because the face centre happened to be the plate centre.
   SolidWorks and Fusion keep the part origin projected into a face sketch
   and add no datum feature.
9. **Enter did not create the Hole after a viewport pick.** Focus left the
   form when the face was clicked; I had to click CREATE. The Extrude took
   Enter because focus never left its field.
10. **Fillet opens on "By rule: All edges".** The mainstream default is
    "click edges". Picking needs a second click on PICK EDGES first, and
    the form jumps from the left to the right side of the screen when it
    does.
11. **Picking edges fights the camera.** An edge does take a click on the
    line itself, and it highlights orange on hover, but every edge also
    carries a diamond marker (100+ on the enclosure), hidden ones included.
    The view re-frames (zoom to fit) after the first pick of a command, so a
    second click aimed from the old framing lands on a different edge. I
    confirmed this on the enclosure within one run, with no window change.
    The back vertical corner needed an orbit before it could be picked.
12. **The fillet preview is a thin orange outline,** not a shaded preview of
    the rounded body.
13. **Edges are thin and low-contrast.** Edge lines are drawn, but they are
    1 px and grey on grey. On a plain or selected (gold) body the plate's
    top corners and the holes read mostly by shading. SolidWorks defaults to
    "Shaded with edges" in black, and Fusion to "Shaded with visible edges
    only".

**Edit 8 -> 10: nothing broke.** Double-click Extrude1 in the tree opened
"Edit extrude" in place with the later features rolled back and a live
preview; typing 10 and Enter rebuilt all 8 features with no warning and
the exact volume. Fillet1 kept its 4 edges and Fillet2 its root edge.

## Part 2: turned shaft

**Spec.** One revolve about Z from an XZ half-profile: flange Ø60 x 10,
then Ø30 x 40, Ø25 x 30, Ø20 x 28 (108 long). Circlip grooves 1.2 wide to
Ø23.9 at z 74..75.2 and 1.1 wide to Ø19 at z 104..105.1 (revolved cuts). A
6 x 3.5 keyway, z 85..103, on the Ø20 (YZ sketch, symmetric cut 6). Six Ø6.6
holes on a 45 PCD through the flange (Hole + circular pattern). A Ø6 cross
hole along X at z 30 (YZ sketch, symmetric cut 40). 0.5 chamfers on the Ø20
end, the Ø25 and Ø30 shoulders and both flange rims. Edit: Ø30 -> Ø32.

**Result: built and exact after rework.** 13 features. App 76 652.77 mm³,
script 76 652.81 (5e-7 relative). Edit Ø30 -> Ø32 (one sketch dimension,
15 -> 16 on the radius): all 13 rebuilt OK, Chamfer1 kept its 5 edges, app
80 490.75 against script 80 490.81.

| Measure | Loft (this run) | Fusion 360 (estimate) | SolidWorks (estimate) |
| --- | --- | --- | --- |
| Time | 17.6 min agent wall clock + 4 min chamfer rework; ~14 min human estimate | ~7 min | ~7 min |
| Gestures | 334 logged, ~200 clean | ~105 | ~110 |
| Steps | 13 features (two grooves need two sketches and two revolves) | 10 | 10 |
| Edit | 6 gestures, nothing broke | 3 | 3 |

**Fusion 360 path (estimate, ~105).** Sketch on XZ; Line chain with typed
lengths, H/V inferred automatically (~25); 8 dimensions with the
Sketch Dimension tool, each "click, click, place, type" (~32); Revolve
picks the profile and the Z axis (4). Both grooves in one sketch and one
revolve cut (~14). Keyway: sketch on XZ offset plane or YZ, cut (~12).
Hole on the flange face with a sketch point, then Circular Pattern picking
the shaft's cylindrical face as the axis (~12). Cross hole: Hole on a
tangent/midplane, Through All (~8). Chamfer: click the 5 edges directly
(~8).

**SolidWorks path (estimate, ~110).** The same, with Revolved Cut for the
grooves, Hole Wizard for the flange holes and the cross hole (Through All),
a Circular Pattern with the temporary axis as its direction, and a
Chamfer with 5 edges.

### Blocked, worked around or guessed (shaft)

1. **Typed entry in the Line tool changes meaning after the first segment
   (blocking for a typed profile).** The first segment takes L and angle in
   the on-canvas tag. From the second segment on, "10 Tab 90 Enter" went
   into the absolute X/Y fields in the bottom panel, so the chain jumped to
   (10, 90), (15, 180) and so on: 9 garbage lines. Ctrl+A does not select
   all in a sketch and there is no box select, so the only way out was Exit
   (discard) and start over. On the second try I typed every vertex as
   absolute X, Y, which worked. Fusion and SolidWorks keep one rule: the
   on-screen length/angle boxes always mean the next segment.
2. **Typed polylines get no Horizontal/Vertical constraints.** Only the
   clicked closing line got a V. Nine H/V constraints had to be added by
   hand (select, H or V), and the two 2.5 mm shoulder lines could not be
   picked until I zoomed in, because a click near their middle selects an
   endpoint. SolidWorks and Fusion infer H/V on lines drawn or typed at
   0/90 degrees.
3. **No diameter dimension for a revolve profile.** Radii were dimensioned
   from the axis line as 15, 12.5, 10. SolidWorks' "linear diameter"
   (dimension to a centreline, then across) and Fusion's equivalent give
   the Ø the drawing wants.
4. **The Dimension tool ends after one value.** D with nothing selected
   arms a click-click dimension tool (good), but after Enter it exits, so
   each of 8 dimensions needed D again. Smart Dimension stays armed.
5. **Revolve (and Extrude) refuse two separate closed regions in one
   sketch (blocking).** Two groove rectangles in one sketch failed
   PROFILE_UNSUPPORTED, with a message that talks about "extrude" on a
   revolve. Worked around with one sketch and one revolve cut per groove,
   after deleting the failed pair. Fusion and SolidWorks cut both regions
   in one feature.
6. **A view shortcut typed during a dialog went into the dialog.** Pressing
   4 (isometric view) while the Revolve dialog was open set the on-canvas
   angle tag to 4 while the form still said 360. I created from the form;
   but a user cannot tell which value wins.
7. **Delete does not delete a feature, and right-click on a timeline chip
   has no menu.** Deleting needs a right-click on the tree row and a
   confirm.
8. **Circular pattern axis is a direction dropdown and a typed point,** not
   a pick of the cylindrical face or an axis. It worked here only because
   the shaft is on the world Z axis.
9. **Picking the wrong circular edge is easy and silent (wrong geometry a
   user would ship).** Two concentric circular edges at the Ø30 shoulder
   have markers 50 px apart. The one I took for the outer Ø30 edge was the
   concave Ø25 root, so the chamfer added material there instead of
   breaking the edge. The app's volume (76 674.37) matched a script with
   that wrong edge exactly; I found it only through the STEP's cone faces.
   Edit Chamfer did allow re-picking (fixed since 2026-09-30), and after
   re-picking it matched.
10. **Grooves and the keyway are under-defined.** Their positions came from
    typed corner coordinates, not dimensions to model edges, so they will
    not follow a length change. Fusion and SolidWorks users would
    dimension to the projected shoulder; Project exists here but I did not
    have the gestures to spare.
11. **Hole faces are picked by square markers only.** Clicking the flange
    face itself did nothing; the face marker had to be found.

**Edit Ø30 -> Ø32: nothing broke.** Double-click Sketch1, double-click the
"15" radius, type 16, Finish: all 13 features rebuilt, the cross hole still
went through, the pattern and chamfers followed (6 gestures).

## Part 3: moulded enclosure half

Spec: a 120 x 80 x 35 block with 1.5° draft on the four sides (neutral
plane at the top), R6 vertical corners, R3 bottom edges, shelled to 2 mm
with the top open. Then a 1.5 mm locating lip (118 x 78 R5 outer,
116 x 76 R4 inner) on the rim, four Ø7 screw bosses to z = 33 at 10 mm from
the corners, Ø2.5 x 15 blind pilot holes in the bosses, four 1.2 x 12 ribs
across the floor at x = 30/50/70/90, and R0.5 fillets at the rib roots
(8 edges).

**Result: modelled, and the geometry is correct.** There are 25 features.
I checked each stage against an independent build123d script that uses the
same OCCT operations:

| Stage | Loft | Script |
| --- | --- | --- |
| Draft | 329 623.65 | 329 623.65 |
| R6 / R3 | 328 543.04 / 327 857.29 | same |
| Shell | 42 906.86 | 42 906.85 |
| Lip | 43 475.87 (STEP 43 475.89) | 43 476.02 |
| Bosses | 48 247.95 | 48 248.08 |
| Holes | 47 953.43 | 47 953.59 |
| Ribs | 52 248.27 | 52 247.92 |
| Rib-root fillets | 52 289.95 | 52 289.25 (1.3e-5) |

Final volume is in mm³. The roughly 0.5 mm³ residual is where the R0.5 runs
into the wall's inner R1; I accepted it.

| Measure | Loft (this run) | Fusion 360 (estimate) | SolidWorks (estimate) |
| --- | --- | --- | --- |
| Time | 52 min agent wall clock (machine load 12); ~35 min human estimate | ~12 min | ~12 min |
| Gestures | 321 logged, ~200 clean | ~90 | ~95 |
| Steps | 25 features | 11 | 12 |
| Edit | 4 gestures, nothing broke; lip and bosses did not follow (by design of my sketches) | 3, everything follows if the lip is an offset of projected edges | same |

**Fusion 360 path (estimate):**
1. Sketch a rectangle with a centre point, then extrude 35.
2. Apply Draft by picking the top face as the pull direction and the 4 sides.
3. Fillet R6 and R3 in one Fillet with two radius sets.
4. Shell with the top face picked.
5. Sketch the rim and Project/Offset the edge 1 mm and 2 mm, then extrude 1.5.
6. Sketch 4 points and extrude the bosses, or make one and use a rectangular pattern (2 x 2 in one feature).
7. Add the pilot holes with Hole at the boss-centre points (multiple points in one feature).
8. Rib: sketch one line and use the Rib or Web command with a thickness, then pattern it.
9. Fillet the rib roots with "rule fillet" or with a window/chain select.

**SolidWorks path (estimate):** the same, with Rib (one sketch line and 4
lines makes all four), Linear Pattern in 2 directions, Hole Wizard at 4
sketch points, and Convert Entities + Offset for the lip. Its Fillet uses
"Select all features: rib" through FilletXpert or Feature fillet.

### Blocked, worked around or guessed (enclosure)

1. **Draft is hidden and has no real preview.** It sits in Modify > more,
   not on the bar. The neutral plane is a datum + offset, not a face pick,
   so I had to work out "XY offset 35". The side faces were picked by
   square markers, and the hidden ones needed 2 orbits. The preview is two
   large protractor gauges, not the drafted body.
2. **Fillet R6 lost an edge to orbit inertia.** The camera keeps coasting
   after a drag, so a click made after an orbit lands on whatever is
   under the cursor by then. Fillet1 got 3 of 4 corners; Edit Fillet1 let
   me add the 4th.
3. **Lip needed a hand-drawn sketch.** Project on the offset plane offered
   dozens of ambiguous markers (floor edges included), and there is no
   Offset Entities from model edges. I typed two rectangles at absolute
   coordinates and added 8 sketch fillets (U, two picks, a radius, each).
   Two picks needed retries because the lines are 9 px apart. In SolidWorks
   this is Convert Entities + Offset, about 4 gestures.
4. **A multi-circle sketch cannot be extruded.** Four boss circles in one
   sketch returned PROFILE_UNSUPPORTED, so I made one boss and patterned it.
5. **Pattern of a pattern drops the seed, and there is no 2D pattern.**
   Pattern2 ("repeat Pattern1 in +Y") copied only Pattern1's copy, leaving
   3 bosses, not 4. The form says so ("Repeats Pattern1 at every
   placement"), but nothing on screen showed a boss was missing. I saw it
   only because the Hole tool offered 3 boss-top faces. A Pattern3 of
   Extrude3 fixed it. A pattern takes one source and one direction; there
   is no second direction or multi-feature source.
6. **Single-clicking a tree row opens Edit, and a keystroke then goes into
   the form.** I clicked Extrude3 to make it the pattern source; it opened
   "Edit extrude" with the distance field focused, so the "p" I pressed for
   Pattern was typed into the distance ("Parameter 'p' not found"). Esc
   recovered it. In SolidWorks a single click selects, and Edit Feature is
   a context command.
7. **Hole takes one point per feature and forgets its settings.** It
   reopens at Ø6 / Through all every time, so the four pilot holes took
   four Hole features (6 gestures each). The face's coordinates are now
   reported from the part origin ("Centre of face (10, 10, 33 mm)"), which
   is better than the face-centre origin seen on the bracket.
8. **The Hole shortcut missed once after a create.** Pressing O right after
   Enter-to-create did not open Hole, so the "2.5" I typed next went to the
   view shortcuts: 2 = top, 5 = perspective. The click that followed
   started a sketch prompt on the boss face.
9. **The sketch on an offset plane frames the plane, not the part.** The
   rib sketch on XY+2 opened zoomed to the plane's 100 mm square with
   most of the enclosure off screen.
10. **Rib-root fillets: the worst 15 minutes of the benchmark.** By rule
    offers only "all edges" or "parallel to X/Y/Z", with no rule such as
    "edges between this feature and the body". In Pick Edges the view shows
    100+ diamond markers. The rib floor edges sit under the rib top edges in
    plan, and the edges nearest each wall hide behind the lip at moderate
    angles. It took three Fillet features and about 10 orbits. Three more
    problems:
    - The view re-framed after the first pick, which moved the target
      under my second click.
    - Clicks made right after an orbit were ignored while the camera
      coasted.
    - A "3" pressed for the right view went into the focused on-canvas
      radius tag and set R3, while the panel still showed 0.5.
11. **Picking a lip edge instead of a rib root made wrong geometry
    silently.** Twice the "bottom of the rib face" click took the lip's
    edge, which is 1-2 px away. Each time the fillet then ran around the
    whole lip loop via tangent propagation. Fillet4 removed about 20 mm³ of
    lip instead of adding root fillets. The only signals were the volume
    going down and an orange line far from where I clicked. Edit Fillet4
    and clicking the marker again un-picked it.
12. **Enter does not create Fillet after a viewport pick.** You have to
    click CREATE (same as on the bracket).

**Edit length 120 -> 130: nothing broke.** I double-clicked Sketch1,
double-clicked the 120 and typed 130, then clicked Finish. All 25
features rebuilt with no warning, including the 8 picked rib-root edges.
The volume was 55 143.62 against a script with the lip and bosses held
where they were drawn: 55 143.34. As expected, the lip (118 x 78, typed
absolute) and the right-hand bosses (x = 110) did not follow the new
length. The lip now stops 10 mm short of the right wall (screenshot 06).
A SolidWorks user would have built the lip from Convert Entities + Offset
and the bosses from dimensions to the edges, and both would follow; Loft
gave me no quick way to make those references.

![Enclosure after the 120 -> 130 edit](../screenshots/benchmark-2026-12/06-enclosure-finished-after-edit-130.png)
