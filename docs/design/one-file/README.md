# One file, several parts

Founder, 2026-12-30: "assemblies from a single open file. I like how fusion can have multiple parts in one drawing." This is a plan with mock-ups, not working software. The 3D pictures were drawn for it (`plates.mjs`). Redraw: `node docs/design/workspace-redesign/build.mjs --in=docs/design/one-file --shots`.

![Drawing the second part in place](shots/1-draw-in-place-1440.jpg)

Also: [own and linked components](shots/2-own-and-linked-1440.jpg), [Component from body](shots/3-component-from-body-1440.jpg), [the start page](shots/4-start-page-1440.jpg).

## Recommendation

**One kind of file, a design. It owns its parts, and each part keeps its own feature list.** To the user it is one file: one name, one undo, one version, one copy, one export. In storage each part still rebuilds alone. Parts from other files can be linked, and a mark in the tree says so.

- **The user gets what Fusion users like**, one open file, without the shared timeline, which Fusion users report as slow when long and which makes a part hard to take out later.
- **Most of it exists.** Assemblies already place parts, join them, edit one in place with the others ghosted, and follow a neighbor's edges. What is missing is ownership, one undo, assembly versions and one list.
- **What we give up:** in Fusion one sketch can shape several parts. Here a part projects its neighbor's edges, or starts as a body and becomes a component.

## What Fusion does today

- An [internal component](https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/ASM-COMPONENTS.htm) lives in the design. An external one is another file. A body is only a shape inside a component.
- Since [January 2026](https://help.autodesk.com/cloudhelp/ENU/Fusion-ReleaseNotes/files/FIC-REL-NOTES-INC.htm) a new file is a Part, an Assembly or a Hybrid. A [Part refuses a second component](https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/DesignIntent_UM.htm), and an [Assembly holds only external ones](https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/GUID-6670497A-3D7B-402F-AD83-AA2B60D22578.htm) by default. What the founder likes is now called Hybrid. We should not ask that question: a design grows.
- With Component from Bodies, the [sketches and edits stay in the original component](https://help.autodesk.com/cloudhelp/ENU/Fusion-Assemble/files/GUID-5966BF6B-4135-49B3-B5BF-29A6577C9E72.htm), so Autodesk advises making the component first.

Complaints. The forum blocks our reader, so these come from search extracts of the threads, not full reads:

- [No way to turn an internal component into its own file](https://forums.autodesk.com/t5/fusion-design-validate-document/externalize-internal-components/m-p/13622084). The reply there: the shared timeline would have to be cut up. A copy saved out [is no longer linked to the design](https://forums.autodesk.com/t5/fusion-design-validate-document/is-there-a-better-way-to-convert-internal-components-to-external/td-p/13948815).
- [Long waits with hundreds of components](https://forums.autodesk.com/t5/fusion-design-validate-document/fusion-360-unable-to-handle-quot-large-quot-assemblies/m-p/7740612). The usual advice is to split into linked files, which the timeline skips.
- [New components come out external](https://forums.autodesk.com/t5/fusion-design-validate-document/new-component/td-p/14090107) when the user wanted them inside.
- [Bodies against components](https://forums.autodesk.com/t5/fusion-design-validate-document/beginner-component-vs-body/td-p/10377609) confuses beginners, and so does [drawing in the wrong component](https://fusion-guide.vercel.app/docs/05-components-assemblies/components-vs-bodies/). So our header, tree and ghosting all say which part you are in.

## The three ways compared

| | **A design owns parts (recommended)** | One timeline (Fusion Hybrid) | Tabs (Onshape) |
| --- | --- | --- | --- |
| Undo | One list for the file, built from today's per-part steps | One list, free | Per tab in our reading; not confirmed in its help |
| Versions | The whole design; unchanged parts are stored once | Whole file | [Whole document](https://cad.onshape.com/help/Content/Document/document_management.htm) |
| Two windows (one account; Loft has no sharing yet) | Edits to different parts both save, as today. Undo is refused if the other window has moved on | Every edit competes for one list | Tabs are apart |
| Permissions, once we share | The design's cover its parts. A linked part needs its own | Same | Per document |
| Rebuild on A1-A3 | Only the edited part, then the solve. A1 and A2 are small; A3 has 16 parts and an edit rebuilds 1 | An early edit replays what follows, across all 16 | [Slower with every part in one studio](https://cad.onshape.com/help/Content/PartStudio/part_studios.htm) |
| Links between parts | Project, as today. Loops are possible, and refused when made | Loops cannot happen: later follows earlier | Both kinds |
| Drawings | Of the design or one part, as today | Same | A tab |
| Parts list, cut list | One line per component, as today. Loose bodies stay in their part's cut list | Bodies are not in the parts list | One line per part |
| Existing files | All open unchanged | Every feature list merged into one: risky | Need a container |
| Scripting | Every call keeps working | `Part` changes meaning | New document and tab ids |

Rebuild times are reasoned from the code (each different part is built once and cached), not measured on A1-A3. The nearest measurement: one part's cold rebuild took 6.3 s at 100 features and 25.3 s at 200 (VISION), so one long list is what to avoid.

## The user's path: bracket, plate, four screws

1. **New design**, type a name, draw the bracket. It looks like today's part.
2. **New component**, click the bracket's front face. The bracket ghosts, a sketch opens on that face and the plate is held to it.
3. Draw the outline. Project the bracket's four holes, so they follow it. Extrude.
4. **Back to the whole design**, then **Fastener**, pick a hole, tick every hole, OK.
5. If needed, **Link a part** for the motor. Save a version, copy or export: one file.

| | Today | After |
| --- | --- | --- |
| Clicks to make files, move between them and place the plate (drawing and screws are the same in both) | 14: new part, back, new part, back, Assemblies, new assembly, open it, Add part, bracket, plate, then a joint in 4 | 4: New design, New component, the face, back |
| Names to type | 3 | 1, and the plate's if you want one |
| Files | 4: two parts, an assembly, and a screw part Loft files for you | 1 |

Counted from the code, not timed in the app.

## Words

- **Design:** the file. **Component:** a thing in it: a part, or a group of parts. **Linked:** it lives in another file. **Body:** a solid inside one part. Say "part" for something you make, and never "internal", "external" or "hybrid".
- **Parts and Assemblies become one list, Designs.** A row says what it holds: "1 part", or "7 components, 1 linked". Drawings keep their list. Old web addresses keep working. Same-named folders from the two lists merge; nothing is renamed.
- **Save as its own part** makes the component a file and leaves a link in its place, joints kept. **Make a copy here** does the reverse. **Delete** on an own component deletes the part, and undo brings it back. Loft has no trash today, so deleting a design takes its parts for good: the question names them, and it is refused while another design links one.

## Data and migrations, in outline

- `parts.design_id` and `assemblies.design_id`: empty, or the assembly that owns the row. Name rules and lists skip owned rows. No stored row changes.
- **Growing:** the first New component in a part makes an assembly with the part's name and folder, and places the part in it. The part keeps its id, so drawings, links and scripts still find it. Undo goes back to one part.
- **Undo:** `design_steps` lists which part or assembly moved, from which snapshot to which. A removed component's row stays while a step or version needs it.
- **Versions:** `design_versions` holds the assembly state and a list of part trees by checksum, plus which linked parts were used and their state then. Restoring never changes a linked part.
- **Copying** gives own parts new ids. Links between parts must be pointed at the copy; today's copy does not do that, because it shares the parts.
- **`.loft`** gets a new kind, `design`: the assembly, every own part, and linked parts as they were. An older Loft must refuse it clearly.
- **Folders:** the kinds `part` and `assembly` merge into `design`.

## Build in slices

1. **Parts inside an assembly.** New component (at the origin), Edit in place, one row in the lists; copy and delete take the parts along. _Accept:_ a two-part hinge is built from one assembly, and neither leaf is in the Parts list; editing the copy leaves the original's volumes unchanged. _Risk:_ high care: links in the copy, and delete.
2. **Across the line.** Save as its own part, Make a copy here; new screws and STEP imports are owned. _Accept:_ A2 imported from STEP is 1 file, not 8; a leaf saved out keeps its joint. _Risk:_ medium; screws already in your Fasteners folder stay as they are.
3. **Start on a face.** _Accept:_ the bracket's upright goes from 8 to 12 thick and the plate stays on its face; made 20 wider, the plate does not slide. _Risk:_ medium: today's joints hold to a face's center, which moves, so this needs a new hold and a golden.
4. **One undo.** _Accept:_ edit A, edit B, move B: three undos walk back in that order, from any view; a second window's stale undo is refused. _Risk:_ high.
5. **Versions of a design.** Assemblies have none today. _Accept:_ restore "Rev A" after editing two parts, and every volume matches to 1e-6; undo returns. _Risk:_ high.
6. **`.loft` for a design.** _Accept:_ A3 goes out and into an empty server with the same masses, joints and 73 instances. _Risk:_ medium.
7. **A part grows into a design.** _Accept:_ New component in a part that has a drawing, versions and a use elsewhere: all three still work. _Risk:_ high; needs 4 and 5 first, so nothing a part can do is lost.
8. **One list, Designs.** _Accept:_ every document of a filled account is found once, in its folder, and old links open. _Risk:_ medium: the folder merge.
9. **Component from body.** The new part starts from the body and follows it; the features stay where they were, as in Fusion. The body then counts only in the new part. _Accept:_ the two-body knob (ladder level 3) becomes 2 parts-list lines with the same total mass, and an early edit reaches both. _Risk:_ high: a new kernel feature, with goldens.
10. **Scripts and groups.** `session.new_design()`, `design.new_part()`; a group of own parts as a sub-assembly. _Accept:_ A3, with its carriage as a group, is built by one script as 1 file. _Risk:_ low.

Slices 1 to 3 already give the founder's flow, starting from an assembly. 4 and 5 make it safe. 7 and 8 make it one thing.

## For the founder

1. **One list called Designs, in place of Parts and Assemblies?** Recommended: yes.
2. **Screws: a copy inside each design, or shared from your Fasteners folder?** Recommended: inside, so the file is complete. The cost is that a screw is no longer one part across all designs.
3. **When a linked part changes, should designs that use it change at once?** Recommended: yes, as today. Holding a design to a chosen version of a linked part can come later.
