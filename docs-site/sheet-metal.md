---
title: "Sheet metal: unfold a part to a flat pattern DXF"
description: Design a sheet metal part in the browser, unfold it with a K-factor, and export the flat pattern as a 1:1 DXF with a bend table. What unfolds, and what does not yet.
---

# Sheet metal

You will fold a channel from 2 mm sheet, and unfold it again for the laser.

![The finished channel: a base with a hole and two upright flanges](./pictures/sheet-channel.webp)

## Start with the base

1. In a new part, sketch on **XY**: a rectangle from the origin, `80` by `50`, with an
   `8` mm circle at 40, 25. Finish the sketch.
2. Click **Base flange**.
3. Set the gauge to `2` and the bend radius to `3`. Leave the K-factor at `0.44`.
4. Press Enter.

The **K-factor** says where in the thickness the metal neither stretches nor
shrinks. It decides the flat length. Ask your shop for theirs: it depends on the
material and the tools.

## Fold the flanges

1. Click **Edge flange**, and set the length to `25`.
2. Click the top edge at the right end of the plate. Press Enter.
3. Do the same at the left end.

![The Edge flange panel, with the left edge picked](./pictures/sheet-edge-flange.webp)

The channel is 90 × 50 × 30 mm. The length you type is the flat part of the flange.
The bend adds its radius and the thickness, 5 mm, to the height.

Pick the top edge to fold up, or the bottom edge to fold down.

## Get the flat pattern

Click **Flat pattern**. Loft makes a drawing of the blank, with its fold lines and a
bend table.

![The flat pattern: the blank with two fold lines, and the bend table](./pictures/sheet-flat-pattern.webp)

The blank is 142.19 mm long. You can check it by hand:

- One bend uses up π/2 × (3 + 0.44 × 2) = 6.09 mm. That is **Allow** in the table.
- 80 + 2 × (25 + 6.09) = 142.19 mm.

For the machine, open the **Sheet metal** menu and click **Flat DXF**. The file is
1:1, in millimeters. The outline and the holes are on the layer `VISIBLE`. The fold
lines are on `BEND`: tell the shop not to cut those.

## Before you cut a batch

::: warning Fold one first
Print the flat pattern at 1:1 on paper, cut it out and fold it. Then cut and fold one
piece of the real sheet, and measure it. Do this before you cut the rest.
:::

Paper shows a flange on the wrong side. Only metal shows a wrong K-factor.

**Row 1 of the bend table may not be the first line on the drawing**, and the lines
have no numbers. When all the bends are alike, as here, it does not matter. When
their angles or radii differ, write on the drawing which is which.

## What does not unfold yet

Loft refuses these, among others, so that it never gives you a blank with something
missing:

- a slot or notch in the rim of a flange or the base
- a cut-off corner
- a hole or window that crosses a bend
- a pocket or counterbore that does not go through the sheet
- flanges folded both up and down from the same base
- two partial-width flanges on the same base
- holes in a part that has a flange on another flange

A hole that stays inside one flat face is fine. For anything in the list, send
the shop the folded part as STEP.

To see why a part was refused, click **Flat pattern** and read the reason on the
drawing. The message from **Flat DXF** does not give the real reason.

**Hem** and **Corner relief** are in the **Sheet metal** menu.
