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

## First ten minutes as a SolidWorks user

Grades: **good** = present and good, **rough** = present but rough,
**missing**. Evidence is from the three part runs above unless noted.

| Item | Grade | Evidence |
| --- | --- | --- |
| Shaded model, lighting | good | Clean shading, soft shadow, ortho/persp toggle (screenshot 01). |
| Edges and silhouettes | rough | 1 px grey edges, faint on grey and on the gold selection colour; no black "shaded with edges" mode. |
| Section view in the part | missing | No section/cut-plane tool in the part workspace (searched toolbar labels); only drawings have sections. |
| Appearances / colours | missing | Material sets mass only; no per-body or per-face colour. |
| View cube | good | Present, clickable, with named standard views on 0-4 and ortho/persp on 5. |
| Zoom to fit | good | Button and the 0 key. |
| Normal-to | missing | No "normal to face/sketch" command; entering a sketch reorients, but on an offset plane it frames the plane, not the part. |
| Orbit feel | rough | Orbit is trackball-like and keeps coasting for seconds; clicks during the coast are ignored or land on a different entity. |
| Hover highlight | good | The edge or face under the cursor lights orange before you click. |
| Face / edge picks | rough | Lines and faces take clicks, but 100+ diamond/square markers clutter dense parts; hidden markers cannot be picked, and edges 1-2 px apart cannot be told apart. |
| Loop / tangent / chain select | rough | Fillet propagates along tangent chains automatically (good on the R3 bottom, bad when it ran a mis-pick round the whole lip). No explicit loop select. |
| Selection filters | missing | No face/edge/vertex filter toolbar. Fillet "by rule" offers only all edges or edges parallel to X/Y/Z. |
| Box / window select | missing | Not in the part (drag orbits); not found in the sketch either. |
| Sketch inference lines | rough | Snap to points and grid (G); I saw no dashed alignment lines to other geometry. |
| Auto-constraints | rough | A typed rectangle gets H/V and coincident; a typed line chain does not get H/V. |
| Dimension as you draw | good | Rectangle W/H, circle diameter and line length/angle can be typed while drawing. |
| Trim / extend / offset / mirror | rough | Sketch Modify has six tools and I used sketch fillet (U). I did not exercise the others; there is no Offset Entities from model edges, which is what blocked the lip. |
| Fully-defined colouring | missing | Under-defined and fully defined geometry look the same; only a "DOF 0" readout. |
| Live preview | rough | Extrude has a shaded preview with drag arrow and on-canvas value; Fillet shows an outline; Draft shows protractor gauges, not the body. |
| Drag handles | rough | Extrude only. |
| Edit in place with rollback | good | Double-click a feature or sketch; later features roll back and rebuild. All three early edits rebuilt exactly. |
| Rename / suppress / reorder | good | Context menu Rename and Suppress; reorder by keyboard (up/down) on a row handle. |
| Rollback bar | good | Timeline at the bottom with a draggable travel stop and "roll back to after". |
| Command search | missing | Ctrl+K did nothing; no "S" key command box. |
| Shortcuts | rough | Single-letter keys for most tools, shown in tooltips; no help overlay (Shift+? did nothing). Digit view keys go into whichever numeric field has focus, including the on-canvas tag. |
| Measure | good | M, then two edges: "MIN DISTANCE 20 mm, ΔX 20, angle 0.0°" between two rib-root edges, and edge length 72.322 matched the script exactly. |
| Undo / redo | good | Toolbar and Ctrl+Z / Ctrl+Shift+Z; it is disabled while a command is open, and it says why. |

## Drawing of the bracket

Path:
1. Go to Drawings, name the drawing and click Create, then open it.
2. Pick the source part, sheet size and scale.
3. Press L: front, top, right and iso views land on A4 at 1:1 in third
   angle, with hidden lines dashed and centre marks on every hole.

Screenshots: 07-drawing-bracket-sheet1.png and
07b-drawing-section-sheet2.png. Total: 9 gestures to four views and a title
block.

Dimensions: click an edge and choose Linear / Angle / Distance to edge /
Distance to centre from a menu; a circle offers Diameter or Radius.
- 3 of my 6 clicks made a dimension; 3 landed on nothing.
- The first linear, on the plate edge, read **90.000**: the straight segment
  between the R5 corners, not the 100 overall a drafter means.
- Dimensions are placed automatically on top of the geometry (the 90 and the
  Ø9 sit across the boss). The Ø30 was placed beside the front view, not
  where I clicked. MOVE exists per dimension.
- Default precision is 3 decimals.

Section: on a new sheet, press S. The cutting plane can only be XY, XZ or YZ
through the part origin. The bracket is modelled from its corner, so the
XZ section cut along the plate's edge, not through the boss and Ø14 bore.
It lands on its own sheet with no section line or arrows on a parent view.

Title block: name (truncated: "Mounting bracket - sh…"), scale and size
only. There is no part number, material, drawn/checked, date, revision or
sheet x of y, and no field is editable on the sheet.

Against a SolidWorks drawing, it lacks:
- a section line drawn on a parent view at any position
- model-item import (dimensions from the sketch)
- overall/baseline/ordinate dimensions
- hole callouts ("4X Ø9 THRU")
- tolerances and precision per dimension
- detail views
- an editable title block template with properties linked from the part

## Two-part bolted assembly

Steps:
1. Model an M8 bolt part: head Ø13 x 5.5 and shank Ø8 x 30, two
   sketch+extrudes, 2 237.99 mm³ (exact).
2. Create the assembly and add the bracket and the bolt (bracket
   auto-grounded).
3. Joint (J): origin A at the hole's top centre and origin B at the
   bolt-head underside centre. The preview showed the bolt seated, head on
   the plate, shank through the Ø9 hole.
4. Choose Rigid, then OK, and run Check interference (I).

Results:
- Status WELL CONSTRAINED, 0 DOF; "No interferences found".
- Combined volume 66 316.44 = 64 078.44 + 2 237.99.
- From the centroid shift, the bolt's centroid lands at x = 10.1,
  y = 10.1, which matches the (10, 10) hole.
- About 12 gestures. Screenshot 08-assembly-bracket-bolt.png.

This is the strongest flow in the benchmark: the Fusion-style joint, with
snap origins on hole centres, is quick and the result was right first time.

Against SolidWorks mates, it lacks:
- a concentric + coincident pair as the everyday default; they exist under
  More, but Joint is the advertised path
- a mate on the hole's cylindrical face rather than its centre point
- Smart Fasteners / Toolbox (a bolt must be modelled). Since added: Insert
  fastener, RESEARCH §34
- a mate reference in the part
- patterns driven by the part's hole pattern (not tested)

Also, the shortcut E after a sketch save did not open Extrude the first time
in the bolt part, the same one-time shortcut miss as O on the enclosure.

## Top 15 gaps, ranked by "would make a SolidWorks user close the tab"

Size: S = days, M = 1-2 weeks, L = a month or more.

1. **Picking in a busy model is a fight (L).**
   - What the engineer sees: 100+ markers, near-coincident edges 1-2 px
     apart, hidden markers that cannot be picked, a re-frame after the
     first pick, and an orbit that coasts and eats clicks. The rib roots
     took 15 minutes and three Fillet features.
   - What Fusion/SW do: highlight under the cursor, Select Other (SW) or
     click-and-hold (Fusion) to cycle through what is behind, a filter
     bar, a camera that stops when the mouse stops, and no re-framing.
2. **Wrong-edge picks produce wrong geometry silently (M).**
   - What the engineer sees: a concave/convex mix-up on the shaft chamfer,
     and the enclosure lip filleted round its whole loop instead of a rib
     root. Neither was flagged.
   - What Fusion/SW do: a shaded fillet/chamfer preview on the real body,
     and the picked-edge list named and highlighted in the dialog.
3. **A sketch with several closed loops cannot be extruded or revolved
   (M).**
   - What the engineer sees: four boss circles, or two grooves, return
     PROFILE_UNSUPPORTED, and the revolve error says "extrude".
   - What Fusion/SW do: every closed region is selectable; all are used
     by default.
4. **No Offset/Convert Entities from model edges (M).**
   - What the engineer sees: the lip was retyped by hand with 8 sketch
     fillets and does not follow a size change. Project offered dozens of
     ambiguous markers.
   - What Fusion/SW do: SW has Convert Entities + Offset Entities (chain
     select); Fusion has Project + Offset. Both are about 4 clicks and stay
     associative.
5. **Typed line entry changes meaning after the first segment (S).**
   - What the engineer sees: segments 2 and later read as absolute X/Y, so
     the shaft profile came out as garbage until I retyped it all in
     absolute coordinates.
   - What Fusion/SW do: length + angle (or relative ΔX/ΔY) throughout,
     with automatic H/V.
6. **No feature-aware fillet selection (M).**
   - What the engineer sees: "by rule" offers only all edges or edges
     parallel to X/Y/Z.
   - What Fusion/SW do: rule fillet between features or faces (Fusion),
     FilletXpert / "select all rib edges", a window select, and Tangent /
     Loop select.
7. **No 2D or multi-source pattern, and pattern-of-pattern drops the seed
   (S).**
   - What the engineer sees: a 2 x 2 boss grid took 3 patterns, and the
     first try left a boss out with no visible warning.
   - What Fusion/SW do: Rectangular pattern in 2 directions; multiple
     features or bodies as the source.
8. **Drawings: dimensions are not drafter-grade (L).**
   - What the engineer sees: 3 of 6 clicks dimensioned; a segment-length
     90 instead of the 100 overall; auto-placed text on top of the
     geometry; 3 decimals; no hole callouts or tolerances; a title block
     that cannot be edited.
   - What Fusion/SW do: model items, ordinate/baseline dimensions, hole
     callouts, tolerance/precision per dimension, and template title
     blocks linked to part properties.
9. **Drawing sections only on origin planes (M).**
   - What the engineer sees: the bracket's section cut its edge, not the
     bore; the section lands on its own sheet with no cutting line.
   - What Fusion/SW do: draw a section line anywhere on a parent view
     (through a hole centre), with arrows and the A-A label.
10. **Digit keys collide with focused fields (S).**
    - What the engineer sees: "4" set an extrude to 1.54; "3" set a fillet
      to R3 through the on-canvas tag while the panel still said 0.5;
      "2.5" typed after a missed O moved the camera.
    - What Fusion/SW do: view keys apply only when the canvas has focus,
      and the on-canvas value box is focused only when the user clicks
      it.
11. **No section view or appearances in the part (M).**
    - What the engineer sees: no way to look inside the enclosure to check
      the ribs or the hole depth, and every part is the same grey.
    - What Fusion/SW do: Section Analysis / Section View on any plane or
      face, and per-body/face appearances.
12. **No fully-defined colouring; positions are typed, not dimensioned
    (S).**
    - What the engineer sees: under-defined geometry looks the same as
      fully defined; the grooves, keyway and bosses did not follow the
      edit.
    - What Fusion/SW do: blue/black (SW) or blue/black-with-lock (Fusion)
      in every sketch.
13. **Feature dialogs: Enter, defaults and placement (S).**
    - What the engineer sees: Enter does not create after a viewport pick.
      Fillet opens on "all edges", and its form jumps sides. Hole forgets
      Ø/depth and takes one point. A single click on a tree row opens Edit
      with a field focused. The shortcut missed once after a create, for
      O and for E.
    - What Fusion/SW do: Enter/OK after any pick, edge-pick as the
      default, multi-point Hole, and single-click to select.
14. **No command search or shortcut sheet (S).**
    - What the engineer sees: Ctrl+K and Shift+? do nothing, and Draft is
      buried in Modify > more.
    - What Fusion/SW do: S-key / command search in both, plus a
      customisable shortcut list.
15. **Thin, low-contrast edges and no box select (S).**
    - What the engineer sees: the model reads as a grey blob at a glance,
      and there is no window select in the part or the sketch.
    - What Fusion/SW do: black edges by default, and window/lasso select
      everywhere.

## Proposed scorecard grades (do not apply without the founder)

| Area | Was | Proposed | Evidence (this run) |
| --- | --- | --- | --- |
| Sketching and constraints | ➖ | ❌ | No multi-loop profiles, no Offset/Convert from model edges, typed line chain misreads after segment 1, no fully-defined colouring. |
| Part modelling | ➖ | ➖ | All three parts modelled and every stage matched an OCCT script; but no Through All, no 2D pattern, Draft has no real preview. |
| Selection and picking | ❌ | ❌ | Rib-root fillets: 15 min, 3 features, two silent wrong picks; re-frame after first pick; orbit coast eats clicks. |
| Assemblies | ➖ | ➖ | Joint on hole centres seated a bolt first time, 0 DOF, clash-free, centroid checks; no concentric-on-face default or fasteners. |
| Drawings | ➖ | ❌ | 3 of 6 dimension clicks worked, overall size reads 90 not 100, sections only on origin planes, title block not editable. |
| Workspace and documents | ➖ | ➖ | Registers, timeline rollback, rename/suppress/reorder good; no command search, no section view or appearances in the part. |
| Performance on real parts | ❌ | ❌ | Not measured here; 25-feature enclosure rebuilt in seconds, but the host was at load 12 (other builders). |
