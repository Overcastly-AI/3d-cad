# What each route does with a design's own part

Slice 1 of [One file, several parts](README.md). A part with `design_id` set belongs to that assembly. It is the assembly's owner's, it is in no folder, and its row outlives its component, so that undo brings the part back whole. The row goes when the design does.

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
| Fastener insert and edit | Never reuses a screw that belongs to a design |
| **Copies and exports** | |
| `POST /assemblies/{id}/duplicate` | Copied, with new ids. Links between own parts, joints, patterns and mirrors name the copies. Linked parts are shared, also an own part that a linked sub-assembly shows: links and joints to it there keep the original's ids. A part whose component was deleted stays behind |
| `POST /parts/{id}/duplicate` | The copy is a part of its own, in the list, unfiled |
| `.loft`, STEP, STL, 3MF, DXF of the part | As any part. Its in-context links keep their last values |
| `.loft` and STEP import | Makes parts of their own (slice 2 changes STEP) |
| **Deleting and filing** | |
| `DELETE /assemblies/{id}/instances/{id}` | The component goes; the part's row stays for undo |
| `DELETE /assemblies/{id}` | Its parts go with it, for good. 409 while another assembly or a drawing shows the design or one of them, also one whose component was deleted. `own_parts` of `GET /assemblies/{id}` names them for the question |
| `DELETE /parts/{id}`, `POST /parts/{id}/move` | 409 `part_in_design`, naming the design |

`assemblies.design_id` has the same rules (no list, no name, no folder), and nothing sets it before groups (slice 10).

**Migration 0043.** Up changes no stored row. Down deletes none: own parts become ordinary, unfiled parts, and one whose name is taken gains its id in brackets.

**Two windows.** Edits to different parts both save. Deleting a design waits for a reference being made in the other window, then is refused; a reference made after it finds the part gone.
