---
title: "Sketching: constraints, dimensions and formulas"
description: How to draw a fully constrained 2D sketch in Loft, an open-source parametric CAD program. Type sizes while you draw, add constraints and dimensions, and use formulas.
---

# Sketching

Most parts start as a flat sketch. This guide draws a plate with two holes, and
sizes it so that the holes stay in the middle when the plate changes.

![The finished sketch, an 80 by 40 plate with two holes, drawn in white because every size is set](./pictures/sketch-defined.webp)

## Draw to size

1. Click **Sketch**, then **XY**. You can also click a flat face of a part and
   choose **Sketch here**.
2. Press `R` for a rectangle and click the origin. Move away, type `80`, press
   Tab, type `40`, and press Enter.
3. Press `C` for a circle. Click inside the plate at the left, move away, type
   `10`, and press Enter.
4. Draw a second circle at the right, of any size. Press Escape to put the tool
   down.

The pointer snaps to ends, middles, centers and a 1 mm grid. Press `G` to turn
the grid off, or hold Ctrl to place one point freely.

## Constrain it

Click something to select it, and Shift-click to add to the selection. The bar at
the top then lists the keys that fit. All constraints are also in the
**Geometric**, **Dimension** and **Relational** menus, each with what it needs.

1. Select both circles and press `E`. They are now **equal**, so the second is
   10 mm too.
2. Select the left circle's center and the plate's left edge, and press `D`. Type
   `15` and press Enter.
3. Do the same with the right circle's center and the right edge.

## Use a formula

1. Click the `40` on the drawing. In **Name**, type `H`, and press Enter.
2. Select a circle's center and the bottom edge, and press `D`. Type `H/2`.
   The box shows the result, 20 mm. Press Enter.
3. Do the same for the other circle.

![A dimension box holding the formula H/2, with its result, 20 mm](./pictures/sketch-formula.webp)

Now click the `40` again and make it `50`. The holes stay in the middle. Set it
back to `40` for the next guide.

A name like `H` works inside its own sketch. For a value that the whole part can
use, make a [parameter](./part-features.md#name-a-size-for-the-whole-part).

## Know when it is finished

**Blue** lines can still move. **White** lines cannot. The panel at the bottom left
counts the freedoms that are left, and `DOF 0` means that every size and position
is set. You can extrude a sketch that is not fully constrained.

If two sizes contradict each other, Loft lists them. **Delete** one, or make it
**Driven**, so that it only measures.

Click **Finish sketch**, the check mark, when you are done. To change the sketch
later, double-click it in the list at the left. A sketch that a feature uses is
under that feature.

## Tidy up

| Key | Tool         | What to do                                                                        |
| --- | ------------ | --------------------------------------------------------------------------------- |
| `J` | Trim         | Click the piece to cut away, up to where it crosses another line                  |
| `K` | Extend       | Click near an end to grow it to the next line                                     |
| `U` | Fillet       | Click two lines, then type a radius                                               |
| `B` | Chamfer      | Click two lines, then type a distance                                             |
| `F` | Offset       | Click an outline, then type a distance                                            |
| `I` | Mirror       | Select what to copy, then a line                                                  |
| `N` | Construction | Turn the selected lines into guides, which an extrude ignores                     |
| `P` | Project      | Click an edge or a face of the part to copy its outline here; it follows the part |

There are also lines (`L`), arcs (`A`), splines (`S`), points (`W`) and a **Center
rectangle**.

Next: [turn the sketch into a part](./part-features.md).
