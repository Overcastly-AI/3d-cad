# The timeline, three ways

Mock-ups, not working software. The 3D views and the small step pictures are from the real app and its geometry service; amounts such as "Removes 5,027 mm³" were measured on that part. The frame is the compact one from `../compact`. **Start with `shots/overview.jpg`.** `node build.mjs --shots` redraws and checks them.

**What is weak now:** it repeats the tree's names in boxes; with 30 steps every mark looks alike; the handle is easy to miss; it never says what a step did.

| Direction | Pictures in `shots/` |
| --- | --- |
| **A. Slim strip**, 32 px. Icons without boxes. White with a line above adds material, blue with a line below removes it, gray does neither. Folders are named and close to a name and a count; the ones near the handle stay open. The handle is a brass block with the step number, and what is not built is hatched | `A-1-few`, `A-2-many` |
| **B. No strip.** A brass bar in the feature list, with step buttons on it | `B-1-few`, `B-2-many` |
| **C. Scrubber**, 40 px. One tick a step, up for added and down for removed, taller for more. Folders are named stretches. Point or drag to see the part at that step; Play builds it in front of you | `C-1-few`, `C-2-many` |

For A also: `A-3-hover`, `A-4-drag-handle`, `A-5-menu`, `A-6-move` (red hatching is where the step can't go, with the reason).

| | A | B | C |
| --- | --- | --- | --- |
| Height given back, against 48 today | 16 | 48 | 8 |
| Finding a step in a long part | Folder, then kind | By name, best | Folder, then size of the change; one step is hard to hit |
| Seeing where you are | Always | Not when the list is scrolled or closed | Always |
| What a step did | Kind at a glance, the rest on hover | Not shown | Best |
| 100 steps or more | Closed folders; scrolls without folders | The list scrolls | Fits; under 13 px a step |
| Known from | Fusion | SolidWorks, Onshape | Video players |
| Keyboard | `[` and `]` step, Shift goes to the ends; arrows walk the marks, Alt+arrows move one | The same keys; the bar is a stop in the list | The same keys; Space plays while the scrubber has focus |
| Touch | 44 px strip; tap shows the card, hold opens the menu, drag the block | 40 px rows; drag the bar by its grip | Drag anywhere on the line; no menu on one tick |
| To build | Small to medium: web only, except folders | Small: web only | Large: pictures, amounts and play |

Fusion's users like seeing order at a glance and dragging the marker, and complain of rows of identical icons and sideways scrolling. In SolidWorks and Onshape one list does it all, but the bar gets lost in a long one. This is general knowledge, not fresh research.

## Cost

- **Folders in a part are not stored yet** (slice 9 of `../workspace-redesign`). Until then A shows plain icons: 40 fit at 1440 (`../compact/shots/6b-drawer-partial.jpg`), about 48 in all. B and C need folders too.
- **A failure past the handle** is not evaluated while rolled back, so the web must remember the last result. All three.
- **Where a step can't go:** the reorder check already refuses with a reason. Showing it before you drop means checking every gap at once from the references. Small.
- **C's pictures.** The library already draws a 256 px picture of a part, and it takes a rolled-back part. Making one for each step in build order took 0.08 to 0.74 s, half of them under 0.51 s, 13 s for the first 30 steps, on a busy machine. All 30 are about 600 KB.
  - *From the cache?* The picture, yes: it is stored by the content of the steps up to it, so it is made once and an edit only spoils the ones after it. The body, partly: the rebuild cache keeps the latest state and every eighth step or fewer, not each one. Pictures must be made in build order, in the background, on an idle worker, or a jump backward costs a rebuild of up to several steps.
  - *New work:* ask for a picture at a step without moving the handle (today the handle must move, which is saved); draw past a failed step (refused today); raise the store's limit of 512 pictures or use S3; send the change in volume for each step (not on the wire today).

## Recommendation: A, then C's card on hover

A is the way Fusion does it, keeps your place on screen, and gives a long part landmarks. Build it with a card in words first ("Extrude 30 mm, cut"), which costs the server nothing. Add C's picture and the amount to the same card when the picture job exists: that is most of C's value without its small targets. B is the fallback if you want the most room; the frame does not change.

## For the founder

1. **A, B or C?** Recommended: A.
2. **Pictures on hover soon, or words first?** Recommended: words first.
3. **Folders next?** They matter more to a long part than the choice above. Recommended: yes.
4. **Should B's bar also work in the list when A is on?** The list already shows a line there. Recommended: yes, make it draggable; it is cheap.
