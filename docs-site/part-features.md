---
title: "Part features: extrude, hole, fillet, pattern and parameters"
description: Build and edit a parametric part in Loft, the open-source CAD program. Extrude a sketch, add a counterbored hole and fillets, then drive its size with a parameter.
---

# Part features

A part is a list of steps, and you can change any of them later. This guide starts
from the plate in [Sketching](./sketching.md).

## Extrude the sketch

1. Click **Extrude**. Type `12` and press Enter.

You get a solid plate with two holes through it, 36,515.04 mm³. The panel at the
right shows the volume.

**Extent** sets where an extrusion stops: at a distance, the same distance both
ways, or at the next face or a face you choose. **Cut** removes material, and can
also go through everything.

## Name a size for the whole part

1. Press `=` to open **Parameters**, and click **Add**.
2. Name it `depth`, and give it the expression `40`. Press Enter.
3. In the list at the left, open **Extrude1** and double-click **Sketch1**. Click
   the `40`, type `depth`, and press Enter. Click **Finish sketch**.

## Add a counterbored hole

1. Click **Hole**, then the top of the plate.
2. Set **Y** to `depth/2`, so the hole stays in the middle.
3. Set the diameter to `9`, choose **C'bore**, and make the counterbore `15` wide.
4. Click **Create**.

![The Hole panel, with Y set by the formula depth/2 and the counterbore selected](./pictures/part-hole.webp)

A hole can be simple, counterbored or countersunk, go right through or stop at a
depth, and carry a metric thread. **Add** places more holes like it.

## Round the corners

1. Click **Fillet** and set the radius to `8`.
2. Choose **By rule**, then **Edges parallel to Z**. That takes all four corners.
   To take single edges instead, stay on **Pick edges** and click them.
3. Press Enter.

![The fillet preview: the four corners that will be rounded are orange](./pictures/part-fillet.webp)

## Change it

Press `=` and set `depth` to `60`. The plate, the holes and the fillets all
follow.

![The same plate, 60 mm deep, with the holes still in the middle](./pictures/part-resized.webp)

To change any other step, double-click it in the list or on the timeline. If a
step cannot rebuild after a change, Loft says which one and why, and shows the part
without it.

The bar along the bottom is the **timeline**. Right-click a step and choose **Roll
back to here** to see the part as it was, and to add a step at that point. **Roll
to end** brings the rest back.

![The part rolled back to its first step; the hole and the fillet wait on the timeline](./pictures/part-rolled-back.webp)

## The other features

| Feature     | What it does                                                                            |
| ----------- | --------------------------------------------------------------------------------------- |
| **Revolve** | Turns a sketch about a line                                                             |
| **Sweep**   | Runs a sketch along a path                                                              |
| **Loft**    | Blends between two or more sketches                                                     |
| **Pipe**    | Makes a tube along a path, which can be a 3D sketch                                     |
| **Rib**     | Grows a thin wall from an open sketch to the part                                       |
| **Shell**   | Hollows the part to a wall thickness; click the faces to leave open                     |
| **Draft**   | Tapers faces so that a molded part comes out of its mold                                |
| **Chamfer** | Bevels edges                                                                            |
| **Pattern** | Repeats the body, or a feature you selected first, in rows, in a grid or around an axis |
| **Mirror**  | Reflects the body, or a feature you selected first                                      |
| **Combine** | Joins, subtracts or intersects bodies                                                   |
| **Datum**   | Makes a plane to sketch on: offset, midway, at an angle or along a path                 |

Click a group's name, such as **Create**, for the ones that are not on the bar. Or
press `/` and type what you are looking for: `cbore` finds **Hole**.

## Check it

- **Measure** (`M`) reads a distance between two points or edges.
- **Section view**, under **Inspect**, cuts the view open. It does not change the
  part.
- Choose a **material** in the panel at the right to get the mass.

Next: [put parts together](./assemblies.md), or [make a drawing](./drawings.md).
