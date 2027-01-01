# The timeline, three ways

**A is built** (without folders, which wait for "Folders for parts" below). `shots/built-1440`, `built-1280` and `built-1024`: before on the left, after on the right; the last row is new only: rolled back, and pointing at a step. The marks have no gaps to press, so rolling to a step is in its menu, on the four buttons, `[` and `]`, and the stop. A tap still opens the step, as in the browser, and holding it opens its menu. Resting on a step draws the part before it (`shots/built-shape`: a step that cuts, one that adds, a bore, and the view after leaving). On a touch screen, holding the step shows it, with its menu. Nothing is prepared ahead of the pointer, and it is off while a sketch or a command is open.

Mock-ups, not working software. The 3D views and the small step pictures are from the real app and its geometry service; amounts such as "Removes 5,027 mm³" were measured on that part. The frame is the compact one from `../compact`. **Start with `shots/overview.jpg`.** `node build.mjs --shots` redraws and checks them.

**What is weak now:** it repeats the tree's names in boxes; with 30 steps every mark looks alike; the handle is easy to miss; it never says what a step did.

| Direction                                                                                                                                                                                                                                                                                                             | Pictures in `shots/`  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| **A. Slim strip**, 32 px. Icons without boxes. White with a line above adds material, blue with a line below removes it, gray does neither. Folders are named and close to a name and a count; the ones near the handle stay open. The handle is a brass block with the step number, and what is not built is hatched | `A-1-few`, `A-2-many` |
| **B. No strip.** A brass bar in the feature list, with step buttons on it                                                                                                                                                                                                                                             | `B-1-few`, `B-2-many` |
| **C. Scrubber**, 40 px. One tick a step, up for added and down for removed, taller for more. Folders are named stretches. Point or drag to see the part at that step; Play builds it in front of you                                                                                                                  | `C-1-few`, `C-2-many` |

For A also: `A-3-hover`, `A-4-drag-handle`, `A-5-menu`, `A-6-move` (red hatching is where the step can't go, with the reason), and `A-7-shape`: resting on a step shows the part before it, in the view. That takes the place of the small picture on the card in `A-3-hover`.

|                                     | A                                                                                    | B                                            | C                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------- | -------------------------------------------------------- |
| Height given back, against 48 today | 16                                                                                   | 48                                           | 8                                                        |
| Finding a step in a long part       | Folder, then kind                                                                    | By name, best                                | Folder, then size of the change; one step is hard to hit |
| Seeing where you are                | Always                                                                               | Not when the list is scrolled or closed      | Always                                                   |
| What a step did                     | Kind at a glance, the rest on hover                                                  | Not shown                                    | Best                                                     |
| 100 steps or more                   | Closed folders; scrolls without folders                                              | The list scrolls                             | Fits; under 13 px a step                                 |
| Known from                          | Fusion                                                                               | SolidWorks, Onshape                          | Video players                                            |
| Keyboard                            | `[` and `]` step, Shift goes to the ends; arrows walk the marks, Alt+arrows move one | The same keys; the bar is a stop in the list | The same keys; Space plays while the scrubber has focus  |
| Touch                               | 44 px strip; tap shows the card, hold opens the menu, drag the block                 | 40 px rows; drag the bar by its grip         | Drag anywhere on the line; no menu on one tick           |
| To build                            | Small to medium: web only, except folders                                            | Small: web only                              | Large: pictures, amounts and play                        |

Fusion's users like seeing order at a glance and dragging the marker, and complain of rows of identical icons and sideways scrolling. In SolidWorks and Onshape one list does it all, but the bar gets lost in a long one. This is general knowledge, not fresh research.

## Cost

- **Folders in a part are not stored yet** (slice 9 of `../workspace-redesign`). Until then A shows plain icons: 40 fit at 1440 (`../compact/shots/6b-drawer-partial.jpg`), about 48 in all. B and C need folders too.
- **A failure past the handle** is not evaluated while rolled back, so the web must remember the last result. All three.
- **Where a step can't go:** the reorder check already refuses with a reason. Showing it before you drop means checking every gap at once from the references. Small.
- **C's pictures.** The library already draws a 256 px picture of a part, and it takes a rolled-back part. Making one for each step in build order took 0.08 to 0.74 s, half of them under 0.51 s, 13 s for the first 30 steps, on a busy machine. All 30 are about 600 KB.
  - _From the cache?_ The picture, yes: it is stored by the content of the steps up to it, so it is made once and an edit only spoils the ones after it. The body, partly: the rebuild cache keeps the latest state and every eighth step or fewer, not each one. Pictures must be made in build order, in the background, on an idle worker, or a jump backward costs a rebuild of up to several steps.
  - _New work:_ ask for a picture at a step without moving the handle (today the handle must move, which is saved); draw past a failed step (refused today); raise the store's limit of 512 pictures or use S3; send the change in volume for each step (not on the wire today).

## Recommendation: A, then C's card on hover

A is the way Fusion does it, keeps your place on screen, and gives a long part landmarks. Build it with a card in words first ("Extrude 30 mm, cut"), which costs the server nothing. Add C's picture and the amount to the same card when the picture job exists: that is most of C's value without its small targets. B is the fallback if you want the most room; the frame does not change.

## For the founder

1. **A, B or C?** Recommended: A.
2. **Pictures on hover soon, or words first?** Recommended: words first.
3. **Folders next?** They matter more to a long part than the choice above. Recommended: yes.
4. **Should B's bar also work in the list when A is on?** The list already shows a line there. Recommended: yes, make it draggable; it is cheap.

## The shape before a step: the plan

`shots/A-7-shape.jpg`: real solids of the gearbox housing, drawn over the real view. Comes after the strip itself.

1. **What you see.** Rest on a step for 150 ms and the model dims, the camera stays, and the part before that step stands over it as an outline with a faint fill; what the step added is brass, what it cut is blue. Leaving restores the view in the same frame. The handle, undo and the stored part are never touched.
2. **Where it comes from.** A new read-only request, "the shape before step N", returns the mesh before it and the solid it added or cut (the difference of the two bodies). Both are kept in the mesh cache by the content of the steps up to N, so an edit only spoils the steps after it.
3. **Cost.** Measured, processor time with nothing prepared. The gearbox (35 steps): the earlier shape 0.32 s, the piece added or cut 0.18 s, the mesh 0.03 s, 0.82 s in all for the worst step. A 200-feature part: 1.7, 0.5 and 0.06 s, worst 8.4 s. So prepare only the steps near the pointer, and above 100 features tint the faces the step made until its shape is ready.
4. **In the background.** When the pointer enters the strip, ask for the steps around it in build order, then outward. It uses the rule library pictures have: start only when no modeling work is running or waiting, else try again later. A shape already started shares the processor for that moment. An edit, or leaving the strip, drops the rest.
5. **Not ready yet.** The card's words show at once and the model stays as it is; the outline appears when it arrives. An answer is drawn only if its step and part version are still the ones pointed at, so never a shape for the wrong step.
6. **Steps without a change.** Suppressed, sketch and plane steps show the part at that point with no color. A failed step shows the part before it and the card gives the reason. Past the handle it works the same. The first step has nothing before it, so it shows only what it added.
7. **Long parts, touch, keys.** The browser keeps the last 20 shapes and the server the rest; a closed folder shows the part before its first step and all its steps did. Arrow keys along the strip show it after the same rest. On touch a tap shows it with the card, and a tap elsewhere ends it.
8. **Switch and tests.** Settings, "Show the part before a step", on by default; with reduced motion there is no fade. Tests: camera, handle and undo unchanged after a hover; a late answer is dropped; an edit made while shapes are being built is no slower.

## Folders for parts: the plan

One slice, before the timeline. Stored data, so the strict gates.

1. **Rule.** A folder is a name over neighbors in build order, one level deep. It never changes what is built: no geometry, no rebuild, no new cache key.
2. **Database.** One alembic migration: `feature_folders (id, part_id, name)` and a nullable `features.folder_id` that pins its part, as other references to a feature do. No order column: a folder stands where its first step is. A folder with no steps is deleted.
3. **Wire.** `folders` on the feature tree and `folder_id` on each feature, in `packages/loft-wire`; then `just gen` and all of `just test`.
4. **Routes** in `services/documents`: make one from neighboring features, rename, ungroup. Each takes `expected_tree_version` and is one undo step.
5. **Reorder.** A step dropped between two steps of a folder joins it; dragged past the folder's end, it leaves. A folder moves as one, with the same dependency check and reason as today. A new feature joins the folder only if the handle is inside it.
6. **Every copy carries them:** undo snapshots (`history.py`), versions, duplicate (`duplicate.py`), and `.loft` files with new ids (`loft_file.py`). Old files and snapshots have none and still open.
7. **Browser.** The folder row, F2, Group and Ungroup in the right-click menu and the search, drag in and out. Suppress on a folder acts on its steps. A closed folder shows a failure inside it.
8. **Timeline.** It reads the same folders. Open or closed is kept in the browser, not with the part.
9. **Tests.** The migration up and down on real rows; no folder is ever split after random reorders, deletes and undo; a round trip through version, duplicate and `.loft`; the same geometry before and after grouping; one e2e spec by mouse and by key.
10. **Order.** 2 to 6 are one commit (the service), 7 the next, 8 with the timeline. Folders in assemblies are apart: they have no order rule.
