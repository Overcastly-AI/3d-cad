# A more compact frame, and the Output drawer

Mock-ups, not working software. The 3D views, the "before" picture and the render are the real app; the frame around them is HTML with our tokens and icons. The time left in picture 3 is an example. `node build.mjs --shots` redraws and checks them (cut-off text, contrast, targets of at least 24 px).

| Picture in `shots/` | Shows |
| --- | --- |
| `0-before-after`, `1-compact` | The same part before and after at 1440 |
| `2-drawer-open`, `4-drawer-1280` | The drawer on a part, at 1440 and 1280 |
| `3-picture-under-way` | A render being made beside the drawer |
| `5-drawer-assembly`, `6-drawer-drawing`, `6b-drawer-partial` | An assembly, a drawing, a rolled-back part |
| `7-name-menu`, `8-units` | How you reach Units, and the page |
| `9-one-row` | The row in every mode, at 1440 and 1280 |

## What the model gains

| | Today | Compact |
| --- | --- | --- |
| Header and ribbon | 44 + 56 | one row of 40 |
| Timeline | 48 | 32 (direction A in `../timeline`; 0 with B) |
| Height for the model at 1440 x 900 | 752 | **828: 76 more, 10%** |
| Side panels, with margins | 332 each | 272 each |
| Open area between the panels | 776 x 752 | **896 x 828: 27% more** |
| Right panel, Details closed | about 290 high | about 190 |

- **One row fits** at 1440 and 1280 in every mode drawn. Tools stay 32 px. Common tools keep their words at 1440; at 1280 only Sketch does. With the Construction add-on at 1280, Construction is one named button and Sheet metal shrinks to one tool and its menu.
- **What it costs:** the group names (Create, Modify) leave the screen. The small arrow after each group opens all its tools with names. LOFT and "Parts" go; the mark leads back to the list.
- **Tree rows stay 24 px.** The row is the mouse target and 24 is the floor. The tree gets tighter in width, indent and search row. Values in the right panel are not targets, so they go from 24 to 20.
- No text is smaller than today. On a touch screen the row is 48 and tools are 44; what does not fit goes into the group menus. (Not built: tools are 32 on every screen, as before.)
- "Up to date" is gone from the right panel. It speaks only when something is wrong or rolled back.

## The Output drawer

- **Right side, in place of the right panel.** It is docked: the view narrows beside it and the camera stays, so nothing covers the model and a "Screen" picture is exactly what you see. Closing it brings the panel back.
- **Two clicks for a frequent export:** Output, then the brass button, which repeats the last format. By key: Ctrl+E, Enter. Before a first export it says "Export STEP".
- **Partial** stays on the header button, and the drawer says what is missing. It turns red only for a failure.
- While a picture is made the view is held, as today. The browser and view bar step aside, and Esc stops.
- Drawings have Export only: PDF, SVG, DXF, and CSV on a materials sheet.

| Today | Then |
| --- | --- |
| Header: Render, Export | Output, or Ctrl+E (new). Neither has a key today |
| `/` search: Export STEP, Render | Same names. Export runs at once; Render opens the drawer at Render |
| Drawing keys E, P, D | Unchanged: they write SVG, PDF and DXF directly |
| Right-click empty space | New row: Render this view |
| Right-click a body: "Export this body" | Not built today. When it is, it opens the drawer for that body |

## Units

The Units button is gone. The unit is the last word of the view bar (`mm`), always on screen in 3D, even with the panels closed, and beside every value. Clicking it opens Units, as does the document's name > Document settings. The page joins today's Document settings and your Settings in one window: "This document" and "You". A drawing has no view bar, so its sheet bar carries the word, and a click offers mm or inch.

## Files to change, in this order

1. **Drawer (built):** new `components/OutputDrawer.tsx` from `header/ExportMenu.tsx`, `header/PartExportMenu.tsx`, `ExportConfirm.tsx` and the controls of `RenderStage.tsx`; remove `header/RenderButton.tsx`; `viewport/render/renderOpen.ts`, `usePicture.ts` (size of the docked view); `PartHeader`, `AssemblyHeader`, `DrawingHeader`; `PartSidePanels`; `shortcuts/registry.ts`. Five e2e specs press the old buttons.
2. **Units (built; "You" is Settings > Units, a page of its own, and the word is in a sketch too):** `header/DocumentSettingsDialog.tsx`, `SettingsPage.tsx`, `ViewBar.tsx`.
3. **One row (built; pictures `built-1440` and `built-1280`: before on the left, after on the right):** `packages/design` `tokens.ts` (`layout`), `CommandBand`, `ToolGroup`, `ToolButton`; `TopBar`, `Breadcrumb`, `CreateStrip`, `SketchStrip`, `DrawingCommandBand`. A group with nothing but generic glyphs (Build) is one named menu when its words do not fit. What a sketch says of itself is over the view, so it never moves a tool.
4. **Panels (built):** `layout.inspectorWidth` is 264 and feature editors keep 320. While a tool is open on the right, its card has the whole rail and the read-only panel goes away. Fillet, Extrude and Hole show every field at 1280 x 800, except a hole that is tapped and blind: it needs 38 px more than the room above the view cube, and more again with a counterbore or countersink.
