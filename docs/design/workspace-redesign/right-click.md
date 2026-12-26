# Right-click

Pictures: `shots/8a` to `8d`. In them the face highlight (8a) and the selected dimension (8d) are painted on; the model, sketch and sheet are the real app.

## Rules

1. **It acts on what is under the pointer.** The first line names it: "Face of Upright", "2 lines", "70 mm". If that thing is part of the selection, the menu acts on the whole selection.
2. **Closing it changes nothing.** The thing is highlighted only while the menu is open; the old selection comes back. A chosen command takes the thing as its first pick. Fixes CTXMENU-SELECT-STICKS.
3. **Likeliest first, ten rows at most.** One submenu ("More") takes the rest. Remove or Delete is always last.
4. **Repeat last command is the top row**, when that command can start from this thing. It replaces its own row, so nothing shows twice.
5. **Blocked rows stay, gray, with the reason** ("Unground it to move it"). Rows that never apply are left out.
6. **Never the only way.** Each command is also in the toolbar, the right panel or command search. Search lists the last command first, which is Repeat without a mouse.
7. **A shortcut is shown only if it works at that moment.** In a sketch, L is Line with nothing selected and Perpendicular with two lines selected.
8. **Right-drag still pans.** The menu opens on release if the pointer moved 4 px or less, as today.
9. **Keyboard:** Shift+F10 or the menu key, as in SolidWorks, opens it on the selection, or the empty-space menu if there is none. Arrows, Enter and Esc work inside it. **Touch:** hold half a second without moving (Onshape uses a two-finger tap, which is close to our two-finger pan); rows are 40 px tall.

| | Fusion | SolidWorks | Onshape | Loft |
| --- | --- | --- | --- | --- |
| Shape | Radial menu over a list | List with an icon bar on top | List in sections | List in sections |
| Repeat | Top of the radial menu | Enter, or Recent Commands in the menu | Not found in its help | Top row |
| Names the thing | Not checked | Yes, a heading | Not found | Yes |
| Right-drag | Radial gestures | Mouse gestures | Rotates | Pans |

SolidWorks and Onshape are from their help, except Onshape's right-drag. That and all of Fusion are from general knowledge: Autodesk's help would not load.

**Radial menu: no.** Its speed comes from right-dragging through it, and right-drag pans here. It holds eight commands, hides their shortcuts and reads badly to a screen reader. A list that always keeps the same order gives the same muscle memory.

## The map

**Bold** is in a right-click menu there today. Plain exists in Loft and is new to this menu. *Italic* is a new command. "/" separates rows that swap, and what follows "›" is in More. Every menu starts with Repeat unless noted.

### 3D view of a part

Today every right-click here gives the same menu: six views, New sketch, Sketch on face, Measure, Section view, Appearance, Color this face.

| On | Rows, in order |
| --- | --- |
| Face | *Edit (its feature)*, *Edit (its sketch)*, **New sketch here**, Hole, **Measure**, *Look at this face*, **Color this face**, Hide body › Plane from here, Shell, Draft, *Roll back to before this*, **Suppress**, Isolate body, Material, *Select other* |
| Edge | Fillet, Chamfer, **Measure**, Plane at angle, *Select tangent edges*, *Edit (its feature)* › Edge flange, Hem, Hide body, *Select other* |
| Vertex | **Measure**, *Plane through three points*, *Select other* |
| Body (selected, or its row) | **Hide**, **Isolate**, **Rename**, Material, **Appearance**, Combine, **Show all** › *Export this body*, *Look at it* |
| Sketch line | Edit sketch, Extrude, Revolve, Sweep, Pipe, Plane along path, **Measure**, Hide sketch |
| Datum plane | **New sketch here**, Offset plane, Edit, *Look at it*, Hide, **Delete** (not on origin planes) › Rename, Suppress |
| Several things | The commands that take all of them (edges: Fillet, Chamfer; two faces: **Measure**, Midplane; bodies: Combine, **Hide**, **Isolate**), *Clear selection* |
| Empty space | **New sketch**, Plane, Material, **Appearance** (both for the whole part), **Fit**, **Home**, **Section view**, Show all, Document settings › **Front, Top, Right, Isometric**, Perspective |

### Inside a sketch

| On | Rows, in order |
| --- | --- |
| One line, circle or arc | Dimension, Horizontal, Vertical, **Construction**, Trim, Offset, *Select connected lines*, **Break link** (projected only), **Delete** |
| Two lines | Parallel, Perpendicular, Equal, Collinear, Angle, **Construction**, **Delete** |
| Line and circle; two circles | Tangent, Dimension; Concentric, Equal, Tangent; both then **Construction**, **Delete** |
| Point and line | Coincident, Midpoint, Dimension, **Delete** |
| Two points; with a line as well | Coincident, Dimension, **Delete**; Symmetric first when there is a line |
| Point | Fix, *Line from here*, **Delete** |
| Dimension; constraint mark | Edit value, Driving / driven, *Copy value*, Delete; *Show what it holds*, Delete |
| Empty space | Finish sketch, Line, Rectangle, Circle, Dimension, Trim, Fit, Grid snap |

### While a command is open

No Repeat. The heading is the command: "Fillet, 3 edges".

| On | Rows, in order |
| --- | --- |
| Anything | OK (Enter), Cancel (Esc), *Clear picks*, *Remove this pick* (on a picked thing), *Select other*, Fit |
| Drawing a sketch line | *End line* (keeps what is drawn), Cancel (Esc), *Undo last point*, *Switch to arc* |

### Tree, bodies and timeline

No Repeat. The tree rows are being built now; this is the order to share.

| On | Rows, in order |
| --- | --- |
| Feature row or timeline mark | **Edit**, Edit sketch, **Rename**, Roll back to here, **Suppress**, **Pattern**, **Mirror**, *Add to folder*, **Delete** › **Update to the new version**, Show / hide sketch, *Show what uses it* |
| Folder; roll-back bar | *Rename*, *Suppress all*, *Remove folder, keep features*; Roll to end, *Step back*, *Step forward* |

### Assembly

Today only the component's row has a menu; the 3D view has none.

| On | Rows, in order |
| --- | --- |
| Component, view or tree | **Edit in place** / **Edit fastener**, *Open part*, **Move**, **Copy**, **Ground / unground**, **Hide**, **Isolate**, **Remove** › Joint, Pattern, Mirror, Ghost, *Select all like this*, *Look at it* |
| Several | Joint (two), Pattern, Mirror, *Hide*, *Isolate*, *Ground*, *Remove* |
| Joint, view or tree | Edit, Drive, *Select its components*, *Suppress*, Remove |
| Empty space | Add part, Fastener, Fit, Home, **Show all**, Check interference, Parts list, Document settings › Views, as in a part |

### Drawing

There are no menus today.

| On | Rows, in order |
| --- | --- |
| Edge or hole in a view | Length / diameter / hole callout, Distance to, Angle to |
| View | *Add dimensions*, Scale, Keep in line, Section view, Update from the part, *Show hidden edges*, *Open part*, Delete (section views today, *others new*) |
| Dimension | Confirm the change (when flagged), Edit, Tolerance (a submenu), Move, *Put on the other side*, *Reset position*, *Open part*, Delete |
| Note | *Edit*, *Move*, *Duplicate*, Delete |
| Sheet, empty space | Add a note, Section view, Update from the part, Paper, Turn sheet, Projection, *Fit*, Export |
| Sheet tab; parts list | *Rename*, Add sheet, *Duplicate*, *Delete*; Edit cell, Open part, Top level / all parts, *Add a column*, Export CSV |

### Home page

No Repeat. Today these are behind the row's menu button.

| On | Rows, in order |
| --- | --- |
| Document | Open, *Open in a new tab*, Rename, Duplicate, Move to folder, *New drawing of this*, Delete |
| Folder; empty space | Open, Rename, Delete; New document, *New folder here*, Import |

## Build order

Each slice ships alone. The tree's row menu is being built separately.

| # | Slice | Needs |
| --- | --- | --- |
| R1 | The menu itself: heading, one submenu, gray rows with the reason in view, hold to open, 40 px rows on touch. Rules 1, 2 and 4. The part's empty-space menu | Changes the shared `ContextMenu`, so agree the props with whoever has the tree |
| R2 | Sketch menus, with the constraints that apply | R1. `applyConstraintAction` already refuses the ones that do not fit; ask it before listing them |
| R3 | While a command is open: OK, Cancel, Clear picks | R1 |
| R4 | Assembly: component, joint, several, empty space | R1. View and tree call one function |
| R5 | Drawing: dimension, view, edge, note | R1. Shares files with the drawing work |
| R6 | Drawing: sheet, tabs, parts list | R5 |
| R7 | Face, then body and datum plane | R1, and selecting a face with no command open (README slice 6). Edit needs to know which feature made a face |
| R8 | Edge, vertex, sketch line, Select other | R7 |
| R9 | Home page | R1 |

R2 comes first because sketches already have a selection, so nothing else has to be built before it. **Test for each slice:** right-drag opens nothing, the menu opens by Shift+F10 and by hold, and closing it with Esc leaves the selection as it was.
