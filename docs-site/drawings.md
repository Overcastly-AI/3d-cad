---
title: "Drawings: views, dimensions, tolerances, PDF and DXF"
description: Make a dimensioned engineering drawing of a part or an assembly in Loft, the open-source CAD program. Add sections, hole callouts and tolerances, then export PDF or DXF.
---

# Drawings

A drawing shows a part or an assembly from several sides, with its sizes. When the
model changes, the drawing follows. This guide draws the plate from
[Part features](./part-features.md).

![The finished drawing: four views and a section, with a toleranced width and two hole callouts](./pictures/drawing-sheet.webp)

## Lay out the views

1. In the part, click **Create**, then **Drawing**. In an assembly, click
   **Drawing** on the bar.
2. Click **Lay out standard views**. You get front, top, right and isometric views.

The sheet starts as A4. **Size** has A4 to A0 and ANSI A to D. **3RD**, at the top
left of the sheet, switches between third-angle and first-angle projection. Drag a
view to move it.

## Add dimensions

1. In the top view, click the left edge, then **Distance to edge**. Click the right
   edge, then **Distance to edge** again.
2. Click where the dimension should go, or press Enter.
3. Click the rim of a hole, then **Hole callout**, and press Enter. Loft writes
   `2X Ø10 THRU`, because there are two of them.
4. Do the same for the hole in the middle: `Ø9 THRU, CBORE Ø15 x 6 DEEP`.

![The menu on a straight edge: linear, angle, distance to edge, distance to center](./pictures/drawing-menu.webp)

A circle also takes a diameter or a radius. Two edges can take an angle.

## Set a tolerance

1. Click the `80` on the sheet.
2. Under **Tolerance**, choose **Symmetric (±)**, type `0.1`, and click **OK**.

The other choices are an upper and lower deviation, limits, an ISO 286 fit, basic,
and reference. **General tolerance**, further down the panel, covers every
dimension that has none of its own, for example by ISO 2768.

## Cut a section

1. Click **Section view**, then the center of the middle hole.
2. Move to the right, so that the line is level, and click.

**SECTION A-A** appears on the sheet, with its cut faces hatched. Drag it where you
want it.

## Fill in the title block and export

Click the title block to type in it. The panel at the right also adds notes and
revisions, and an assembly's parts list is there too.

**Output** saves PDF, DXF or SVG.

There are no detail views yet.
