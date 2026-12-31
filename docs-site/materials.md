---
title: Materials, mass and photorealistic rendering
description: Give a CAD part a material to get its mass, change its color without changing its weight, and render a path-traced picture in the browser.
---

# Materials and Render

This guide weighs and paints the plate from [Import and export](./import-export.md),
then takes its picture.

## Get the mass

1. In the panel at the right, click **No material**.
2. Choose **Steel (AISI 1018)**.

The mass is 269.9545 g: the volume, 34,301.71 mm³, times the density under the name,
7,870 kg/m³. Each body in a part can have its own material, and a drawing can print
the material and mass in its title block.

![The Material panel, with steel chosen and the mass at the right](./pictures/material-steel.webp)

## Paint it

A finish is only a look. It never changes the mass.

1. In the same panel, click **Appearance only**.
2. Find **Powder coat**, and click it. Then click the blue under **Color**.
3. Click **Shaded**, at the bottom of the view. It changes to **Real**, which shows
   the finish.

**Faces** paints single faces, such as one machined face on a casting.

## Render a picture

1. Turn the view the way you want the picture.
2. Click **Output**, and choose a size, a quality and a background.
3. Click **Render this view**. When it looks good, click **Save as PNG**.

![The plate rendered in blue powder coat, with the Output drawer beside it](./pictures/render-plate.webp)

The picture gets cleaner with every pass. **Draft** makes 32. You can save what
there is at any time.

Your own computer does this work, on its graphics card. Without one it is slow: this
draft took about a quarter of an hour. Loft shows how long is left, and you can stop.
