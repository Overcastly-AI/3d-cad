---
title: "Your first part: a bracket in 15 minutes"
description: Model a small bracket in Loft step by step. Sketch, extrude, cut and fillet it, change its thickness, then check the volume and export STEP.
---

# Your first part

You will model a small mounting bracket, then change its thickness and watch the
rest of the part follow. It takes about 15 minutes. You need
[a running Loft](./install.md) and an account.

![The finished bracket: a plate with two rounded front corners, four small holes and a bored boss in the middle](./pictures/bracket.webp)

On the first page, type a name such as `Bracket` and click **Create first part**.
All sizes here are in millimeters, which is what a new part uses. Hover over any
button to see its name.

To move the view, drag to turn it, scroll to zoom, and right-drag to slide.

## Draw the plate

<!--@include: ../docs/TRY-LOFT.md#step-1-->

**The rectangle.** Click **Center rectangle**, then the origin, and move the
pointer away without clicking again. Type `90`, press Tab, type `60`, and press
Enter.

![Typing the rectangle's width and height while drawing it from the origin](./pictures/rectangle.webp)

**The holes.** Click **Circle**. Move to where the X and Y boxes at the bottom
left read 35 and 20, and click. Move away, type `7`, and press Enter. Do the same
at -35 and 20, at -35 and -20, and at 35 and -20. The pointer snaps to a 1 mm
grid, so these are easy to hit.

![The sketch: a 90 by 60 rectangle with a 7 mm circle near each corner](./pictures/plate-sketch.webp)

Loft now says **Under-constrained**, because no dimension says where the holes
are. That is fine for this part: they stay where you put them.

**The thickness.** After **Finish sketch** (the check mark), click **Extrude**.
Type `10` and press Enter.

![The Extrude panel at 10 mm, with a preview of the plate](./pictures/plate-extrude.webp)

## Add the boss

<!--@include: ../docs/TRY-LOFT.md#step-2-->

Click **Sketch**, then click the top face. The sketch opens with its origin at the
center of that face, so draw the circle from there.

## Bore it through

<!--@include: ../docs/TRY-LOFT.md#step-3-->

When you choose **Cut**, Loft points the arrow into the part for you.

![The Extrude panel set to Cut and Through All, with the arrow pointing down into the boss](./pictures/bore-cut.webp)

## Round two corners

<!--@include: ../docs/TRY-LOFT.md#step-4-->

Click **Fillet**, then the diamond on each of the two edges. The panel should say
**2 edges picked**. Set the radius to `8` and press Enter.

![The Fillet panel with two edges picked and a radius of 8](./pictures/corner-fillet.webp)

## Check the volume

<!--@include: ../docs/TRY-LOFT.md#step-5-->

If yours is different, a size or a hole is probably off. Click a feature in the
list and then **Edit** to look at it.

## Change your mind

<!--@include: ../docs/TRY-LOFT.md#step-6-->

This is what parametric means: you changed one number, and every later step was
built again on top of it.

## Keep it

Loft has already saved the part. To use it elsewhere, click **Output** at the top
right and choose **STEP** for other CAD programs and machine shops, or **STL** or
**3MF** for 3D printing. To keep a copy that any Loft can edit, click the part's
name at the top and choose **Save a .loft copy**.
