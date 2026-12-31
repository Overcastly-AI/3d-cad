---
title: "Assemblies: joints, fasteners and a bill of materials"
description: Put parts together in Loft, an open-source CAD program in the browser. Add a joint with limits and drag it, insert ISO bolts, check for interference and list the parts.
---

# Assemblies

An assembly places parts and says how they move. This guide bolts two of the plates
from [Part features](./part-features.md) into a hinge.

## Add the parts

1. On the first page, open **Assemblies**, type a name such as `Hinge`, and press
   Enter. Click its name in the list to open it.
2. Click **Add part**, and click the plate twice. Click **Done**.

The first part is fixed in place. The other one can move freely until you join it.

## Join them

1. Press `J`, or click **Joint**.
2. Hover over the end hole of the first plate, and click the dot at the center of
   its top rim.
3. Do the same on the second plate, at the end nearest the first.
4. Choose **Revolute**, which turns about one axis. The plates meet face to face
   at the holes. If a part ends up on the wrong side, click **Flip**.
5. Under **Limits**, set `-90` and `90`, and press Enter.

![The Joint panel: a revolute joint between the two plates, limited to 90 degrees each way](./pictures/assembly-joint.webp)

Click the second plate to select it, then drag it. It turns about the hole, up to
the limits.

| Joint           | What can still move        |
| --------------- | -------------------------- |
| **Rigid**       | Nothing                    |
| **Revolute**    | Turns about an axis        |
| **Slider**      | Slides along an axis       |
| **Cylindrical** | Turns and slides           |
| **Planar**      | Slides and turns on a face |
| **Ball**        | Turns every way            |

If you think in mates, **More** has Coincident, Concentric, Distance, Angle and Lock.

## Bolt them together

1. Click **Fastener**, then the rim of the hole, on the side where the head goes.
2. Under **Stack**, put a plain washer under the head, and a washer and nut on the
   far side.
3. Click **OK**.

![The Fastener panel and a preview of the screw, its washers and its nut](./pictures/assembly-bolt.webp)

Loft reads the 10 mm hole and picks an M8 screw. It measures what the screw clamps
and picks a length of 40 mm. You can set both yourself, from M3 to M12. **Every
hole like it on the same face** fills a whole bolt pattern at once.

## Check it

- **Check interference** (`I`) finds parts that overlap. A screw in its own thread
  is listed on its own, because it overlaps by design.
- **Parts**, at the right, is the bill of materials. It lists the top level, every
  level, or parts only.

![The bill of materials: two plates, one screw, two washers and one nut](./pictures/assembly-parts-list.webp)

## Change a part

Select a component and click **Open part**, or **Edit in place** to work on it with
the others around it. An assembly always uses the latest state of its parts.

**Pattern**, **Mirror** and **Copy** repeat components. You can add an assembly to
another assembly. It moves as one piece: its own joints do not move there.

Next: [make a drawing](./drawings.md) of the part or of the whole assembly.
