---
title: "Import and export: STEP, STL, 3MF, GLB and DXF"
description: Open a STEP file in the browser and change it with parametric features, then export STEP for a machine shop, STL or 3MF for a 3D printer, or PDF and DXF from a drawing.
---

# Import and export

You will send the plate from [Part features](./part-features.md) out as STEP, as a
supplier would, bring it back in, and break its sharp edge.

## Export

1. Open the plate and click **Output**, at the top right, or press `Ctrl+E`.
2. Click **STEP**.

![The Output drawer, with the export formats above and Render below](./pictures/output-drawer.webp)

| Format | Use it for                                                  |
| ------ | ----------------------------------------------------------- |
| STEP   | Other CAD programs and machine shops. It is the exact shape |
| 3MF    | 3D printing. It keeps the units                             |
| STL    | 3D printing, when 3MF is not accepted. Millimeters          |
| GLB    | Viewing on the web                                          |

An assembly has the same four. A drawing has PDF, SVG and DXF. To cut a sheet metal
part, use its [flat DXF](./sheet-metal.md#get-the-flat-pattern) instead.

If a step has failed, the button says **partial**. The drawer tells you what is
missing before you send the file to anyone.

## Import

1. On the first page, type `Bought plate` and press Enter.
2. Click **Import**, and choose the STEP file.

The volume is 34,413.8 mm³, the same as before it left. The import must be the first
step in a part, and a file can be up to 16 MB.

The part now has one step, `link-plate`. STEP carries the shape and not how it was
made, so the hole sizes are no longer numbers you can edit. You add to it instead.

## Change what you imported

1. Click **Chamfer**.
2. Click the long front edge of the top. **Tangent chain** takes the seven edges that
   run on from it, all the way around.
3. Leave the distance at 1, and press Enter.

![One click on the imported plate has picked the whole top edge for the chamfer](./pictures/import-chamfer.webp)

The volume drops to 34,301.71 mm³.

To give somebody a part they can still edit, send [a .loft file](./file-format.md).
