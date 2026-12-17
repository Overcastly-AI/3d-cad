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
11. **Edge picks are diamond markers, not the edges.** You click a marker
    at an edge's midpoint; the edge itself does not take a click. The back
    vertical edge needed an orbit, and the view moved after the first pick
    (the form changed sides and the viewport re-framed), so the next click
    at the old screen position missed.
12. **The fillet preview is a thin orange outline,** not a shaded preview of
    the rounded body.
13. **No black edges on the shaded body.** The model is drawn as shaded
    faces only, with no edge or silhouette lines, so the plate's top
    corners and the holes read only by shading. SolidWorks' default is
    "Shaded with edges"; Fusion's is "Shaded with visible edges only".

**Edit 8 -> 10: nothing broke.** Double-click Extrude1 in the tree opened
"Edit extrude" in place with the later features rolled back and a live
preview; typing 10 and Enter rebuilt all 8 features with no warning and
the exact volume. Fillet1 kept its 4 edges and Fillet2 its root edge.
