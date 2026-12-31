# What each route does with a design's own part

Slices 1 and 2 of [One file, several parts](README.md). A part with `design_id` set belongs to that assembly. It is the assembly's owner's, it is in no folder, and its row outlives its component, so that undo brings the part back whole. The row goes when the design does.

A new route that lists, searches, exports, links or copies parts needs a line here. `test_design_parts.py` fails when a new part route is not tried as another account.

| Route | With an own part |
| --- | --- |
| **Lists and names** | |
| `GET /parts` (also the start page's search, the pickers, and `session.parts()` in scripts) | Not in it |
| `GET /assemblies` | One row for the design, with how many components it holds and how many are linked |
| `GET /folders`, folder delete | Never counted: an own part is in no folder (a database check holds this) |
| Names: create, rename, copy, STEP and `.loft` import | An own part takes no name, and may share one |
| Bill of materials, sheet parts list | As any part, by its own name |
| **Reading and editing by id** | |
| `GET`, `PATCH /parts/{id}`, features, parameters, undo, versions, evaluate, cut list, thumbnail | As any part, for its owner. Another account gets the 404 of a part that does not exist |
| Rename the part, or the one component that shows it | The other is renamed too, in the same undo step of the design. With several components, each name stands alone |
| Reference-name backfill (the operator's sweep) | Included: its picks need it as much as any part's |
| **Links** | |
| Insert into another assembly | Allowed: it is linked there. No picker offers it yet |
| Drawing view | Allowed |
| Copy a component, pattern, mirror | More of the same part, as today |
| In-context link (Project an edge) | As between any two parts |
| Fastener insert and edit | A new size becomes the design's own part. One the design already has is used again, own or linked; never another design's. Screws placed before slice 2 stay linked |
| **Copies and exports** | |
| `POST /assemblies/{id}/duplicate` | Copied, with new ids. Links between own parts, joints, patterns and mirrors name the copies. Linked parts are shared, also an own part that a linked sub-assembly shows: links and joints to it there keep the original's ids. A part whose component was deleted stays behind |
| `POST /parts/{id}/duplicate` | The copy is a part of its own, in the list, unfiled |
| `.loft`, STEP, STL, 3MF, DXF of the part | As any part. Its in-context links keep their last values |
| STEP import of an assembly | One design that owns every part in it. Two bodies by one name become "Pin" and "Pin (2)" |
| `.loft` import, STEP of one body | An ordinary part |
| **Across the line** | |
| `POST /assemblies/{id}/parts/{part}/save-out` | "Save as its own part": the same part, now in Parts under a name and in a folder; its components are linked. 409 `part_name_taken`, 409 `part_is_linked` |
| `POST /assemblies/{id}/parts/{part}/copy-here` | "Make a copy here": every component of a linked part shows a copy the design owns. The part, its versions and its own drawings stay. A sub-assembly that shows the part goes on showing it. 409 `part_in_design` |
| **Deleting and filing** | |
| `DELETE /assemblies/{id}/instances/{id}` | The component goes; the part's row stays for undo |
| `DELETE /assemblies/{id}` | Its parts go with it, for good. 409 while another assembly or a drawing shows the design or one of them, also one whose component was deleted. `own_parts` of `GET /assemblies/{id}` names them for the question |
| `DELETE /parts/{id}`, `POST /parts/{id}/move` | 409 `part_in_design`, naming the design |

`assemblies.design_id` has the same rules (no list, no name, no folder), and nothing sets it before groups (slice 10).

**Migration 0043.** Up changes no stored row. Down deletes none: own parts become ordinary, unfiled parts, and one whose name is taken gains its id in brackets.

**Two windows.** Edits to different parts both save. Deleting a design waits for a reference being made in the other window, then is refused; a reference made after it finds the part gone.

## Across the line, there and back

**On screen.** A component's right-click menu, in the tree and the 3D view, has "Save as its own part" when the part belongs to the assembly and "Make a copy here (4 components)" when it is linked; the shared row of several copies has it too. Saving asks for a name and a folder, and a taken name is said under the field. In the tree a linked component carries a link mark, also where every one is linked; an own part carries none. Undo's `notice` is a quiet line at the bottom left, which stays until it is dismissed.

**Undo.** Each move is one undo step of the design. Whose a part is belongs to its row, so the step of a save notes it (`saved_out` in the snapshot). A step without the note, as every older one, leaves each part where it is. Undoing a save takes the part back with all later work. If another assembly shows the part by then, it stays its own part, the rest of the step is undone, and the response's `notice` says so once. A drawing does not stop the undo: an own part can be drawn too.

**What names a face of the part.** A save keeps every id. A copy has new ones:

- Joints, patterns and mirrors of the design are rewritten, and undo puts them back.
- What names the part from further away is not rewritten: sketches that follow it, drawings of the design, joints of an assembly the design is placed in. The copy stores what it was copied from (`parts.copied_from`, migration 0045), the graph and the evaluation request carry it (`part_copies`), and geometry reads each name with the ids of the part the component shows now. It works both ways, so a reference picked on the copy still holds after an undo.

**Migration 0045.** Up changes no stored row. Down drops the column: copies stay, and what was picked on their originals is found by shape alone or reported as lost.
